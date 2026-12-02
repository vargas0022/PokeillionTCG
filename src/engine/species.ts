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
  key = stripPlatinumSuffix(key);
  return collapseUnown(key);
}

/** Platinum-era tags that follow a real species: "Charizard G", "Alakazam 4". */
const PLATINUM = new Set(["g", "gl", "c", "e4", "fb", "4"]);

function stripPlatinumSuffix(key: string): string {
  const parts = key.split(" ").filter((part) => part.length > 0);
  while (parts.length > 1 && PLATINUM.has(parts[parts.length - 1] ?? "")) parts.pop();
  return parts.join(" ");
}

/** "Unown Q", "Unown [A]", and "Unown !" are one species. */
function collapseUnown(key: string): string {
  if (key === "unown") return key;
  const rest = key.startsWith("unown ") ? key.slice("unown ".length) : "";
  if (/^[a-z!?]$/.test(rest)) return "unown";
  return key;
}

/**
 * Names whose official spelling is not a title-case of the normalized key.
 * The key stays punctuation-free so "Mr Mime" and "Mr. Mime" still match.
 */
const CANONICAL_DISPLAY: Record<string, string> = {
  "mr mime": "Mr. Mime",
  "mr rime": "Mr. Rime",
  "mime jr": "Mime Jr.",
  farfetchd: "Farfetch'd",
  sirfetchd: "Sirfetch'd",
  "type null": "Type: Null",
  flabebe: "Flabébé",
  "kommo-o": "Kommo-o",
  "hakamo-o": "Hakamo-o",
  "jangmo-o": "Jangmo-o",
  "ho-oh": "Ho-Oh",
  "porygon-z": "Porygon-Z",
  porygon2: "Porygon2",
  "nidoran female": "Nidoran♀",
  "nidoran male": "Nidoran♂",
  "pichu bros": "Pichu Bros.",
};

/** Title-case a collapsed species key for the answer the player sees. */
export function displaySpeciesName(key: string): string {
  const canonical = CANONICAL_DISPLAY[key];
  if (canonical) return canonical;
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
