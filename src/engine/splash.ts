import { assertNever, type Tier } from "@/contract";

export function splashFor(tier: Tier): string {
  switch (tier) {
    case "pull":
      return "One in a Pull!";
    case "sir":
      return "Special art!";
    case "ir":
      return "Illustration hit!";
    case "rr":
      return "Double Rare!";
    case "rare":
      return "Nice pull!";
    case "uncommon":
      return "Solid hit.";
    case "common":
      return "A common find.";
    case "miss":
      return "No card this time.";
    default:
      return assertNever(tier);
  }
}
