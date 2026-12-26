-- Daily plan: what the user intends to do on a date, pre-filled as sets. Ticking a
-- planned set logs a real row in `sets`, linked back through sets.planned_set_id so
-- planned-vs-actual is exact. Purely additive.
--
-- Apply BEFORE deploying the client that writes these: until the column exists, every
-- push containing sets.planned_set_id is rejected.
create table if not exists public.plan_items (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date             date not null,
  exercise_id      uuid not null,   -- references exercises.id (soft-linked; no FK so sync order is free)
  sort_order       bigint not null default 0,
  cycle_id         uuid,            -- references training_cycle.id (null = free training)
  cycle_day_label  text,
  source           text not null default 'manual' check (source in ('manual','ai')),
  ai_proposal_id   uuid,
  updated_at       timestamptz not null default now(),
  deleted          boolean not null default false
);
-- Deliberately no unique (date, exercise_id): two offline devices can each plan the same
-- exercise, and a rejected row would block that table's sync for good. Reads collapse them.
create index if not exists plan_items_date_idx on public.plan_items (date);
create index if not exists plan_items_sync_idx on public.plan_items (user_id, updated_at);

create table if not exists public.planned_sets (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  plan_item_id  uuid not null,      -- references plan_items.id (soft-linked)
  set_index     integer not null,
  set_type      text not null default 'normal'
                  check (set_type in ('normal','warmup','superset','dropset')),
  weight        double precision,
  reps          integer,
  duration_sec  integer,
  per_side      boolean not null default false,
  sub_sets      jsonb not null default '[]'::jsonb,
  updated_at    timestamptz not null default now(),
  deleted       boolean not null default false
);
create index if not exists planned_sets_item_idx on public.planned_sets (plan_item_id);
create index if not exists planned_sets_sync_idx on public.planned_sets (user_id, updated_at);

alter table public.sets add column if not exists planned_set_id uuid;

alter table public.plan_items enable row level security;
drop policy if exists plan_items_owner on public.plan_items;
create policy plan_items_owner on public.plan_items
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table public.planned_sets enable row level security;
drop policy if exists planned_sets_owner on public.planned_sets;
create policy planned_sets_owner on public.planned_sets
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
