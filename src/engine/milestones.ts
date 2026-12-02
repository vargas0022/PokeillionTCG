import { MASTER_SET_GOAL } from "@/config/app";

export const MILESTONES: { cards: number; name: string }[] = [
  { cards: 0, name: "Sealed Pack" },
  { cards: 6, name: "Commons Sheet" },
  { cards: 23, name: "Uncommons Sheet" },
  { cards: 48, name: "Rare Binder" },
  { cards: 64, name: "ex Gallery" },
  { cards: 94, name: "Illustration Rare Page" },
  { cards: 115, name: "Special Art Gallery" },
  { cards: 122, name: "Hyper Rare Case" },
  { cards: 128, name: "Master Set" },
  { cards: 129, name: "Trophy Binder" },
  { cards: 156, name: "Hall of Fame" },
];

export function milestoneName(total: number): string {
  let name = MILESTONES[0]?.name ?? "Sealed Pack";
  for (const milestone of MILESTONES) {
    if (total >= milestone.cards) name = milestone.name;
  }
  return name;
}

export function hudLabel(total: number): string {
  const name = milestoneName(total);
  if (total > MASTER_SET_GOAL) return `Cards ${total} · ${name}`;
  return `Cards ${total} / ${MASTER_SET_GOAL} · ${name}`;
}
