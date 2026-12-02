import { APP_NAME, MASTER_SET_GOAL } from "@/config/app";
import { TIER_GLYPH, type Tier } from "@/contract";

export function shareText(day: number, total: number, tiers: Tier[], goal = MASTER_SET_GOAL): string {
  const glyphs = tiers.map((tier) => TIER_GLYPH[tier]).join("");
  return `${APP_NAME} #${day}  ${total}/${goal}\n${glyphs}`;
}
