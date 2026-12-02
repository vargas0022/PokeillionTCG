/** True when English rules text tells the player the card draws. */
export function mentionsDraw(rules: readonly string[]): boolean {
  return /\bdraws?\b/.test(rules.join(" ").toLowerCase());
}