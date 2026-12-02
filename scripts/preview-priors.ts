import { histogram } from "@/engine/rarity";
import { blendWeights, rawPrior, scoreAnswers } from "@/engine/rarity";
import { viableTemplates } from "@/engine/templates";
import { loadSnapshot } from "./load-snapshot";

const SAMPLE = [
  "pokemon-grass-stage2",
  "pokemon-fire-stage2",
  "pokemon-vmax",
  "pokemon-kanto-v",
  "pokemon-hp-300",
  "pokemon-colorless-original",
  "set-sv",
  "set-wizards",
  "artist-min-50",
  "trainer-draw",
  "trainer-stadium",
  "card-ex-sv",
  "trainer-item-swsh",
];

function main(): void {
  const catalog = loadSnapshot();
  const viable = new Map(viableTemplates(catalog).map((template) => [template.id, template]));
  let shown = 0;
  let failed = false;
  for (const id of SAMPLE) {
    const template = viable.get(id);
    if (!template) {
      console.log(`MISSING ${id}`);
      failed = true;
      continue;
    }
    const drafts = template.build(catalog);
    const weights = blendWeights(drafts.map((draft) => rawPrior(draft.prior)));
    const scored = scoreAnswers(drafts.map((draft, index) => ({ id: draft.entityId, weight: weights[index] ?? 0 })));
    const counts = histogram(scored);
    const used = Object.entries(counts).filter(([, count]) => count > 0);
    const ranked = scored
      .map((row, index) => ({ ...row, name: drafts[index]?.displayName ?? row.id, weight: weights[index] ?? 0 }))
      .sort((a, b) => b.weight - a.weight);
    console.log(`\n${template.text}`);
    console.log(`  id=${template.id} N=${drafts.length} tiers=${used.map(([tier, count]) => `${tier}:${count}`).join(" ")}`);
    console.log(`  top ${ranked.slice(0, 5).map((row) => `${row.name} ${row.tier} ${row.points}`).join(" | ")}`);
    console.log(`  tail ${ranked.slice(-3).map((row) => `${row.name} ${row.tier} ${row.points}`).join(" | ")}`);
    if (drafts.length < 8 || drafts.length > 400 || used.length < 2) {
      console.log("  FAIL histogram or cardinality");
      failed = true;
    }
    shown += 1;
  }
  console.log(`\nviable templates: ${viable.size}`);
  console.log(`shown: ${shown}`);
  if (shown < 10 || failed) process.exit(1);
}

main();
