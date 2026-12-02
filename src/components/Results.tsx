"use client";

import { useEffect, useState } from "react";
import { TIER_GLYPH, TIER_LABEL } from "@/contract";
import { BadgeMark, badgeName } from "@/components/Badge";
import type { AnswerBreakdown, SummaryResponse } from "@/lib/types";

function formatLeft(nextAt: string): string {
  const ms = Math.max(0, Date.parse(nextAt) - Date.now());
  const total = Math.floor(ms / 1000);
  const hours = String(Math.floor(total / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const seconds = String(total % 60).padStart(2, "0");
  return `${hours}:${minutes}:${seconds}`;
}

export function Results({
  summary,
  breakdown,
  onHow,
}: {
  summary: SummaryResponse;
  breakdown: AnswerBreakdown[];
  onHow: () => void;
}) {
  const [left, setLeft] = useState(() => formatLeft(summary.nextAt));
  const [copied, setCopied] = useState(false);
  const worn = badgeName(summary.badge.worn);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    const timer = window.setInterval(() => setLeft(formatLeft(summary.nextAt)), 1000);
    return () => window.clearInterval(timer);
  }, [summary.nextAt]);

  async function copyShare() {
    try {
      await navigator.clipboard.writeText(summary.share);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function webShare() {
    await navigator.share({ text: summary.share });
  }

  return (
    <section className="pk-binder" aria-labelledby="pk-results-title">
      <p className="pk-kicker">Day {summary.day}</p>
      <h1 id="pk-results-title" className="pk-logo pk-logo-small">
        {summary.total} / {summary.goal}
      </h1>
      <p className="pk-splash">{summary.milestone}</p>
      <p className="pk-share-preview" aria-label="Share grid">
        {summary.results.map((result) => TIER_GLYPH[result.tier]).join("")}
      </p>
      <ol className="pk-slots" aria-label="Result slots">
        {summary.results.map((result) => (
          <li key={result.idx} data-tier={result.tier} aria-label={`${TIER_LABEL[result.tier]}, ${result.points}`}>
            <span aria-hidden="true">{TIER_GLYPH[result.tier]}</span>
          </li>
        ))}
      </ol>
      <ul className="pk-breakdown">
        {breakdown.map((row) => {
          const share = row.top.find((entry) => entry.name === row.yours.answer);
          return (
            <li key={row.idx}>
              <span>{row.yours.answer || "Miss"}</span>
              <span>
                {TIER_LABEL[row.yours.tier]} · {row.yours.points}
                {share ? ` · ${share.sharePct}%` : ""}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="pk-streak">
        <BadgeMark id={summary.badge.worn} />
        <span>
          Streak {summary.streak.streak}
          {worn ? ` · ${worn}` : ""} · Best {summary.streak.best}
        </span>
      </p>
      <p className="pk-meta">
        Next pack at 00:00 UTC · {left}
      </p>
      <button type="button" className="pk-btn pk-btn-primary" onClick={() => void copyShare()}>
        {copied ? "Copied" : "Copy result"}
      </button>
      {canShare ? (
        <button type="button" className="pk-btn" onClick={() => void webShare()}>
          Share
        </button>
      ) : null}
      <button type="button" className="pk-btn" onClick={onHow}>
        How to play
      </button>
    </section>
  );
}
