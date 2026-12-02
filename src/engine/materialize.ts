import type { CardRef } from "@/engine/catalog";
import type { CatalogSnapshot } from "@/engine/catalog";
import { promptFingerprint } from "@/engine/fingerprint";
import { gateDay, gatePrompt } from "@/engine/gates";
import { blendWeights, rawPrior, scoreAnswers } from "@/engine/rarity";
import { templateById, type TemplateDef } from "@/engine/templates";
import type { GroupBy, Tier } from "@/contract";

export type StoredAnswer = {
  entityId: string;
  displayName: string;
  points: number;
  tier: Tier;
  pull: boolean;
  weight: number;
  aliases: string[];
  card: CardRef | null;
};

export type StoredPrompt = {
  idx: number;
  text: string;
  kind: string;
  noun: string;
  groupBy: GroupBy;
  time: number;
  templateId: string;
  fingerprint: string;
  answers: StoredAnswer[];
};

export type StoredDay = {
  day: number;
  date: string;
  label: string;
  reviewed: boolean;
  prompts: StoredPrompt[];
};

export function materializeTemplate(
  catalog: CatalogSnapshot,
  template: TemplateDef,
  aliases: Record<string, string[]>,
  picks: Record<string, number>,
  idx: number,
): StoredPrompt {
  const drafts = template.build(catalog);
  const errors = gatePrompt({
    text: template.text,
    noun: template.noun,
    answers: drafts.map((draft) => ({ name: draft.displayName })),
  });
  if (errors.length > 0) {
    throw new Error(`Template ${template.id} failed gates: ${errors.join("; ")}`);
  }
  const raw = drafts.map((draft) => rawPrior(draft.prior));
  const pickList = drafts.map((draft) => picks[draft.entityId] ?? 0);
  const weights = blendWeights(raw, pickList);
  const scored = scoreAnswers(drafts.map((draft, index) => ({ id: draft.entityId, weight: weights[index] ?? 0 })));
  const byId = new Map(scored.map((row) => [row.id, row]));
  const answers: StoredAnswer[] = drafts.map((draft, index) => {
    const row = byId.get(draft.entityId);
    if (!row) throw new Error(`Missing score for ${draft.entityId}`);
    return {
      entityId: draft.entityId,
      displayName: draft.displayName,
      points: row.points,
      tier: row.tier,
      pull: row.pull,
      weight: weights[index] ?? 0,
      aliases: (aliases[draft.entityId] ?? []).slice(0, 12),
      card: draft.card,
    };
  });
  return {
    idx,
    text: template.text,
    kind: template.kind,
    noun: template.noun,
    groupBy: template.groupBy,
    time: 20,
    templateId: template.id,
    fingerprint: promptFingerprint(template.id, template.params),
    answers,
  };
}

export function materializePlannedDay(
  catalog: CatalogSnapshot,
  templateIds: string[],
  aliases: Record<string, string[]>,
  day: number,
  date: string,
  label: string,
  picksByFingerprint: Record<string, Record<string, number>> = {},
  reviewed = true,
): StoredDay {
  const prompts = templateIds.map((id, index) => {
    const template = templateById(id);
    if (!template) throw new Error(`Unknown template ${id}`);
    const fingerprint = promptFingerprint(template.id, template.params);
    return materializeTemplate(catalog, template, aliases, picksByFingerprint[fingerprint] ?? {}, index);
  });
  const dayErrors = gateDay(prompts.map((prompt) => ({ kind: prompt.kind })));
  if (dayErrors.length > 0) throw new Error(`Day ${day} failed gates: ${dayErrors.join("; ")}`);
  return { day, date, label, reviewed, prompts };
}
