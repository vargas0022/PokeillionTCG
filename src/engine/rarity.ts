import { assertNever, type Tier } from "@/contract";

/**
 * Fixed share cutoffs. Within a band, the highest share gets the low point
 * value and the lowest share gets the high point value.
 * A unique rarest answer outside Common and Uncommon becomes One in a Pull.
 */
export const SHARE_BANDS: { minShare: number; tier: Tier; lo: number; hi: number }[] = [
  { minShare: 0.18, tier: "common", lo: 5, hi: 7 },
  { minShare: 0.08, tier: "uncommon", lo: 8, hi: 11 },
  { minShare: 0.035, tier: "rare", lo: 12, hi: 15 },
  { minShare: 0.015, tier: "rr", lo: 16, hi: 19 },
  { minShare: 0.006, tier: "ir", lo: 20, hi: 22 },
  { minShare: 0, tier: "sir", lo: 23, hi: 25 },
];

export const PSEUDO_COUNT = 100;
export const BLEND_K = 1;

const ICONS = new Set([
  "pikachu",
  "charizard",
  "mewtwo",
  "umbreon",
  "eevee",
  "mew",
  "gengar",
  "lucario",
  "greninja",
  "snorlax",
  "dragonite",
  "gyarados",
  "blastoise",
  "venusaur",
  "rayquaza",
  "gardevoir",
  "mimikyu",
  "garchomp",
  "tyranitar",
  "lugia",
  "sylveon",
  "espeon",
  "jolteon",
  "flareon",
  "vaporeon",
  "leafeon",
  "glaceon",
  "arcanine",
  "alakazam",
  "machamp",
  "lapras",
  "bulbasaur",
  "squirtle",
  "charmander",
]);

const RECOGNIZED_SETS = new Set([
  "base",
  "jungle",
  "fossil",
  "team rocket",
  "base set 2",
  "evolving skies",
  "paldean fates",
  "crown zenith",
  "brilliant stars",
  "151",
  "prismatic evolutions",
  "scarlet & violet",
  "obsidian flames",
  "paldea evolved",
  "temporal forces",
  "surging sparks",
  "destined rivals",
  "mega evolution",
  "phantasmal flames",
  "journey together",
  "paradox rift",
]);

const STAPLES = new Set([
  "professor's research",
  "professors research",
  "professor research",
  "boss's orders",
  "boss orders",
  "ultra ball",
  "nest ball",
  "switch",
  "professor oak",
  "bill",
  "poke ball",
  "pokeball",
  "rare candy",
  "judge",
  "iono",
  "colress",
  "cynthia",
  "lillie",
  "marnie",
  "professors research",
]);

export type PriorInput =
  | { kind: "pokemon"; slug: string; dex: number | null; printings: number; series: string[] }
  | { kind: "set"; name: string; total: number; series: string }
  | { kind: "artist"; cards: number; series: string[] }
  | { kind: "trainer"; name: string; printings: number; series: string[] }
  | { kind: "card"; name: string; printings: number; series: string[]; iconic: boolean };

export type ScoredAnswer = {
  id: string;
  share: number;
  points: number;
  tier: Tier;
  pull: boolean;
};

export function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function eraRecency(series: string[]): number {
  if (series.includes("Mega Evolution")) return 1.45;
  if (series.includes("Scarlet & Violet")) return 1.28;
  if (series.includes("Sword & Shield")) return 1.12;
  return 1;
}

function normalizeName(name: string): string {
  return name
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/'/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function rawPrior(input: PriorInput): number {
  switch (input.kind) {
    case "pokemon": {
      let familiarity = 1;
      if (input.dex != null && input.dex <= 151) familiarity *= 3.2;
      else if (input.dex != null && input.dex <= 251) familiarity *= 1.8;
      else if (input.dex != null && input.dex <= 386) familiarity *= 1.25;
      familiarity *= 1 + Math.log(1 + input.printings);
      if (ICONS.has(input.slug) || input.printings >= 45) familiarity *= 2.6;
      const recency = eraRecency(input.series);
      const printBoost = 1 + 0.18 * Math.log(1 + input.printings);
      return familiarity * recency * printBoost;
    }
    case "set": {
      const name = normalizeName(input.name);
      let familiarity = Math.sqrt(Math.max(1, input.total));
      if (RECOGNIZED_SETS.has(name)) familiarity *= 3.8;
      const recency = eraRecency([input.series]);
      const printBoost = 1 + 0.05 * Math.log(1 + input.total);
      return familiarity * recency * printBoost;
    }
    case "artist": {
      const familiarity = Math.max(1, input.cards);
      return familiarity * eraRecency(input.series);
    }
    case "trainer": {
      const name = normalizeName(input.name);
      let familiarity = 1 + Math.sqrt(input.printings) * Math.log(1 + input.printings);
      if (STAPLES.has(name)) familiarity *= 5;
      const recency = eraRecency(input.series);
      const printBoost = 1 + 0.15 * Math.log(1 + input.printings);
      return familiarity * recency * printBoost;
    }
    case "card": {
      let familiarity = 1 + input.printings;
      if (input.iconic) familiarity *= 3.2;
      const recency = eraRecency(input.series);
      const printBoost = 1 + 0.12 * Math.log(1 + input.printings);
      return familiarity * recency * printBoost;
    }
    default:
      return assertNever(input);
  }
}

/** Scale raw priors so they sum to 100 pseudo-counts, then add historical picks. */
export function blendWeights(rawPriors: number[], picks: number[] = [], k = BLEND_K): number[] {
  const sum = rawPriors.reduce((total, value) => total + value, 0);
  if (!(sum > 0)) throw new Error("prior sum must be positive");
  return rawPriors.map((prior, index) => round6((prior / sum) * PSEUDO_COUNT + k * (picks[index] ?? 0)));
}

function pointsInBand(lo: number, hi: number, rank: number, count: number): number {
  if (count <= 1) return lo;
  const t = rank / (count - 1);
  return lo + Math.round((hi - lo) * t);
}

export function scoreAnswers(answers: { id: string; weight: number }[]): ScoredAnswer[] {
  if (answers.length === 0) return [];
  const total = answers.reduce((sum, answer) => sum + answer.weight, 0);
  if (!(total > 0)) throw new Error("weights must sum above 0");

  const rows = answers.map((answer) => ({
    id: answer.id,
    weight: answer.weight,
    share: answer.weight / total,
    points: 0,
    tier: "sir" as Tier,
    pull: false,
  }));

  const groups = new Map<Tier, typeof rows>();
  for (const row of rows) {
    const band = SHARE_BANDS.find((entry) => row.share >= entry.minShare) ?? SHARE_BANDS[SHARE_BANDS.length - 1]!;
    row.tier = band.tier;
    const list = groups.get(band.tier) ?? [];
    list.push(row);
    groups.set(band.tier, list);
  }

  for (const band of SHARE_BANDS) {
    const list = groups.get(band.tier);
    if (!list || list.length === 0) continue;
    list.sort((a, b) => b.share - a.share || a.id.localeCompare(b.id));
    list.forEach((row, rank) => {
      row.points = pointsInBand(band.lo, band.hi, rank, list.length);
    });
  }

  let minWeight = Number.POSITIVE_INFINITY;
  for (const row of rows) minWeight = Math.min(minWeight, row.weight);
  const rarest = rows.filter((row) => row.weight === minWeight);
  if (rarest.length === 1) {
    const only = rarest[0]!;
    if (only.tier !== "common" && only.tier !== "uncommon") {
      only.tier = "pull";
      only.points = 30;
      only.pull = true;
    }
  }

  return rows.map((row) => ({
    id: row.id,
    share: row.share,
    points: row.points,
    tier: row.tier,
    pull: row.pull,
  }));
}

export function histogram(scored: { tier: Tier }[]): Record<Tier, number> {
  const counts: Record<Tier, number> = {
    miss: 0,
    common: 0,
    uncommon: 0,
    rare: 0,
    rr: 0,
    ir: 0,
    sir: 0,
    pull: 0,
  };
  for (const row of scored) counts[row.tier] += 1;
  return counts;
}
