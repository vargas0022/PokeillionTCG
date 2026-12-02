import { PROMPT_MS } from "@/config/app";

export function remainingMs(startedAt: number, now: number, limit = PROMPT_MS): number {
  return Math.max(0, limit - (now - startedAt));
}

export function isTimedOut(startedAt: number, now: number, limit = PROMPT_MS): boolean {
  return remainingMs(startedAt, now, limit) === 0;
}
