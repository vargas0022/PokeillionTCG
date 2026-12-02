/**
 * Offline snapshot of the public Pokemon TCG dataset.
 * Reads a local checkout (default /tmp/pokemon-tcg-data). Never called during a game request.
 *
 *   npm run refresh-catalog -- --source /tmp/pokemon-tcg-data
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { ArtistEntity, CardNameEntity, CardRef, CompactCard, PokemonEntity, SetEntity, TrainerEntity } from "@/engine/catalog";
import { normalize } from "@/engine/normalize";
import { baseSpeciesKey, isJunkCardName } from "@/engine/species";

const CUTOFF = "2026-12-02";
const SOURCE_URL = "https://github.com/PokemonTCG/pokemon-tcg-data";
const ORIGINAL_SERIES = new Set(["Base", "Gym", "Neo", "E-Card"]);
const ORIGINAL_EXTRA = new Set(["base6", "basep", "si1", "bp"]);
const ICONS = new Set([
  "pikachu", "charizard", "mewtwo", "umbreon", "eevee", "mew", "gengar", "lucario", "greninja",
  "snorlax", "dragonite", "gyarados", "blastoise", "venusaur", "rayquaza", "gardevoir", "mimikyu",
]);

type RawSet = {
  id: string;
  name: string;
  series: string;
  printedTotal?: number;
  total?: number;
  ptcgoCode?: string;
  releaseDate?: string;
};

type RawCard = {
  id: string;
  name: string;
  supertype?: string;
  subtypes?: string[];
  hp?: string;
  types?: string[];
  evolvesFrom?: string;
  convertedRetreatCost?: number;
  number?: string;
  artist?: string;
  nationalPokedexNumbers?: number[];
  images?: { large?: string; small?: string };
  rules?: string[];
  set?: { id?: string };
};

type Held = CompactCard & { releaseDate: string; series: string };

function argSource(): string {
  const index = process.argv.indexOf("--source");
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1]!;
  return process.env.CATALOG_SOURCE || "/tmp/pokemon-tcg-data";
}

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

function commitOf(dir: string): string {
  try {
    return execSync("git rev-parse HEAD", { cwd: dir, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function supertypeOf(value: string | undefined): CompactCard["supertype"] | null {
  if (value === "Pokémon") return "pokemon";
  if (value === "Trainer") return "trainer";
  if (value === "Energy") return "energy";
  return null;
}

function stageOf(subtypes: string[]): PokemonEntity["stage"] {
  if (subtypes.includes("Stage 2")) return "stage2";
  if (subtypes.includes("Stage 1")) return "stage1";
  if (subtypes.includes("Basic")) return "basic";
  return "other";
}

function mechanicsOf(subtypes: string[]): PokemonEntity["mechanics"] {
  const found = new Set<PokemonEntity["mechanics"][number]>();
  if (subtypes.includes("ex") || subtypes.includes("EX")) found.add("ex");
  if (subtypes.includes("V")) found.add("v");
  if (subtypes.includes("VMAX")) found.add("vmax");
  if (subtypes.includes("VSTAR")) found.add("vstar");
  if (subtypes.includes("GX")) found.add("gx");
  return [...found];
}

function tokensOf(rules: string[] | undefined): string[] {
  const text = (rules ?? []).join(" ").toLowerCase();
  const tokens: string[] = [];
  if (/\bdraws?\b/.test(text)) tokens.push("draw");
  if (/search your deck/.test(text)) tokens.push("search");
  return tokens;
}

function slug(value: string): string {
  return value.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function mode(values: string[]): string | null {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best: string | null = null;
  let bestCount = -1;
  for (const [value, count] of counts) {
    if (count > bestCount || (count === bestCount && best != null && value < best)) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

function modeNumber(values: number[]): number | null {
  if (values.length === 0) return null;
  const asStrings = values.map(String);
  const picked = mode(asStrings);
  return picked == null ? null : Number(picked);
}

function refOf(card: Held, setName: string): CardRef {
  return {
    name: displayName(card.name),
    set: displayName(setName),
    setId: card.setId,
    number: card.number,
    artist: card.artist,
    image: card.image,
  };
}

function latest(cards: Held[], sets: Map<string, RawSet>): Held | null {
  const ranked = cards.filter((card) => card.image);
  ranked.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate) || a.id.localeCompare(b.id));
  return ranked[0] ?? null;
  void sets;
}

function cjk(value: string): boolean {
  return /[\u3040-\u30ff\u3400-\u9fff]/.test(value);
}

/** Official set titles sometimes use an em dash. User-facing copy uses a hyphen. */
function displayName(value: string): string {
  return value.replace(/[—–]/g, "-").replace(/\s+/g, " ").trim();
}

function main(): void {
  const source = argSource();
  const outDir = path.join(process.cwd(), "data", "catalog");
  const setFile = path.join(source, "sets", "en.json");
  const cardDir = path.join(source, "cards", "en");
  if (!fs.existsSync(setFile) || !fs.existsSync(cardDir)) {
    throw new Error(`Catalog source not found at ${source}. Clone PokemonTCG/pokemon-tcg-data and pass --source.`);
  }

  const rawSets = readJson<RawSet[]>(setFile).filter((set) => (set.releaseDate ?? "") <= CUTOFF.replaceAll("-", "/"));
  const setById = new Map(rawSets.map((set) => [set.id, set]));
  const held: Held[] = [];

  for (const file of fs.readdirSync(cardDir).filter((name) => name.endsWith(".json"))) {
    const setId = file.replace(/\.json$/, "");
    const set = setById.get(setId);
    if (!set) continue;
    const cards = readJson<RawCard[]>(path.join(cardDir, file));
    for (const card of cards) {
      const supertype = supertypeOf(card.supertype);
      if (!supertype || !card.name || !card.id || cjk(card.name) || isJunkCardName(card.name)) continue;
      const hp = card.hp && /^\d+$/.test(card.hp) ? Number(card.hp) : null;
      held.push({
        id: card.id,
        name: displayName(card.name),
        supertype,
        subtypes: card.subtypes ?? [],
        hp,
        types: card.types ?? [],
        evolvesFrom: card.evolvesFrom ?? null,
        retreat: card.convertedRetreatCost ?? null,
        setId,
        number: card.number ?? "",
        artist: card.artist?.trim() || null,
        image: card.images?.large ?? card.images?.small ?? null,
        dex: card.nationalPokedexNumbers?.[0] ?? null,
        tokens: supertype === "trainer" ? tokensOf(card.rules) : [],
        releaseDate: set.releaseDate ?? "",
        series: set.series,
      });
    }
  }

  const originalSet = new Set(
    rawSets.filter((set) => ORIGINAL_SERIES.has(set.series) || ORIGINAL_EXTRA.has(set.id)).map((set) => set.id),
  );

  const speciesKey = (name: string) => baseSpeciesKey(name);
  const groups = new Map<string, Held[]>();
  for (const card of held) {
    if (card.supertype !== "pokemon") continue;
    const key = speciesKey(card.name);
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(card);
    groups.set(key, list);
  }

  const stage2From = new Set<string>();
  const stage1Basics = new Map<string, Set<string>>();
  for (const card of held) {
    if (card.supertype !== "pokemon" || !card.evolvesFrom) continue;
    const from = speciesKey(card.evolvesFrom);
    if (!from) continue;
    if (card.subtypes.includes("Stage 2")) stage2From.add(from);
    if (card.subtypes.includes("Stage 1")) {
      const self = speciesKey(card.name);
      const set = stage1Basics.get(self) ?? new Set<string>();
      set.add(from);
      stage1Basics.set(self, set);
    }
  }
  const basicOrigins = new Set<string>();
  for (const stage1 of stage2From) {
    for (const basic of stage1Basics.get(stage1) ?? []) basicOrigins.add(basic);
  }

  const usedSlugs = new Map<string, string>();
  const pokemon: PokemonEntity[] = [];
  for (const [key, cards] of groups) {
    const plain = cards.filter((card) => normalize(card.name) === key);
    const stageSource = plain.length > 0 ? plain : cards;
    const stage = (["stage2", "stage1", "basic", "other"] as const)
      .map((name) => ({ name, count: stageSource.filter((card) => stageOf(card.subtypes) === name).length }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))[0]!;
    const typeSource = stageSource.filter((card) => card.types.length > 0);
    const typePool = (typeSource.length > 0 ? typeSource : cards).flatMap((card) => card.types);
    const primaryType = mode(typePool);
    const dex = modeNumber(cards.map((card) => card.dex).filter((value): value is number => value != null));
    let entitySlug = slug(key);
    if (!entitySlug) continue;
    if (usedSlugs.has(entitySlug) && usedSlugs.get(entitySlug) !== key) {
      entitySlug = `${entitySlug}-${dex ?? cards.length}`;
    }
    usedSlugs.set(entitySlug, key);
    const mechanics = new Set<PokemonEntity["mechanics"][number]>();
    for (const card of cards) for (const mechanic of mechanicsOf(card.subtypes)) mechanics.add(mechanic);
    const series = [...new Set(cards.map((card) => card.series))].sort();
    const display = displayName(mode((plain.length > 0 ? plain : cards).map((card) => card.name)) ?? cards[0]!.name);
    const pick = (pred: (card: Held) => boolean) => {
      const found = latest(cards.filter(pred), setById);
      return found ? refOf(found, setById.get(found.setId)?.name ?? found.setId) : null;
    };
    const reps: PokemonEntity["reps"] = {};
    const plainRef = pick((card) => normalize(card.name) === key);
    const exRef = pick((card) => mechanicsOf(card.subtypes).includes("ex"));
    const vRef = pick((card) => card.subtypes.includes("V"));
    const vmaxRef = pick((card) => card.subtypes.includes("VMAX"));
    const vstarRef = pick((card) => card.subtypes.includes("VSTAR"));
    const gxRef = pick((card) => card.subtypes.includes("GX"));
    if (plainRef) reps.plain = plainRef;
    if (exRef) reps.ex = exRef;
    if (vRef) reps.v = vRef;
    if (vmaxRef) reps.vmax = vmaxRef;
    if (vstarRef) reps.vstar = vstarRef;
    if (gxRef) reps.gx = gxRef;
    const mechanicList = [...mechanics].sort();
    pokemon.push({
      id: `pokemon:${entitySlug}`,
      name: display,
      slug: entitySlug,
      dex,
      primaryType,
      types: [...new Set(cards.flatMap((card) => card.types))].sort(),
      stage: stage.count > 0 ? stage.name : "other",
      maxHp: cards.reduce((max, card) => Math.max(max, card.hp ?? 0), 0),
      maxRetreat: cards.reduce((max, card) => Math.max(max, card.retreat ?? 0), 0),
      printings: cards.length,
      mechanics: mechanicList,
      series,
      originalEra: cards.some((card) => originalSet.has(card.setId)),
      evolvesToStage2: basicOrigins.has(key) && (stage.count > 0 ? stage.name : "other") === "basic",
      kantoV: dex != null && dex < 151 && (mechanics.has("v") || mechanics.has("vmax")),
      rep: plainRef ?? pick(() => true),
      reps,
    });
  }
  pokemon.sort((a, b) => a.id.localeCompare(b.id));

  const sets: SetEntity[] = rawSets.map((set) => {
    const cards = held.filter((card) => card.setId === set.id);
    const preferred = latest(cards.filter((card) => card.supertype === "pokemon"), setById) ?? latest(cards, setById);
    return {
      id: `set:${set.id}`,
      setId: set.id,
      name: displayName(set.name),
      series: set.series,
      releaseDate: (set.releaseDate ?? "").replaceAll("/", "-"),
      year: Number((set.releaseDate ?? "0").slice(0, 4)),
      ptcgoCode: set.ptcgoCode ?? null,
      total: set.total ?? set.printedTotal ?? cards.length,
      originalEra: originalSet.has(set.id),
      rep: preferred ? refOf(preferred, set.name) : null,
    };
  });
  sets.sort((a, b) => a.id.localeCompare(b.id));

  const trainerGroups = new Map<string, Held[]>();
  for (const card of held) {
    if (card.supertype !== "trainer") continue;
    const key = normalize(card.name);
    if (!key) continue;
    const list = trainerGroups.get(key) ?? [];
    list.push(card);
    trainerGroups.set(key, list);
  }
  const trainers: TrainerEntity[] = [];
  for (const [, cards] of trainerGroups) {
    const name = displayName(mode(cards.map((card) => card.name)) ?? cards[0]!.name);
    const entitySlug = slug(normalize(name));
    if (!entitySlug) continue;
    const repsBySeries: Record<string, CardRef> = {};
    for (const series of new Set(cards.map((card) => card.series))) {
      const found = latest(cards.filter((card) => card.series === series), setById);
      if (found) repsBySeries[series] = refOf(found, setById.get(found.setId)?.name ?? found.setId);
    }
    const any = latest(cards, setById);
    trainers.push({
      id: `trainer:${entitySlug}`,
      name,
      subtypes: [...new Set(cards.flatMap((card) => card.subtypes))].sort(),
      printings: cards.length,
      series: [...new Set(cards.map((card) => card.series))].sort(),
      draws: cards.some((card) => card.tokens.includes("draw")),
      searches: cards.some((card) => card.tokens.includes("search")),
      rep: any ? refOf(any, setById.get(any.setId)?.name ?? any.setId) : null,
      repsBySeries,
    });
  }
  trainers.sort((a, b) => a.id.localeCompare(b.id));

  const artistGroups = new Map<string, Held[]>();
  for (const card of held) {
    if (!card.artist) continue;
    const list = artistGroups.get(card.artist) ?? [];
    list.push(card);
    artistGroups.set(card.artist, list);
  }
  const artists: ArtistEntity[] = [];
  for (const [rawName, cards] of artistGroups) {
    const name = displayName(rawName);
    if (!name || name === "-") continue;
    const entitySlug = slug(normalize(name));
    if (!entitySlug) continue;
    const repsBySet: Record<string, CardRef> = {};
    for (const setId of new Set(cards.map((card) => card.setId))) {
      const found = latest(cards.filter((card) => card.setId === setId), setById);
      if (found) repsBySet[setId] = refOf(found, setById.get(setId)?.name ?? setId);
    }
    const any = latest(cards, setById);
    artists.push({
      id: `artist:${entitySlug}`,
      name,
      cards: cards.length,
      series: [...new Set(cards.map((card) => card.series))].sort(),
      setIds: [...new Set(cards.map((card) => card.setId))].sort(),
      originalEra: cards.some((card) => originalSet.has(card.setId)),
      rep: any ? refOf(any, setById.get(any.setId)?.name ?? any.setId) : null,
      repsBySet,
    });
  }
  artists.sort((a, b) => a.id.localeCompare(b.id));

  const nameGroups = new Map<string, Held[]>();
  for (const card of held) {
    if (card.supertype !== "pokemon") continue;
    if (mechanicsOf(card.subtypes).length === 0) continue;
    const key = normalize(card.name);
    const list = nameGroups.get(key) ?? [];
    list.push(card);
    nameGroups.set(key, list);
  }
  const cardNames: CardNameEntity[] = [];
  const usedCardSlugs = new Set<string>();
  for (const [, cards] of nameGroups) {
    const name = displayName(mode(cards.map((card) => card.name)) ?? cards[0]!.name);
    let entitySlug = slug(normalize(name));
    if (!entitySlug) continue;
    if (usedCardSlugs.has(entitySlug)) entitySlug = `${entitySlug}-${cards[0]!.setId}`;
    usedCardSlugs.add(entitySlug);
    const mechanics = new Set<CardNameEntity["mechanics"][number]>();
    for (const card of cards) for (const mechanic of mechanicsOf(card.subtypes)) mechanics.add(mechanic);
    const repsBySeries: Record<string, CardRef> = {};
    for (const series of new Set(cards.map((card) => card.series))) {
      const found = latest(cards.filter((card) => card.series === series), setById);
      if (found) repsBySeries[series] = refOf(found, setById.get(found.setId)?.name ?? found.setId);
    }
    const any = latest(cards, setById);
    const species = speciesKey(name);
    cardNames.push({
      id: `card:${entitySlug}`,
      name,
      printings: cards.length,
      series: [...new Set(cards.map((card) => card.series))].sort(),
      types: [...new Set(cards.flatMap((card) => card.types))].sort(),
      mechanics: [...mechanics].sort(),
      iconic: ICONS.has(slug(species)),
      rep: any ? refOf(any, setById.get(any.setId)?.name ?? any.setId) : null,
      repsBySeries,
    });
  }
  cardNames.sort((a, b) => a.id.localeCompare(b.id));

  const compact: CompactCard[] = held.map((card) => ({
    id: card.id,
    name: card.name,
    supertype: card.supertype,
    subtypes: card.subtypes,
    hp: card.hp,
    types: card.types,
    evolvesFrom: card.evolvesFrom,
    retreat: card.retreat,
    setId: card.setId,
    number: card.number,
    artist: card.artist,
    image: card.image,
    dex: card.dex,
    tokens: card.tokens,
  }));

  const overrideFile = path.join(outDir, "alias-overrides.json");
  const overrideDoc = fs.existsSync(overrideFile)
    ? readJson<{ overrides: { kind: string; name: string; aliases: string[] }[] }>(overrideFile)
    : { overrides: [] };
  const byEntity: Record<string, string[]> = {};
  const pools: { kind: string; id: string; name: string; extra: string[] }[] = [
    ...pokemon.map((row) => {
      const stripped = row.slug.replace(/-/g, " ");
      const extra = normalize(row.name) === stripped ? [] : [stripped];
      return { kind: "pokemon", id: row.id, name: row.name, extra };
    }),
    ...sets.map((row) => ({
      kind: "set",
      id: row.id,
      name: row.name,
      extra: row.ptcgoCode ? [row.ptcgoCode.toLowerCase()] : [],
    })),
    ...trainers.map((row) => ({ kind: "trainer", id: row.id, name: row.name, extra: [] as string[] })),
    ...artists.map((row) => ({ kind: "artist", id: row.id, name: row.name, extra: [] as string[] })),
    ...cardNames.map((row) => ({ kind: "card", id: row.id, name: row.name, extra: [] as string[] })),
  ];
  const codeOwner = new Map<string, string>();
  for (const row of sets) {
    if (!row.ptcgoCode) continue;
    const code = row.ptcgoCode.toLowerCase();
    const prev = codeOwner.get(code);
    if (prev && prev !== row.id) codeOwner.set(code, "*");
    else codeOwner.set(code, row.id);
  }
  for (const row of pools) {
    const aliases = new Set<string>();
    for (const extra of row.extra) {
      if (row.kind === "set" && codeOwner.get(extra) !== row.id) continue;
      aliases.add(extra);
    }
    for (const override of overrideDoc.overrides) {
      if (override.kind === row.kind && normalize(override.name) === normalize(row.name)) {
        for (const alias of override.aliases) aliases.add(normalize(alias));
      }
    }
    aliases.delete(normalize(row.name));
    if (aliases.size > 0) byEntity[row.id] = [...aliases].sort();
  }

  const meta = {
    snapshotVersion: 1,
    source: SOURCE_URL,
    sourceCommit: commitOf(source),
    fetchedAt: CUTOFF,
    cutoffDate: CUTOFF,
    cardCount: compact.length,
    setCount: sets.length,
    pokemonCount: pokemon.length,
    trainerCount: trainers.length,
    artistCount: artists.length,
    cardNameCount: cardNames.length,
  };

  writeJson(path.join(outDir, "meta.json"), meta);
  writeJson(path.join(outDir, "cards.json"), compact);
  writeJson(path.join(outDir, "pokemon.json"), pokemon);
  writeJson(path.join(outDir, "sets.json"), sets);
  writeJson(path.join(outDir, "trainers.json"), trainers);
  writeJson(path.join(outDir, "artists.json"), artists);
  writeJson(path.join(outDir, "card-names.json"), cardNames);
  writeJson(path.join(outDir, "aliases.json"), { overrides: overrideDoc.overrides, byEntity });
  fs.writeFileSync(path.join(outDir, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);

  console.log(
    `snapshot ${meta.sourceCommit.slice(0, 8)} cards=${meta.cardCount} sets=${meta.setCount} pokemon=${meta.pokemonCount} trainers=${meta.trainerCount} artists=${meta.artistCount} cardNames=${meta.cardNameCount}`,
  );
}

main();
