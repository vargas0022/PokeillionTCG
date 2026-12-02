import { describe, expect, it } from "vitest";
import { mentionsDraw } from "@/engine/card-text";
import { baseSpeciesKey, displaySpeciesName } from "@/engine/species";
import { APP_NAME } from "@/config/app";
import { TIER_POINTS, type Tier } from "@/contract";
import { remainingMs } from "@/engine/clock";
import { dateForDay, dayStamp, nextResetIso } from "@/engine/day";
import { damerauLevenshtein } from "@/engine/distance";
import { promptFingerprint } from "@/engine/fingerprint";
import { gateDay, gatePrompt } from "@/engine/gates";
import { matchAnswer, type AttemptRecord, type NamedEntity } from "@/engine/match";
import { hudLabel, milestoneName } from "@/engine/milestones";
import { normalize, normalizeVariants, stripMechanicSuffix } from "@/engine/normalize";
import { blendWeights, rawPrior, scoreAnswers } from "@/engine/rarity";
import { shareText } from "@/engine/share";
import { splashFor } from "@/engine/splash";
import { badgeState, nextStreak } from "@/engine/streaks";

function entity(id: string, name: string, kind: string, aliases: string[] = []): NamedEntity {
  return { id, name, kind, aliases };
}

const pokemon = [
  entity("pokemon:venusaur", "Venusaur", "pokemon"),
  entity("pokemon:charizard", "Charizard", "pokemon"),
  entity("pokemon:blastoise", "Blastoise", "pokemon"),
  entity("pokemon:slowbro", "Slowbro", "pokemon"),
  entity("pokemon:slowking", "Slowking", "pokemon"),
  entity("pokemon:pikachu", "Pikachu", "pokemon"),
  entity("pokemon:flabebe", "Flabébé", "pokemon"),
  entity("pokemon:nidoran-f", "Nidoran♀", "pokemon", ["nidoran female", "nidoran f"]),
  entity("pokemon:nidoran-m", "Nidoran♂", "pokemon", ["nidoran male", "nidoran m"]),
];

const cards = [
  entity("card:charizard-ex", "Charizard ex", "card"),
  entity("card:charizard-vmax", "Charizard VMAX", "card"),
];

const sets = [
  entity("set:base1", "Base", "set", ["base", "base set", "base set 1", "bs"]),
  entity("set:jungle", "Jungle", "set"),
];

const trainers = [
  entity("trainer:professors-research", "Professor's Research", "trainer", [
    "professor research",
    "professors research",
  ]),
  entity("trainer:bosses-orders", "Boss's Orders", "trainer", ["boss orders", "bosses orders"]),
  entity("trainer:professor-oak", "Professor Oak", "trainer"),
  entity("trainer:professor-elm", "Professor Elm", "trainer"),
];

const artists = [
  entity("artist:mitsuhiro-arita", "Mitsuhiro Arita", "artist", ["arita"]),
  entity("artist:ken-sugimori", "Ken Sugimori", "artist"),
];

const catalog = [...pokemon, ...cards, ...sets, ...trainers, ...artists];

function ask(overrides: Partial<Parameters<typeof matchAnswer>[0]> & Pick<Parameters<typeof matchAnswer>[0], "raw" | "answers">) {
  return matchAnswer({
    kind: "pokemon",
    groupBy: "pokemon",
    catalog,
    attempts: [],
    locked: false,
    remainingMs: 10_000,
    sure: false,
    ...overrides,
  });
}

describe("species and card text", () => {
  it("collapses an XY mega prefix onto the base species", () => {
    expect(baseSpeciesKey("M Charizard-EX")).toBe("charizard");
    expect(baseSpeciesKey("Charizard")).toBe("charizard");
    expect(baseSpeciesKey("Mew")).toBe("mew");
  });

  it("collapses Platinum suffixes and Unown letters without merging real species", () => {
    expect(baseSpeciesKey("Charizard G")).toBe("charizard");
    expect(baseSpeciesKey("Alakazam E4")).toBe("alakazam");
    expect(baseSpeciesKey("Alakazam 4")).toBe("alakazam");
    expect(baseSpeciesKey("Machamp GL")).toBe("machamp");
    expect(baseSpeciesKey("Machamp Gl")).toBe("machamp");
    expect(baseSpeciesKey("Milotic C")).toBe("milotic");
    expect(baseSpeciesKey("Blaziken FB")).toBe("blaziken");
    expect(baseSpeciesKey("Unown Q")).toBe("unown");
    expect(baseSpeciesKey("Unown [A]")).toBe("unown");
    expect(baseSpeciesKey("Unown !")).toBe("unown");
    expect(baseSpeciesKey("Unown")).toBe("unown");
    expect(baseSpeciesKey("Porygon2")).toBe("porygon2");
    expect(baseSpeciesKey("Porygon-Z")).toBe("porygon-z");
  });

  it("keeps official punctuation on the names the player sees", () => {
    expect(displaySpeciesName("mr mime")).toBe("Mr. Mime");
    expect(displaySpeciesName("mr rime")).toBe("Mr. Rime");
    expect(displaySpeciesName("mime jr")).toBe("Mime Jr.");
    expect(displaySpeciesName("farfetchd")).toBe("Farfetch'd");
    expect(displaySpeciesName("sirfetchd")).toBe("Sirfetch'd");
    expect(displaySpeciesName("type null")).toBe("Type: Null");
    expect(displaySpeciesName("flabebe")).toBe("Flabébé");
    expect(displaySpeciesName("kommo-o")).toBe("Kommo-o");
    expect(displaySpeciesName("hakamo-o")).toBe("Hakamo-o");
    expect(displaySpeciesName("jangmo-o")).toBe("Jangmo-o");
    expect(displaySpeciesName("ho-oh")).toBe("Ho-Oh");
    expect(displaySpeciesName("porygon-z")).toBe("Porygon-Z");
    expect(displaySpeciesName("nidoran female")).toBe("Nidoran♀");
    expect(displaySpeciesName("nidoran male")).toBe("Nidoran♂");
  });

  it("detects draw and draws without matching unrelated words", () => {
    expect(mentionsDraw(["Each player draws 4 cards."])).toBe(true);
    expect(mentionsDraw(["Draw 2 cards."])).toBe(true);
    expect(mentionsDraw(["Search your deck for a Pokemon."])).toBe(false);
    expect(mentionsDraw(["Shuffle your hand into your deck."])).toBe(false);
  });
});

describe("normalize", () => {
  it("folds diacritics, case, and whitespace", () => {
    expect(normalize("Pokémon")).toBe("pokemon");
    expect(normalize("  Charizard   EX ")).toBe("charizard ex");
    expect(normalize("Flabébé")).toBe("flabebe");
  });

  it("treats apostrophes as empty and keeps a possessive-stripped variant", () => {
    expect(normalize("Professor's Research")).toBe("professors research");
    expect(normalizeVariants("Professor's Research")).toContain("professor research");
    expect(normalizeVariants("Boss's Orders")).toContain("boss orders");
    expect(normalize("Farfetch'd")).toBe("farfetchd");
  });

  it("drops articles and card filler when the remainder remains", () => {
    expect(normalizeVariants("the Charizard card")).toContain("charizard");
    expect(normalizeVariants("a Pikachu")).toContain("pikachu");
    expect(normalizeVariants("pokemon card Charizard")).toContain("charizard");
  });

  it("maps gender marks and mechanic suffixes", () => {
    expect(normalize("Nidoran♀")).toBe("nidoran female");
    expect(normalize("Nidoran♂")).toBe("nidoran male");
    expect(stripMechanicSuffix(normalize("Charizard ex"))).toBe("charizard");
    expect(stripMechanicSuffix(normalize("Pikachu VMAX"))).toBe("pikachu");
    expect(stripMechanicSuffix(normalize("Charizard δ"))).toBe("charizard");
    expect(normalizeVariants("Charizard ex", true)).toContain("charizard");
    expect(normalizeVariants("Charizard ex", false)).not.toContain("charizard");
  });
});

describe("distance", () => {
  it("counts an adjacent transposition as one", () => {
    expect(damerauLevenshtein("ab", "ba")).toBe(1);
    expect(damerauLevenshtein("charizard", "charziard")).toBe(1);
  });
});

describe("matching", () => {
  const grass = [entity("pokemon:venusaur", "Venusaur", "pokemon")];

  it("accepts an exact name and an alias", () => {
    expect(ask({ raw: "Venusaur", answers: grass }).status).toBe("valid");
    const setHit = ask({
      raw: "BS",
      kind: "set",
      groupBy: "set",
      answers: [sets[0]!],
    });
    expect(setHit).toMatchObject({ status: "valid", name: "Base" });
  });

  it("accepts punctuated and plain spellings of the same species", () => {
    const pairs: [string, string, string][] = [
      ["pokemon:mr-mime", "Mr. Mime", "Mr Mime"],
      ["pokemon:farfetchd", "Farfetch'd", "Farfetchd"],
      ["pokemon:type-null", "Type: Null", "Type Null"],
      ["pokemon:flabebe", "Flabébé", "Flabebe"],
      ["pokemon:kommo-o", "Kommo-o", "Kommo o"],
      ["pokemon:nidoran-f", "Nidoran♀", "Nidoran Female"],
      ["pokemon:nidoran-m", "Nidoran♂", "Nidoran Male"],
    ];
    for (const [id, proper, plain] of pairs) {
      const answers = [entity(id, proper, "pokemon")];
      expect(ask({ raw: proper, answers }), proper).toMatchObject({ status: "valid", entityId: id });
      expect(ask({ raw: plain, answers }), plain).toMatchObject({ status: "valid", entityId: id });
    }
  });

  it("matches Pokémon diacritics to the catalog name", () => {
    const hit = ask({
      raw: "Flabebe",
      answers: [entity("pokemon:flabebe", "Flabébé", "pokemon")],
    });
    expect(hit).toMatchObject({ status: "valid", entityId: "pokemon:flabebe" });
  });

  it("suggests one typo and confirms it", () => {
    const typo = ask({ raw: "venasaur", answers: grass });
    expect(typo).toMatchObject({ status: "typo", name: "Venusaur", retry: true });
    const confirmed = ask({ raw: "Venusaur", answers: grass, sure: true });
    expect(confirmed).toMatchObject({ status: "valid", entityId: "pokemon:venusaur" });
  });

  it("confirms a typo that is still invalid for the prompt", () => {
    const typo = ask({ raw: "charzard", answers: grass });
    expect(typo).toMatchObject({ status: "typo", name: "Charizard" });
    const confirmed = ask({ raw: "Charizard", answers: grass, sure: true });
    expect(confirmed.status).toBe("invalid");
  });

  it("returns ambiguous options instead of picking one", () => {
    const both = [pokemon[3]!, pokemon[4]!];
    const hit = ask({ raw: "slow", answers: both });
    expect(hit.status === "ambiguous" || hit.status === "unknown").toBe(true);
    const professors = ask({
      raw: "professor",
      kind: "trainer",
      groupBy: "trainer",
      answers: [trainers[2]!, trainers[3]!],
    });
    expect(professors.status).toBe("ambiguous");
    if (professors.status === "ambiguous") {
      expect(professors.options.map((option) => option.name).sort()).toEqual(["Professor Elm", "Professor Oak"]);
    }
    const nidos = ask({
      raw: "nidoran",
      answers: [pokemon[7]!, pokemon[8]!],
    });
    expect(nidos.status).toBe("ambiguous");
  });

  it("rejects vague, unknown, duplicate, and already-locked submits", () => {
    expect(ask({ raw: "fire", answers: grass }).status).toBe("vague");
    expect(ask({ raw: "pokemon", answers: grass }).status).toBe("vague");
    expect(ask({ raw: "pikachu's evolution", answers: grass }).status).toBe("vague");
    expect(ask({ raw: "zzzznotapokemon", answers: grass }).status).toBe("unknown");
    const attempts: AttemptRecord[] = [{ normalized: "charizard", entityId: "pokemon:charizard", rejected: true }];
    expect(ask({ raw: "Charizard", answers: grass, attempts }).status).toBe("duplicate");
    expect(ask({ raw: "Venusaur", answers: grass, locked: true }).status).toBe("already");
  });

  it("does not typo-suggest strings of length 4 or less", () => {
    const hit = ask({
      raw: "abrx",
      answers: [entity("pokemon:abra", "Abra", "pokemon")],
      catalog: [entity("pokemon:abra", "Abra", "pokemon")],
    });
    expect(hit.status).toBe("unknown");
  });

  it("allows a first-letter miss only on a long name at distance 1", () => {
    const allowed = ask({ raw: "xharizard", answers: [entity("pokemon:charizard", "Charizard", "pokemon")] });
    expect(allowed).toMatchObject({ status: "typo", name: "Charizard" });
    const blocked = ask({ raw: "xikachu", answers: [entity("pokemon:pikachu", "Pikachu", "pokemon")] });
    expect(blocked.status).not.toBe("typo");
  });

  it("groups Charizard ex with Charizard only for species prompts", () => {
    const species = ask({ raw: "Charizard ex", answers: [entity("pokemon:charizard", "Charizard", "pokemon")] });
    expect(species).toMatchObject({ status: "valid", entityId: "pokemon:charizard" });
    const printing = ask({
      raw: "Charizard",
      kind: "card",
      groupBy: "card-name",
      answers: [cards[0]!],
    });
    expect(printing.status).toBe("invalid");
    const exactCard = ask({
      raw: "Charizard ex",
      kind: "card",
      groupBy: "card-name",
      answers: [cards[0]!],
    });
    expect(exactCard).toMatchObject({ status: "valid", entityId: "card:charizard-ex" });
    const otherPrinting = ask({
      raw: "Charizard VMAX",
      kind: "card",
      groupBy: "card-name",
      answers: [cards[0]!],
    });
    expect(otherPrinting.status).toBe("invalid");
  });

  it("matches trainer punctuation aliases", () => {
    const hit = ask({
      raw: "Professor Research",
      kind: "trainer",
      groupBy: "trainer",
      answers: [trainers[0]!],
    });
    expect(hit).toMatchObject({ status: "valid", name: "Professor's Research" });
  });

  it("returns invalid instead of choices when several catalog rows share a name", () => {
    const hit = ask({
      raw: "Arceus",
      answers: [entity("pokemon:pikachu", "Pikachu", "pokemon")],
      catalog: [
        entity("pokemon:arceus", "Arceus", "pokemon", ["arceus"]),
        entity("pokemon:arceus-v", "Arceus V", "pokemon", ["arceus"]),
        entity("pokemon:arceus-vstar", "Arceus VSTAR", "pokemon", ["arceus"]),
      ],
    });
    expect(hit.status).toBe("invalid");
    if (hit.status === "invalid") expect(hit.entityId).toBeTruthy();
  });

  it("tracks a repeated string and a repeated entity as separate duplicate checks", () => {
    const grass = [entity("pokemon:venusaur", "Venusaur", "pokemon"), entity("pokemon:charizard", "Charizard", "pokemon")];
    const byString = ask({
      raw: "Charizard",
      answers: grass,
      attempts: [{ normalized: "charizard", entityId: null, rejected: true }],
    });
    expect(byString.status).toBe("duplicate");
    const byEntity = ask({
      raw: "Charizard",
      answers: grass,
      attempts: [{ normalized: "charzard", entityId: "pokemon:charizard", rejected: true }],
    });
    expect(byEntity.status).toBe("duplicate");
  });

  it("suggests a unique artist token without treating it as an alias", () => {
    const artist = entity("artist:mitsuhiro-arita", "Mitsuhiro Arita", "artist");
    const hit = ask({
      raw: "arita",
      kind: "artist",
      groupBy: "artist",
      answers: [artist],
      catalog: [artist, artists[1]!],
    });
    expect(hit).toMatchObject({ status: "typo", name: "Mitsuhiro Arita" });
  });

  it("times out from the server clock even when the text is valid", () => {
    const hit = ask({ raw: "Venusaur", answers: grass, remainingMs: 0 });
    expect(hit).toEqual({ status: "timeout", retry: false });
  });
});

describe("clock and day", () => {
  it("computes remaining time from startedAt", () => {
    expect(remainingMs(1_000, 1_000)).toBe(20_000);
    expect(remainingMs(1_000, 21_000)).toBe(0);
    expect(remainingMs(1_000, 20_999)).toBe(1);
    expect(remainingMs(1_000, 50_000)).toBe(0);
  });

  it("numbers UTC days from the launch date and names the next reset", () => {
    const launch = "2026-12-02";
    expect(dayStamp(Date.parse("2026-12-02T23:59:59.000Z"), launch)).toEqual({ day: 1, date: "2026-12-02" });
    expect(dayStamp(Date.parse("2026-12-03T00:00:00.000Z"), launch)).toEqual({ day: 2, date: "2026-12-03" });
    expect(dayStamp(Date.parse("2026-12-01T12:00:00.000Z"), launch)).toBeNull();
    expect(dateForDay(12, launch)).toBe("2026-12-13");
    expect(nextResetIso(Date.parse("2026-12-02T15:00:00.000Z"))).toBe("2026-12-03T00:00:00.000Z");
  });
});

describe("rarity", () => {
  it("gives the unique rarest answer 30 and nothing on a tie", () => {
    const unique = scoreAnswers([
      { id: "a", weight: 70 },
      { id: "b", weight: 20 },
      { id: "c", weight: 8 },
      { id: "d", weight: 1.5 },
      { id: "e", weight: 0.5 },
    ]);
    const pull = unique.find((row) => row.pull);
    expect(pull).toMatchObject({ id: "e", points: 30, tier: "pull" });
    expect(unique.filter((row) => row.points === 30)).toHaveLength(1);

    const tied = scoreAnswers([
      { id: "a", weight: 50 },
      { id: "b", weight: 30 },
      { id: "c", weight: 10 },
      { id: "d", weight: 1 },
      { id: "e", weight: 1 },
    ]);
    expect(tied.some((row) => row.points === 30 || row.pull)).toBe(false);
  });

  it("does not award 30 when the unique rarest answer is uncommon", () => {
    const scored = scoreAnswers([
      { id: "popular", weight: 70 },
      { id: "middle", weight: 20 },
      { id: "tail", weight: 10 },
    ]);
    const tail = scored.find((row) => row.id === "tail");
    expect(tail?.tier).toBe("uncommon");
    expect(tail?.pull).toBe(false);
    expect(tail?.points).toBeLessThan(30);
    expect(scored.some((row) => row.points === 30)).toBe(false);
  });

  it("does not award 30 when the rarest answer is still common", () => {
    const scored = scoreAnswers([
      { id: "popular", weight: 80 },
      { id: "also", weight: 20 },
    ]);
    expect(scored.every((row) => row.tier === "common")).toBe(true);
    expect(scored.some((row) => row.pull)).toBe(false);
  });

  it("never scores a valid answer at 1 to 4", () => {
    const scored = scoreAnswers([
      { id: "a", weight: 1 },
      { id: "b", weight: 2 },
      { id: "c", weight: 3 },
      { id: "d", weight: 5 },
      { id: "e", weight: 8 },
      { id: "f", weight: 13 },
      { id: "g", weight: 21 },
      { id: "h", weight: 40 },
      { id: "i", weight: 80 },
    ]);
    for (const row of scored) {
      expect(row.points === 30 || (row.points >= 5 && row.points <= 25)).toBe(true);
      const band = TIER_POINTS[row.tier];
      expect(row.points).toBeGreaterThanOrEqual(band.min);
      expect(row.points).toBeLessThanOrEqual(band.max);
    }
  });

  it("uses fixed share cutoffs and rank inside the band", () => {
    const scored = scoreAnswers([
      { id: "top", weight: 50 },
      { id: "low", weight: 50 },
    ]);
    expect(scored.find((row) => row.id === "low")?.share).toBeCloseTo(0.5);
    expect(scored.every((row) => row.tier === "common")).toBe(true);
  });

  it("scales cold-start priors to 100 pseudo-counts before picks", () => {
    const raw = [3, 1];
    const cold = blendWeights(raw, [0, 0]);
    expect(cold[0]! + cold[1]!).toBeCloseTo(100);
    const blended = blendWeights(raw, [0, 10]);
    expect(blended[1]! - cold[1]!).toBeCloseTo(10);
    expect(rawPrior({ kind: "pokemon", slug: "pikachu", dex: 25, printings: 80, series: ["Scarlet & Violet"] })).toBeGreaterThan(
      rawPrior({ kind: "pokemon", slug: "oddish", dex: 43, printings: 4, series: ["Base"] }),
    );
  });
});

describe("milestones, streaks, share", () => {
  it("names binder milestones and the HUD", () => {
    expect(milestoneName(0)).toBe("Sealed Pack");
    expect(milestoneName(87)).toBe("ex Gallery");
    expect(hudLabel(87)).toBe("Cards 87 / 128 · ex Gallery");
    expect(milestoneName(94)).toBe("Illustration Rare Page");
    expect(hudLabel(94)).toBe("Cards 94 / 128 · Illustration Rare Page");
    expect(milestoneName(128)).toBe("Master Set");
    expect(hudLabel(128)).toBe("Cards 128 / 128 · Master Set");
    expect(hudLabel(141)).toBe("Cards 141 · Trophy Binder");
    expect(milestoneName(200)).toBe("Hall of Fame");
  });

  it("advances a streak once per finished day and keeps badges", () => {
    const first = nextStreak({ streak: 0, bestStreak: 0, lastFinishedDay: null }, 3);
    expect(first).toMatchObject({ streak: 1, bestStreak: 1, changed: true });
    const next = nextStreak({ streak: 1, bestStreak: 1, lastFinishedDay: 3 }, 4);
    expect(next.streak).toBe(2);
    const replay = nextStreak({ streak: 2, bestStreak: 2, lastFinishedDay: 4 }, 4);
    expect(replay).toMatchObject({ streak: 2, changed: false });
    const broken = nextStreak({ streak: 5, bestStreak: 9, lastFinishedDay: 4 }, 8);
    expect(broken).toMatchObject({ streak: 1, bestStreak: 9 });
    const badges = badgeState(7);
    expect(badges.worn).toBe("ultra-ball");
    expect(badges.earned).toEqual(["poke-ball", "great-ball", "ultra-ball"]);
    expect(badges.next).toMatchObject({ id: "premier-ball", more: 7 });
  });

  it("builds the share grid from the app name", () => {
    const tiers: Tier[] = ["common", "rr", "ir", "miss", "rare", "sir", "pull"];
    expect(shareText(12, 96, tiers)).toBe(`${APP_NAME} #12  96/128\n⬜🟧🟪⬛🟦✨🌟`);
  });

  it("has a splash line for every tier", () => {
    const tiers: Tier[] = ["miss", "common", "uncommon", "rare", "rr", "ir", "sir", "pull"];
    for (const tier of tiers) expect(splashFor(tier).length).toBeGreaterThan(0);
  });
});

describe("gates and fingerprints", () => {
  it("rejects prompts that are too small, too big, banned, or not English", () => {
    const answers = (count: number) => Array.from({ length: count }, (_, i) => ({ name: `Mon ${i}` }));
    expect(gatePrompt({ text: "Name a Pokémon", noun: "Pokémon", answers: answers(7) }).join(" ")).toMatch(/cardinality/);
    expect(gatePrompt({ text: "Name a Pokémon", noun: "Pokémon", answers: answers(401) }).join(" ")).toMatch(/cardinality/);
    expect(gatePrompt({ text: "Name a Pokémon", noun: "Pokémon", answers: answers(8) })).toEqual([]);
    expect(gatePrompt({ text: "Name a fire card", noun: "fire card", answers: answers(8) })).toContain("banned phrasing");
    expect(
      gatePrompt({ text: "Name a Pokémon", noun: "Pokémon", answers: [{ name: "ピカチュウ" }, ...answers(8)] }).join(" "),
    ).toMatch(/non-english/);
  });

  it("requires four kinds across the seven prompts", () => {
    expect(gateDay([{ kind: "set" }, { kind: "set" }, { kind: "set" }, { kind: "set" }, { kind: "set" }, { kind: "set" }, { kind: "set" }])).not.toEqual([]);
    expect(
      gateDay([
        { kind: "pokemon" },
        { kind: "set" },
        { kind: "artist" },
        { kind: "trainer" },
        { kind: "pokemon" },
        { kind: "set" },
        { kind: "card" },
      ]),
    ).toEqual([]);
  });

  it("hashes template params in a stable order", () => {
    expect(promptFingerprint("t", { b: 2, a: "x" })).toBe(promptFingerprint("t", { a: "x", b: 2 }));
    expect(promptFingerprint("t", { a: "x" })).not.toBe(promptFingerprint("t", { a: "y" }));
  });
});
