const BANNED = [/name a fire card/i, /name any pok[eé]mon/i, /best card/i, /market price/i, /strongest/i];
const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;

export function gatePrompt(prompt: { text: string; noun: string; answers: { name: string }[] }): string[] {
  const errors: string[] = [];
  const count = prompt.answers.length;
  if (count < 8 || count > 400) errors.push(`cardinality ${count} outside 8-400`);
  if (!prompt.text.toLowerCase().includes(prompt.noun.toLowerCase())) {
    errors.push("noun missing from prompt text");
  }
  if (BANNED.some((pattern) => pattern.test(prompt.text))) errors.push("banned phrasing");
  const names = new Set<string>();
  for (const answer of prompt.answers) {
    if (CJK.test(answer.name)) errors.push(`non-english name ${answer.name}`);
    const key = answer.name.toLowerCase();
    if (names.has(key)) errors.push(`duplicate name ${answer.name}`);
    names.add(key);
  }
  return errors;
}

export function gateDay(parts: { kind: string }[]): string[] {
  const errors: string[] = [];
  if (parts.length !== 7) errors.push("day must have 7 prompts");
  const kinds = new Set(parts.map((part) => part.kind));
  if (kinds.size < 4) errors.push("day needs at least 4 kinds");
  return errors;
}
