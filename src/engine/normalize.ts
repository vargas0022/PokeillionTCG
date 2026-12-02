const MECHANIC_SUFFIXES = [
  "v-union",
  "tag team",
  "lv x",
  "lv.x",
  "vmax",
  "vstar",
  "legend",
  "break",
  "prime",
  "ex",
  "gx",
  "star",
  "delta",
  "v",
];

/**
 * Single canonical form: NFKC, case fold, diacritics off, apostrophes removed,
 * punctuation other than internal hyphens removed.
 */
export function normalize(input: string): string {
  let s = input.normalize("NFKC");
  s = s.replace(/♀/g, " female ").replace(/♂/g, " male ");
  s = s.replace(/δ/gi, " delta ");
  s = s.replace(/[’‘]/g, "'");
  s = s.toLowerCase();
  s = s.normalize("NFD").replace(/\p{M}/gu, "");
  s = s.replace(/'/g, "");
  s = s.replace(/[^a-z0-9\s-]/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

function possessiveStripped(input: string): string {
  let s = input.normalize("NFKC");
  s = s.replace(/♀/g, " female ").replace(/♂/g, " male ");
  s = s.replace(/δ/gi, " delta ");
  s = s.replace(/[’‘]/g, "'");
  s = s.toLowerCase();
  s = s.normalize("NFD").replace(/\p{M}/gu, "");
  s = s.replace(/'s\b/g, "");
  s = s.replace(/'/g, "");
  s = s.replace(/[^a-z0-9\s-]/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

/** Drop a trailing mechanic token, repeatedly. "charizard ex" -> "charizard". */
export function stripMechanicSuffix(normalized: string): string {
  let s = normalized.trim();
  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of MECHANIC_SUFFIXES) {
      if (s.endsWith(` ${suffix}`)) {
        s = s.slice(0, -(suffix.length + 1)).trim();
        changed = true;
        break;
      }
    }
  }
  return s;
}

function stripFillers(s: string): string {
  let t = s.replace(/^(the|a|an)\s+/, "");
  t = t.replace(/^pokemon card\s+/, "");
  t = t.replace(/\s+pokemon card$/, "");
  t = t.replace(/\s+card$/, "");
  return t.trim();
}

function addExpanded(target: Set<string>, value: string): void {
  if (!value) return;
  target.add(value);
  if (value.includes("-")) target.add(value.replace(/-/g, " "));
  const filled = stripFillers(value);
  if (filled && filled !== value) {
    target.add(filled);
    if (filled.includes("-")) target.add(filled.replace(/-/g, " "));
  }
}

/**
 * Lookup keys for one typed string. Includes possessive, filler, and hyphen variants.
 * Mechanic suffixes are stripped only when the prompt groups by species.
 */
export function normalizeVariants(input: string, groupByPokemon = false): string[] {
  const keys = new Set<string>();
  const base = normalize(input);
  const possessive = possessiveStripped(input);
  addExpanded(keys, base);
  addExpanded(keys, possessive);
  if (groupByPokemon) {
    for (const key of [...keys]) addExpanded(keys, stripMechanicSuffix(key));
  }
  return [...keys].filter((key) => key.length > 0);
}
