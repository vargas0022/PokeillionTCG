import fs from "node:fs";
import path from "node:path";
import { DEFAULT_LAUNCH_DATE } from "@/config/app";
import { histogram } from "@/engine/rarity";
import { dateForDay } from "@/engine/day";
import { materializePlannedDay } from "@/engine/materialize";
import { planDays, viableTemplates } from "@/engine/templates";
import { loadAliasMap, loadSnapshot } from "./load-snapshot";

const DAY_COUNT = 30;
const LABEL = "Mega Evolution era";

function pad(day: number): string {
  return String(day).padStart(2, "0");
}

function main(): void {
  const catalog = loadSnapshot();
  const aliases = loadAliasMap();
  const viable = viableTemplates(catalog);
  const plans = planDays(viable, DAY_COUNT);
  const byId = new Map(viable.map((template) => [template.id, template]));
  const outDir = path.join(process.cwd(), "data", "reviewed-days");
  fs.mkdirSync(outDir, { recursive: true });
  for (const file of fs.readdirSync(outDir)) {
    if (file.startsWith("day-") && file.endsWith(".json")) fs.unlinkSync(path.join(outDir, file));
  }

  const overview: {
    day: number;
    date: string;
    prompts: { idx: number; text: string; kind: string; n: number; tiers: Record<string, number>; top: string[] }[];
  }[] = [];

  for (let index = 0; index < plans.length; index += 1) {
    const ids = plans[index]!;
    for (const id of ids) {
      if (!byId.has(id)) throw new Error(`Planned template is not viable: ${id}`);
    }
    const day = index + 1;
    const date = dateForDay(day, DEFAULT_LAUNCH_DATE);
    const stored = materializePlannedDay(catalog, ids, aliases, day, date, LABEL);
    fs.writeFileSync(path.join(outDir, `day-${pad(day)}.json`), JSON.stringify(stored));
    overview.push({
      day,
      date,
      prompts: stored.prompts.map((prompt) => {
        const ranked = [...prompt.answers].sort((a, b) => b.weight - a.weight);
        return {
          idx: prompt.idx,
          text: prompt.text,
          kind: prompt.kind,
          n: prompt.answers.length,
          tiers: histogram(prompt.answers),
          top: ranked.slice(0, 3).map((answer) => `${answer.displayName} (${answer.tier} ${answer.points})`),
        };
      }),
    });
    console.log(
      `day ${day} ${date}: ${stored.prompts.map((prompt) => prompt.text).join(" || ")}`,
    );
  }

  fs.writeFileSync(path.join(outDir, "overview.json"), `${JSON.stringify(overview, null, 2)}\n`);
  const manifest = viable.map((template) => ({
    id: template.id,
    text: template.text,
    kind: template.kind,
    noun: template.noun,
    groupBy: template.groupBy,
    era: template.era,
    ease: template.ease,
    params: template.params,
  }));
  fs.writeFileSync(path.join(process.cwd(), "data", "prompt-templates.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`wrote ${DAY_COUNT} reviewed days, ${manifest.length} viable templates`);
}

main();
