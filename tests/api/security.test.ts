import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as answerRoute } from "@/app/api/answer/route";
import { GET as answersRoute } from "@/app/api/answers/route";
import { GET as cronRoute } from "@/app/api/cron/daily/route";
import { POST as startRoute } from "@/app/api/start/route";
import { GET as todayRoute } from "@/app/api/today/route";
import { API_HEADER, API_HEADER_VALUE } from "@/config/app";
import { MAX_REJECTED_ATTEMPTS } from "@/server/http";
import type { StoredDay } from "@/engine/materialize";
import type { NamedEntity } from "@/engine/match";
import { MemoryStore } from "@/server/memory-store";
import { setRuntime, getRuntime, type Runtime } from "@/server/runtime";
import type { LockArgs, LockResult } from "@/server/store";

const LAUNCH = "2026-12-02";
const DAY1 = Date.parse("2026-12-02T12:00:00.000Z");
const DAY2 = Date.parse("2026-12-03T00:10:00.000Z");

class TrustingStore extends MemoryStore {
  lastLock: LockArgs | null = null;

  override async lockPrompt(args: LockArgs): Promise<LockResult> {
    this.lastLock = args;
    const row = await this.getPrompt(args.player, args.day, args.idx);
    return super.lockPrompt({ ...args, now: row?.startedAt ?? args.now });
  }
}

function fixture(): StoredDay {
  return {
    day: 1,
    date: "2026-12-02",
    label: "Mega Evolution era",
    reviewed: true,
    prompts: [
      {
        idx: 0,
        text: "Name a Grass-type Stage 2 Pokémon",
        kind: "pokemon",
        noun: "Pokémon",
        groupBy: "pokemon",
        time: 20,
        templateId: "fixture-0",
        fingerprint: "fp-0",
        answers: [
          {
            entityId: "pokemon:venusaur",
            displayName: "Venusaur",
            points: 18,
            tier: "rr",
            pull: false,
            weight: 10,
            aliases: ["venusaur"],
            card: null,
          },
          {
            entityId: "pokemon:charizard",
            displayName: "Charizard",
            points: 8,
            tier: "uncommon",
            pull: false,
            weight: 4,
            aliases: [],
            card: null,
          },
        ],
      },
      {
        idx: 1,
        text: "Name a second Pokémon",
        kind: "pokemon",
        noun: "Pokémon",
        groupBy: "pokemon",
        time: 20,
        templateId: "fixture-1",
        fingerprint: "fp-1",
        answers: [
          {
            entityId: "pokemon:pikachu",
            displayName: "Pikachu",
            points: 5,
            tier: "common",
            pull: false,
            weight: 2,
            aliases: [],
            card: null,
          },
        ],
      },
    ],
  };
}

const catalog: NamedEntity[] = [
  { id: "pokemon:venusaur", name: "Venusaur", kind: "pokemon", aliases: ["venusaur"] },
  { id: "pokemon:charizard", name: "Charizard", kind: "pokemon", aliases: [] },
];

let now = DAY1;

function useStore(store: MemoryStore): void {
  const runtime: Runtime = {
    now: () => now,
    launchDate: LAUNCH,
    store,
    catalog,
    reviewedDays: () => [fixture()],
    generateDay: () => null,
  };
  setRuntime(runtime);
}

async function call(handler: (req: Request) => Promise<Response>, url: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has(API_HEADER)) headers.set(API_HEADER, API_HEADER_VALUE);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await handler(new Request(url, { ...init, headers }));
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
    cache: response.headers.get("cache-control"),
  };
}

describe("request limits and auth", () => {
  let store: MemoryStore;
  const player = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

  beforeEach(async () => {
    now = DAY1;
    process.env.CRON_SECRET = "cron-test";
    delete process.env.ALLOW_MEMORY_STORE;
    store = new MemoryStore();
    await store.insertDay(fixture());
    useStore(store);
  });

  it("rejects an oversized JSON body", async () => {
    const response = await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0, pad: "x".repeat(3000) }),
    });
    expect(response.status).toBe(413);
    expect(response.body).toEqual({ error: "payload too large" });
    expect(response.cache).toBe("no-store");
  });

  it("rejects an answer longer than 64 characters before matching", async () => {
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    const response = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0, answer: "v".repeat(65), final: true, sure: false }),
    });
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "bad request" });
    expect(response.cache).toBe("no-store");
    expect(await store.getAttempts(player, 1, 0)).toHaveLength(0);
  });

  it("stops storing rejected attempts after 30", async () => {
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    for (let n = 0; n < 30; n += 1) {
      await store.addAttempt({
        player,
        day: 1,
        idx: 0,
        normalized: `miss-${n}`,
        entityId: null,
        rejected: true,
      });
    }
    const response = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0, answer: "zzzznotapokemon", final: true, sure: false }),
    });
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("unknown");
    expect(await store.getAttempts(player, 1, 0)).toHaveLength(30);
  });

  it("returns 401 for cron when CRON_SECRET is unset", async () => {
    delete process.env.CRON_SECRET;
    const response = await call(cronRoute, "http://localhost/api/cron/daily", {
      headers: { authorization: "Bearer cron-test" },
    });
    expect(response.status).toBe(401);
    expect(response.cache).toBe("no-store");
  });

  it("returns 409 when a GET still carries yesterday", async () => {
    now = DAY2;
    const response = await call(todayRoute, `http://localhost/api/today?player=${player}&day=1`);
    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: "A new day started. Reload." });
  });

  it("rejects a start that skips ahead of the open prompt", async () => {
    const response = await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 1 }),
    });
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "bad idx" });
    expect(await store.getPrompt(player, 1, 1)).toBeNull();
  });

  it("hides answers until that prompt is locked", async () => {
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    expect(await store.getPrompt(player, 1, 0)).toMatchObject({ lockedAt: null });
    const response = await call(answersRoute, `http://localhost/api/answers?player=${player}&idx=0`);
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "not finished" });
  });

  it("does not fuzzy-match when sure is true", async () => {
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    const response = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0, answer: "venasaur", final: true, sure: true }),
    });
    expect(response.body.status).not.toBe("typo");
    expect(response.body.status).not.toBe("valid");
  });

  it("rejects a confirmation entity that the answer text did not match", async () => {
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    const response = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      body: JSON.stringify({
        player,
        day: 1,
        idx: 0,
        answer: "Venusaur",
        entityId: "pokemon:charizard",
        final: true,
        sure: true,
      }),
    });
    expect(response.body).toMatchObject({ status: "invalid", retry: true });
    expect((await store.getPrompt(player, 1, 0))?.lockedAt).toBeNull();
  });

  it("locks a timed-out confirmation before accepting the entity", async () => {
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    now += 20_000;
    const response = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      body: JSON.stringify({
        player,
        day: 1,
        idx: 0,
        answer: "Venusaur",
        entityId: "pokemon:venusaur",
        final: true,
        sure: true,
      }),
    });
    expect(response.body).toEqual({ status: "timeout", retry: false, points: 0, tier: "miss", pull: false });
    const row = await store.getPrompt(player, 1, 0);
    expect(row?.status).toBe("timeout");
    expect(row?.lockedAt).not.toBeNull();
    expect(row?.points).toBe(0);
  });

  it("logs handler failures and still returns JSON", async () => {
    const boom = new MemoryStore();
    await boom.insertDay(fixture());
    boom.getDay = () => Promise.reject(new Error("boom"));
    useStore(boom);
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await call(todayRoute, `http://localhost/api/today?player=${player}`);
    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: "server error" });
    expect(response.cache).toBe("no-store");
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("times out in the handler even when the store would accept a valid lock", async () => {
    const trusting = new TrustingStore();
    await trusting.insertDay(fixture());
    useStore(trusting);
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    now += 20_000;
    const response = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0, answer: "Venusaur", final: true, sure: true }),
    });
    expect(response.body).toEqual({ status: "timeout", retry: false, points: 0, tier: "miss", pull: false });
    expect(trusting.lastLock?.status).toBe("timeout");
  });

  it("times out inside the lock even if the caller marks the answer valid", async () => {
    const started = Date.parse("2026-12-02T12:00:00.000Z");
    await store.startPrompt(player, 1, 0, started);
    const locked = await store.lockPrompt({
      player,
      day: 1,
      idx: 0,
      now: started + 20_000,
      status: "valid",
      rawAnswer: "Venusaur",
      entityId: "pokemon:venusaur",
      points: 18,
    });
    expect(locked).toMatchObject({ ok: true, status: "timeout", points: 0 });
  });

  it("confirms a typo by the suggested entity id", async () => {
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    const response = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      body: JSON.stringify({
        player,
        day: 1,
        idx: 0,
        answer: "venasaur",
        entityId: "pokemon:venusaur",
        final: true,
        sure: true,
      }),
    });
    expect(response.body).toMatchObject({ status: "valid", groupName: "Venusaur", points: 18 });
    expect(await store.getPrompt(player, 1, 0)).toMatchObject({
      status: "valid",
      entityId: "pokemon:venusaur",
      points: 18,
    });
  });

  it("confirms one ambiguous chip by its entity id", async () => {
    const day = fixture();
    day.prompts[0] = {
      idx: 0,
      text: "Name a Professor",
      kind: "trainer",
      noun: "Trainer",
      groupBy: "trainer",
      time: 20,
      templateId: "professors",
      fingerprint: "professors",
      answers: [
        {
          entityId: "trainer:oak",
          displayName: "Professor Oak",
          points: 8,
          tier: "uncommon",
          pull: false,
          weight: 2,
          aliases: [],
          card: null,
        },
        {
          entityId: "trainer:elm",
          displayName: "Professor Elm",
          points: 12,
          tier: "rare",
          pull: false,
          weight: 1,
          aliases: [],
          card: null,
        },
      ],
    };
    const local = new MemoryStore();
    await local.insertDay(day);
    useStore(local);
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    const response = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      body: JSON.stringify({
        player,
        day: 1,
        idx: 0,
        answer: "professor",
        entityId: "trainer:oak",
        final: true,
        sure: true,
      }),
    });
    expect(response.body).toMatchObject({ status: "valid", groupName: "Professor Oak", points: 8 });
    expect(await local.getPrompt(player, 1, 0)).toMatchObject({ entityId: "trainer:oak", points: 8 });
  });

  it("stops recording rejected confirms after 30 attempts", async () => {
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    for (let index = 0; index < MAX_REJECTED_ATTEMPTS; index += 1) {
      await store.addAttempt({
        player,
        day: 1,
        idx: 0,
        normalized: `miss-${index}`,
        entityId: "pokemon:mewtwo",
        rejected: true,
      });
    }
    const response = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      body: JSON.stringify({
        player,
        day: 1,
        idx: 0,
        answer: "Venusaur",
        entityId: "pokemon:mewtwo",
        final: true,
        sure: true,
      }),
    });
    expect(response.body).toMatchObject({ status: "invalid", retry: true });
    expect(await store.getAttempts(player, 1, 0)).toHaveLength(MAX_REJECTED_ATTEMPTS);
  });

  it("confirms the entity id instead of a lookalike name", async () => {
    await call(startRoute, "http://localhost/api/start", {
      method: "POST",
      body: JSON.stringify({ player, day: 1, idx: 0 }),
    });
    const response = await call(answerRoute, "http://localhost/api/answer", {
      method: "POST",
      body: JSON.stringify({
        player,
        day: 1,
        idx: 0,
        answer: "Venusaur",
        entityId: "pokemon:mewtwo",
        final: true,
        sure: true,
      }),
    });
    expect(response.body).toMatchObject({ status: "invalid", retry: true });
  });

  it("refuses the in-memory store in production unless it is explicitly allowed", () => {
    const env = process.env as { NODE_ENV?: string };
    const previous = env.NODE_ENV;
    env.NODE_ENV = "production";
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.ALLOW_MEMORY_STORE;
    setRuntime(null);
    expect(() => getRuntime()).toThrow(/SUPABASE_URL/);
    env.NODE_ENV = previous;
    setRuntime(null);
  });
});
