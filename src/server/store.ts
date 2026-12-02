import type { StoredDay } from "@/engine/materialize";

export type PlayerRow = {
  id: string;
  createdAt: number;
  played: number;
  best: number;
  sumTotals: number;
  streak: number;
  bestStreak: number;
  lastFinishedDay: number | null;
  earnedBadges: string[];
};

export type RunRow = {
  player: string;
  day: number;
  startedAt: number;
  finishedAt: number | null;
  total: number | null;
};

export type PromptRow = {
  player: string;
  day: number;
  idx: number;
  startedAt: number;
  lockedAt: number | null;
  status: "valid" | "timeout" | null;
  rawAnswer: string | null;
  entityId: string | null;
  points: number | null;
};

export type AttemptRow = {
  player: string;
  day: number;
  idx: number;
  normalized: string;
  entityId: string | null;
  rejected: boolean;
};

export type LockArgs = {
  player: string;
  day: number;
  idx: number;
  now: number;
  status: "valid" | "timeout";
  rawAnswer: string;
  entityId: string | null;
  points: number;
};

export type LockResult =
  | { ok: true; status: "valid" | "timeout"; points: number; finished: boolean }
  | { ok: false; reason: "already"; row: PromptRow }
  | { ok: false; reason: "not_started" };

export interface GameStore {
  upsertPlayer(id: string): Promise<PlayerRow>;
  getPlayer(id: string): Promise<PlayerRow | null>;
  insertDay(day: StoredDay): Promise<void>;
  hasDay(day: number): Promise<boolean>;
  getDay(day: number): Promise<StoredDay | null>;
  countRuns(day: number): Promise<number>;
  getRun(player: string, day: number): Promise<RunRow | null>;
  ensureRun(player: string, day: number, startedAt: number): Promise<RunRow>;
  getPrompts(player: string, day: number): Promise<PromptRow[]>;
  getPrompt(player: string, day: number, idx: number): Promise<PromptRow | null>;
  startPrompt(player: string, day: number, idx: number, startedAt: number): Promise<PromptRow>;
  getAttempts(player: string, day: number, idx: number): Promise<AttemptRow[]>;
  addAttempt(attempt: AttemptRow): Promise<void>;
  lockPrompt(args: LockArgs): Promise<LockResult>;
  finalizeDay(day: number): Promise<number>;
  getPickCount(fingerprint: string, entityId: string): Promise<number>;
  getPicks(fingerprint: string): Promise<Record<string, number>>;
}
