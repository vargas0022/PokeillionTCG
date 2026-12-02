export type CardRef = {
  name: string;
  set: string;
  setId: string;
  number: string;
  artist: string | null;
  image: string | null;
};

export type PokemonEntity = {
  id: string;
  name: string;
  slug: string;
  dex: number | null;
  primaryType: string | null;
  types: string[];
  stage: "basic" | "stage1" | "stage2" | "other";
  maxHp: number;
  maxRetreat: number;
  printings: number;
  mechanics: Array<"ex" | "v" | "vmax" | "vstar" | "gx">;
  series: string[];
  originalEra: boolean;
  evolvesToStage2: boolean;
  kantoV: boolean;
  rep: CardRef | null;
  reps: Partial<Record<"plain" | "ex" | "v" | "vmax" | "vstar" | "gx", CardRef>>;
};

export type SetEntity = {
  id: string;
  setId: string;
  name: string;
  series: string;
  releaseDate: string;
  year: number;
  ptcgoCode: string | null;
  total: number;
  originalEra: boolean;
  rep: CardRef | null;
};

export type TrainerEntity = {
  id: string;
  name: string;
  subtypes: string[];
  printings: number;
  series: string[];
  draws: boolean;
  searches: boolean;
  rep: CardRef | null;
  repsBySeries: Record<string, CardRef>;
};

export type ArtistEntity = {
  id: string;
  name: string;
  cards: number;
  series: string[];
  setIds: string[];
  originalEra: boolean;
  rep: CardRef | null;
  repsBySet: Record<string, CardRef>;
};

export type CardNameEntity = {
  id: string;
  name: string;
  printings: number;
  series: string[];
  types: string[];
  mechanics: Array<"ex" | "v" | "vmax" | "vstar" | "gx">;
  iconic: boolean;
  rep: CardRef | null;
  repsBySeries: Record<string, CardRef>;
};

export type CompactCard = {
  id: string;
  name: string;
  supertype: "pokemon" | "trainer" | "energy";
  subtypes: string[];
  hp: number | null;
  types: string[];
  evolvesFrom: string | null;
  retreat: number | null;
  setId: string;
  number: string;
  artist: string | null;
  image: string | null;
  dex: number | null;
  tokens: string[];
};

export type CatalogMeta = {
  snapshotVersion: number;
  source: string;
  sourceCommit: string;
  fetchedAt: string;
  cutoffDate: string;
  cardCount: number;
  setCount: number;
  pokemonCount: number;
  trainerCount: number;
  artistCount: number;
  cardNameCount: number;
};

export type CatalogSnapshot = {
  meta: CatalogMeta;
  pokemon: PokemonEntity[];
  sets: SetEntity[];
  trainers: TrainerEntity[];
  artists: ArtistEntity[];
  cardNames: CardNameEntity[];
};

export type AliasFile = {
  overrides: { kind: string; name: string; aliases: string[] }[];
  byEntity: Record<string, string[]>;
};
