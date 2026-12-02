"use client";

import { type FormEvent, type RefObject } from "react";
import { TIER_GLYPH, TIER_LABEL, type Tier } from "@/contract";
import { hudLabel } from "@/engine/milestones";
import { Timer } from "@/components/Timer";
import type { LockedResult } from "@/contract";
import type { PlayView } from "@/hooks/use-game";

export function Hud({
  play,
  results,
  inputRef,
  onSubmit,
  onConfirm,
  onDismiss,
  onExpire,
}: {
  play: PlayView;
  results: LockedResult[];
  inputRef: RefObject<HTMLInputElement | null>;
  onSubmit: (answer: string) => void;
  onConfirm: (entityId: string, name: string) => void;
  onDismiss: () => void;
  onExpire: () => void;
}) {
  const total = results.reduce((sum, result) => sum + result.points, 0);
  const filled = new Map(results.map((result) => [result.idx, result.tier]));

  function submitForm(event: FormEvent) {
    event.preventDefault();
    onSubmit(inputRef.current?.value ?? "");
  }

  return (
    <section className="pk-binder" aria-labelledby="pk-prompt">
      <div className="pk-hud-top">
        <p className="pk-kicker">
          {play.idx + 1} / 7
        </p>
        <Timer remainingMs={play.remainingMs} anchor={play.anchor} running={!play.busy} onExpire={onExpire} />
      </div>
      <h1 id="pk-prompt" className="pk-prompt">
        {play.text}
      </h1>
      <p className="pk-meta">{hudLabel(total)}</p>
      <ol className="pk-slots" aria-label="Today's seven prompts">
        {Array.from({ length: 7 }, (_, idx) => {
          const tier = filled.get(idx) ?? null;
          return (
            <li key={idx} data-tier={tier ?? "empty"} aria-label={slotLabel(idx, tier)}>
              <span aria-hidden="true">{tier ? TIER_GLYPH[tier] : ""}</span>
            </li>
          );
        })}
      </ol>
      <form onSubmit={submitForm}>
        <label htmlFor="answer" className="pk-label">
          Your answer
        </label>
        <input
          id="answer"
          ref={inputRef}
          className="pk-input"
          name="answer"
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="send"
          placeholder={`Name a ${play.noun}…`}
          disabled={play.busy}
          aria-describedby={play.note ? "answer-note" : undefined}
        />
        <button type="submit" className="pk-btn pk-btn-primary" disabled={play.busy}>
          Submit
        </button>
      </form>
      {play.note ? (
        <p id="answer-note" className="pk-note" role="status">
          {play.note}
        </p>
      ) : null}
      {play.suggestion ? (
        <div className="pk-confirm" role="status">
          <p>
            Did you mean <strong>{play.suggestion.name}</strong>?
          </p>
          <button
            type="button"
            className="pk-btn pk-btn-primary"
            onClick={() => onConfirm(play.suggestion?.id ?? "", play.suggestion?.name ?? "")}
          >
            Yes, that&apos;s it
          </button>
          <button type="button" className="pk-btn" onClick={onDismiss}>
            No, I&apos;ll retype
          </button>
        </div>
      ) : null}
      {play.options.length > 0 ? (
        <div className="pk-chips" role="group" aria-label="Possible answers">
          {play.options.map((option) => (
            <button key={option.id} type="button" className="pk-chip" onClick={() => onConfirm(option.id, option.name)}>
              {option.name}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function slotLabel(idx: number, tier: Tier | null): string {
  if (!tier) return `Prompt ${idx + 1}, empty`;
  return `Prompt ${idx + 1}, ${TIER_LABEL[tier]}`;
}
