# PokeillionTCG

Seven prompts a day. The rarer the answer, the better the pull. Fill a 128-card Master Set.

PokeillionTCG is a fan project and is not affiliated with, endorsed by, or sponsored by Nintendo, Creatures Inc., GAME FREAK, or The Pokémon Company International. Pokémon and Pokémon TCG properties are trademarks of their respective owners. Card images, when shown, are provided for identification and commentary.

The in-app name lives in `src/config/app.ts` (`APP_NAME`). Title, share text, and `/api/config` all read that constant.

## What v1 includes

- One daily set of 7 prompts, the same for everyone, resetting at 00:00 UTC.
- A 20 second clock owned by the server.
- Anonymous trainer ids stored in `localStorage` under `pokeilliontcg.player`.
- Rarity from 0 to 30, with TCG tier names. A unique rarest answer is a One in a Pull worth 30. Ties do not award 30.
- A 128-card Master Set track.
- Cold-start answer values from a checked-in catalog snapshot. Historical picks are blended only when a future day is materialized. Today's published values never change mid-day.

Out of scope: multiplayer, unlimited mode, archive, accounts, ads, payments, push, and translations.

## Local setup

```bash
npm ci
npm test
npx tsc --noEmit
npm run build
npm run dev
```

Copy `.env.example` to `.env.local` when you want a database or a cron secret. `npm run dev` keeps state in memory and loads the reviewed days from `data/reviewed-days/` when Supabase credentials are absent. A production process refuses to boot without those credentials unless `ALLOW_MEMORY_STORE=1`.

`LAUNCH_DATE` (UTC `YYYY-MM-DD`, default `2026-12-02`) is day 1.

## Environment

| Name | Where | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | server | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | Service role key. Never expose this to the browser. |
| `CRON_SECRET` | server | Bearer token for `GET /api/cron/daily` |
| `LAUNCH_DATE` | server | UTC launch date used to number the daily |
| `ALLOW_MEMORY_STORE` | server | Set to `1` to allow the in-memory store when `NODE_ENV` is production. Without Supabase credentials, production refuses to boot. |

Every player route requires the header `x-daily-pull: 1` and a UUID v4 `player`. Responses send `Cache-Control: no-store`.

## Catalog refresh

Card data is snapshotted offline from the public Pokémon TCG dataset. Gameplay never calls a third-party API.

```bash
git clone --depth 1 https://github.com/PokemonTCG/pokemon-tcg-data.git /tmp/pokemon-tcg-data
npm run refresh-catalog -- --source /tmp/pokemon-tcg-data
```

The script writes `data/catalog/` (sets, cards, Pokémon, trainers, artists, aliases, `meta.json`). It does not download card images, set logos, official fonts, or type icons. Hand aliases live in `data/catalog/alias-overrides.json` and are kept across refreshes.

## Days

Prompts are templates plus catalog constraints. A day is kept only when it has 7 prompts, at least 4 kinds, 8 to 400 English answers each, a classic prompt, a modern prompt, and at least two easy prompts.

```bash
npm run preview-priors
npm run materialize-days
```

`preview-priors` prints tier histograms for a sample of templates. `materialize-days` writes 30 reviewed days to `data/reviewed-days/` and refreshes `data/prompt-templates.json`. Read `data/reviewed-days/overview.json` before shipping a new queue. Weak prompts should be dropped in `src/engine/templates.ts`, not patched by hand inside a day file.

The daily cron finalizes yesterday's valid picks, then makes sure today and the next 14 days exist. Reviewed days are used first. A generated day is inserted only when no reviewed day is waiting for that number.

## Supabase

Apply `supabase/migrations/20261202120000_init.sql` to a Postgres database. The SQL enables row level security and grants nothing to `anon` or `authenticated`. The service role may execute three functions:

- `lock_prompt_and_maybe_finish` locks one prompt and, on the seventh lock, updates the streak.
- `insert_day_bundle` inserts a day, its prompts, and its answer values in one transaction. A second insert of the same day does nothing.
- `finalize_day_picks` claims the day before it adds pick counts, so two overlapping calls cannot double-count.

The Next.js server uses the service role key and never sends it to the client.

This repository does not provision a Supabase project.

## Vercel

1. Import the repo and set the environment variables above.
2. `vercel.json` schedules `/api/cron/daily` at `0 0 * * *` (00:00 UTC). Vercel sends `Authorization: Bearer $CRON_SECRET`.
3. Deploy. Card images load in the browser from `images.pokemontcg.io` and `images.scrydex.com`. If those hosts are blocked, the reveal falls back to a tier tile and the game stays playable.

This repository does not deploy itself.

## Tests

`npm test` runs the engine, the 30 reviewed days, and the API suite. The API tests use an in-memory store, so CI does not need Supabase. `npm test` should report zero skipped tests.
