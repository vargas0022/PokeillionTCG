import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { GET as answersRoute } from "@/app/api/answers/route";
import { POST as answerRoute } from "@/app/api/answer/route";
import { GET as configRoute } from "@/app/api/config/route";
import { GET as cronGet, POST as cronPost } from "@/app/api/cron/daily/route";
import { POST as startRoute } from "@/app/api/start/route";
import { GET as summaryRoute } from "@/app/api/summary/route";
import { GET as todayRoute } from "@/app/api/today/route";
import { GET as unknownRoute } from "@/app/api/[...unknown]/route";
import { API_HEADER, API_HEADER_VALUE, APP_NAME, CARD_ATTRIBUTION } from "@/config/app";
import type { StoredDay } from "@/engine/materialize";
import type { NamedEntity } from "@/engine/match";
import { MemoryStore } from "@/server/memory-store";
import { setRuntime, type Runtime } from "@/server/runtime";

const LAUNCH = "2026-12-02";
const DAY1 = Date.parse("2026-12-02T12:00:00.000Z");
const DAY2 = Date.parse("2026-12-03T00:10:00.000Z");

let now = DAY1;
let store: MemoryStore;

function fixture(day: number, date: string): StoredDay {
  return {
    day,
    date,
    label: "Mega Evolution era",
    reviewed: true,
    prompts: Array.from({ length: 7 }, (_, idx) => ({
      idx,
      text: idx === 0 ? "Name a Grass-type Stage 2 Pokémon" : `Name a Pokémon number ${idx}`,
      kind: "pokemon",
      noun: "Pokémon",
      groupBy: "pokemon" as const,
      time: 20,
      templateId: `fixture-${idx}`,
      fingerprint: `fp-${idx}`,
      answers: [
        {
          entityId: idx === 0 ? "pokemon:venusaur" : `pokemon:mon-${idx}`,
          displayName: idx === 0 ? "Venusaur" : `Mon ${idx}`,
          points: 18,
          tier: "rr" as const,
          pull: false,
          weight: 10,
          aliases: idx === 0 ? ["venusaur"] : [],
          card:
            idx === 0
              ? {
                  name: "Venusaur ex",
                  set: "151",
                  setId: "sv3pt5",
                  number: "3",
                  artist: "5ban Graphics",
                  image: "https://images.pokemontcg.io/sv3pt5/3_hires.png",
                }
              : null,
        },
        {
          entityId: idx === 0 ? "pokemon:vileplume" : `pokemon:alt-${idx}`,
          displayName: idx === 0 ? "Vileplume" : `Alt ${idx}`,
          points: 30,
          tier: "pull" as const,
          pull: true,
          weight: 1,
          aliases: [],
          card: null,
        },
      ],
    })),
  };
}

function catalog(): NamedEntity[] {
  const rows: NamedEntity[] = [
    { id: "pokemon:venusaur", name: "Venusaur", kind: "pokemon", aliases: ["venusaur"] },
    { id: "pokemon:vileplume", name: "Vileplume", kind: "pokemon", aliases: [] },
    { id: "pokemon:charizard", name: "Charizard", kind: "pokemon", aliases: [] },
  ];
  for (let idx = 1; idx <= 6; idx += 1) {
    rows.push({ id: `pokemon:mon-${idx}`, name: `Mon ${idx}`, kind: "pokemon", aliases: [] });
    rows.push({ id: `pokemon:alt-${idx}`, name: `Alt ${idx}`, kind: "pokemon", aliases: [] });
  }
  return rows;
}

function useRuntime(nextStore: MemoryStore, reviewed: StoredDay[]): void {
  const runtime: Runtime = {
    now: () => now,
    launchDate: LAUNCH,
    store: nextStore,
    catalog: catalog(),
    reviewedDays: () => reviewed,
    generateDay: () => null,
  };
  setRuntime(runtime);
}

beforeEach(async () => {
  now = DAY1;
  process.env.CRON_SECRET = "cron-test";
  store = new MemoryStore();
  await store.insertDay(fixture(1, "2026-12-02"));
  await store.insertDay(fixture(2, "2026-12-03"));
  useRuntime(store, [fixture(1, "2026-12-02"), fixture(2, "2026-12-03")]);
});

async function call(
  handler: (req: Request) => Promise<Response> | Response,
  url: string,
  init: RequestInit = {},
): Promise<{ status: number; body: Record<string, unknown>; cache: string | null }> {
  const headers = new Headers(init.headers);
  if (!headers.has("content-type") && init.body) headers.set("content-type", "application/json");
  const response = await handler(new Request(url, { ...init, headers }));
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
    cache: response.headers.get("cache-control"),
  };
}

function withPlayer(player: string, header = true): HeadersInit {
  return header
    ? { [API_HEADER]: API_HEADER_VALUE, "content-type": "application/json" }
    : { "content-type": "application/json" };
}

describe("api routes", () => {
  it("rejects a missing header, a bad player id, and an unknown route", async () => {
    const player = crypto.randomUUID();
    const missing = await call(todayRoute, `http://localhost/api/today?player=${player}`);
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({ error: "bad request" });
    expect(missing.cache).toBe("no-store");

    const bad = await call(todayRoute, "http://localhost/api/today?player=nope", { headers: withPlayer("nope") });
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: "bad player id" });

    const notV4 = await call(
      todayRoute,
      "http://localhost/api/today?player=11111111-1111-1111-1111-111111111111",
      { headers: withPlayer("11111111-1111-1111-1111-111111111111") },
    );
    expect(notV4.status).toBe(400);

    const unknown = await call(unknownRoute, "http://localhost/api/nope");
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({ error: "not found" });
    expect(unknown.cache).toBe("no-store");
  });

  it("serves config without ads or payments", async () => {
    const player = crypto.randomUUID();
    const response = await call(configRoute, `http://localhost/api/config?player=${player}`, {
      headers: withPlayer(player),
    });
    expect(response.status).toBe(200);
    expect(response.cache).toBe("no-store");
    expect(response.body.name).toBe(APP_NAME);
    expect(response.body.reset).toBe("00:00 UTC");
    expect(response.body).not.toHaveProperty("ads");
    expect(response.body).not.toHaveProperty("payments");
  });

  it("starts a clock, suggests a typo, confirms it, and never resets the timer", async () => {
    const player = crypto.randomUUID();
    const first = await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    expect(first.status).toBe(200);
    expect(first.cache).toBe("no-store");
    expect(first.body.text).toBe("Name a Grass-type Stage 2 Pokémon");
    expect(first.body.remainingMs).toBe(20_000);
    expect(await store.countRuns(1)).toBe(1);

    now += 3_000;
    const typo = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0, answer: "venasaur", final: true, sure: false }),
    });
    expect(typo.body).toMatchObject({
      status: "typo",
      name: "Venusaur",
      entityId: "pokemon:venusaur",
      retry: true,
      remainingMs: 17_000,
    });

    now += 2_000;
    const again = await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    expect(again.body.remainingMs).toBe(15_000);
    expect(again.body.remainingMs).toBeLessThan(Number(first.body.remainingMs));

    const confirmed = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0, answer: "Venusaur", final: true, sure: true }),
    });
    expect(confirmed.body).toMatchObject({
      status: "valid",
      retry: false,
      points: 18,
      tier: "rr",
      pull: false,
      groupName: "Venusaur",
    });
    const card = confirmed.body.card as { image: string; attribution: string };
    expect(card.image).toContain("images.pokemontcg.io");
    expect(card.attribution).toBe(CARD_ATTRIBUTION);
    expect(await store.countRuns(1)).toBe(1);
  });

  it("confirms a typo that is still invalid, then accepts a real answer", async () => {
    const player = crypto.randomUUID();
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    const typo = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0, answer: "charzard", final: true, sure: false }),
    });
    expect(typo.body).toMatchObject({ status: "typo", name: "Charizard", entityId: "pokemon:charizard" });
    const invalid = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0, answer: "Charizard", final: true, sure: true }),
    });
    expect(invalid.body).toMatchObject({ status: "invalid", retry: true });
    const valid = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0, answer: "Venusaur", final: true, sure: false }),
    });
    expect(valid.body).toMatchObject({ status: "valid", points: 18 });
  });

  it("times out a valid name once the server clock hits zero", async () => {
    const player = crypto.randomUUID();
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    now += 20_000;
    const timed = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0, answer: "Venusaur", final: true, sure: true }),
    });
    expect(timed.status).toBe(200);
    expect(timed.body).toEqual({ status: "timeout", retry: false, points: 0, tier: "miss", pull: false });
  });

  it("lets only one of two parallel answers lock the prompt", async () => {
    const player = crypto.randomUUID();
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    const body = JSON.stringify({ player, day: 1, idx: 0, answer: "Venusaur", final: true, sure: true });
    const [first, second] = await Promise.all([
      call(answerRoute, "http://localhost/api/answer", { method: "POST", headers: withPlayer(player), body }),
      call(answerRoute, "http://localhost/api/answer", { method: "POST", headers: withPlayer(player), body }),
    ]);
    const statuses = [first.body.status, second.body.status].sort();
    expect(statuses).toEqual(["already", "valid"]);
    const today = await call(todayRoute, `http://localhost/api/today?player=${player}`, { headers: withPlayer(player) });
    const results = today.body.results as { points: number }[];
    expect(results).toHaveLength(1);
    expect(results[0]?.points).toBe(18);
  });

  it("finishes a day once, writes the summary, and refuses a replay", async () => {
    const player = crypto.randomUUID();
    const early = await call(summaryRoute, `http://localhost/api/summary?player=${player}`, { headers: withPlayer(player) });
    expect(early.status).toBe(400);
    expect(early.body).toEqual({ error: "not finished" });

    for (let idx = 0; idx < 7; idx += 1) {
      const started = await call(startRoute, "http://localhost/api/start", {
        method: "POST",
        headers: withPlayer(player),
        body: JSON.stringify({ player, day: 1, idx }),
      });
      expect(started.status).toBe(200);
      const answer = idx === 0 ? "Venusaur" : `Mon ${idx}`;
      const locked = await call(answerRoute, "http://localhost/api/answer", {
        method: "POST",
        headers: withPlayer(player),
        body: JSON.stringify({ player, day: 1, idx, answer, final: true, sure: true }),
      });
      expect(locked.body.status).toBe("valid");
    }

    const summary = await call(summaryRoute, `http://localhost/api/summary?player=${player}`, { headers: withPlayer(player) });
    expect(summary.status).toBe(200);
    expect(summary.cache).toBe("no-store");
    expect(summary.body.total).toBe(126);
    expect(summary.body.players).toBe(1);
    expect(summary.body.streak).toEqual({ streak: 1, best: 1 });
    expect(summary.body.stats).toEqual({ played: 1, avg: 126, best: 126 });
    expect(String(summary.body.share)).toContain(`${APP_NAME} #1  126/128`);
    expect((summary.body.results as unknown[]).length).toBe(7);

    const replay = await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    expect(replay.body).toMatchObject({ status: "already", done: true });
    const again = await call(summaryRoute, `http://localhost/api/summary?player=${player}`, { headers: withPlayer(player) });
    expect(again.body.total).toBe(126);
    expect(again.body.stats).toEqual({ played: 1, avg: 126, best: 126 });
    expect(again.body.streak).toEqual({ streak: 1, best: 1 });

    now = DAY2;
    for (let idx = 0; idx < 7; idx += 1) {
      await call(startRoute, "http://localhost/api/start", {
        method: "POST",
        headers: withPlayer(player),
        body: JSON.stringify({ player, day: 2, idx }),
      });
      const answer = idx === 0 ? "Venusaur" : `Mon ${idx}`;
      await call(answerRoute, "http://localhost/api/answer", {
        method: "POST",
        headers: withPlayer(player),
        body: JSON.stringify({ player, day: 2, idx, answer, final: true, sure: true }),
      });
    }
    const next = await call(summaryRoute, `http://localhost/api/summary?player=${player}`, { headers: withPlayer(player) });
    expect(next.body.streak).toEqual({ streak: 2, best: 2 });
    expect((next.body.badge as { worn: string }).worn).toBe("poke-ball");
    expect(next.body.stats).toMatchObject({ played: 2 });
  });

  it("returns 409 when the request still carries yesterday", async () => {
    const player = crypto.randomUUID();
    now = DAY2;
    const response = await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: "A new day started. Reload." });
    expect(response.cache).toBe("no-store");
  });

  it("hides the answer list until the prompt is locked", async () => {
    const player = crypto.randomUUID();
    const blocked = await call(answersRoute, `http://localhost/api/answers?player=${player}&idx=0`, {
      headers: withPlayer(player),
    });
    expect(blocked.status).toBe(400);
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0, answer: "Vileplume", final: true, sure: true }),
    });
    const reveal = await call(answersRoute, `http://localhost/api/answers?player=${player}&idx=0`, {
      headers: withPlayer(player),
    });
    expect(reveal.status).toBe(200);
    expect(reveal.cache).toBe("no-store");
    expect(reveal.body.yours).toMatchObject({ answer: "Vileplume", points: 30, tier: "pull", pull: true });
    expect(Array.isArray(reveal.body.top)).toBe(true);
  });

  it("finalizes yesterday once and ensures today from the reviewed queue", async () => {
    const local = new MemoryStore();
    await local.insertDay(fixture(1, "2026-12-02"));
    now = DAY1;
    useRuntime(local, [fixture(1, "2026-12-02"), fixture(2, "2026-12-03")]);
    const player = crypto.randomUUID();
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      headers: withPlayer(player),
      body: JSON.stringify({ player, day: 1, idx: 0, answer: "Venusaur", final: true, sure: true }),
    });
    now = DAY2;
    const denied = await call(cronGet, "http://localhost/api/cron/daily", {
      headers: { authorization: "Bearer nope" },
    });
    expect(denied.status).toBe(401);
    expect(denied.cache).toBe("no-store");

    const first = await call(cronPost, "http://localhost/api/cron/daily", {
      method: "POST",
      headers: { authorization: "Bearer cron-test" },
    });
    expect(first.status).toBe(200);
    expect(first.body.finalized).toEqual([1]);
    expect(first.body.ensured).toEqual([2]);
    expect(await local.getPickCount("fp-0", "pokemon:venusaur")).toBe(1);

    const second = await call(cronGet, "http://localhost/api/cron/daily", {
      headers: { authorization: "Bearer cron-test" },
    });
    expect(second.body.finalized).toEqual([]);
    expect(second.body.ensured).toEqual([]);
    expect(await local.getPickCount("fp-0", "pokemon:venusaur")).toBe(1);
    expect(await local.hasDay(2)).toBe(true);
  });

  it("keeps the migration ready for a transactional lock and private tables", () => {
    const sql = fs.readFileSync(path.join(process.cwd(), "supabase/migrations/20261202120000_init.sql"), "utf8");
    expect(sql).toContain("locked_at is null");
    expect(sql).toContain("last_finished_day");
    expect(sql).toContain("enable row level security");
    expect(sql).toContain("revoke all on table public.players from anon, authenticated");
    expect(sql).toContain("lock_prompt_and_maybe_finish");
    expect(sql).toMatch(/interval '1 millisecond'/);
  });
});
