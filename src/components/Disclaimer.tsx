import { DISCLAIMER } from "@/config/app";

export function Disclaimer({ compact = false }: { compact?: boolean }) {
  return <p className={compact ? "pk-disclaimer pk-disclaimer-compact" : "pk-disclaimer"}>{DISCLAIMER}</p>;
}
