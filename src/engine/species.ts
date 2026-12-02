import { normalize, stripMechanicSuffix } from "@/engine/normalize";

const LEADING = new Set([
  "mega",
  "dark",
  "light",
  "shining",
  "radiant",
  "primal",
  "alolan",
  "galarian",
  "hisuian",
  "paldean",
  "m",
]);

/** Blank or underscore placeholders such as "_____'s Pikachu". */
export function isJunkCardName(raw: string): boolean {
  const name = raw.normalize("NFKC").trim();
  if (name.length === 0) return true;
  const stripped = name.replace(/[\s']/g, "");
  if (/^_+$/.test(stripped)) return true;
  if (/^_+'s\s+/i.test(name)) return true;
  return false;
}

/**
 * Collapse printings and cosmetic variants onto one species key.
 * "Mega Charizard X ex", "Charizard-EX", and "Blaine's Charizard" all become "charizard".
 */
export function baseSpeciesKey(raw: string): string {
  if (isJunkCardName(raw)) return "";
  let name = raw.normalize("NFKC").replace(/[—–]/g, "-").trim();
  for (let guard = 0; guard < 4; guard += 1) {
    const next = name.replace(/^[^']+'s\s+/i, "");
    if (next === name) break;
    name = next.trim();
  }
  let key = normalize(name).replace(/-(ex|gx|vmax|vstar|v-union|break|prime|lv x|v)$/g, " $1");
  key = stripMechanicSuffix(key);
  let changed = true;
  while (changed) {
    changed = false;
    const parts = key.split(" ").filter((part) => part.length > 0);
    if (parts.length > 1 && LEADING.has(parts[0] ?? "")) {
      key = parts.slice(1).join(" ");
      changed = true;
    }
  }
  key = stripMechanicSuffix(key.replace(/ [xy]$/, "").trim());
  return key;
}

/** Title-case a collapsed species key for the answer the player sees. */
export function displaySpeciesName(key: string): string {
  return key
    .split(" ")
    .map((word) => {
      if (word === "&") return word;
      return word
        .split("-")
        .map((part) => (part.length === 0 ? part : part.charAt(0).toUpperCase() + part.slice(1)))
        .join("-");
    })
    .join(" ");
}

const MECHANIC_TAIL = /(?:^|\s|-)(ex|gx|v|vmax|vstar|break|lv\.?x|prime|legend|tag team)$/i;

export function hasMechanicDisplay(name: string): boolean {
  return MECHANIC_TAIL.test(name) || /^M /.test(name);
}
