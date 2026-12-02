export const TIERS = [
  "miss",
  "common",
  "uncommon",
  "rare",
  "rr",
  "ir",
  "sir",
  "pull",
] as const;

export type Tier = (typeof TIERS)[number];

export const GROUP_BY = [
  "pokemon",
  "card-name",
  "set",
  "artist",
  "trainer",
  "none",
] as const;

export type GroupBy = (typeof GROUP_BY)[number];

export const KINDS = ["pokemon", "set", "artist", "trainer", "card"] as const;

export type PromptKind = (typeof KINDS)[number];

export const MATCH_STATUSES = [
  "valid",
  "invalid",
  "vague",
  "unknown",
  "ambiguous",
  "typo",
  "timeout",
  "already",
  "duplicate",
] as const;

export type MatchStatus = (typeof MATCH_STATUSES)[number];

export type CardReveal = {
  name: string;
  set: string;
  number: string;
  artist: string | null;
  image: string | null;
  attribution: string;
};

export type LockedResult = {
  idx: number;
  status: "valid" | "timeout";
  answer: string;
  points: number;
  tier: Tier;
  pull: boolean;
  groupName: string | null;
};

export type BadgeId =
  | "poke-ball"
  | "great-ball"
  | "ultra-ball"
  | "premier-ball"
  | "luxury-ball"
  | "master-ball"
  | "cherish-ball";

export type BadgeState = {
  worn: BadgeId | null;
  earned: BadgeId[];
  best: number;
  next: { id: BadgeId; name: string; days: number; more: number } | null;
};

export const TIER_GLYPH: Record<Tier, string> = {
  miss: "⬛",
  common: "⬜",
  uncommon: "🟫",
  rare: "🟦",
  rr: "🟧",
  ir: "🟪",
  sir: "✨",
  pull: "🌟",
};

export const TIER_LABEL: Record<Tier, string> = {
  miss: "Miss",
  common: "Common",
  uncommon: "Uncommon",
  rare: "Rare",
  rr: "Double Rare",
  ir: "Illustration Rare",
  sir: "Special Illustration Rare",
  pull: "One in a Pull",
};

export const TIER_POINTS: Record<Tier, { min: number; max: number }> = {
  miss: { min: 0, max: 0 },
  common: { min: 5, max: 7 },
  uncommon: { min: 8, max: 11 },
  rare: { min: 12, max: 15 },
  rr: { min: 16, max: 19 },
  ir: { min: 20, max: 22 },
  sir: { min: 23, max: 25 },
  pull: { min: 30, max: 30 },
};

export function assertNever(value: never, label = "variant"): never {
  throw new Error(`Unhandled ${label}: ${String(value)}`);
}
