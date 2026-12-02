"use client";

import { useEffect, useRef, useState } from "react";
import { PROMPT_MS } from "@/config/app";

export function Timer({
  remainingMs,
  anchor,
  running,
  onExpire,
}: {
  remainingMs: number;
  anchor: number;
  running: boolean;
  onExpire: () => void;
}) {
  const [left, setLeft] = useState(remainingMs);
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire;
  const fired = useRef(false);

  useEffect(() => {
    fired.current = false;
    setLeft(remainingMs);
  }, [remainingMs, anchor]);

  useEffect(() => {
    if (!running) return;
    let frame = 0;
    const tick = () => {
      const next = Math.max(0, remainingMs - (performance.now() - anchor));
      setLeft(next);
      if (next <= 0) {
        if (!fired.current) {
          fired.current = true;
          expireRef.current();
        }
        return;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [anchor, remainingMs, running]);

  const seconds = Math.max(0, Math.ceil(left / 1000));
  const ratio = Math.max(0, Math.min(1, left / PROMPT_MS));
  const turn = 2 * Math.PI * 18;
  return (
    <div className="pk-timer" role="timer" aria-label={`Time remaining ${seconds} seconds`}>
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="18" className="pk-timer-track" />
        <circle
          cx="22"
          cy="22"
          r="18"
          className="pk-timer-value"
          strokeDasharray={`${turn}`}
          strokeDashoffset={`${turn * (1 - ratio)}`}
        />
      </svg>
      <span>{seconds}</span>
    </div>
  );
}
