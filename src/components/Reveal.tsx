"use client";

import { useEffect, useState } from "react";
import { TIER_GLYPH, TIER_LABEL } from "@/contract";
import type { RevealView } from "@/lib/use-game";

export function Reveal({ reveal, onNext }: { reveal: RevealView; onNext: () => void }) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [reveal.idx, reveal.card?.image]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(onNext, 2800);
    return () => window.clearTimeout(timer);
  }, [onNext, reveal.idx]);

  const showImage = Boolean(reveal.card?.image) && !imageFailed;
  return (
    <section className="pk-binder pk-reveal" aria-labelledby="pk-reveal-title">
      <p className="pk-kicker">
        {TIER_GLYPH[reveal.tier]} {TIER_LABEL[reveal.tier]}
      </p>
      <h1 id="pk-reveal-title" className="pk-logo pk-logo-small">
        {reveal.points} {reveal.points === 1 ? "card" : "cards"}
      </h1>
      <p className="pk-splash">{reveal.splash}</p>
      {reveal.groupName ? <p className="pk-meta">{reveal.groupName}</p> : null}
      {reveal.card ? (
        <figure className="pk-card">
          {showImage ? (
            <img
              src={reveal.card.image ?? ""}
              alt={reveal.card.name}
              onError={() => setImageFailed(true)}
            />
          ) : (
            <div className="pk-tile" data-tier={reveal.tier}>
              <span>{TIER_GLYPH[reveal.tier]}</span>
              <strong>{reveal.card.name}</strong>
            </div>
          )}
          <figcaption>
            {reveal.card.name} · {reveal.card.set} #{reveal.card.number}
            {reveal.card.artist ? ` · ${reveal.card.artist}` : ""}
            <span className="pk-attribution">{reveal.card.attribution}</span>
          </figcaption>
        </figure>
      ) : (
        <div className="pk-tile" data-tier={reveal.tier}>
          <span>{TIER_GLYPH[reveal.tier]}</span>
          <strong>{reveal.groupName ?? TIER_LABEL[reveal.tier]}</strong>
        </div>
      )}
      <button type="button" className="pk-btn pk-btn-primary" onClick={onNext}>
        Next
      </button>
    </section>
  );
}
