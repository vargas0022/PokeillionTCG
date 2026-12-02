-- Roles exist on Supabase. Create them here so a plain Postgres can apply this file.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end
$$;

-- PokeillionTCG v1 schema.
-- Player ids are client-generated UUID v4 values, so the primary key is the
-- anonymous id itself rather than a database identity sequence.
-- The API uses the service role. RLS is on and no policies are granted to
-- anon or authenticated, so the Data API cannot read these tables.

create table public.players (
  id uuid primary key,
  created_at timestamptz not null default now(),
  played integer not null default 0,
  best integer not null default 0,
  sum_totals bigint not null default 0,
  streak integer not null default 0,
  best_streak integer not null default 0,
  last_finished_day integer,
  earned_badges text[] not null default '{}',
  constraint players_played_nonnegative check (played >= 0),
  constraint players_best_nonnegative check (best >= 0),
  constraint players_streak_nonnegative check (streak >= 0),
  constraint players_best_streak_nonnegative check (best_streak >= 0)
);

create table public.days (
  day integer primary key,
  date date not null unique,
  label text not null,
  created_at timestamptz not null default now(),
  rarity_frozen boolean not null default true,
  finalized boolean not null default false,
  finalized_at timestamptz,
  reviewed boolean not null default true,
  constraint days_day_positive check (day > 0)
);

create table public.day_prompts (
  day integer not null references public.days (day),
  idx smallint not null,
  text text not null,
  kind text not null,
  noun text not null,
  group_by text not null,
  time_s smallint not null default 20,
  template_id text not null,
  prompt_fingerprint text not null,
  primary key (day, idx),
  constraint day_prompts_idx_range check (idx between 0 and 6),
  constraint day_prompts_time_positive check (time_s > 0)
);

create table public.day_answer_values (
  day integer not null,
  idx smallint not null,
  entity_id text not null,
  display_name text not null,
  points smallint not null,
  tier text not null,
  pull boolean not null default false,
  weight numeric(14, 6) not null,
  representative_card jsonb,
  aliases text[] not null default '{}',
  primary key (day, idx, entity_id),
  foreign key (day, idx) references public.day_prompts (day, idx),
  constraint day_answer_values_points_range check (points between 0 and 30),
  constraint day_answer_values_tier check (tier in ('miss', 'common', 'uncommon', 'rare', 'rr', 'ir', 'sir', 'pull')),
  constraint day_answer_values_weight_positive check (weight > 0)
);

create table public.runs (
  player uuid not null references public.players (id),
  day integer not null references public.days (day),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  total integer,
  primary key (player, day)
);

create index runs_day_idx on public.runs (day);

create table public.run_prompts (
  player uuid not null,
  day integer not null,
  idx smallint not null,
  started_at timestamptz not null,
  locked_at timestamptz,
  status text,
  raw_answer text,
  entity_id text,
  points smallint,
  primary key (player, day, idx),
  foreign key (player, day) references public.runs (player, day),
  constraint run_prompts_idx_range check (idx between 0 and 6),
  constraint run_prompts_status check (status is null or status in ('valid', 'timeout')),
  constraint run_prompts_points_range check (points is null or points between 0 and 30)
);

create index run_prompts_day_idx on public.run_prompts (day, idx);
create index run_prompts_open_idx on public.run_prompts (player, day) where locked_at is null;

create table public.run_prompt_attempts (
  id bigint generated always as identity primary key,
  player uuid not null,
  day integer not null,
  idx smallint not null,
  normalized text not null,
  entity_id text,
  rejected boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (player, day, idx) references public.run_prompts (player, day, idx)
);

create index run_prompt_attempts_prompt_idx on public.run_prompt_attempts (player, day, idx);

create table public.answer_pick_counts (
  prompt_fingerprint text not null,
  entity_id text not null,
  picks integer not null default 0,
  days_seen integer not null default 0,
  primary key (prompt_fingerprint, entity_id),
  constraint answer_pick_counts_nonnegative check (picks >= 0 and days_seen >= 0)
);

-- One transaction locks a prompt and, on the 7th lock, updates the streak.
-- A second caller sees locked_at and cannot score the prompt again.
create or replace function public.lock_prompt_and_maybe_finish(
  p_player uuid,
  p_day integer,
  p_idx smallint,
  p_status text,
  p_raw_answer text,
  p_entity_id text,
  p_points smallint,
  p_now timestamptz,
  p_limit_ms integer
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_row public.run_prompts%rowtype;
  v_locked integer;
  v_total integer;
  v_player public.players%rowtype;
  v_streak integer;
  v_best integer;
  v_status text;
  v_points smallint;
  v_entity text;
  v_finished boolean := false;
begin
  select * into v_row
  from public.run_prompts
  where player = p_player and day = p_day and idx = p_idx
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_started');
  end if;

  if v_row.locked_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'already');
  end if;

  v_status := p_status;
  v_points := p_points;
  v_entity := p_entity_id;
  if p_now >= v_row.started_at + (p_limit_ms * interval '1 millisecond') or p_status = 'timeout' then
    v_status := 'timeout';
    v_points := 0;
    v_entity := null;
  end if;

  update public.run_prompts
  set locked_at = p_now,
      status = v_status,
      raw_answer = p_raw_answer,
      entity_id = v_entity,
      points = v_points
  where player = p_player and day = p_day and idx = p_idx
    and locked_at is null;

  select count(*) into v_locked
  from public.run_prompts
  where player = p_player and day = p_day and locked_at is not null;

  if v_locked = 7 then
    select coalesce(sum(points), 0) into v_total
    from public.run_prompts
    where player = p_player and day = p_day;

    update public.runs
    set finished_at = p_now, total = v_total
    where player = p_player and day = p_day and finished_at is null;

    if found then
      select * into v_player from public.players where id = p_player for update;
      if v_player.last_finished_day is not distinct from p_day then
        v_streak := v_player.streak;
        v_best := v_player.best_streak;
      elsif v_player.last_finished_day = p_day - 1 then
        v_streak := v_player.streak + 1;
        v_best := greatest(v_player.best_streak, v_streak);
      else
        v_streak := 1;
        v_best := greatest(v_player.best_streak, v_streak);
      end if;

      if v_player.last_finished_day is distinct from p_day then
        update public.players
        set played = played + 1,
            sum_totals = sum_totals + v_total,
            best = greatest(best, v_total),
            streak = v_streak,
            best_streak = v_best,
            last_finished_day = p_day,
            earned_badges = (
              select coalesce(array_agg(badge.id order by badge.days), '{}')
              from (
                values
                  ('poke-ball', 2),
                  ('great-ball', 4),
                  ('ultra-ball', 7),
                  ('premier-ball', 14),
                  ('luxury-ball', 30),
                  ('master-ball', 60),
                  ('cherish-ball', 100)
              ) as badge(id, days)
              where badge.days <= v_best
            )
        where id = p_player;
      end if;
      v_finished := true;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'status', v_status, 'points', v_points, 'finished', v_finished);
end;
$$;

create or replace function public.finalize_day_picks(p_day integer)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_count integer := 0;
  v_claimed integer;
begin
  perform pg_advisory_xact_lock(p_day);
  update public.days
  set finalized = true, finalized_at = now()
  where day = p_day and finalized = false
  returning day into v_claimed;

  if v_claimed is null then
    return 0;
  end if;

  insert into public.answer_pick_counts (prompt_fingerprint, entity_id, picks, days_seen)
  select dp.prompt_fingerprint, rp.entity_id, count(*)::integer, 1
  from public.run_prompts rp
  join public.day_prompts dp on dp.day = rp.day and dp.idx = rp.idx
  where rp.day = p_day and rp.status = 'valid' and rp.entity_id is not null
  group by dp.prompt_fingerprint, rp.entity_id
  on conflict (prompt_fingerprint, entity_id)
  do update set
    picks = public.answer_pick_counts.picks + excluded.picks,
    days_seen = public.answer_pick_counts.days_seen + 1;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.insert_day_bundle(p_payload jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_day integer := (p_payload->>'day')::integer;
  v_inserted integer;
begin
  perform pg_advisory_xact_lock(v_day);

  insert into public.days (day, date, label, rarity_frozen, finalized, reviewed)
  values (
    v_day,
    (p_payload->>'date')::date,
    p_payload->>'label',
    true,
    false,
    coalesce((p_payload->>'reviewed')::boolean, true)
  )
  on conflict (day) do nothing
  returning day into v_inserted;

  if v_inserted is null then
    return;
  end if;

  insert into public.day_prompts (day, idx, text, kind, noun, group_by, time_s, template_id, prompt_fingerprint)
  select
    v_day,
    (prompt->>'idx')::smallint,
    prompt->>'text',
    prompt->>'kind',
    prompt->>'noun',
    prompt->>'groupBy',
    coalesce((prompt->>'time')::smallint, 20),
    prompt->>'templateId',
    prompt->>'fingerprint'
  from jsonb_array_elements(p_payload->'prompts') prompt;

  insert into public.day_answer_values (
    day, idx, entity_id, display_name, points, tier, pull, weight, representative_card, aliases
  )
  select
    v_day,
    (prompt->>'idx')::smallint,
    answer->>'entityId',
    answer->>'displayName',
    (answer->>'points')::smallint,
    answer->>'tier',
    coalesce((answer->>'pull')::boolean, false),
    (answer->>'weight')::numeric,
    answer->'card',
    coalesce(
      (select array_agg(value) from jsonb_array_elements_text(coalesce(answer->'aliases', '[]'::jsonb)) value),
      '{}'::text[]
    )
  from jsonb_array_elements(p_payload->'prompts') prompt
  cross join lateral jsonb_array_elements(coalesce(prompt->'answers', '[]'::jsonb)) answer;
end;
$$;

revoke all on function public.lock_prompt_and_maybe_finish(uuid, integer, smallint, text, text, text, smallint, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.finalize_day_picks(integer) from public, anon, authenticated;
revoke all on function public.insert_day_bundle(jsonb) from public, anon, authenticated;
grant execute on function public.lock_prompt_and_maybe_finish(uuid, integer, smallint, text, text, text, smallint, timestamptz, integer) to service_role;
grant execute on function public.finalize_day_picks(integer) to service_role;
grant execute on function public.insert_day_bundle(jsonb) to service_role;

alter table public.players enable row level security;
alter table public.days enable row level security;
alter table public.day_prompts enable row level security;
alter table public.day_answer_values enable row level security;
alter table public.runs enable row level security;
alter table public.run_prompts enable row level security;
alter table public.run_prompt_attempts enable row level security;
alter table public.answer_pick_counts enable row level security;

alter table public.players force row level security;
alter table public.days force row level security;
alter table public.day_prompts force row level security;
alter table public.day_answer_values force row level security;
alter table public.runs force row level security;
alter table public.run_prompts force row level security;
alter table public.run_prompt_attempts force row level security;
alter table public.answer_pick_counts force row level security;

revoke all on table public.players from anon, authenticated;
revoke all on table public.days from anon, authenticated;
revoke all on table public.day_prompts from anon, authenticated;
revoke all on table public.day_answer_values from anon, authenticated;
revoke all on table public.runs from anon, authenticated;
revoke all on table public.run_prompts from anon, authenticated;
revoke all on table public.run_prompt_attempts from anon, authenticated;
revoke all on table public.answer_pick_counts from anon, authenticated;
