import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TIER_POINTS } from "@/contract";
import { loadSnapshot } from "../../scripts/load-snapshot";
import { gateDay, gatePrompt } from "@/engine/gates";
import { normalize } from "@/engine/normalize";
import { baseSpeciesKey, hasMechanicDisplay } from "@/engine/species";
import type { StoredDay } from "@/engine/materialize";
import { scoreAnswers, histogram, blendWeights, rawPrior } from "@/engine/rarity";
import { viableTemplates } from "@/engine/templates";

describe("prompt bank", () => {
  const catalog = loadSnapshot();
  const viable = viableTemplates(catalog);

  it("keeps at least 10 playable templates with mixed tiers", () => {
    expect(viable.length).toBeGreaterThanOrEqual(10);
    const ids = [
      "pokemon-grass-stage2",
      "pokemon-fire-stage2",
      "pokemon-water-stage2",
      "pokemon-vmax",
      "pokemon-kanto-v",
      "pokemon-hp-300",
      "pokemon-colorless-original",
      "set-sv",
      "set-wizards",
      "artist-min-50",
      "trainer-draw",
      "card-ex-sv",
    ];
    for (const id of ids) {
      const template = viable.find((entry) => entry.id === id);
      expect(template, id).toBeTruthy();
      const drafts = template!.build(catalog);
      const weights = blendWeights(drafts.map((draft) => rawPrior(draft.prior)));
      const scored = scoreAnswers(drafts.map((draft, index) => ({ id: draft.entityId, weight: weights[index] ?? 0 })));
      const used = Object.values(histogram(scored)).filter((count) => count > 0).length;
      expect(used, id).toBeGreaterThan(1);
      const names = drafts.map((draft) => draft.displayName);
      if (id === "pokemon-grass-stage2") expect(names).toContain("Venusaur");
      if (id === "pokemon-fire-stage2") expect(names).toContain("Charizard");
      if (id === "pokemon-water-stage2") expect(names).toContain("Blastoise");
      if (id === "trainer-draw") expect(names).toContain("Professor's Research");
      if (id === "set-wizards") expect(names).toContain("Base");
      if (id === "trainer-draw") {
        expect(names).toContain("Iono");
        expect(names).toContain("N");
        expect(names).toContain("Judge");
      }
    }
  });

  it("drops junk names and keeps one row per species", () => {
    const names = catalog.pokemon.map((pokemon) => pokemon.name);
    expect(names.some((name) => /_{3,}/.test(name))).toBe(false);
    expect(names.some((name) => hasMechanicDisplay(name))).toBe(false);
    const seen = new Set(names.map((name) => baseSpeciesKey(name)));
    expect(seen.size).toBe(names.length);
  });
});

describe("reviewed days", () => {
  const dir = path.join(process.cwd(), "data", "reviewed-days");
  const files = fs
    .readdirSync(dir)
    .filter((file) => /^day-\d+\.json$/.test(file))
    .sort();

  it("ships at least 30 reviewed days that pass the gates and the frozen score table", () => {
    expect(files.length).toBeGreaterThanOrEqual(30);
    for (const file of files) {
      const day = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as StoredDay;
      expect(day.reviewed).toBe(true);
      expect(day.prompts).toHaveLength(7);
      expect(gateDay(day.prompts.map((prompt) => ({ kind: prompt.kind })))).toEqual([]);
      expect(day.prompts.map((prompt) => prompt.idx)).toEqual([0, 1, 2, 3, 4, 5, 6]);
      const kinds = new Set(day.prompts.map((prompt) => prompt.kind));
      expect(kinds.size).toBeGreaterThanOrEqual(4);
      for (const prompt of day.prompts) {
        expect(prompt.time).toBe(20);
        expect(prompt.text).not.toMatch(/[—–]/);
        const normalizedNames = prompt.answers.map((answer) => normalize(answer.displayName));
        expect(new Set(normalizedNames).size).toBe(normalizedNames.length);
        if (prompt.groupBy === "pokemon") {
          const species = prompt.answers.map((answer) => baseSpeciesKey(answer.displayName));
          expect(new Set(species).size).toBe(species.length);
          expect(species.every((key) => key.length > 0)).toBe(true);
        }
        expect(
          gatePrompt({
            text: prompt.text,
            noun: prompt.noun,
            answers: prompt.answers.map((answer) => ({ name: answer.displayName })),
          }),
        ).toEqual([]);
        const scored = scoreAnswers(prompt.answers.map((answer) => ({ id: answer.entityId, weight: answer.weight })));
        const byId = new Map(scored.map((row) => [row.id, row]));
        const pulls = prompt.answers.filter((answer) => answer.pull);
        expect(pulls.length).toBeLessThanOrEqual(1);
        for (const answer of prompt.answers) {
          const row = byId.get(answer.entityId);
          expect(row?.points).toBe(answer.points);
          expect(row?.tier).toBe(answer.tier);
          expect(row?.pull).toBe(answer.pull);
          const band = TIER_POINTS[answer.tier];
          expect(answer.points).toBeGreaterThanOrEqual(band.min);
          expect(answer.points).toBeLessThanOrEqual(band.max);
          expect(answer.points).not.toBeLessThan(5);
        }
        if (file === "day-23.json" && prompt.idx === 0) {
          const unown = prompt.answers.filter((answer) => baseSpeciesKey(answer.displayName) === "unown");
          expect(unown).toHaveLength(1);
        }
        if (pulls.length === 1) {
          const pull = pulls[0]!;
          expect(pull.points).toBe(30);
          const min = Math.min(...prompt.answers.map((answer) => answer.weight));
          const rarest = prompt.answers.filter((answer) => answer.weight === min);
          expect(rarest).toHaveLength(1);
          expect(rarest[0]?.entityId).toBe(pull.entityId);
        }
      }
    }
  });
});
