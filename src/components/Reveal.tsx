"use client";

import { useEffect, useRef, useState } from "react";
import { TIER_GLYPH, TIER_LABEL } from "@/contract";
import type { RevealView } from "@/hooks/use-game";

function CardArt({
  src,
  alt,
  tier,
  name,
}: {
  src: string;
  alt: string;
  tier: RevealView["tier"];
  name: string;
}) {
  const [failed, setFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) setFailed(true);
  }, [src]);

  if (failed) {
    return (
      <div className="pk-tile" data-tier={tier}>
        <span>{TIER_GLYPH[tier]}</span>
        <strong>{name}</strong>
      </div>
    );
  }

  return (
    <img
      key={src}
      ref={imgRef}
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
    />
  );
}

export function Reveal({ reveal, onNext }: { reveal: RevealView; onNext: () => void }) {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(onNext, 2800);
    return () => window.clearTimeout(timer);
  }, [onNext, reveal.idx]);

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
          {reveal.card.image ? (
            <CardArt src={reveal.card.image} alt={reveal.card.name} tier={reveal.tier} name={reveal.card.name} />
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
