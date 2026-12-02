import { createHash } from "node:crypto";

export function promptFingerprint(templateId: string, params: Record<string, string | number>): string {
  const keys = Object.keys(params).sort();
  const canon = JSON.stringify({
    templateId,
    params: Object.fromEntries(keys.map((key) => [key, params[key]])),
  });
  return createHash("sha256").update(canon).digest("hex").slice(0, 16);
}
