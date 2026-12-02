import { describe, expect, it } from "vitest";
import type { StoredDay } from "@/engine/materialize";
import { SupabaseGameStore } from "@/server/supabase-store";

type Row = Record<string, unknown>;

class Query {
  private filters: [string, unknown][] = [];
  private action: "select" | "upsert" | "insert" | "update" = "select";
  private payload: unknown;
  private single = false;
  private orders: string[] = [];
  private ranged = false;
  private fromIdx = 0;
  private toIdx = 999;

  constructor(
    private readonly table: string,
    private readonly db: MockDb,
  ) {}

  select(): this {
    this.action = "select";
    this.db.log.push(`${this.table}.select`);
    return this;
  }

  insert(payload: unknown): this {
    this.action = "insert";
    this.payload = payload;
    this.db.log.push(`${this.table}.insert`);
    return this;
  }

  upsert(payload: unknown): this {
    this.action = "upsert";
    this.payload = payload;
    this.db.log.push(`${this.table}.upsert`);
    return this;
  }

  update(payload: unknown): this {
    this.action = "update";
    this.payload = payload;
    this.db.log.push(`${this.table}.update`);
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push([column, value]);
    return this;
  }

  order(column: string): this {
    this.orders.push(column);
    this.db.log.push(`${this.table}.order:${column}`);
    return this;
  }

  range(from: number, to: number): this {
    this.ranged = true;
    this.fromIdx = from;
    this.toIdx = to;
    return this;
  }

  maybeSingle(): Promise<{ data: unknown; error: { message: string } | null }> {
    this.single = true;
    return this.execute();
  }

  then<T>(onFulfilled: (value: { data: unknown; error: { message: string } | null }) => T, onRejected?: (reason: unknown) => T): Promise<T> {
    return this.execute().then(onFulfilled, onRejected);
  }

  private execute(): Promise<{ data: unknown; error: { message: string } | null }> {
    return Promise.resolve(this.db.run(this));
  }

  snapshot() {
    return {
      table: this.table,
      filters: this.filters,
      action: this.action,
      payload: this.payload,
      single: this.single,
      orders: this.orders,
      ranged: this.ranged,
      fromIdx: this.fromIdx,
      toIdx: this.toIdx,
    };
  }
}

class MockDb {
  readonly log: string[] = [];
  readonly tables = new Map<string, Row[]>();
  rpcResult: { data: unknown; error: { message: string } | null } = { data: 1, error: null };

  from(table: string): Query {
    return new Query(table, this);
  }

  rpc(name: string, _args: unknown): Promise<{ data: unknown; error: { message: string } | null }> {
    this.log.push(`rpc:${name}`);
    return Promise.resolve(this.rpcResult);
  }

  run(query: Query): { data: unknown; error: { message: string } | null } {
    const snap = query.snapshot();
    const rows = this.tables.get(snap.table) ?? [];
    if (snap.action === "upsert") {
      const incoming = snap.payload as Row;
      const key = ["player", "day", "idx"].filter((column) => column in incoming);
      const index = rows.findIndex((row) => key.every((column) => row[column] === incoming[column]));
      if (index < 0) rows.push({ ...incoming });
      this.tables.set(snap.table, rows);
      return { data: null, error: null };
    }
    const matched = rows
      .filter((row) => snap.filters.every(([column, value]) => row[column] === value))
      .sort((left, right) => {
        for (const column of snap.orders) {
          const compared = String(left[column] ?? "").localeCompare(String(right[column] ?? ""), undefined, { numeric: true });
          if (compared !== 0) return compared;
        }
        return 0;
      });
    if (snap.single) return { data: matched[0] ?? null, error: null };
    const page = snap.ranged ? matched.slice(snap.fromIdx, snap.toIdx + 1) : matched.slice(0, 1000);
    return { data: page, error: null };
  }
}

function dayRow(count: number): StoredDay {
  return {
    day: 4,
    date: "2026-12-05",
    label: "Mega Evolution era",
    reviewed: false,
    prompts: [
      {
        idx: 0,
        text: "Name a Pokémon",
        kind: "pokemon",
        noun: "Pokémon",
        groupBy: "pokemon",
        time: 20,
        templateId: "t",
        fingerprint: "fp",
        answers: Array.from({ length: count }, (_, index) => ({
          entityId: `pokemon:${index}`,
          displayName: `Mon ${index}`,
          points: 5,
          tier: "common" as const,
          pull: false,
          weight: 1,
          aliases: [],
          card: null,
        })),
      },
    ],
  };
}

describe("SupabaseGameStore", () => {
  it("upserts a run and then reads it back", async () => {
    const db = new MockDb();
    const store = new SupabaseGameStore(db as never);
    const player = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const run = await store.ensureRun(player, 1, 1_000);
    expect(db.log).toContain("runs.upsert");
    expect(db.log).not.toContain("runs.insert");
    expect(run.player).toBe(player);
    expect(run.day).toBe(1);
  });

  it("upserts a prompt start instead of inserting a duplicate", async () => {
    const db = new MockDb();
    const store = new SupabaseGameStore(db as never);
    const player = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    db.tables.set("runs", [{ player, day: 1, started_at: new Date(1_000).toISOString(), finished_at: null, total: null }]);
    const prompt = await store.startPrompt(player, 1, 0, 1_000);
    expect(db.log).toContain("run_prompts.upsert");
    expect(db.log).not.toContain("run_prompts.insert");
    expect(prompt.idx).toBe(0);
    const again = await store.startPrompt(player, 1, 0, 9_000);
    expect(again.startedAt).toBe(prompt.startedAt);
  });

  it("finalizes picks through one RPC", async () => {
    const db = new MockDb();
    db.rpcResult = { data: 4, error: null };
    const store = new SupabaseGameStore(db as never);
    await expect(store.finalizeDay(3)).resolves.toBe(4);
    expect(db.log).toContain("rpc:finalize_day_picks");
    expect(db.log.some((entry) => entry.startsWith("answer_pick_counts"))).toBe(false);
  });

  it("inserts a day bundle through one RPC", async () => {
    const db = new MockDb();
    const store = new SupabaseGameStore(db as never);
    await store.insertDay(dayRow(2));
    expect(db.log).toContain("rpc:insert_day_bundle");
  });

  it("pages answer rows past the 1000 row cap", async () => {
    const db = new MockDb();
    const total = 1200;
    db.tables.set("days", [{ day: 4, date: "2026-12-05", label: "Mega Evolution era", reviewed: false }]);
    db.tables.set("day_prompts", [
      {
        day: 4,
        idx: 0,
        text: "Name a Pokémon",
        kind: "pokemon",
        noun: "Pokémon",
        group_by: "pokemon",
        time_s: 20,
        template_id: "t",
        prompt_fingerprint: "fp",
      },
    ]);
    db.tables.set(
      "day_answer_values",
      Array.from({ length: total }, (_, index) => ({
        day: 4,
        idx: 0,
        entity_id: `pokemon:${index}`,
        display_name: `Mon ${index}`,
        points: 5,
        tier: "common",
        pull: false,
        weight: 1,
        aliases: [],
        representative_card: null,
      })),
    );
    const store = new SupabaseGameStore(db as never);
    const day = await store.getDay(4);
    expect(day?.prompts[0]?.answers).toHaveLength(total);
    expect(day?.reviewed).toBe(false);
    expect(db.log).toContain("day_answer_values.order:day");
    expect(db.log).toContain("day_answer_values.order:idx");
    expect(db.log).toContain("day_answer_values.order:entity_id");
    expect(db.log).toContain("day_prompts.order:idx");
  });

  it("orders pick counts by prompt fingerprint and entity id", async () => {
    const db = new MockDb();
    db.tables.set("answer_pick_counts", [
      { prompt_fingerprint: "fp", entity_id: "pokemon:b", picks: 2 },
      { prompt_fingerprint: "fp", entity_id: "pokemon:a", picks: 4 },
    ]);
    const store = new SupabaseGameStore(db as never);
    await expect(store.getPicks("fp")).resolves.toEqual({ "pokemon:a": 4, "pokemon:b": 2 });
    expect(db.log).toContain("answer_pick_counts.order:prompt_fingerprint");
    expect(db.log).toContain("answer_pick_counts.order:entity_id");
  });

  it("surfaces RPC errors", async () => {
    const db = new MockDb();
    db.rpcResult = { data: null, error: { message: "boom" } };
    const store = new SupabaseGameStore(db as never);
    await expect(store.finalizeDay(1)).rejects.toThrow("boom");
  });
});
