import { DEFAULT_LAUNCH_DATE } from "@/config/app";
import { namedFromSnapshot } from "@/engine/catalog-index";
import type { CatalogSnapshot } from "@/engine/catalog";
import type { StoredDay } from "@/engine/materialize";
import { materializePlannedDay } from "@/engine/materialize";
import { promptFingerprint } from "@/engine/fingerprint";
import type { NamedEntity } from "@/engine/match";
import { planDays, templateById, viableTemplates } from "@/engine/templates";
import { MemoryStore } from "@/server/memory-store";
import { createSupabaseStore } from "@/server/supabase-store";
import type { GameStore } from "@/server/store";
import fs from "node:fs";
import path from "node:path";

export type Runtime = {
  now: () => number;
  launchDate: string;
  store: GameStore;
  catalog: NamedEntity[];
  reviewedDays: () => StoredDay[];
  generateDay: (day: number, date: string) => Promise<StoredDay | null> | StoredDay | null;
};

let override: Runtime | null = null;
let cached: Runtime | null = null;

export function setRuntime(runtime: Runtime | null): void {
  override = runtime;
  if (runtime == null) cached = null;
}

export function getRuntime(): Runtime {
  if (override) return override;
  if (cached) return cached;
  cached = buildRuntime();
  return cached;
}

export function readReviewedDays(dir = path.join(process.cwd(), "data", "reviewed-days")): StoredDay[] {
  if (!fs.existsSync(dir)) return [];
  const days: StoredDay[] = [];
  for (const file of fs.readdirSync(dir)) {
    if (!/^day-\d+\.json$/.test(file)) continue;
    days.push(JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as StoredDay);
  }
  days.sort((a, b) => a.day - b.day);
  return days;
}

export async function generateUnreviewedDay(
  snapshot: CatalogSnapshot,
  aliases: Record<string, string[]>,
  day: number,
  date: string,
  picksFor: (fingerprint: string) => Promise<Record<string, number>>,
): Promise<StoredDay | null> {
  try {
    const viable = viableTemplates(snapshot);
    const plans = planDays(viable, 1, 20261202 + day * 97);
    const ids = plans[0];
    if (!ids) return null;
    const picksByFingerprint: Record<string, Record<string, number>> = {};
    for (const id of ids) {
      const template = templateById(id);
      if (!template) continue;
      const fingerprint = promptFingerprint(template.id, template.params);
      picksByFingerprint[fingerprint] = await picksFor(fingerprint);
    }
    return materializePlannedDay(snapshot, ids, aliases, day, date, "Mega Evolution era", picksByFingerprint, false);
  } catch {
    return null;
  }
}

function buildRuntime(): Runtime {
  const launchDate = process.env.LAUNCH_DATE || DEFAULT_LAUNCH_DATE;
  const useSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  const memoryAllowed = process.env.NODE_ENV !== "production" || process.env.ALLOW_MEMORY_STORE === "1";
  if (!useSupabase && !memoryAllowed) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in production");
  }
  const store = useSupabase ? createSupabaseStore() : MemoryStore.fromReviewedDir();
  let snapshot: CatalogSnapshot | null = null;
  let aliases: Record<string, string[]> = {};
  let catalog: NamedEntity[] = [];
  try {
    const dir = path.join(process.cwd(), "data", "catalog");
    const read = <T>(name: string): T => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) as T;
    snapshot = {
      meta: read("meta.json"),
      pokemon: read("pokemon.json"),
      sets: read("sets.json"),
      trainers: read("trainers.json"),
      artists: read("artists.json"),
      cardNames: read("card-names.json"),
    };
    aliases = read<{ byEntity?: Record<string, string[]> }>("aliases.json").byEntity ?? {};
    catalog = namedFromSnapshot(snapshot, aliases);
  } catch {
    snapshot = null;
  }
  return {
    now: () => Date.now(),
    launchDate,
    store,
    catalog,
    reviewedDays: () => readReviewedDays(),
    generateDay: (day, date) =>
      snapshot ? generateUnreviewedDay(snapshot, aliases, day, date, (fingerprint) => store.getPicks(fingerprint)) : null,
  };
}
