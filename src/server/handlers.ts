import { createHash, timingSafeEqual } from "node:crypto";
import {
  APP_NAME,
  CARD_ATTRIBUTION,
  CONTACT,
  MASTER_SET_GOAL,
  OWNER,
  PROMPT_COUNT,
  RESET_LABEL,
} from "@/config/app";
import { remainingMs } from "@/engine/clock";
import { dateForDay, dayStamp, nextResetIso } from "@/engine/day";
import type { StoredAnswer, StoredDay, StoredPrompt } from "@/engine/materialize";
import { matchAnswer, type NamedEntity } from "@/engine/match";
import { milestoneName } from "@/engine/milestones";
import { normalize } from "@/engine/normalize";
import { shareText } from "@/engine/share";
import { splashFor } from "@/engine/splash";
import { badgeState } from "@/engine/streaks";
import {
  asInt,
  asString,
  hasAppHeader,
  isResponse,
  isUuidV4,
  json,
  MAX_ANSWER_LENGTH,
  MAX_REJECTED_ATTEMPTS,
  readJson,
} from "@/server/http";
import { getRuntime } from "@/server/runtime";
import type { GameStore, PromptRow } from "@/server/store";

function playerFrom(req: Request, body: Record<string, unknown> | null): string | undefined {
  if (body) return asString(body.player);
  return new URL(req.url).searchParams.get("player") ?? undefined;
}

async function open(
  req: Request,
  source: "get" | "post",
  options: { day: "required" | "optional" },
): Promise<{ player: string; day: number; body: Record<string, unknown> | null; store: GameStore } | Response> {
  if (!hasAppHeader(req)) return json({ error: "bad request" }, 400);
  const body = source === "post" ? await readJson(req) : null;
  if (isResponse(body)) return body;
  const player = playerFrom(req, body);
  if (!player || !isUuidV4(player)) return json({ error: "bad player id" }, 400);
  const runtime = getRuntime();
  const stamp = dayStamp(runtime.now(), runtime.launchDate);
  if (!stamp) return json({ error: "not started" }, 400);
  const carried = source === "post" ? asInt(body?.day) : asInt(new URL(req.url).searchParams.get("day") ?? undefined);
  if (options.day === "required") {
    if (carried == null) return json({ error: "bad request" }, 400);
    if (carried !== stamp.day) return json({ error: "A new day started. Reload." }, 409);
  } else if (carried != null && carried !== stamp.day) {
    return json({ error: "A new day started. Reload." }, 409);
  }
  return { player, day: stamp.day, body, store: runtime.store };
}

function answerEntity(prompt: StoredPrompt, entityId: string): StoredAnswer | undefined {
  return prompt.answers.find((answer) => answer.entityId === entityId);
}

function namedAnswers(prompt: StoredPrompt): NamedEntity[] {
  return prompt.answers.map((answer) => ({
    id: answer.entityId,
    name: answer.displayName,
    kind: prompt.kind,
    aliases: answer.aliases,
  }));
}

function resultOf(row: PromptRow, day: StoredDay) {
  const prompt = day.prompts.find((entry) => entry.idx === row.idx);
  if (!prompt || row.status !== "valid" || !row.entityId) {
    return {
      idx: row.idx,
      status: "timeout" as const,
      answer: row.rawAnswer ?? "",
      points: 0,
      tier: "miss" as const,
      pull: false,
      groupName: null,
    };
  }
  const answer = answerEntity(prompt, row.entityId);
  return {
    idx: row.idx,
    status: "valid" as const,
    answer: answer?.displayName ?? row.rawAnswer ?? "",
    points: row.points ?? 0,
    tier: answer?.tier ?? "common",
    pull: Boolean(answer?.pull),
    groupName: answer?.displayName ?? null,
  };
}

function cardPayload(answer: StoredAnswer | undefined) {
  if (!answer?.card) return undefined;
  return { ...answer.card, attribution: CARD_ATTRIBUTION };
}

function guard(work: () => Promise<Response> | Response): Promise<Response> {
  return Promise.resolve()
    .then(work)
    .catch((error: unknown) => {
      console.error(error);
      return json({ error: "server error" }, 500);
    });
}

function cronAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret) return false;
  const expected = createHash("sha256").update(`Bearer ${secret}`, "utf8").digest();
  const actual = createHash("sha256").update(header ?? "", "utf8").digest();
  return timingSafeEqual(expected, actual);
}

async function rawConfig(req: Request): Promise<Response> {
  const opened = await open(req, "get", { day: "optional" });
  if (isResponse(opened)) return opened;
  return json({
    contact: CONTACT,
    owner: OWNER,
    dev: process.env.NODE_ENV !== "production",
    reset: RESET_LABEL,
    name: APP_NAME,
  });
}

async function rawToday(req: Request): Promise<Response> {
  const opened = await open(req, "get", { day: "optional" });
  if (isResponse(opened)) return opened;
  const runtime = getRuntime();
  const stamp = dayStamp(runtime.now(), runtime.launchDate);
  if (!stamp) return json({ error: "not started" }, 400);
  const day = await opened.store.getDay(stamp.day);
  if (!day) return json({ error: "day not ready" }, 503);
  const player = await opened.store.upsertPlayer(opened.player);
  const prompts = await opened.store.getPrompts(opened.player, stamp.day);
  const results = prompts.filter((row) => row.lockedAt != null).map((row) => resultOf(row, day));
  const badges = badgeState(player.bestStreak);
  return json({
    day: stamp.day,
    date: stamp.date,
    label: day.label,
    count: PROMPT_COUNT,
    times: day.prompts.map((prompt) => prompt.time),
    players: await opened.store.countRuns(stamp.day),
    results,
    streak: { streak: player.streak, best: player.bestStreak },
    badge: badges,
  });
}

async function rawStart(req: Request): Promise<Response> {
  const opened = await open(req, "post", { day: "required" });
  if (isResponse(opened)) return opened;
  const runtime = getRuntime();
  const idx = asInt(opened.body?.idx);
  if (idx == null || idx < 0 || idx > 6) return json({ error: "bad idx" }, 400);
  const day = await opened.store.getDay(opened.day);
  if (!day) return json({ error: "day not ready" }, 503);
  await opened.store.upsertPlayer(opened.player);
  const run = await opened.store.getRun(opened.player, opened.day);
  if (run?.finishedAt != null) return json({ status: "already", done: true, idx });
  const prompts = await opened.store.getPrompts(opened.player, opened.day);
  const locked = prompts.filter((row) => row.lockedAt != null);
  const next = locked.length;
  if (idx > next) return json({ error: "bad idx" }, 400);
  if (idx < next) {
    const previous = prompts.find((row) => row.idx === idx);
    if (!previous) return json({ error: "bad idx" }, 400);
    return json({ status: "already", idx, result: resultOf(previous, day) });
  }
  await opened.store.ensureRun(opened.player, opened.day, runtime.now());
  let row = await opened.store.getPrompt(opened.player, opened.day, idx);
  if (!row) row = await opened.store.startPrompt(opened.player, opened.day, idx, runtime.now());
  const remain = remainingMs(row.startedAt, runtime.now());
  if (row.lockedAt != null) return json({ status: "already", idx, result: resultOf(row, day) });
  if (remain === 0) {
    const lockedRow = await opened.store.lockPrompt({
      player: opened.player,
      day: opened.day,
      idx,
      now: runtime.now(),
      status: "timeout",
      rawAnswer: "",
      entityId: null,
      points: 0,
    });
    const fresh = await opened.store.getPrompt(opened.player, opened.day, idx);
    if (lockedRow.ok || fresh?.lockedAt != null) {
      return json({ status: "already", idx, result: resultOf(fresh ?? row, day) });
    }
  }
  const prompt = day.prompts.find((entry) => entry.idx === idx);
  if (!prompt) return json({ error: "bad idx" }, 400);
  return json({
    idx,
    text: prompt.text,
    kind: prompt.kind,
    noun: prompt.noun,
    time: prompt.time,
    remainingMs: remainingMs(row.startedAt, runtime.now()),
  });
}

async function rawAnswer(req: Request): Promise<Response> {
  const opened = await open(req, "post", { day: "required" });
  if (isResponse(opened)) return opened;
  const runtime = getRuntime();
  const idx = asInt(opened.body?.idx);
  if (idx == null || idx < 0 || idx > 6) return json({ error: "bad idx" }, 400);
  const day = await opened.store.getDay(opened.day);
  if (!day) return json({ error: "day not ready" }, 503);
  const prompt = day.prompts.find((entry) => entry.idx === idx);
  if (!prompt) return json({ error: "bad idx" }, 400);
  const row = await opened.store.getPrompt(opened.player, opened.day, idx);
  if (!row) return json({ error: "not started" }, 400);
  if (row.lockedAt != null) return json({ status: "already", retry: false, idx, result: resultOf(row, day) });

  const now = runtime.now();
  const remain = remainingMs(row.startedAt, now);
  const raw = asString(opened.body?.answer) ?? "";
  if (raw.length > MAX_ANSWER_LENGTH) return json({ error: "bad request" }, 400);
  const sure = opened.body?.sure === true;
  const forcedId = asString(opened.body?.entityId);

  if (remain === 0) {
    const locked = await opened.store.lockPrompt({
      player: opened.player,
      day: opened.day,
      idx,
      now,
      status: "timeout",
      rawAnswer: raw,
      entityId: null,
      points: 0,
    });
    if (!locked.ok) {
      if (locked.reason !== "already") return json({ error: "not started" }, 400);
      return json({ status: "already", retry: false, idx, result: resultOf(locked.row, day) });
    }
    return json({ status: "timeout", retry: false, points: 0, tier: "miss", pull: false });
  }

  if (sure && forcedId) {
    const priorAttempts = await opened.store.getAttempts(opened.player, opened.day, idx);
    const probed = matchAnswer({
      raw,
      kind: prompt.kind,
      groupBy: prompt.groupBy,
      answers: namedAnswers(prompt),
      catalog: runtime.catalog,
      attempts: priorAttempts.map((attempt) => ({
        normalized: attempt.normalized,
        entityId: attempt.entityId,
        rejected: attempt.rejected,
      })),
      locked: false,
      remainingMs: remain,
      sure: false,
    });
    const candidates =
      probed.status === "valid" || probed.status === "typo" || probed.status === "invalid"
        ? [probed.entityId]
        : probed.status === "ambiguous"
          ? probed.options.map((option) => option.id)
          : [];
    const forced = candidates.includes(forcedId) ? answerEntity(prompt, forcedId) : undefined;
    const rejectedCount = priorAttempts.filter((attempt) => attempt.rejected).length;
    if (!forced) {
      if (rejectedCount < MAX_REJECTED_ATTEMPTS) {
        await opened.store.addAttempt({
          player: opened.player,
          day: opened.day,
          idx,
          normalized: normalize(raw),
          entityId: forcedId,
          rejected: true,
        });
      }
      return json({ status: "invalid", retry: true, remainingMs: remainingMs(row.startedAt, runtime.now()) });
    }
    const locked = await opened.store.lockPrompt({
      player: opened.player,
      day: opened.day,
      idx,
      now: runtime.now(),
      status: "valid",
      rawAnswer: raw,
      entityId: forced.entityId,
      points: forced.points,
    });
    if (!locked.ok) {
      if (locked.reason !== "already") return json({ error: "not started" }, 400);
      return json({ status: "already", retry: false, idx, result: resultOf(locked.row, day) });
    }
    if (locked.status === "timeout") {
      return json({ status: "timeout", retry: false, points: 0, tier: "miss", pull: false });
    }
    const card = cardPayload(forced);
    return json({
      status: "valid",
      retry: false,
      points: forced.points,
      tier: forced.tier,
      pull: forced.pull,
      groupName: forced.displayName,
      splash: splashFor(forced.tier),
      ...(card ? { card } : {}),
    });
  }

  const attempts = await opened.store.getAttempts(opened.player, opened.day, idx);
  const matched = matchAnswer({
    raw,
    kind: prompt.kind,
    groupBy: prompt.groupBy,
    answers: namedAnswers(prompt),
    catalog: runtime.catalog,
    attempts: attempts.map((attempt) => ({
      normalized: attempt.normalized,
      entityId: attempt.entityId,
      rejected: attempt.rejected,
    })),
    locked: false,
    remainingMs: remain,
    sure,
  });

  if (matched.status === "valid") {
    const answer = answerEntity(prompt, matched.entityId);
    if (!answer) return json({ status: "invalid", retry: true, remainingMs: remainingMs(row.startedAt, runtime.now()) });
    const locked = await opened.store.lockPrompt({
      player: opened.player,
      day: opened.day,
      idx,
      now: runtime.now(),
      status: "valid",
      rawAnswer: raw,
      entityId: answer.entityId,
      points: answer.points,
    });
    if (!locked.ok) {
      if (locked.reason !== "already") return json({ error: "not started" }, 400);
      return json({ status: "already", retry: false, idx, result: resultOf(locked.row, day) });
    }
    if (locked.status === "timeout") {
      return json({ status: "timeout", retry: false, points: 0, tier: "miss", pull: false });
    }
    const card = cardPayload(answer);
    return json({
      status: "valid",
      retry: false,
      points: answer.points,
      tier: answer.tier,
      pull: answer.pull,
      groupName: answer.displayName,
      splash: splashFor(answer.tier),
      ...(card ? { card } : {}),
    });
  }

  if (matched.status === "timeout") {
    return json({ status: "timeout", retry: false, points: 0, tier: "miss", pull: false });
  }
  if (matched.status === "already") {
    return json({ status: "already", retry: false, idx, result: resultOf(row, day) });
  }

  const entityId = matched.status === "invalid" ? matched.entityId : null;
  if (attempts.filter((attempt) => attempt.rejected).length < MAX_REJECTED_ATTEMPTS) {
    await opened.store.addAttempt({
      player: opened.player,
      day: opened.day,
      idx,
      normalized: normalize(raw),
      entityId,
      rejected: true,
    });
  }
  const left = remainingMs(row.startedAt, runtime.now());
  switch (matched.status) {
    case "invalid":
      return json({ status: "invalid", retry: true, remainingMs: left });
    case "vague":
      return json({ status: "vague", retry: true, remainingMs: left });
    case "unknown":
      return json({ status: "unknown", retry: true, remainingMs: left });
    case "duplicate":
      return json({ status: "duplicate", retry: true, remainingMs: left });
    case "typo":
      return json({ status: "typo", name: matched.name, entityId: matched.entityId, retry: true, remainingMs: left });
    case "ambiguous":
      return json({ status: "ambiguous", options: matched.options, retry: true, remainingMs: left });
    default:
      return json({ error: "bad request" }, 400);
  }
}

async function rawSummary(req: Request): Promise<Response> {
  const opened = await open(req, "get", { day: "optional" });
  if (isResponse(opened)) return opened;
  const runtime = getRuntime();
  const stamp = dayStamp(runtime.now(), runtime.launchDate);
  if (!stamp) return json({ error: "not started" }, 400);
  const day = await opened.store.getDay(stamp.day);
  if (!day) return json({ error: "day not ready" }, 503);
  const prompts = await opened.store.getPrompts(opened.player, stamp.day);
  const locked = prompts.filter((row) => row.lockedAt != null).sort((a, b) => a.idx - b.idx);
  if (locked.length !== 7) return json({ error: "not finished" }, 400);
  const player = await opened.store.upsertPlayer(opened.player);
  const results = locked.map((row) => resultOf(row, day));
  const total = results.reduce((sum, result) => sum + result.points, 0);
  const badges = badgeState(player.bestStreak);
  return json({
    day: stamp.day,
    date: stamp.date,
    total,
    goal: MASTER_SET_GOAL,
    milestone: milestoneName(total),
    results,
    stats: {
      played: player.played,
      avg: player.played === 0 ? 0 : Math.round(player.sumTotals / player.played),
      best: player.best,
    },
    streak: { streak: player.streak, best: player.bestStreak },
    badge: { worn: badges.worn, earned: badges.earned, best: badges.best, next: badges.next },
    share: shareText(stamp.day, total, results.map((result) => result.tier)),
    nextAt: nextResetIso(runtime.now()),
    players: await opened.store.countRuns(stamp.day),
  });
}

async function rawAnswers(req: Request): Promise<Response> {
  const opened = await open(req, "get", { day: "optional" });
  if (isResponse(opened)) return opened;
  const runtime = getRuntime();
  const stamp = dayStamp(runtime.now(), runtime.launchDate);
  if (!stamp) return json({ error: "not started" }, 400);
  const idx = asInt(new URL(req.url).searchParams.get("idx") ?? undefined);
  if (idx == null || idx < 0 || idx > 6) return json({ error: "bad idx" }, 400);
  const day = await opened.store.getDay(stamp.day);
  if (!day) return json({ error: "day not ready" }, 503);
  const row = await opened.store.getPrompt(opened.player, stamp.day, idx);
  if (!row || row.lockedAt == null) return json({ error: "not finished" }, 400);
  const prompt = day.prompts.find((entry) => entry.idx === idx);
  if (!prompt) return json({ error: "bad idx" }, 400);
  const yours = resultOf(row, day);
  const weightTotal = prompt.answers.reduce((sum, answer) => sum + answer.weight, 0);
  const ranked = [...prompt.answers].sort((a, b) => b.weight - a.weight || a.displayName.localeCompare(b.displayName));
  const top = ranked.slice(0, 5).map((answer) => ({
    name: answer.displayName,
    points: answer.points,
    tier: answer.tier,
    pull: answer.pull,
    sharePct: weightTotal === 0 ? 0 : Math.round((answer.weight / weightTotal) * 1000) / 10,
  }));
  const pull = ranked.find((answer) => answer.pull);
  const pullPayload =
    pull && !top.some((entry) => entry.name === pull.displayName)
      ? {
          name: pull.displayName,
          points: pull.points,
          tier: pull.tier,
          sharePct: weightTotal === 0 ? 0 : Math.round((pull.weight / weightTotal) * 1000) / 10,
        }
      : null;
  return json({
    idx,
    text: prompt.text,
    yours: {
      answer: yours.answer,
      points: yours.points,
      tier: yours.tier,
      pull: yours.pull,
    },
    top,
    pull: pullPayload,
  });
}

async function rawCron(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization");
  if (!cronAuthorized(header, secret)) return json({ error: "unauthorized" }, 401);
  const runtime = getRuntime();
  const stamp = dayStamp(runtime.now(), runtime.launchDate);
  if (!stamp) return json({ error: "not started" }, 400);
  const finalized: number[] = [];
  for (let day = 1; day < stamp.day; day += 1) {
    if (!(await runtime.store.hasDay(day))) continue;
    const added = await runtime.store.finalizeDay(day);
    if (added > 0) finalized.push(day);
  }
  const ensured: number[] = [];
  const reviewed = runtime.reviewedDays();
  for (let offset = 0; offset <= 14; offset += 1) {
    const day = stamp.day + offset;
    if (await runtime.store.hasDay(day)) continue;
    const date = dateForDay(day, runtime.launchDate);
    const fromQueue = reviewed.find((entry) => entry.day === day);
    if (fromQueue) {
      await runtime.store.insertDay({ ...fromQueue, day, date });
      ensured.push(day);
      continue;
    }
    const generated = (await runtime.generateDay?.(day, date)) ?? null;
    if (generated) {
      await runtime.store.insertDay(generated);
      ensured.push(day);
    }
  }
  return json({ ok: true, finalized, ensured });
}

function rawNotFound(): Response {
  return json({ error: "not found" }, 404);
}

export function handleConfig(req: Request): Promise<Response> {
  return guard(() => rawConfig(req));
}

export function handleToday(req: Request): Promise<Response> {
  return guard(() => rawToday(req));
}

export function handleStart(req: Request): Promise<Response> {
  return guard(() => rawStart(req));
}

export function handleAnswer(req: Request): Promise<Response> {
  return guard(() => rawAnswer(req));
}

export function handleSummary(req: Request): Promise<Response> {
  return guard(() => rawSummary(req));
}

export function handleAnswers(req: Request): Promise<Response> {
  return guard(() => rawAnswers(req));
}

export function handleCron(req: Request): Promise<Response> {
  return guard(() => rawCron(req));
}

export function handleNotFound(): Promise<Response> {
  return guard(() => rawNotFound());
}
