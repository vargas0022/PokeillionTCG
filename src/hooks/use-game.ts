"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LockedResult, Tier } from "@/contract";
import { api, ApiError } from "@/lib/api-client";
import { clearRun, markRun, readRun } from "@/lib/player";
import type { AnswerBreakdown, AnswerResponse, StartResponse, SummaryResponse, TodayResponse } from "@/lib/types";

export type Phase = "loading" | "title" | "how" | "play" | "reveal" | "results" | "error";

export type PlayView = {
  idx: number;
  text: string;
  noun: string;
  remainingMs: number;
  anchor: number;
  note: string | null;
  suggestion: { id: string; name: string } | null;
  options: { id: string; name: string }[];
  busy: boolean;
};

export type RevealView = {
  idx: number;
  tier: Tier;
  points: number;
  splash: string;
  groupName: string | null;
  card: AnswerResponse["card"] | null;
};

const NOTES: Record<"invalid" | "vague" | "unknown" | "duplicate", string> = {
  invalid: "Not a valid answer for this prompt.",
  vague: "Too vague. Be more specific.",
  unknown: "We don't recognize that.",
  duplicate: "You already tried that.",
};

function upsertResult(list: LockedResult[], result: LockedResult): LockedResult[] {
  return [...list.filter((row) => row.idx !== result.idx), result].sort((a, b) => a.idx - b.idx);
}

export function useGame() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [today, setToday] = useState<TodayResponse | null>(null);
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [breakdown, setBreakdown] = useState<AnswerBreakdown[]>([]);
  const [results, setResults] = useState<LockedResult[]>([]);
  const [play, setPlay] = useState<PlayView | null>(null);
  const [reveal, setReveal] = useState<RevealView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const busyRef = useRef(false);
  const playLock = useRef(false);
  const advanceLock = useRef(false);
  const dayRef = useRef(0);
  const resultsRef = useRef<LockedResult[]>([]);

  useEffect(() => {
    resultsRef.current = results;
  }, [results]);

  const loadSummary = useCallback(async () => {
    const summaryRes = await api<SummaryResponse>("GET", "/api/summary");
    const details = await Promise.all(
      summaryRes.results.map((result) => api<AnswerBreakdown>("GET", `/api/answers?idx=${result.idx}`)),
    );
    setSummary(summaryRes);
    setBreakdown(details);
    setResults(summaryRes.results);
    clearRun();
    setPhase("results");
  }, []);

  const beginPrompt = useCallback(
    async (idx: number, prior: LockedResult[], day: number) => {
      markRun(day);
      const started = await api<StartResponse>("POST", "/api/start", { day, idx });
      if (started.done) {
        await loadSummary();
        return;
      }
      if (started.status === "already" && started.result) {
        const merged = upsertResult(prior, started.result);
        setResults(merged);
        if (started.result.idx >= 6) {
          await loadSummary();
          return;
        }
        await beginPrompt(started.result.idx + 1, merged, day);
        return;
      }
      if (started.text == null || started.noun == null || started.remainingMs == null) {
        throw new ApiError("The table did not answer. Try again.", 500);
      }
      busyRef.current = false;
      setPlay({
        idx: started.idx,
        text: started.text,
        noun: started.noun,
        remainingMs: started.remainingMs,
        anchor: performance.now(),
        note: null,
        suggestion: null,
        options: [],
        busy: false,
      });
      setResults(prior);
      setPhase("play");
    },
    [loadSummary],
  );

  const boot = useCallback(async () => {
    setPhase("loading");
    setError(null);
    try {
      const todayRes = await api<TodayResponse>("GET", "/api/today");
      dayRef.current = todayRes.day;
      setToday(todayRes);
      setResults(todayRes.results);
      if (todayRes.results.length >= 7) {
        await loadSummary();
        return;
      }
      const run = readRun();
      if ((run?.active && run.day === todayRes.day) || todayRes.results.length > 0) {
        await beginPrompt(todayRes.results.length, todayRes.results, todayRes.day);
        return;
      }
      setPhase("title");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The table is quiet. Check your connection and try again.");
      setPhase("error");
    }
  }, [beginPrompt, loadSummary]);

  useEffect(() => {
    void boot();
  }, [boot]);

  const playToday = useCallback(async () => {
    if (!today || playLock.current) return;
    playLock.current = true;
    setError(null);
    try {
      await beginPrompt(resultsRef.current.length, resultsRef.current, today.day);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The table is quiet. Check your connection and try again.");
      setPhase("error");
    } finally {
      playLock.current = false;
    }
  }, [beginPrompt, today]);

  const showLocked = useCallback((response: AnswerResponse, idx: number) => {
    const tier = response.tier ?? "miss";
    const points = response.points ?? 0;
    const locked: LockedResult = {
      idx,
      status: response.status === "valid" ? "valid" : "timeout",
      answer: response.groupName ?? "",
      points,
      tier,
      pull: Boolean(response.pull),
      groupName: response.groupName ?? null,
    };
    setResults((current) => upsertResult(current, locked));
    setReveal({
      idx,
      tier,
      points,
      splash: response.splash ?? (response.status === "timeout" ? "No card this time." : "Nice pull!"),
      groupName: response.groupName ?? null,
      card: response.card ?? null,
    });
    setPlay(null);
    setPhase("reveal");
    busyRef.current = false;
  }, []);

  const submit = useCallback(
    async (answer: string, sure = false, entityId?: string) => {
      if (!play || busyRef.current) return;
      busyRef.current = true;
      setPlay((current) => (current ? { ...current, busy: true } : current));
      try {
        const response = await api<AnswerResponse>("POST", "/api/answer", {
          day: dayRef.current,
          idx: play.idx,
          answer,
          final: true,
          sure,
          ...(entityId ? { entityId } : {}),
        });
        if (response.status === "valid" || response.status === "timeout") {
          showLocked(response, play.idx);
          return;
        }
        if (response.status === "already" && response.result) {
          showLocked(
            {
              status: response.result.status,
              points: response.result.points,
              tier: response.result.tier,
              pull: response.result.pull,
              groupName: response.result.groupName,
            },
            play.idx,
          );
          return;
        }
        const note =
          response.status === "invalid" ||
          response.status === "vague" ||
          response.status === "unknown" ||
          response.status === "duplicate"
            ? NOTES[response.status]
            : null;
        setPlay((current) =>
          current
            ? {
                ...current,
                busy: false,
                remainingMs: response.remainingMs ?? current.remainingMs,
                anchor: performance.now(),
                note,
                suggestion:
                  response.status === "typo" && response.entityId && response.name
                    ? { id: response.entityId, name: response.name }
                    : null,
                options: response.status === "ambiguous" ? (response.options ?? []) : [],
              }
            : current,
        );
        busyRef.current = false;
        if ((response.remainingMs ?? 1) === 0 && response.retry) {
          await submit(inputRef.current?.value ?? answer, false);
        }
      } catch (err) {
        busyRef.current = false;
        if (err instanceof ApiError && err.status === 409) return;
        setPlay((current) =>
          current
            ? {
                ...current,
                busy: false,
                note: err instanceof Error ? err.message : "The table did not answer. Try again.",
              }
            : current,
        );
      }
    },
    [play, showLocked],
  );

  const expire = useCallback(() => {
    if (!play || busyRef.current) return;
    void submit(inputRef.current?.value ?? "", false);
  }, [play, submit]);

  const dismiss = useCallback(() => {
    setPlay((current) => (current ? { ...current, suggestion: null, options: [] } : current));
  }, []);

  const advance = useCallback(async () => {
    if (!reveal || !today || advanceLock.current) return;
    advanceLock.current = true;
    try {
      if (reveal.idx >= 6) {
        await loadSummary();
        return;
      }
      await beginPrompt(reveal.idx + 1, resultsRef.current, today.day);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The table is quiet. Check your connection and try again.");
      setPhase("error");
    } finally {
      advanceLock.current = false;
    }
  }, [beginPrompt, loadSummary, reveal, today]);

  return {
    phase,
    today,
    summary,
    breakdown,
    results,
    play,
    reveal,
    error,
    inputRef,
    setPhase,
    boot,
    playToday,
    submit,
    expire,
    dismiss,
    advance,
  };
}
