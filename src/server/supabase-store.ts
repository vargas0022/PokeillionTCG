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

type PageQuery = {
  eq: (column: string, value: string | number) => PageQuery;
  order: (column: string) => PageQuery;
  range: (from: number, to: number) => Promise<{ data: Row[] | null; error: { message: string } | null }>;
};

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
    must(await this.db.rpc("insert_day_bundle", { p_payload: day }));
  }

  async hasDay(day: number): Promise<boolean> {
    const data = must(await this.db.from("days").select("day").eq("day", day).maybeSingle());
    return Boolean(data);
  }

  async getDay(day: number): Promise<StoredDay | null> {
    const dayRow = must(await this.db.from("days").select("*").eq("day", day).maybeSingle()) as Row | null;
    if (!dayRow) return null;
    const prompts = await this.fetchAll("day_prompts", (query) => query.eq("day", day).order("day").order("idx"));
    const values = await this.fetchAll("day_answer_values", (query) =>
      query.eq("day", day).order("day").order("idx").order("entity_id"),
    );
    return {
      day,
      date: String(dayRow.date),
      label: String(dayRow.label),
      reviewed: dayRow.reviewed !== false,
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
    must(
      await this.db.from("runs").upsert(
        { player, day, started_at: new Date(startedAt).toISOString() },
        { onConflict: "player,day", ignoreDuplicates: true },
      ),
    );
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
      await this.db.from("run_prompts").upsert(
        {
          player,
          day,
          idx,
          started_at: new Date(startedAt).toISOString(),
        },
        { onConflict: "player,day,idx", ignoreDuplicates: true },
      ),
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
    const data = must(await this.db.rpc("finalize_day_picks", { p_day: day }));
    return Number(data ?? 0);
  }

  private async fetchAll(table: string, apply: (query: PageQuery) => PageQuery): Promise<Row[]> {
    const pageSize = 1000;
    const rows: Row[] = [];
    for (let from = 0; ; from += pageSize) {
      const selected = this.db.from(table).select("*") as unknown as PageQuery;
      const data = must(await apply(selected).range(from, from + pageSize - 1)) as Row[] | null;
      const page = data ?? [];
      rows.push(...page);
      if (page.length < pageSize) break;
    }
    return rows;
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

  async getPicks(fingerprint: string): Promise<Record<string, number>> {
    const rows = await this.fetchAll("answer_pick_counts", (query) =>
      query.eq("prompt_fingerprint", fingerprint).order("prompt_fingerprint").order("entity_id"),
    );
    const picks: Record<string, number> = {};
    for (const row of rows) picks[String(row.entity_id)] = Number(row.picks ?? 0);
    return picks;
  }
}
