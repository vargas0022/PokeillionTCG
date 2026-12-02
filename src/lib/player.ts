import { PLAYER_STORAGE_KEY, RUN_STORAGE_KEY } from "@/config/app";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function getPlayerId(): string {
  const existing = window.localStorage.getItem(PLAYER_STORAGE_KEY);
  if (existing && UUID_V4.test(existing)) return existing;
  const created = window.crypto.randomUUID();
  window.localStorage.setItem(PLAYER_STORAGE_KEY, created);
  return created;
}

export type RunFlag = { day: number; active: boolean };

export function readRun(): RunFlag | null {
  const raw = window.localStorage.getItem(RUN_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as RunFlag;
    if (typeof parsed.day !== "number" || typeof parsed.active !== "boolean") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function markRun(day: number): void {
  window.localStorage.setItem(RUN_STORAGE_KEY, JSON.stringify({ day, active: true }));
}

export function clearRun(): void {
  window.localStorage.removeItem(RUN_STORAGE_KEY);
}
