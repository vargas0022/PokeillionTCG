import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { PROMPT_MS } from "@/config/app";
import type { StoredDay } from "@/engine/materialize";
import type {
  AttemptRow,
  GameStore,
  LockArgs,
  LockResult,
  PlayerRow,
  PromptRow,
  RunRow,
} from "@/server/store";

type Row = Record<string, unknown>;

function must<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export function createSupabaseStore(): GameStore {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return new SupabaseGameStore(client);
}

export class SupabaseGameStore implements GameStore {
  constructor(private readonly db: SupabaseClient) {}

  async upsertPlayer(id: string): Promise<PlayerRow> {
    must(await this.db.from("players").upsert({ id }, { onConflict: "id", ignoreDuplicates: true }));
    return this.requirePlayer(id);
  }

  async getPlayer(id: string): Promise<PlayerRow | null> {
    const data = must(await this.db.from("players").select("*").eq("id", id).maybeSingle());
    return data ? this.player(data as Row) : null;
  }

  private async requirePlayer(id: string): Promise<PlayerRow> {
    const player = await this.getPlayer(id);
    if (!player) throw new Error("player missing");
    return player;
  }

  private player(row: Row): PlayerRow {
    return {
      id: String(row.id),
      createdAt: Date.parse(String(row.created_at)),
      played: Number(row.played ?? 0),
      best: Number(row.best ?? 0),
      sumTotals: Number(row.sum_totals ?? 0),
      streak: Number(row.streak ?? 0),
      bestStreak: Number(row.best_streak ?? 0),
      lastFinishedDay: row.last_finished_day == null ? null : Number(row.last_finished_day),
      earnedBadges: Array.isArray(row.earned_badges) ? row.earned_badges.map(String) : [],
    };
  }

  async insertDay(day: StoredDay): Promise<void> {
    if (await this.hasDay(day.day)) return;
    must(
      await this.db.from("days").insert({
        day: day.day,
        date: day.date,
        label: day.label,
        rarity_frozen: true,
        finalized: false,
      }),
    );
    must(
      await this.db.from("day_prompts").insert(
        day.prompts.map((prompt) => ({
          day: day.day,
          idx: prompt.idx,
          text: prompt.text,
          kind: prompt.kind,
          noun: prompt.noun,
          group_by: prompt.groupBy,
          time_s: prompt.time,
          template_id: prompt.templateId,
          prompt_fingerprint: prompt.fingerprint,
        })),
      ),
    );
    const values = day.prompts.flatMap((prompt) =>
      prompt.answers.map((answer) => ({
        day: day.day,
        idx: prompt.idx,
        entity_id: answer.entityId,
        display_name: answer.displayName,
        points: answer.points,
        tier: answer.tier,
        pull: answer.pull,
        weight: answer.weight,
        representative_card: answer.card,
        aliases: answer.aliases,
      })),
    );
    if (values.length > 0) must(await this.db.from("day_answer_values").insert(values));
  }

  async hasDay(day: number): Promise<boolean> {
    const data = must(await this.db.from("days").select("day").eq("day", day).maybeSingle());
    return Boolean(data);
  }

  async getDay(day: number): Promise<StoredDay | null> {
    const dayRow = must(await this.db.from("days").select("*").eq("day", day).maybeSingle()) as Row | null;
    if (!dayRow) return null;
    const prompts = must(await this.db.from("day_prompts").select("*").eq("day", day).order("idx")) as Row[];
    const values = must(await this.db.from("day_answer_values").select("*").eq("day", day)) as Row[];
    return {
      day,
      date: String(dayRow.date),
      label: String(dayRow.label),
      reviewed: true,
      prompts: prompts.map((prompt) => ({
        idx: Number(prompt.idx),
        text: String(prompt.text),
        kind: String(prompt.kind),
        noun: String(prompt.noun),
        groupBy: String(prompt.group_by) as StoredDay["prompts"][number]["groupBy"],
        time: Number(prompt.time_s),
        templateId: String(prompt.template_id),
        fingerprint: String(prompt.prompt_fingerprint),
        answers: values
          .filter((value) => Number(value.idx) === Number(prompt.idx))
          .map((value) => ({
            entityId: String(value.entity_id),
            displayName: String(value.display_name),
            points: Number(value.points),
            tier: String(value.tier) as StoredDay["prompts"][number]["answers"][number]["tier"],
            pull: Boolean(value.pull),
            weight: Number(value.weight),
            aliases: Array.isArray(value.aliases) ? value.aliases.map(String) : [],
            card: (value.representative_card as StoredDay["prompts"][number]["answers"][number]["card"]) ?? null,
          })),
      })),
    };
  }

  async countRuns(day: number): Promise<number> {
    const result = await this.db.from("runs").select("player", { count: "exact", head: true }).eq("day", day);
    if (result.error) throw new Error(result.error.message);
    return result.count ?? 0;
  }

  async getRun(player: string, day: number): Promise<RunRow | null> {
    const data = must(await this.db.from("runs").select("*").eq("player", player).eq("day", day).maybeSingle()) as Row | null;
    if (!data) return null;
    return {
      player,
      day,
      startedAt: Date.parse(String(data.started_at)),
      finishedAt: data.finished_at == null ? null : Date.parse(String(data.finished_at)),
      total: data.total == null ? null : Number(data.total),
    };
  }

  async ensureRun(player: string, day: number, startedAt: number): Promise<RunRow> {
    const existing = await this.getRun(player, day);
    if (existing) return existing;
    must(await this.db.from("runs").insert({ player, day, started_at: new Date(startedAt).toISOString() }));
    const created = await this.getRun(player, day);
    if (!created) throw new Error("run missing");
    return created;
  }

  async getPrompts(player: string, day: number): Promise<PromptRow[]> {
    const rows = must(
      await this.db.from("run_prompts").select("*").eq("player", player).eq("day", day).order("idx"),
    ) as Row[];
    return rows.map((row) => this.prompt(row));
  }

  async getPrompt(player: string, day: number, idx: number): Promise<PromptRow | null> {
    const data = must(
      await this.db.from("run_prompts").select("*").eq("player", player).eq("day", day).eq("idx", idx).maybeSingle(),
    ) as Row | null;
    return data ? this.prompt(data) : null;
  }

  private prompt(row: Row): PromptRow {
    const status = row.status == null ? null : String(row.status);
    return {
      player: String(row.player),
      day: Number(row.day),
      idx: Number(row.idx),
      startedAt: Date.parse(String(row.started_at)),
      lockedAt: row.locked_at == null ? null : Date.parse(String(row.locked_at)),
      status: status === "valid" || status === "timeout" ? status : null,
      rawAnswer: row.raw_answer == null ? null : String(row.raw_answer),
      entityId: row.entity_id == null ? null : String(row.entity_id),
      points: row.points == null ? null : Number(row.points),
    };
  }

  async startPrompt(player: string, day: number, idx: number, startedAt: number): Promise<PromptRow> {
    const existing = await this.getPrompt(player, day, idx);
    if (existing) return existing;
    must(
      await this.db.from("run_prompts").insert({
        player,
        day,
        idx,
        started_at: new Date(startedAt).toISOString(),
      }),
    );
    const created = await this.getPrompt(player, day, idx);
    if (!created) throw new Error("prompt missing");
    return created;
  }

  async getAttempts(player: string, day: number, idx: number): Promise<AttemptRow[]> {
    const rows = must(
      await this.db.from("run_prompt_attempts").select("*").eq("player", player).eq("day", day).eq("idx", idx),
    ) as Row[];
    return rows.map((row) => ({
      player,
      day,
      idx,
      normalized: String(row.normalized),
      entityId: row.entity_id == null ? null : String(row.entity_id),
      rejected: Boolean(row.rejected),
    }));
  }

  async addAttempt(attempt: AttemptRow): Promise<void> {
    must(
      await this.db.from("run_prompt_attempts").insert({
        player: attempt.player,
        day: attempt.day,
        idx: attempt.idx,
        normalized: attempt.normalized,
        entity_id: attempt.entityId,
        rejected: attempt.rejected,
      }),
    );
  }

  async lockPrompt(args: LockArgs): Promise<LockResult> {
    const data = must(
      await this.db.rpc("lock_prompt_and_maybe_finish", {
        p_player: args.player,
        p_day: args.day,
        p_idx: args.idx,
        p_status: args.status,
        p_raw_answer: args.rawAnswer,
        p_entity_id: args.entityId,
        p_points: args.points,
        p_now: new Date(args.now).toISOString(),
        p_limit_ms: PROMPT_MS,
      }),
    ) as Row;
    if (data.ok !== true) {
      const reason = String(data.reason ?? "not_started");
      if (reason === "already") {
        const row = await this.getPrompt(args.player, args.day, args.idx);
        if (!row) return { ok: false, reason: "not_started" };
        return { ok: false, reason: "already", row };
      }
      return { ok: false, reason: "not_started" };
    }
    const status = data.status === "timeout" ? "timeout" : "valid";
    return { ok: true, status, points: Number(data.points ?? 0), finished: Boolean(data.finished) };
  }

  async finalizeDay(day: number): Promise<number> {
    const claimed = must(
      await this.db.from("days").update({ finalized: true }).eq("day", day).eq("finalized", false).select("day"),
    ) as Row[];
    if (claimed.length === 0) return 0;
    const stored = await this.getDay(day);
    if (!stored) return 0;
    const prompts = must(await this.db.from("run_prompts").select("*").eq("day", day).eq("status", "valid")) as Row[];
    const counts = new Map<string, { fingerprint: string; entityId: string; picks: number }>();
    for (const row of prompts) {
      if (row.entity_id == null) continue;
      const prompt = stored.prompts.find((entry) => entry.idx === Number(row.idx));
      if (!prompt) continue;
      const entityId = String(row.entity_id);
      const key = `${prompt.fingerprint}:${entityId}`;
      const current = counts.get(key) ?? { fingerprint: prompt.fingerprint, entityId, picks: 0 };
      current.picks += 1;
      counts.set(key, current);
    }
    for (const count of counts.values()) {
      const existing = must(
        await this.db
          .from("answer_pick_counts")
          .select("*")
          .eq("prompt_fingerprint", count.fingerprint)
          .eq("entity_id", count.entityId)
          .maybeSingle(),
      ) as Row | null;
      if (!existing) {
        must(
          await this.db.from("answer_pick_counts").insert({
            prompt_fingerprint: count.fingerprint,
            entity_id: count.entityId,
            picks: count.picks,
            days_seen: 1,
          }),
        );
      } else {
        must(
          await this.db
            .from("answer_pick_counts")
            .update({ picks: Number(existing.picks ?? 0) + count.picks, days_seen: Number(existing.days_seen ?? 0) + 1 })
            .eq("prompt_fingerprint", count.fingerprint)
            .eq("entity_id", count.entityId),
        );
      }
    }
    return counts.size;
  }

  async getPickCount(fingerprint: string, entityId: string): Promise<number> {
    const data = must(
      await this.db
        .from("answer_pick_counts")
        .select("picks")
        .eq("prompt_fingerprint", fingerprint)
        .eq("entity_id", entityId)
        .maybeSingle(),
    ) as Row | null;
    return data ? Number(data.picks ?? 0) : 0;
  }
}
