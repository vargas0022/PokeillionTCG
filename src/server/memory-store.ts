import fs from "node:fs";
import path from "node:path";
import { PROMPT_MS } from "@/config/app";
import type { StoredDay } from "@/engine/materialize";
import { earnedBadgeIds, nextStreak } from "@/engine/streaks";
import type {
  AttemptRow,
  GameStore,
  LockArgs,
  LockResult,
  PlayerRow,
  PromptRow,
  RunRow,
} from "@/server/store";

function promptKey(player: string, day: number, idx: number): string {
  return `${player}:${day}:${idx}`;
}

export class MemoryStore implements GameStore {
  private players = new Map<string, PlayerRow>();
  private days = new Map<number, StoredDay>();
  private finalized = new Set<number>();
  private runs = new Map<string, RunRow>();
  private prompts = new Map<string, PromptRow>();
  private attempts: AttemptRow[] = [];
  private picks = new Map<string, number>();
  private tails = new Map<string, Promise<void>>();

  static fromReviewedDir(dir = path.join(process.cwd(), "data", "reviewed-days")): MemoryStore {
    const store = new MemoryStore();
    if (!fs.existsSync(dir)) return store;
    for (const file of fs.readdirSync(dir)) {
      if (!/^day-\d+\.json$/.test(file)) continue;
      const day = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as StoredDay;
      store.days.set(day.day, day);
    }
    return store;
  }

  private exclusive<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    const run = prev.then(() => fn(), () => fn());
    this.tails.set(
      key,
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  }

  async upsertPlayer(id: string): Promise<PlayerRow> {
    const existing = this.players.get(id);
    if (existing) return existing;
    const created: PlayerRow = {
      id,
      createdAt: Date.now(),
      played: 0,
      best: 0,
      sumTotals: 0,
      streak: 0,
      bestStreak: 0,
      lastFinishedDay: null,
      earnedBadges: [],
    };
    this.players.set(id, created);
    return created;
  }

  async getPlayer(id: string): Promise<PlayerRow | null> {
    return this.players.get(id) ?? null;
  }

  async insertDay(day: StoredDay): Promise<void> {
    if (!this.days.has(day.day)) this.days.set(day.day, day);
  }

  async hasDay(day: number): Promise<boolean> {
    return this.days.has(day);
  }

  async getDay(day: number): Promise<StoredDay | null> {
    return this.days.get(day) ?? null;
  }

  async countRuns(day: number): Promise<number> {
    let count = 0;
    for (const run of this.runs.values()) if (run.day === day) count += 1;
    return count;
  }

  async getRun(player: string, day: number): Promise<RunRow | null> {
    return this.runs.get(`${player}:${day}`) ?? null;
  }

  async ensureRun(player: string, day: number, startedAt: number): Promise<RunRow> {
    const key = `${player}:${day}`;
    return this.exclusive(key, () => {
      const existing = this.runs.get(key);
      if (existing) return existing;
      const created: RunRow = { player, day, startedAt, finishedAt: null, total: null };
      this.runs.set(key, created);
      return created;
    });
  }

  async getPrompts(player: string, day: number): Promise<PromptRow[]> {
    const rows: PromptRow[] = [];
    for (const row of this.prompts.values()) {
      if (row.player === player && row.day === day) rows.push(row);
    }
    rows.sort((a, b) => a.idx - b.idx);
    return rows;
  }

  async getPrompt(player: string, day: number, idx: number): Promise<PromptRow | null> {
    return this.prompts.get(promptKey(player, day, idx)) ?? null;
  }

  async startPrompt(player: string, day: number, idx: number, startedAt: number): Promise<PromptRow> {
    const key = promptKey(player, day, idx);
    return this.exclusive(key, () => {
      const existing = this.prompts.get(key);
      if (existing) return existing;
      const created: PromptRow = {
        player,
        day,
        idx,
        startedAt,
        lockedAt: null,
        status: null,
        rawAnswer: null,
        entityId: null,
        points: null,
      };
      this.prompts.set(key, created);
      return created;
    });
  }

  async getAttempts(player: string, day: number, idx: number): Promise<AttemptRow[]> {
    return this.attempts.filter((attempt) => attempt.player === player && attempt.day === day && attempt.idx === idx);
  }

  async addAttempt(attempt: AttemptRow): Promise<void> {
    this.attempts.push(attempt);
  }

  async lockPrompt(args: LockArgs): Promise<LockResult> {
    const key = promptKey(args.player, args.day, args.idx);
    return this.exclusive(key, () => {
      const row = this.prompts.get(key);
      if (!row) return { ok: false, reason: "not_started" };
      if (row.lockedAt != null) return { ok: false, reason: "already", row };
      const expired = args.now >= row.startedAt + PROMPT_MS;
      const status = expired || args.status === "timeout" ? "timeout" : "valid";
      const points = status === "timeout" ? 0 : args.points;
      row.lockedAt = args.now;
      row.status = status;
      row.rawAnswer = args.rawAnswer;
      row.entityId = status === "timeout" ? null : args.entityId;
      row.points = points;
      const finished = this.finishIfComplete(args.player, args.day, args.now);
      return { ok: true, status, points, finished };
    });
  }

  private finishIfComplete(playerId: string, day: number, now: number): boolean {
    const prompts = [...this.prompts.values()].filter((row) => row.player === playerId && row.day === day);
    if (prompts.length < 7 || prompts.some((row) => row.lockedAt == null)) return false;
    const run = this.runs.get(`${playerId}:${day}`);
    if (!run || run.finishedAt != null) return false;
    const total = prompts.reduce((sum, row) => sum + (row.points ?? 0), 0);
    run.finishedAt = now;
    run.total = total;
    const player = this.players.get(playerId);
    if (!player) return true;
    const next = nextStreak(
      { streak: player.streak, bestStreak: player.bestStreak, lastFinishedDay: player.lastFinishedDay },
      day,
    );
    if (next.changed) {
      player.played += 1;
      player.sumTotals += total;
      player.best = Math.max(player.best, total);
      player.streak = next.streak;
      player.bestStreak = next.bestStreak;
      player.lastFinishedDay = day;
      player.earnedBadges = earnedBadgeIds(player.bestStreak);
    }
    return true;
  }

  async finalizeDay(day: number): Promise<number> {
    return this.exclusive(`finalize:${day}`, () => {
      if (this.finalized.has(day) || !this.days.has(day)) return 0;
      const stored = this.days.get(day)!;
      const counts = new Map<string, number>();
      for (const row of this.prompts.values()) {
        if (row.day !== day || row.status !== "valid" || !row.entityId) continue;
        const prompt = stored.prompts.find((entry) => entry.idx === row.idx);
        if (!prompt) continue;
        const key = `${prompt.fingerprint}:${row.entityId}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      for (const [key, count] of counts) {
        this.picks.set(key, (this.picks.get(key) ?? 0) + count);
      }
      this.finalized.add(day);
      return counts.size;
    });
  }

  async getPickCount(fingerprint: string, entityId: string): Promise<number> {
    return this.picks.get(`${fingerprint}:${entityId}`) ?? 0;
  }

  async getPicks(fingerprint: string): Promise<Record<string, number>> {
    const prefix = `${fingerprint}:`;
    const picks: Record<string, number> = {};
    for (const [key, count] of this.picks) {
      if (!key.startsWith(prefix)) continue;
      picks[key.slice(prefix.length)] = count;
    }
    return picks;
  }
}
