import { describe, expect, it } from "vitest";
import { generateUnreviewedDay } from "@/server/runtime";
import { loadAliasMap, loadSnapshot } from "../../scripts/load-snapshot";

describe("generated days", () => {
  it("stays unreviewed and changes tiers when historical picks are blended", async () => {
    const snapshot = loadSnapshot();
    const aliases = loadAliasMap();
    const cold = await generateUnreviewedDay(snapshot, aliases, 80, "2027-02-19", async () => ({}));
    expect(cold).not.toBeNull();
    expect(cold?.reviewed).toBe(false);
    const prompt = cold?.prompts[0];
    expect(prompt).toBeTruthy();
    const rare = [...(prompt?.answers ?? [])].sort((left, right) => left.weight - right.weight)[0];
    expect(rare).toBeTruthy();
    const hot = await generateUnreviewedDay(snapshot, aliases, 80, "2027-02-19", async (fingerprint) => {
      if (fingerprint !== prompt?.fingerprint || !rare) return {};
      return { [rare.entityId]: 10_000 };
    });
    const boosted = hot?.prompts[0]?.answers.find((answer) => answer.entityId === rare?.entityId);
    expect(hot?.reviewed).toBe(false);
    expect(boosted?.weight).toBeGreaterThan(rare?.weight ?? 0);
    expect(boosted?.points !== rare?.points || boosted?.tier !== rare?.tier).toBe(true);
  });
});
