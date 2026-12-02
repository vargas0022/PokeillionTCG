import { assertNever, type GroupBy, type MatchStatus } from "@/contract";
import { damerauLevenshtein, typoLimit } from "@/engine/distance";
import { normalize, normalizeVariants, stripMechanicSuffix } from "@/engine/normalize";

export type NamedEntity = {
  id: string;
  name: string;
  kind: string;
  aliases: string[];
};

export type AttemptRecord = {
  normalized: string;
  entityId: string | null;
  rejected: boolean;
};

export type MatchInput = {
  raw: string;
  kind: string;
  groupBy: GroupBy;
  answers: NamedEntity[];
  catalog: NamedEntity[];
  attempts: AttemptRecord[];
  locked: boolean;
  remainingMs: number;
  sure: boolean;
};

export type MatchResult =
  | { status: "valid"; retry: false; entityId: string; name: string }
  | { status: "invalid"; retry: true; entityId: string }
  | { status: "vague"; retry: true }
  | { status: "unknown"; retry: true }
  | { status: "ambiguous"; retry: true; options: { id: string; name: string }[] }
  | { status: "typo"; retry: true; name: string; entityId: string }
  | { status: "timeout"; retry: false }
  | { status: "already"; retry: false }
  | { status: "duplicate"; retry: true };

const VAGUE = new Set([
  "pokemon",
  "card",
  "fire",
  "water",
  "grass",
  "lightning",
  "electric",
  "psychic",
  "fighting",
  "darkness",
  "dark",
  "metal",
  "steel",
  "dragon",
  "fairy",
  "colorless",
  "trainer",
  "item",
  "supporter",
  "stadium",
  "energy",
  "basic",
  "stage 1",
  "stage 2",
  "stage1",
  "stage2",
  "something",
  "anything",
  "idk",
  "unknown",
  "whatever",
  "ex",
  "gx",
  "vmax",
  "vstar",
  "mega",
  "v",
]);

function keysFor(entity: NamedEntity): Set<string> {
  const keys = new Set<string>();
  const sources = [entity.name, ...entity.aliases];
  for (const source of sources) {
    for (const variant of normalizeVariants(source, false)) keys.add(variant);
  }
  return keys;
}

function exactHits(variants: string[], pool: NamedEntity[]): NamedEntity[] {
  const hits: NamedEntity[] = [];
  const seen = new Set<string>();
  for (const entity of pool) {
    const keys = keysFor(entity);
    if (!variants.some((variant) => keys.has(variant))) continue;
    if (seen.has(entity.id)) continue;
    seen.add(entity.id);
    hits.push(entity);
  }
  hits.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return hits;
}

function tokenHit(query: string, nameNorm: string): boolean {
  if (query.length <= 4 || query === nameNorm) return false;
  const tokens = nameNorm.split(/[\s-]+/).filter((token) => token.length > 0);
  if (tokens.length >= 2 && tokens.some((token) => token === query)) return true;
  return nameNorm.startsWith(query) && nameNorm.length > query.length;
}

function lookupStrings(entity: NamedEntity): string[] {
  const strings = new Set<string>();
  for (const source of [entity.name, ...entity.aliases]) {
    for (const variant of normalizeVariants(source, false)) strings.add(variant);
  }
  return [...strings];
}

type Ranked = { entity: NamedEntity; rank: number };

function fuzzy(query: string, pool: NamedEntity[]): Ranked[] {
  if (query.length <= 4) return [];
  const limit = typoLimit(query.length);
  const found: Ranked[] = [];
  const seen = new Set<string>();
  for (const entity of pool) {
    if (seen.has(entity.id)) continue;
    const nameNorm = normalize(entity.name);
    const strings = lookupStrings(entity);
    let bestEdit = Number.POSITIVE_INFINITY;
    let bestStr = nameNorm;
    for (const candidate of strings) {
      const limitOrTwo = limit ?? 2;
      if (Math.abs(candidate.length - query.length) > limitOrTwo && !candidate.includes(query)) {
        continue;
      }
      const distance = damerauLevenshtein(query, candidate);
      if (distance < bestEdit) {
        bestEdit = distance;
        bestStr = candidate;
      }
    }
    const editOk =
      limit != null &&
      bestEdit > 0 &&
      bestEdit <= limit &&
      (query[0] === bestStr[0] || (nameNorm.length > 8 && bestEdit === 1));
    const tokenOk = strings.some((candidate) => tokenHit(query, candidate));
    if (!editOk && !tokenOk) continue;
    seen.add(entity.id);
    const rank = editOk && tokenOk ? Math.min(bestEdit, 0.5) : editOk ? bestEdit : 0.5;
    found.push({ entity, rank });
  }
  found.sort(
    (a, b) => a.rank - b.rank || a.entity.name.localeCompare(b.entity.name) || a.entity.id.localeCompare(b.entity.id),
  );
  return found;
}

function isVague(variants: string[]): boolean {
  return variants.some((variant) => VAGUE.has(variant) || /\bevolution\b/.test(variant) || /\bevolves\b/.test(variant));
}

function stringRetried(variants: string[], attempts: AttemptRecord[]): boolean {
  return attempts.some(
    (attempt) => attempt.rejected && (variants.includes(attempt.normalized) || variants.some((v) => v === attempt.normalized)),
  );
}

function entityRetried(entityId: string, attempts: AttemptRecord[]): boolean {
  return attempts.some((attempt) => attempt.rejected && attempt.entityId === entityId);
}

function optionsOf(entities: NamedEntity[]): { id: string; name: string }[] {
  return entities.slice(0, 6).map((entity) => ({ id: entity.id, name: entity.name }));
}

export function matchAnswer(input: MatchInput): MatchResult {
  if (input.locked) return { status: "already", retry: false };
  if (input.remainingMs <= 0) return { status: "timeout", retry: false };

  const variants = normalizeVariants(input.raw, input.groupBy === "pokemon");
  const base = normalize(input.raw);
  if (!base) return { status: "unknown", retry: true };
  if (stringRetried(variants.length > 0 ? variants : [base], input.attempts)) {
    return { status: "duplicate", retry: true };
  }

  const answerHits = exactHits(variants, input.answers);
  if (answerHits.length > 1) return { status: "ambiguous", retry: true, options: optionsOf(answerHits) };
  if (answerHits.length === 1) {
    const hit = answerHits[0]!;
    if (entityRetried(hit.id, input.attempts)) return { status: "duplicate", retry: true };
    return { status: "valid", retry: false, entityId: hit.id, name: hit.name };
  }

  const catalogHits = exactHits(variants, input.catalog);
  if (catalogHits.length > 1) {
    const hit = catalogHits[0]!;
    if (entityRetried(hit.id, input.attempts)) return { status: "duplicate", retry: true };
    return { status: "invalid", retry: true, entityId: hit.id };
  }
  if (catalogHits.length === 1) {
    const hit = catalogHits[0]!;
    if (entityRetried(hit.id, input.attempts)) return { status: "duplicate", retry: true };
    return { status: "invalid", retry: true, entityId: hit.id };
  }

  if (isVague(variants.length > 0 ? variants : [base])) return { status: "vague", retry: true };
  if (input.sure) return { status: "unknown", retry: true };

  const fuzzyQuery = input.groupBy === "pokemon" ? stripMechanicSuffix(base) : base;
  const primary = fuzzy(fuzzyQuery.length > 0 ? fuzzyQuery : base, input.answers);
  if (primary.length > 1) return { status: "ambiguous", retry: true, options: optionsOf(primary.map((row) => row.entity)) };
  if (primary.length === 1) {
    const hit = primary[0]!.entity;
    if (entityRetried(hit.id, input.attempts)) return { status: "duplicate", retry: true };
    return { status: "typo", retry: true, name: hit.name, entityId: hit.id };
  }

  const answerIds = new Set(input.answers.map((answer) => answer.id));
  const secondaryPool = input.catalog.filter((entity) => entity.kind === input.kind && !answerIds.has(entity.id));
  const secondary = fuzzy(fuzzyQuery.length > 0 ? fuzzyQuery : base, secondaryPool);
  if (secondary.length > 1) {
    const hit = secondary[0]!.entity;
    if (entityRetried(hit.id, input.attempts)) return { status: "duplicate", retry: true };
    return { status: "invalid", retry: true, entityId: hit.id };
  }
  if (secondary.length === 1) {
    const hit = secondary[0]!.entity;
    if (entityRetried(hit.id, input.attempts)) return { status: "duplicate", retry: true };
    return { status: "typo", retry: true, name: hit.name, entityId: hit.id };
  }

  return { status: "unknown", retry: true };
}

export function statusRetry(status: MatchStatus): boolean {
  switch (status) {
    case "valid":
    case "timeout":
    case "already":
      return false;
    case "invalid":
    case "vague":
    case "unknown":
    case "ambiguous":
    case "typo":
    case "duplicate":
      return true;
    default:
      return assertNever(status);
  }
}
