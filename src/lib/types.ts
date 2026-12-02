import type { BadgeState, CardReveal, LockedResult, Tier } from "@/contract";

export type TodayResponse = {
  day: number;
  date: string;
  label: string;
  count: number;
  times: number[];
  players: number;
  results: LockedResult[];
  streak: { streak: number; best: number };
  badge: BadgeState;
};

export type StartResponse = {
  status?: "already";
  done?: boolean;
  idx: number;
  text?: string;
  kind?: string;
  noun?: string;
  time?: number;
  remainingMs?: number;
  result?: LockedResult;
};

export type AnswerResponse = {
  status: "valid" | "invalid" | "vague" | "unknown" | "ambiguous" | "typo" | "timeout" | "already" | "duplicate";
  retry?: boolean;
  remainingMs?: number;
  name?: string;
  entityId?: string;
  options?: { id: string; name: string }[];
  points?: number;
  tier?: Tier;
  pull?: boolean;
  groupName?: string | null;
  splash?: string;
  card?: CardReveal;
  result?: LockedResult;
};

export type SummaryResponse = {
  day: number;
  date: string;
  total: number;
  goal: number;
  milestone: string;
  results: LockedResult[];
  stats: { played: number; avg: number; best: number };
  streak: { streak: number; best: number };
  badge: BadgeState;
  share: string;
  nextAt: string;
  players: number;
};

export type AnswerBreakdown = {
  idx: number;
  text: string;
  yours: { answer: string; points: number; tier: Tier; pull: boolean };
  top: { name: string; points: number; tier: Tier; pull: boolean; sharePct: number }[];
  pull: { name: string; points: number; tier: Tier; sharePct: number } | null;
};
