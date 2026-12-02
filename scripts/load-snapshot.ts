import fs from "node:fs";
import path from "node:path";
import type { AliasFile, CatalogSnapshot } from "@/engine/catalog";

function read<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

export function catalogDir(): string {
  return path.join(process.cwd(), "data", "catalog");
}

export function loadSnapshot(): CatalogSnapshot {
  const dir = catalogDir();
  return {
    meta: read(path.join(dir, "meta.json")),
    pokemon: read(path.join(dir, "pokemon.json")),
    sets: read(path.join(dir, "sets.json")),
    trainers: read(path.join(dir, "trainers.json")),
    artists: read(path.join(dir, "artists.json")),
    cardNames: read(path.join(dir, "card-names.json")),
  };
}

export function loadAliasMap(): Record<string, string[]> {
  const file = path.join(catalogDir(), "aliases.json");
  const parsed = read<AliasFile>(file);
  return parsed.byEntity ?? {};
}
