import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

/** Prefer a UTF-8 locale initdb can actually open on this machine. */
function clusterLocale(): string {
  let listed = "";
  try {
    listed = execFileSync("locale", ["-a"], { encoding: "utf8" });
  } catch {
    listed = "";
  }
  const have = new Set(
    listed
      .split(/\r?\n/)
      .map((line) => line.trim().toLowerCase().replace(/-/g, ""))
      .filter((line) => line.length > 0),
  );
  if (have.has("en_us.utf8")) return "en_US.UTF-8";
  if (have.has("c.utf8")) return "C.UTF-8";
  return "C";
}

const PORT = 55432;
const DIR = path.join("/tmp", `pokeillion-pg-${process.pid}`);
const PLAYER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

let postgres: EmbeddedPostgres;
let admin: pg.Client;

async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, values: unknown[] = []) {
  return admin.query<T>(text, values);
}

function client(): pg.Client {
  return postgres.getPgClient("pokeillion");
}

describe("sql rpc", () => {
  beforeAll(async () => {
    const locale = clusterLocale();
    process.env.LANG = locale;
    process.env.LC_ALL = locale;
    postgres = new EmbeddedPostgres({
      databaseDir: DIR,
      port: PORT,
      user: "postgres",
      password: "password",
      persistent: false,
      initdbFlags: [`--locale=${locale}`, `--lc-messages=${locale}`],
      postgresFlags: ["-c", `lc_messages=${locale}`],
      onLog: () => undefined,
      onError: () => undefined,
    });
    await postgres.initialise();
    await postgres.start();
    await postgres.createDatabase("pokeillion");
    admin = client();
    await admin.connect();
    const sql = fs.readFileSync(path.join(process.cwd(), "supabase/migrations/20261202120000_init.sql"), "utf8");
    await admin.query(sql);
    await query(
      `insert into players (id) values ($1),
        ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')`,
      [PLAYER],
    );
  }, 120_000);

  afterAll(async () => {
    await admin?.end();
    await postgres?.stop();
  });

  it("keeps pick counts exact when four finalizers run at once", async () => {
    await query(
      `insert into days (day, date, label) values (1, '2026-12-02', 'test')
       on conflict (day) do nothing`,
    );
    await query(
      `insert into day_prompts (day, idx, text, kind, noun, group_by, time_s, template_id, prompt_fingerprint)
       values (1, 0, 'Name a Pokémon', 'pokemon', 'Pokémon', 'pokemon', 20, 't', 'fp')
       on conflict do nothing`,
    );
    await query(
      `insert into day_answer_values (day, idx, entity_id, display_name, points, tier, pull, weight)
       values (1, 0, 'pokemon:a', 'A', 5, 'common', false, 1)
       on conflict do nothing`,
    );
    await query(`insert into runs (player, day) values ($1, 1) on conflict do nothing`, [PLAYER]);
    await query(
      `insert into run_prompts (player, day, idx, started_at, locked_at, status, entity_id, points)
       values ($1, 1, 0, now(), now(), 'valid', 'pokemon:a', 5)
       on conflict do nothing`,
      [PLAYER],
    );

    const calls = await Promise.all(
      Array.from({ length: 4 }, async () => {
        const connection = client();
        await connection.connect();
        try {
          const result = await connection.query<{ finalize_day_picks: number }>("select finalize_day_picks(1)");
          return result.rows[0]?.finalize_day_picks ?? 0;
        } finally {
          await connection.end();
        }
      }),
    );
    expect(calls.reduce((sum, value) => sum + Number(value), 0)).toBe(1);
    const picks = await query<{ picks: number }>(
      `select picks from answer_pick_counts where prompt_fingerprint = 'fp' and entity_id = 'pokemon:a'`,
    );
    expect(picks.rows[0]?.picks).toBe(1);
    const again = await query<{ finalize_day_picks: number }>("select finalize_day_picks(1)");
    expect(again.rows[0]?.finalize_day_picks).toBe(0);
    const after = await query<{ picks: number }>(
      `select picks from answer_pick_counts where prompt_fingerprint = 'fp' and entity_id = 'pokemon:a'`,
    );
    expect(after.rows[0]?.picks).toBe(1);
  });

  it("rolls back a finalize that does not commit", async () => {
    await query(`insert into days (day, date, label) values (2, '2026-12-03', 'test')`);
    await query(
      `insert into day_prompts (day, idx, text, kind, noun, group_by, time_s, template_id, prompt_fingerprint)
       values (2, 0, 'Name a Pokémon', 'pokemon', 'Pokémon', 'pokemon', 20, 't', 'fp2')`,
    );
    await query(`insert into runs (player, day) values ($1, 2)`, [PLAYER]);
    await query(
      `insert into run_prompts (player, day, idx, started_at, locked_at, status, entity_id, points)
       values ($1, 2, 0, now(), now(), 'valid', 'pokemon:b', 8)`,
      [PLAYER],
    );
    await query("begin");
    await query("select finalize_day_picks(2)");
    await query("rollback");
    const day = await query<{ finalized: boolean }>("select finalized from days where day = 2");
    expect(day.rows[0]?.finalized).toBe(false);
    const picks = await query(`select 1 from answer_pick_counts where prompt_fingerprint = 'fp2'`);
    expect(picks.rowCount).toBe(0);
  });

  it("inserts one day when four bundles arrive together", async () => {
    const payload = {
      day: 9,
      date: "2026-12-10",
      label: "test",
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
          fingerprint: "fp9",
          answers: [
            {
              entityId: "pokemon:a",
              displayName: "A",
              points: 5,
              tier: "common",
              pull: false,
              weight: 1,
              aliases: [],
              card: null,
            },
          ],
        },
      ],
    };
    const results = await Promise.all(
      Array.from({ length: 4 }, async () => {
        const connection = client();
        await connection.connect();
        try {
          await connection.query("select insert_day_bundle($1::jsonb)", [JSON.stringify(payload)]);
          return "ok";
        } finally {
          await connection.end();
        }
      }),
    );
    expect(results).toEqual(["ok", "ok", "ok", "ok"]);
    const days = await query<{ count: string }>("select count(*) from days where day = 9");
    const prompts = await query<{ count: string }>("select count(*) from day_prompts where day = 9");
    const answers = await query<{ count: string }>("select count(*) from day_answer_values where day = 9");
    expect(Number(days.rows[0]?.count)).toBe(1);
    expect(Number(prompts.rows[0]?.count)).toBe(1);
    expect(Number(answers.rows[0]?.count)).toBe(1);
  });

  it("lets only one of two locks score the prompt", async () => {
    await query(`insert into days (day, date, label) values (3, '2026-12-04', 'test')`);
    await query(
      `insert into day_prompts (day, idx, text, kind, noun, group_by, time_s, template_id, prompt_fingerprint)
       values (3, 0, 'Name a Pokémon', 'pokemon', 'Pokémon', 'pokemon', 20, 't', 'fp3')`,
    );
    await query(`insert into runs (player, day) values ($1, 3)`, [PLAYER]);
    await query(
      `insert into run_prompts (player, day, idx, started_at) values ($1, 3, 0, now())`,
      [PLAYER],
    );
    const calls = await Promise.all(
      Array.from({ length: 2 }, async () => {
        const connection = client();
        await connection.connect();
        try {
          const result = await connection.query<{ lock_prompt_and_maybe_finish: { ok: boolean; status?: string } }>(
            `select lock_prompt_and_maybe_finish($1::uuid, 3, 0::smallint, 'valid', 'A', 'pokemon:a', 5::smallint, now(), 20000)`,
            [PLAYER],
          );
          return result.rows[0]?.lock_prompt_and_maybe_finish;
        } finally {
          await connection.end();
        }
      }),
    );
    const oks = calls.filter((row) => row?.ok === true);
    const already = calls.filter((row) => row?.ok === false);
    expect(oks).toHaveLength(1);
    expect(already).toHaveLength(1);
    const points = await query<{ points: number }>("select points from run_prompts where player = $1 and day = 3", [PLAYER]);
    expect(points.rows[0]?.points).toBe(5);
  });

  it("does not let public, anon, or authenticated execute the rpc functions", async () => {
    const functions = [
      "finalize_day_picks(integer)",
      "insert_day_bundle(jsonb)",
      "lock_prompt_and_maybe_finish(uuid, integer, smallint, text, text, text, smallint, timestamptz, integer)",
    ];
    for (const signature of functions) {
      for (const role of ["public", "anon", "authenticated"]) {
        const result = await query<{ allowed: boolean }>("select has_function_privilege($1, $2, 'execute') as allowed", [
          role,
          signature,
        ]);
        expect(result.rows[0]?.allowed).toBe(false);
      }
      const service = await query<{ allowed: boolean }>("select has_function_privilege('service_role', $1, 'execute') as allowed", [
        signature,
      ]);
      expect(service.rows[0]?.allowed).toBe(true);
    }
  });
});
