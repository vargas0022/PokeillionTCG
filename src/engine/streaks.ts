import type { BadgeId, BadgeState } from "@/contract";

export const BADGE_LADDER: { id: BadgeId; name: string; days: number }[] = [
  { id: "poke-ball", name: "Poké Ball", days: 2 },
  { id: "great-ball", name: "Great Ball", days: 4 },
  { id: "ultra-ball", name: "Ultra Ball", days: 7 },
  { id: "premier-ball", name: "Premier Ball", days: 14 },
  { id: "luxury-ball", name: "Luxury Ball", days: 30 },
  { id: "master-ball", name: "Master Ball", days: 60 },
  { id: "cherish-ball", name: "Cherish Ball", days: 100 },
];

export function nextStreak(
  prev: { streak: number; bestStreak: number; lastFinishedDay: number | null },
  day: number,
): { streak: number; bestStreak: number; changed: boolean } {
  if (prev.lastFinishedDay === day) {
    return { streak: prev.streak, bestStreak: prev.bestStreak, changed: false };
  }
  const streak = prev.lastFinishedDay === day - 1 ? prev.streak + 1 : 1;
  const bestStreak = Math.max(prev.bestStreak, streak);
  return { streak, bestStreak, changed: true };
}

export function badgeState(bestStreak: number): BadgeState {
  const earned = BADGE_LADDER.filter((badge) => bestStreak >= badge.days);
  const worn = earned.length > 0 ? earned[earned.length - 1]!.id : null;
  const upcoming = BADGE_LADDER.find((badge) => badge.days > bestStreak) ?? null;
  return {
    worn,
    earned: earned.map((badge) => badge.id),
    best: bestStreak,
    next: upcoming
      ? { id: upcoming.id, name: upcoming.name, days: upcoming.days, more: upcoming.days - bestStreak }
      : null,
  };
}

export function earnedBadgeIds(bestStreak: number): BadgeId[] {
  return badgeState(bestStreak).earned;
}
