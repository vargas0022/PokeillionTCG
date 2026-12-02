import type { CatalogSnapshot, PokemonEntity } from "@/engine/catalog";
import type { CardRef } from "@/engine/catalog";
import { gatePrompt } from "@/engine/gates";
import type { PriorInput } from "@/engine/rarity";
import type { GroupBy, PromptKind } from "@/contract";

export type EraTag = "classic" | "modern" | "open";
export type Ease = "easy" | "normal";

export type DraftAnswer = {
  entityId: string;
  displayName: string;
  prior: PriorInput;
  card: CardRef | null;
};

export type TemplateDef = {
  id: string;
  kind: PromptKind;
  noun: string;
  groupBy: GroupBy;
  text: string;
  params: Record<string, string | number>;
  era: EraTag;
  ease: Ease;
  /** A prompt a casual trainer may blank on. At most one hard prompt per day. */
  hard?: boolean;
  build: (catalog: CatalogSnapshot) => DraftAnswer[];
};

const TYPES = [
  "Grass",
  "Fire",
  "Water",
  "Lightning",
  "Psychic",
  "Fighting",
  "Darkness",
  "Metal",
  "Colorless",
  "Dragon",
  "Fairy",
] as const;

const EASY_TYPES = new Set(["Grass", "Fire", "Water"]);

function unique(drafts: DraftAnswer[]): DraftAnswer[] {
  const seen = new Set<string>();
  const out: DraftAnswer[] = [];
  for (const draft of drafts) {
    if (seen.has(draft.entityId) || !draft.displayName) continue;
    seen.add(draft.entityId);
    out.push(draft);
  }
  return out;
}

function pokemonDraft(pokemon: PokemonEntity, card: CardRef | null): DraftAnswer {
  return {
    entityId: pokemon.id,
    displayName: pokemon.name,
    prior: {
      kind: "pokemon",
      slug: pokemon.slug,
      dex: pokemon.dex,
      printings: pokemon.printings,
      series: pokemon.series,
    },
    card: card ?? pokemon.rep,
  };
}

function add(templates: TemplateDef[], template: TemplateDef): void {
  templates.push(template);
}

export const TEMPLATES: TemplateDef[] = buildTemplates();

function buildTemplates(): TemplateDef[] {
  const templates: TemplateDef[] = [];

  for (const type of TYPES) {
    for (const stage of [
      { id: "basic", label: "Basic", value: "basic" as const },
      { id: "stage1", label: "Stage 1", value: "stage1" as const },
      { id: "stage2", label: "Stage 2", value: "stage2" as const },
    ]) {
      add(templates, {
        id: `pokemon-${type.toLowerCase()}-${stage.id}`,
        kind: "pokemon",
        noun: "Pokémon",
        groupBy: "pokemon",
        text: `Name a ${type}-type ${stage.label} Pokémon`,
        params: { type, stage: stage.id },
        era: "open",
        ease: EASY_TYPES.has(type) && stage.id === "stage2" ? "easy" : "normal",
        build: (catalog) =>
          unique(
            catalog.pokemon
              .filter((pokemon) => pokemon.primaryType === type && pokemon.stage === stage.value)
              .map((pokemon) => pokemonDraft(pokemon, pokemon.reps.plain ?? pokemon.rep)),
          ),
      });
    }

    add(templates, {
      id: `pokemon-${type.toLowerCase()}-ex`,
      kind: "pokemon",
      noun: "Pokémon",
      groupBy: "pokemon",
      text: `Name a ${type}-type Pokémon that has an ex card`,
      params: { type, mechanic: "ex" },
      era: "modern",
      ease: EASY_TYPES.has(type) ? "easy" : "normal",
      build: (catalog) =>
        unique(
          catalog.pokemon
            .filter((pokemon) => pokemon.primaryType === type && pokemon.mechanics.includes("ex"))
            .map((pokemon) => pokemonDraft(pokemon, pokemon.reps.ex ?? pokemon.rep)),
        ),
    });

    add(templates, {
      id: `pokemon-${type.toLowerCase()}-retreat3`,
      kind: "pokemon",
      noun: "Pokémon",
      groupBy: "pokemon",
      text: `Name a ${type}-type Pokémon with retreat cost 3 or more`,
      params: { type, retreat: 3 },
      era: "open",
      ease: "normal",
      build: (catalog) =>
        unique(
          catalog.pokemon
            .filter((pokemon) => pokemon.primaryType === type && pokemon.maxRetreat >= 3)
            .map((pokemon) => pokemonDraft(pokemon, pokemon.rep)),
        ),
    });

    add(templates, {
      id: `pokemon-${type.toLowerCase()}-original`,
      kind: "pokemon",
      noun: "Pokémon",
      groupBy: "pokemon",
      text: `Name a ${type}-type Pokémon from the original Wizards era`,
      params: { type, era: "wizards" },
      era: "classic",
      ease: EASY_TYPES.has(type) || type === "Colorless" ? "easy" : "normal",
      build: (catalog) =>
        unique(
          catalog.pokemon
            .filter((pokemon) => pokemon.primaryType === type && pokemon.originalEra)
            .map((pokemon) => pokemonDraft(pokemon, pokemon.reps.plain ?? pokemon.rep)),
        ),
    });
  }

  add(templates, {
    id: "pokemon-vmax",
    kind: "pokemon",
    noun: "Pokémon",
    groupBy: "pokemon",
    text: "Name a Pokémon that has a VMAX card",
    params: { mechanic: "vmax" },
    era: "modern",
    ease: "easy",
    build: (catalog) =>
      unique(
        catalog.pokemon
          .filter((pokemon) => pokemon.mechanics.includes("vmax"))
          .map((pokemon) => pokemonDraft(pokemon, pokemon.reps.vmax ?? pokemon.rep)),
      ),
  });

  add(templates, {
    id: "pokemon-vstar",
    kind: "pokemon",
    noun: "Pokémon",
    groupBy: "pokemon",
    text: "Name a Pokémon that has a VSTAR card",
    params: { mechanic: "vstar" },
    era: "modern",
    ease: "normal",
    build: (catalog) =>
      unique(
        catalog.pokemon
          .filter((pokemon) => pokemon.mechanics.includes("vstar"))
          .map((pokemon) => pokemonDraft(pokemon, pokemon.reps.vstar ?? pokemon.rep)),
      ),
  });

  for (const hp of [250, 280, 300, 320]) {
    add(templates, {
      id: `pokemon-hp-${hp}`,
      kind: "pokemon",
      noun: "Pokémon",
      groupBy: "pokemon",
      text: `Name a Pokémon with ${hp} or more HP on a card`,
      params: { hp },
      era: hp >= 300 ? "modern" : "open",
      ease: hp <= 280 ? "easy" : "normal",
      build: (catalog) =>
        unique(
          catalog.pokemon
            .filter((pokemon) => pokemon.maxHp >= hp)
            .map((pokemon) => pokemonDraft(pokemon, pokemon.rep)),
        ),
    });
  }

  add(templates, {
    id: "pokemon-basic-to-stage2",
    kind: "pokemon",
    noun: "Pokémon",
    groupBy: "pokemon",
    text: "Name a Basic Pokémon that evolves into a Stage 2",
    params: { line: "basic-stage2" },
    era: "open",
    ease: "easy",
    build: (catalog) =>
      unique(
        catalog.pokemon
          .filter((pokemon) => pokemon.evolvesToStage2)
          .map((pokemon) => pokemonDraft(pokemon, pokemon.reps.plain ?? pokemon.rep)),
      ),
  });

  add(templates, {
    id: "pokemon-kanto-v",
    kind: "pokemon",
    noun: "Pokémon",
    groupBy: "pokemon",
    text: "Name a Pokémon with a National Dex number under 151 that has a V or VMAX card",
    params: { dex: 151, mechanic: "v" },
    era: "modern",
    ease: "easy",
    build: (catalog) =>
      unique(
        catalog.pokemon
          .filter((pokemon) => pokemon.kantoV)
          .map((pokemon) => pokemonDraft(pokemon, pokemon.reps.vmax ?? pokemon.reps.v ?? pokemon.rep)),
      ),
  });

  const seriesTemplates: { id: string; series: string; text: string; era: EraTag; ease: Ease }[] = [
    { id: "set-sv", series: "Scarlet & Violet", text: "Name a Scarlet & Violet era set", era: "modern", ease: "easy" },
    { id: "set-swsh", series: "Sword & Shield", text: "Name a Sword & Shield era set", era: "modern", ease: "easy" },
    { id: "set-sm", series: "Sun & Moon", text: "Name a Sun & Moon era set", era: "open", ease: "normal" },
    { id: "set-xy", series: "XY", text: "Name an XY era set", era: "open", ease: "normal" },
    { id: "set-bw", series: "Black & White", text: "Name a Black & White era set", era: "open", ease: "normal" },
    { id: "set-mega", series: "Mega Evolution", text: "Name a Mega Evolution era set", era: "modern", ease: "easy" },
  ];
  for (const series of seriesTemplates) {
    add(templates, {
      id: series.id,
      kind: "set",
      noun: "set",
      groupBy: "set",
      text: series.text,
      params: { series: series.series },
      era: series.era,
      ease: series.ease,
      build: (catalog) =>
        unique(
          catalog.sets
            .filter((set) => set.series === series.series)
            .map((set) => ({
              entityId: set.id,
              displayName: set.name,
              prior: { kind: "set", name: set.name, total: set.total, series: set.series },
              card: set.rep,
            })),
        ),
    });
  }

  for (const year of [2019, 2021, 2022, 2023]) {
    add(templates, {
      id: `set-year-${year}`,
      kind: "set",
      noun: "set",
      groupBy: "set",
      text: `Name a set released in ${year}`,
      params: { year },
      era: year >= 2021 ? "modern" : "open",
      ease: "normal",
      build: (catalog) =>
        unique(
          catalog.sets
            .filter((set) => set.year === year)
            .map((set) => ({
              entityId: set.id,
              displayName: set.name,
              prior: { kind: "set", name: set.name, total: set.total, series: set.series },
              card: set.rep,
            })),
        ),
    });
  }

  add(templates, {
    id: "set-wizards",
    kind: "set",
    noun: "set",
    groupBy: "set",
    text: "Name a set from the original Wizards era",
    params: { era: "wizards" },
    era: "classic",
    ease: "easy",
    build: (catalog) =>
      unique(
        catalog.sets
          .filter((set) => set.originalEra)
          .map((set) => ({
            entityId: set.id,
            displayName: set.name,
            prior: { kind: "set", name: set.name, total: set.total, series: set.series },
            card: set.rep,
          })),
      ),
  });

  for (const min of [30, 50, 80]) {
    add(templates, {
      id: `artist-min-${min}`,
      kind: "artist",
      noun: "artist",
      groupBy: "artist",
      text: `Name an artist who illustrated at least ${min} cards`,
      params: { min },
      era: "open",
      ease: min === 50 ? "easy" : "normal",
      build: (catalog) =>
        unique(
          catalog.artists
            .filter((artist) => artist.cards >= min)
            .map((artist) => ({
              entityId: artist.id,
              displayName: artist.name,
              prior: { kind: "artist", cards: artist.cards, series: artist.series },
              card: artist.rep,
            })),
        ),
    });
  }

  add(templates, {
    id: "artist-wizards",
    kind: "artist",
    noun: "artist",
    groupBy: "artist",
    text: "Name an artist who illustrated a card in the original Wizards era",
    params: { era: "wizards" },
    era: "classic",
    ease: "normal",
    build: (catalog) =>
      unique(
        catalog.artists
          .filter((artist) => artist.originalEra)
          .map((artist) => ({
            entityId: artist.id,
            displayName: artist.name,
            prior: { kind: "artist", cards: artist.cards, series: artist.series },
            card: artist.rep,
          })),
      ),
  });

  const artistSets = [
    { setId: "swsh7", name: "Evolving Skies" },
    { setId: "swsh12pt5", name: "Crown Zenith" },
    { setId: "sv3pt5", name: "151" },
    { setId: "swsh9", name: "Brilliant Stars" },
    { setId: "sv4pt5", name: "Paldean Fates" },
    { setId: "sv1", name: "Scarlet & Violet" },
    { setId: "sv8", name: "Surging Sparks" },
    { setId: "sv8pt5", name: "Prismatic Evolutions" },
  ];
  for (const set of artistSets) {
    add(templates, {
      id: `artist-set-${set.setId}`,
      kind: "artist",
      noun: "artist",
      groupBy: "artist",
      text: `Name an artist who illustrated a card from ${set.name}`,
      params: { setId: set.setId },
      era: "modern",
      ease: "normal",
      hard: true,
      build: (catalog) =>
        unique(
          catalog.artists
            .filter((artist) => artist.setIds.includes(set.setId))
            .map((artist) => ({
              entityId: artist.id,
              displayName: artist.name,
              prior: { kind: "artist", cards: artist.cards, series: artist.series },
              card: artist.repsBySet[set.setId] ?? artist.rep,
            })),
        ),
    });
  }

  add(templates, {
    id: "trainer-draw",
    kind: "trainer",
    noun: "Supporter",
    groupBy: "trainer",
    text: "Name a Supporter that draws cards",
    params: { effect: "draw" },
    era: "open",
    ease: "easy",
    build: (catalog) =>
      unique(
        catalog.trainers
          .filter((trainer) => trainer.draws && trainer.subtypes.includes("Supporter"))
          .map((trainer) => ({
            entityId: trainer.id,
            displayName: trainer.name,
            prior: { kind: "trainer", name: trainer.name, printings: trainer.printings, series: trainer.series },
            card: trainer.rep,
          })),
      ),
  });

  add(templates, {
    id: "trainer-stadium",
    kind: "trainer",
    noun: "Stadium",
    groupBy: "trainer",
    text: "Name a Stadium card",
    params: { subtype: "Stadium" },
    era: "open",
    ease: "easy",
    build: (catalog) =>
      unique(
        catalog.trainers
          .filter((trainer) => trainer.subtypes.includes("Stadium"))
          .map((trainer) => ({
            entityId: trainer.id,
            displayName: trainer.name,
            prior: { kind: "trainer", name: trainer.name, printings: trainer.printings, series: trainer.series },
            card: trainer.rep,
          })),
      ),
  });

  add(templates, {
    id: "trainer-search-item",
    kind: "trainer",
    noun: "Item",
    groupBy: "trainer",
    text: "Name an Item that searches your deck",
    params: { effect: "search" },
    era: "open",
    ease: "easy",
    build: (catalog) =>
      unique(
        catalog.trainers
          .filter((trainer) => trainer.searches && trainer.subtypes.includes("Item"))
          .map((trainer) => ({
            entityId: trainer.id,
            displayName: trainer.name,
            prior: { kind: "trainer", name: trainer.name, printings: trainer.printings, series: trainer.series },
            card: trainer.rep,
          })),
      ),
  });

  for (const series of [
    { id: "swsh", name: "Sword & Shield", era: "modern" as const, ease: "easy" as const },
    { id: "sv", name: "Scarlet & Violet", era: "modern" as const, ease: "easy" as const },
    { id: "sm", name: "Sun & Moon", era: "open" as const, ease: "normal" as const },
  ]) {
    add(templates, {
      id: `trainer-item-${series.id}`,
      kind: "trainer",
      noun: "Item",
      groupBy: "trainer",
      text: `Name an Item card from ${series.name}`,
      params: { subtype: "Item", series: series.name },
      era: series.era,
      ease: series.ease,
      build: (catalog) =>
        unique(
          catalog.trainers
            .filter((trainer) => trainer.subtypes.includes("Item") && trainer.series.includes(series.name))
            .map((trainer) => ({
              entityId: trainer.id,
              displayName: trainer.name,
              prior: { kind: "trainer", name: trainer.name, printings: trainer.printings, series: trainer.series },
              card: trainer.repsBySeries[series.name] ?? trainer.rep,
            })),
        ),
    });
    add(templates, {
      id: `trainer-supporter-${series.id}`,
      kind: "trainer",
      noun: "Supporter",
      groupBy: "trainer",
      text: `Name a Supporter from ${series.name}`,
      params: { subtype: "Supporter", series: series.name },
      era: series.era,
      ease: "normal",
      build: (catalog) =>
        unique(
          catalog.trainers
            .filter((trainer) => trainer.subtypes.includes("Supporter") && trainer.series.includes(series.name))
            .map((trainer) => ({
              entityId: trainer.id,
              displayName: trainer.name,
              prior: { kind: "trainer", name: trainer.name, printings: trainer.printings, series: trainer.series },
              card: trainer.repsBySeries[series.name] ?? trainer.rep,
            })),
        ),
    });
  }

  add(templates, {
    id: "card-ex-sv",
    kind: "card",
    noun: "Pokémon",
    groupBy: "card-name",
    text: "Name a Pokémon ex card from Scarlet & Violet",
    params: { mechanic: "ex", series: "Scarlet & Violet" },
    era: "modern",
    ease: "easy",
    build: (catalog) =>
      unique(
        catalog.cardNames
          .filter((card) => card.mechanics.includes("ex") && card.series.includes("Scarlet & Violet"))
          .map((card) => ({
            entityId: card.id,
            displayName: card.name,
            prior: {
              kind: "card",
              name: card.name,
              printings: card.printings,
              series: card.series,
              iconic: card.iconic,
            },
            card: card.repsBySeries["Scarlet & Violet"] ?? card.rep,
          })),
      ),
  });

  return templates;
}

export function viableTemplates(catalog: CatalogSnapshot): TemplateDef[] {
  return TEMPLATES.filter((template) => {
    const answers = template.build(catalog);
    return gatePrompt({ text: template.text, noun: template.noun, answers: answers.map((answer) => ({ name: answer.displayName })) }).length === 0;
  });
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    const current = copy[index]!;
    copy[index] = copy[swap]!;
    copy[swap] = current;
  }
  return copy;
}

function pickDay(templates: TemplateDef[], rng: () => number, usage: Map<string, number>, cap: number): TemplateDef[] | null {
  const picked: TemplateDef[] = [];
  const kindCount = new Map<string, number>();
  const ids = new Set<string>();
  let hardCount = 0;
  const canTake = (template: TemplateDef) => {
    if (ids.has(template.id)) return false;
    if ((kindCount.get(template.kind) ?? 0) >= 2) return false;
    if ((usage.get(template.id) ?? 0) >= cap) return false;
    if (template.hard && hardCount >= 1) return false;
    return true;
  };
  const least = (pool: TemplateDef[]) => {
    if (pool.length === 0) return null;
    const min = Math.min(...pool.map((template) => usage.get(template.id) ?? 0));
    const tied = pool.filter((template) => (usage.get(template.id) ?? 0) === min);
    return tied[Math.floor(rng() * tied.length)] ?? null;
  };
  const take = (template: TemplateDef) => {
    picked.push(template);
    ids.add(template.id);
    kindCount.set(template.kind, (kindCount.get(template.kind) ?? 0) + 1);
    if (template.hard) hardCount += 1;
  };
  const classic = least(templates.filter((template) => template.era === "classic" && template.ease === "easy" && canTake(template)))
    ?? least(templates.filter((template) => template.era === "classic" && canTake(template)));
  const modern = least(templates.filter((template) => template.era === "modern" && template.ease === "easy" && canTake(template)))
    ?? least(templates.filter((template) => template.era === "modern" && canTake(template)));
  if (!classic || !modern) return null;
  take(classic);
  take(modern);
  const extraEasy = least(templates.filter((template) => template.ease === "easy" && canTake(template)));
  if (extraEasy) take(extraEasy);
  const rest = shuffle(templates, rng);
  for (const template of rest) {
    if (picked.length >= 7) break;
    if (canTake(template)) take(template);
  }
  if (picked.length < 7) return null;
  if (new Set(picked.map((template) => template.kind)).size < 4) return null;
  if (picked.filter((template) => template.ease === "easy").length < 2) return null;
  if (!picked.some((template) => template.era === "classic") || !picked.some((template) => template.era === "modern")) {
    return null;
  }
  return picked;
}

export function planDays(templates: TemplateDef[], days: number, seed = 20261202): string[][] {
  const plans: string[][] = [];
  const signatures = new Set<string>();
  const usage = new Map<string, number>();
  for (let day = 0; day < days; day += 1) {
    let chosen: TemplateDef[] | null = null;
    for (const cap of [5, 7, 10]) {
      for (let attempt = 0; attempt < 250 && !chosen; attempt += 1) {
        const rng = mulberry32(seed + day * 17_389 + attempt * 997 + cap * 13);
        const candidate = pickDay(templates, rng, usage, cap);
        if (!candidate) continue;
        const signature = candidate
          .map((template) => template.id)
          .sort()
          .join("|");
        if (signatures.has(signature)) continue;
        chosen = candidate;
        signatures.add(signature);
      }
      if (chosen) break;
    }
    if (!chosen) throw new Error(`Could not plan a varied day for slot ${day + 1}`);
    for (const template of chosen) usage.set(template.id, (usage.get(template.id) ?? 0) + 1);
    plans.push(chosen.map((template) => template.id));
  }
  return plans;
}

export function templateById(id: string): TemplateDef | undefined {
  return TEMPLATES.find((template) => template.id === id);
}
