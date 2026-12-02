import type { BadgeId } from "@/contract";
import { BADGE_LADDER } from "@/engine/streaks";

const MARK: Record<BadgeId, string> = {
  "poke-ball": "PB",
  "great-ball": "GB",
  "ultra-ball": "UB",
  "premier-ball": "PR",
  "luxury-ball": "LX",
  "master-ball": "MB",
  "cherish-ball": "CB",
};

export function badgeName(id: BadgeId | null): string | null {
  if (!id) return null;
  return BADGE_LADDER.find((badge) => badge.id === id)?.name ?? null;
}

export function BadgeMark({ id }: { id: BadgeId | null }) {
  if (!id) return null;
  const name = badgeName(id) ?? "Badge";
  return (
    <span className="pk-badge" data-badge={id} role="img" aria-label={name}>
      {MARK[id]}
    </span>
  );
}
