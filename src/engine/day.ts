import { DEFAULT_LAUNCH_DATE } from "@/config/app";

export type DayStamp = {
  day: number;
  date: string;
};

export function utcDateString(ms: number): string {
  const date = new Date(ms);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function launchMs(launchDate = DEFAULT_LAUNCH_DATE): number {
  return Date.parse(`${launchDate}T00:00:00.000Z`);
}

/** 1-based day index. Day 1 is the UTC launch date. Returns null before launch. */
export function dayStamp(now: number, launchDate = DEFAULT_LAUNCH_DATE): DayStamp | null {
  const launch = launchMs(launchDate);
  const today = Date.parse(`${utcDateString(now)}T00:00:00.000Z`);
  if (Number.isNaN(launch) || Number.isNaN(today)) return null;
  if (today < launch) return null;
  const day = Math.floor((today - launch) / 86_400_000) + 1;
  return { day, date: utcDateString(now) };
}

export function dateForDay(day: number, launchDate = DEFAULT_LAUNCH_DATE): string {
  const ms = launchMs(launchDate) + (day - 1) * 86_400_000;
  return utcDateString(ms);
}

export function nextResetIso(now: number): string {
  const next = Date.parse(`${utcDateString(now)}T00:00:00.000Z`) + 86_400_000;
  return new Date(next).toISOString();
}
