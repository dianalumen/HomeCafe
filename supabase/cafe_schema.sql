-- HomeCafe — database schema (Supabase, Postgres 15 or newer)
--
-- The single source of truth for HomeCafe's part of the database. HomeCafe
-- shares the Supabase project (and the accounts) with Kitchen, so this file
-- lives next to Kitchen's supabase/schema.sql and must run AFTER it.
--
-- Run the whole file in the Supabase SQL Editor. It is idempotent: running it
-- again creates what is missing, replaces functions, views and policies, and
-- never drops a table or deletes data.
--
-- Hard rules (docs/DISCREPANCIES.md D-01):
--   * every object here starts with cafe_ (tables, functions, views, policies
--     live on cafe_ tables only);
--   * nothing here alters, drops or adds policies to a Kitchen object. Kitchen
--     objects are only referenced: current_household() is called, households,
--     household_members and pantry_items are read, and two foreign keys point
--     at households(id) and pantry_items(id) (decision 3, 2026-12-02).
--
-- Access model (docs/SPEC.md "Model danych", DISCREPANCIES D-02):
--   * a user has HomeCafe access only with a row in cafe_profiles whose
--     household is their Kitchen household (cafe_role() is then 'barista' or
--     'guest'). Signed in without that row = no access at all;
--   * barista: reads and writes everything of the household;
--   * guest: never reads cafe_ingredients, cafe_recipes, cafe_recipe_items or
--     cafe_days, and no row they can read carries a recipe id (TEST-1T R-5).
--     Drinks reach the guest only through cafe_guest_drinks() (name, is_cold
--     and color layers, days up to today in Europe/Warsaw). The guest writes
--     only their own ratings, their own orders (ready -> picked_up) and their
--     own push subscriptions;
--   * every table: household_id default current_household(), RLS, explicit
--     grants to authenticated, nothing for anon.
--
-- After any change to this file, run supabase/cafe_tests.sql.


-- ---------------------------------------------------------------------------
-- 0. Prerequisites: Kitchen's schema must already be there
-- ---------------------------------------------------------------------------

do $$
begin
  if to_regprocedure('public.current_household()') is null
     or to_regclass('public.households') is null
     or to_regclass('public.household_members') is null
     or to_regclass('public.pantry_items') is null then
    raise exception 'Kitchen schema not found: run Kitchen''s supabase/schema.sql first';
  end if;
end
$$;


-- ---------------------------------------------------------------------------
-- 1. Helpers that do not depend on cafe tables
-- ---------------------------------------------------------------------------

-- The calendar date in Europe/Warsaw at a given moment (DST included). Split
-- out of cafe_today() so the tests can check midnight and DST edges (TEST-1T G-1).
create or replace function public.cafe_date_at(p_at timestamptz)
returns date
language sql immutable set search_path = public
as $$
  select (p_at at time zone 'Europe/Warsaw')::date
$$;

-- "Today" for the advent calendar, always in Europe/Warsaw, never the phone's
-- clock. A day opens at midnight Warsaw time.
create or replace function public.cafe_today()
returns date
language sql stable set search_path = public
as $$
  select public.cafe_date_at(now())
$$;

-- updated_at on every update; the client uses (id, updated_at) to skip the
-- realtime echo of its own writes. HomeCafe's own copy, so that Kitchen's
-- set_updated_at() is never touched.
create or replace function public.cafe_set_updated_at()
returns trigger
language plpgsql set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end
$$;


-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------

-- Who may use HomeCafe, and as what. Written only by hand in the SQL Editor
-- (see docs/SETUP-DB.md). household_id is filled from Kitchen's
-- household_members by a trigger, so the insert needs only user_id and role.
create table if not exists public.cafe_profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  role         text not null check (role in ('barista', 'guest')),
  display_name text check (char_length(trim(display_name)) between 1 and 40),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists cafe_profiles_household_idx
  on public.cafe_profiles (household_id);

-- Ingredient library (barista only). kcal_per_100 is per 100 ml or 100 g
-- (per 100 pieces for 'szt'). pantry_item_id is the optional explicit link to a
-- Kitchen pantry item; when it is null, availability falls back to matching
-- name_key (decision 3).
create table if not exists public.cafe_ingredients (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null default public.current_household()
                 references public.households (id) on delete cascade,
  name           text not null check (char_length(trim(name)) between 1 and 60),
  name_key       text generated always as (lower(trim(name))) stored,
  category       text not null check (category in ('base', 'milk', 'tonic', 'syrup', 'topping', 'ice')),
  color_hex      text not null default '#C8B79E' check (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  kcal_per_100   numeric not null default 0 check (kcal_per_100 >= 0 and kcal_per_100 <= 900),
  unit           text not null default 'ml' check (unit in ('ml', 'g', 'szt')),
  pantry_item_id uuid references public.pantry_items (id) on delete set null,
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,  -- display only
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (household_id, id)   -- target of the same-household foreign keys below
);

create unique index if not exists cafe_ingredients_name_key_idx
  on public.cafe_ingredients (household_id, name_key);
create index if not exists cafe_ingredients_pantry_item_idx
  on public.cafe_ingredients (pantry_item_id) where pantry_item_id is not null;

-- Recipes (barista only).
create table if not exists public.cafe_recipes (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household()
               references public.households (id) on delete cascade,
  name         text not null check (char_length(trim(name)) between 1 and 80),
  drink_type   text not null default 'coffee' check (drink_type in ('coffee', 'matcha', 'hojicha', 'other')),
  is_cold      boolean not null default false,
  notes        text check (char_length(notes) <= 2000),
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,  -- display only
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (household_id, id)
);

-- Recipe layers in pouring order: position 0 is the bottom of the glass.
-- id is stable on purpose (v2 marks guessed ingredients by item id): the client
-- updates rows in place when amounts or order change, and deletes only the
-- layers that were removed.
create table if not exists public.cafe_recipe_items (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default public.current_household()
                references public.households (id) on delete cascade,
  recipe_id     uuid not null,
  ingredient_id uuid not null,
  amount        numeric constraint cafe_recipe_items_amount_check check (amount is null or (amount > 0 and amount < 10000)),  -- empty = "to taste"
  position      integer not null default 0 check (position between 0 and 1000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (household_id, recipe_id)
    references public.cafe_recipes (household_id, id) on delete cascade,
  constraint cafe_recipe_items_ingredient_fkey foreign key (household_id, ingredient_id)
    references public.cafe_ingredients (household_id, id)
    on delete no action deferrable initially deferred
);

-- An amount is optional (empty = "to taste"). Tables created by an older run of
-- this file had "not null" and the unnamed check: bring them up to date. Both
-- statements are safe to repeat.
alter table public.cafe_recipe_items alter column amount drop not null;
alter table public.cafe_recipe_items drop constraint if exists cafe_recipe_items_amount_check;
alter table public.cafe_recipe_items add constraint cafe_recipe_items_amount_check
  check (amount is null or (amount > 0 and amount < 10000));

create index if not exists cafe_recipe_items_recipe_idx
  on public.cafe_recipe_items (household_id, recipe_id, position);
create index if not exists cafe_recipe_items_ingredient_idx
  on public.cafe_recipe_items (household_id, ingredient_id);

-- The drink of a day. One per date and household. A recipe that is used by a
-- day (or an order) cannot be deleted: the "in use" foreign keys are
-- NO ACTION, deferred to commit, so deleting a whole household (cascade over
-- every cafe_ table, in any order) still works (TEST-1T R-8). The client sees
-- the 23503 error when its delete request commits.
create table if not exists public.cafe_days (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default public.current_household()
                references public.households (id) on delete cascade,
  date          date not null,
  recipe_id     uuid not null,
  name_override text check (char_length(trim(name_override)) between 1 and 80),
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,  -- display only
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (household_id, date),
  unique (household_id, id),
  constraint cafe_days_recipe_fkey foreign key (household_id, recipe_id)
    references public.cafe_recipes (household_id, id)
    on delete no action deferrable initially deferred
);

-- The guest's rating of a day's drink. One per day and user, editable.
-- user_id is access control here (unlike created_by), see DISCREPANCIES D-08.
create table if not exists public.cafe_ratings (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household()
               references public.households (id) on delete cascade,
  day_id       uuid not null,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- two ratings, both optional but at least one (cafe_ratings_one_check below):
  -- how the drink tastes layered, and how it tastes once stirred
  cups_layered smallint check (cups_layered between 1 and 5),
  cups_mixed   smallint check (cups_mixed between 1 and 5),
  comment      text check (char_length(comment) <= 500),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (day_id, user_id),
  foreign key (household_id, day_id)
    references public.cafe_days (household_id, id) on delete cascade
);

create index if not exists cafe_ratings_household_idx
  on public.cafe_ratings (household_id, day_id);

-- Migration of the single `cups` rating (older installs): it becomes the "layered" rating, then
-- the column goes away. Safe to run again: on a fresh or already migrated table it does nothing.
alter table public.cafe_ratings add column if not exists cups_layered smallint check (cups_layered between 1 and 5);
alter table public.cafe_ratings add column if not exists cups_mixed smallint check (cups_mixed between 1 and 5);
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'cafe_ratings' and column_name = 'cups') then
    update public.cafe_ratings set cups_layered = cups where cups_layered is null and cups_mixed is null;
    alter table public.cafe_ratings drop column cups;
  end if;
end $$;
alter table public.cafe_ratings drop constraint if exists cafe_ratings_one_check;
alter table public.cafe_ratings add constraint cafe_ratings_one_check
  check (cups_layered is not null or cups_mixed is not null);

-- Orders. The guest orders a drink they have had, by day_id only. There is no
-- recipe_id here on purpose (TEST-1T R-5): the guest reads and gets realtime
-- events for their orders, and must not learn recipe ids. The barista finds
-- the recipe through cafe_days. A day with orders cannot be deleted (deferred
-- NO ACTION, like the other "in use" keys). Status changes are checked by
-- cafe_orders_guard(): see section 4.
create table if not exists public.cafe_orders (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null default public.current_household()
                  references public.households (id) on delete cascade,
  guest_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day_id          uuid not null,
  status          text not null default 'requested'
                  check (status in ('requested', 'accepted', 'ready', 'picked_up', 'declined')),
  note            text check (char_length(note) <= 300),
  barista_message text check (char_length(barista_message) <= 300),
  accepted_at     timestamptz,
  ready_at        timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint cafe_orders_day_fkey foreign key (household_id, day_id)
    references public.cafe_days (household_id, id)
    on delete no action deferrable initially deferred
);

-- Upgrade of databases created before TEST-1T R-5: drop the recipe_id column
-- (with its foreign key) and make day_id required where the data allows it.
alter table public.cafe_orders drop column if exists recipe_id;
do $$
begin
  if exists (select 1 from public.cafe_orders where day_id is null) then
    raise notice 'cafe_orders has rows without day_id; day_id stays nullable until they are fixed';
  else
    alter table public.cafe_orders alter column day_id set not null;
  end if;
end
$$;

create index if not exists cafe_orders_household_status_idx
  on public.cafe_orders (household_id, status);
create index if not exists cafe_orders_guest_idx
  on public.cafe_orders (guest_id);
-- One open order per guest and day (TEST-1T R-6): no order (and, from step 6,
-- no push) flood. A second open order for the same day fails with 23505.
create unique index if not exists cafe_orders_one_open_per_day
  on public.cafe_orders (guest_id, day_id)
  where status in ('requested', 'accepted', 'ready');

-- Upgrade of databases created before TEST-1T R-8 / R-5: the "in use" foreign
-- keys used to be ON DELETE RESTRICT (orders -> days: SET NULL), not
-- deferrable, under default names.
-- Drop any non-deferrable foreign key on those columns and add the named,
-- deferred one when it is missing. Touches cafe_ tables only.
do $$
declare
  fk record;
  c  record;
begin
  for fk in
    select * from (values
      ('cafe_recipe_items', 'cafe_recipe_items_ingredient_fkey', 'ingredient_id', 'cafe_ingredients'),
      ('cafe_days',         'cafe_days_recipe_fkey',             'recipe_id',     'cafe_recipes'),
      ('cafe_orders',       'cafe_orders_day_fkey',              'day_id',        'cafe_days')
    ) as v (tbl, con, col, ref)
  loop
    for c in
      select conname from pg_constraint
      where conrelid = ('public.' || fk.tbl)::regclass
        and confrelid = ('public.' || fk.ref)::regclass
        and contype = 'f'
        and not condeferrable
    loop
      execute format('alter table public.%I drop constraint %I', fk.tbl, c.conname);
    end loop;
    if not exists (select 1 from pg_constraint
                   where conrelid = ('public.' || fk.tbl)::regclass and conname = fk.con) then
      execute format(
        'alter table public.%I add constraint %I foreign key (household_id, %I) '
        'references public.%I (household_id, id) on delete no action deferrable initially deferred',
        fk.tbl, fk.con, fk.col, fk.ref);
    end if;
  end loop;
end
$$;

-- Web Push subscriptions, one row per browser. Used from step 6 on; the Edge
-- Function reads them with the service role.
create table if not exists public.cafe_push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household()
               references public.households (id) on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint     text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  keys         jsonb not null check (jsonb_typeof(keys) = 'object' and keys ? 'p256dh' and keys ? 'auth'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists cafe_push_subscriptions_user_idx
  on public.cafe_push_subscriptions (user_id);


-- ---------------------------------------------------------------------------
-- 3. Role helper
-- ---------------------------------------------------------------------------

-- The signed-in user's HomeCafe role ('barista' / 'guest'), or null: no
-- profile, signed out, or the profile belongs to a household the user is no
-- longer in. Security definer so that it can read cafe_profiles without going
-- through that table's own policy (which calls this function).
create or replace function public.cafe_role()
returns text
language sql stable security definer set search_path = public
as $$
  select p.role
  from public.cafe_profiles p
  where p.user_id = auth.uid()
    and p.household_id = public.current_household()
$$;

-- Is this day of the caller's household open, i.e. dated up to today
-- (Warsaw), for a caller with a HomeCafe role? Used by the rating policies and
-- the order guard, because the guest cannot read cafe_days (TEST-1T R-5).
-- Security definer: it reads cafe_days without the caller's RLS and answers
-- only yes or no.
create or replace function public.cafe_day_open(p_day_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.cafe_days d
    where d.id = p_day_id
      and d.household_id = public.current_household()
      and d.date <= public.cafe_today()
      and public.cafe_role() is not null)
$$;


-- ---------------------------------------------------------------------------
-- 4. Triggers
-- ---------------------------------------------------------------------------

-- cafe_profiles: take household_id from Kitchen's household_members, so the
-- manual insert cannot point at the wrong household.
create or replace function public.cafe_profiles_fill_household()
returns trigger
language plpgsql set search_path = public
as $$
begin
  select m.household_id into new.household_id
  from public.household_members m
  where m.user_id = new.user_id;
  if new.household_id is null then
    raise exception 'NO_HOUSEHOLD: user % is not in a Kitchen household', new.user_id;
  end if;
  return new;
end
$$;

create or replace trigger cafe_profiles_household
  before insert or update of user_id, household_id on public.cafe_profiles
  for each row execute function public.cafe_profiles_fill_household();

-- cafe_ingredients: a pantry link must point at a pantry item of the same
-- household. Foreign keys skip RLS, so without this check any pantry id would
-- do. Security definer: the check sees the truth whatever the caller can read.
create or replace function public.cafe_ingredients_check_pantry()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.pantry_item_id is null then
    return new;
  end if;
  -- Only the barista of the row's own household may set a link (TEST-1T R-3):
  -- otherwise BAD_PANTRY_ITEM vs. the RLS error would tell anyone whether a
  -- pantry id exists, before RLS runs. This function is security definer, so
  -- current_user is the owner here; the 'role' setting still names the client
  -- role (anon / authenticated) that PostgREST switched to.
  if current_setting('role', true) in ('anon', 'authenticated')
     and (public.cafe_role() is distinct from 'barista'
          or new.household_id is distinct from public.current_household()) then
    raise exception 'FORBIDDEN';
  end if;
  if not exists (
    select 1 from public.pantry_items p
    where p.id = new.pantry_item_id and p.household_id = new.household_id
  ) then
    raise exception 'BAD_PANTRY_ITEM';
  end if;
  return new;
end
$$;

create or replace trigger cafe_ingredients_pantry
  before insert or update of pantry_item_id, household_id on public.cafe_ingredients
  for each row execute function public.cafe_ingredients_check_pantry();

-- cafe_orders: the order life cycle (docs/SPEC.md "Zamówienia").
--   guest   inserts:  -> requested  (only for a day up to today)
--   barista updates:  requested -> accepted   (accepted_at = now())
--                     accepted  -> ready      (ready_at = now())
--                     requested | accepted -> declined (with barista_message)
--   guest   updates:  ready -> picked_up
-- Anything else raises BAD_TRANSITION. Who sent the change decides which
-- columns may change: the guest never writes barista_message, the barista never
-- writes note, nobody rewrites guest_id, day_id or the timestamps.
-- Only client roles (anon, authenticated) are checked: the SQL Editor and the
-- service role (Edge Function) pass through.
create or replace function public.cafe_orders_guard()
returns trigger
language plpgsql set search_path = public
as $$
declare
  v_role text;
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  v_role := public.cafe_role();
  if v_role is null then raise exception 'NO_PROFILE'; end if;

  if tg_op = 'INSERT' then
    if v_role <> 'guest' or new.guest_id is distinct from auth.uid() then
      raise exception 'FORBIDDEN';
    end if;
    if new.status <> 'requested' then raise exception 'BAD_TRANSITION'; end if;
    if new.day_id is null
       or new.household_id is distinct from public.current_household()
       or not public.cafe_day_open(new.day_id) then
      raise exception 'NOT_FOUND';
    end if;
    new.barista_message := null;
    new.accepted_at     := null;
    new.ready_at        := null;
    return new;
  end if;

  -- UPDATE
  if new.id <> old.id
     or new.household_id <> old.household_id
     or new.guest_id <> old.guest_id
     or new.day_id is distinct from old.day_id
     or new.created_at <> old.created_at then
    raise exception 'READ_ONLY';
  end if;

  if v_role = 'barista' and (old.status, new.status) in
       (('requested', 'accepted'), ('accepted', 'ready'),
        ('requested', 'declined'), ('accepted', 'declined')) then
    if new.note is distinct from old.note then raise exception 'READ_ONLY'; end if;
  elsif v_role = 'guest' and old.guest_id = auth.uid()
        and old.status = 'ready' and new.status = 'picked_up' then
    if new.note is distinct from old.note
       or new.barista_message is distinct from old.barista_message then
      raise exception 'READ_ONLY';
    end if;
  else
    raise exception 'BAD_TRANSITION';
  end if;

  new.accepted_at := case when new.status = 'accepted' then now() else old.accepted_at end;
  new.ready_at    := case when new.status = 'ready'    then now() else old.ready_at    end;
  return new;
end
$$;

create or replace trigger cafe_orders_guard
  before insert or update on public.cafe_orders
  for each row execute function public.cafe_orders_guard();


-- ---------------------------------------------------------------------------
-- 5. RLS, grants, updated_at triggers and realtime
-- ---------------------------------------------------------------------------
-- Every policy starts with the same two checks, each wrapped in (select ...) so
-- the planner runs it once per statement:
--   household_id = (select public.current_household())
--   (select public.cafe_role()) = '<role>'
-- A signed-in user without a cafe_profiles row gets cafe_role() = null, so
-- every policy is false for them.

do $$
declare
  t text;
begin
  foreach t in array array[
    'cafe_profiles', 'cafe_ingredients', 'cafe_recipes', 'cafe_recipe_items',
    'cafe_days', 'cafe_ratings', 'cafe_orders', 'cafe_push_subscriptions'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    -- Exact privileges on every run: nothing for anon/public, no TRUNCATE,
    -- REFERENCES or TRIGGER for anyone.
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format(
      'create or replace trigger %I before update on public.%I '
      'for each row execute function public.cafe_set_updated_at()', t || '_updated_at', t);
  end loop;
end
$$;

-- cafe_profiles: both roles read the profiles of their household; nobody
-- writes from the client (roles change only by hand).
drop policy if exists "cafe members read profiles" on public.cafe_profiles;
create policy "cafe members read profiles" on public.cafe_profiles
  for select to authenticated
  using (household_id = (select public.current_household())
         and (select public.cafe_role()) is not null);

grant select on public.cafe_profiles to authenticated;

-- Barista-only tables: the recipe is the secret. The guest has no policy here,
-- so every query of theirs sees zero rows and every write fails.
do $$
declare
  t text;
begin
  foreach t in array array['cafe_ingredients', 'cafe_recipes', 'cafe_recipe_items'] loop
    execute format('drop policy if exists "cafe barista" on public.%I', t);
    execute format(
      'create policy "cafe barista" on public.%I for all to authenticated '
      'using (household_id = (select public.current_household()) '
      '       and (select public.cafe_role()) = ''barista'') '
      'with check (household_id = (select public.current_household()) '
      '            and (select public.cafe_role()) = ''barista'')', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end
$$;

-- cafe_days: barista only. The guest has no policy here (TEST-1T R-5), so
-- recipe_id never reaches them, not even through realtime: drink names and
-- layers come from cafe_guest_drinks() only.
drop policy if exists "cafe barista" on public.cafe_days;
create policy "cafe barista" on public.cafe_days
  for all to authenticated
  using (household_id = (select public.current_household())
         and (select public.cafe_role()) = 'barista')
  with check (household_id = (select public.current_household())
              and (select public.cafe_role()) = 'barista');

drop policy if exists "cafe guest reads open days" on public.cafe_days;

grant select, insert, update, delete on public.cafe_days to authenticated;

-- cafe_ratings: both roles read (ranking); the guest writes only their own
-- rating, and only for a day that is already open.
drop policy if exists "cafe members read ratings" on public.cafe_ratings;
create policy "cafe members read ratings" on public.cafe_ratings
  for select to authenticated
  using (household_id = (select public.current_household())
         and (select public.cafe_role()) in ('barista', 'guest'));

drop policy if exists "cafe guest inserts own rating" on public.cafe_ratings;
create policy "cafe guest inserts own rating" on public.cafe_ratings
  for insert to authenticated
  with check (household_id = (select public.current_household())
              and (select public.cafe_role()) = 'guest'
              and user_id = (select auth.uid())
              and public.cafe_day_open(cafe_ratings.day_id));

drop policy if exists "cafe guest updates own rating" on public.cafe_ratings;
create policy "cafe guest updates own rating" on public.cafe_ratings
  for update to authenticated
  using (household_id = (select public.current_household())
         and (select public.cafe_role()) = 'guest'
         and user_id = (select auth.uid()))
  with check (household_id = (select public.current_household())
              and (select public.cafe_role()) = 'guest'
              and user_id = (select auth.uid())
              and public.cafe_day_open(cafe_ratings.day_id));

drop policy if exists "cafe guest deletes own rating" on public.cafe_ratings;
create policy "cafe guest deletes own rating" on public.cafe_ratings
  for delete to authenticated
  using (household_id = (select public.current_household())
         and (select public.cafe_role()) = 'guest'
         and user_id = (select auth.uid()));

grant select, insert, update, delete on public.cafe_ratings to authenticated;

-- cafe_orders: the barista reads and updates every order of the household; the
-- guest reads, creates and updates their own. Which update is allowed is
-- decided by cafe_orders_guard(). No deletes: orders are history.
drop policy if exists "cafe read orders" on public.cafe_orders;
create policy "cafe read orders" on public.cafe_orders
  for select to authenticated
  using (household_id = (select public.current_household())
         and ((select public.cafe_role()) = 'barista'
              or ((select public.cafe_role()) = 'guest' and guest_id = (select auth.uid()))));

drop policy if exists "cafe guest creates order" on public.cafe_orders;
create policy "cafe guest creates order" on public.cafe_orders
  for insert to authenticated
  with check (household_id = (select public.current_household())
              and (select public.cafe_role()) = 'guest'
              and guest_id = (select auth.uid()));

drop policy if exists "cafe update orders" on public.cafe_orders;
create policy "cafe update orders" on public.cafe_orders
  for update to authenticated
  using (household_id = (select public.current_household())
         and ((select public.cafe_role()) = 'barista'
              or ((select public.cafe_role()) = 'guest' and guest_id = (select auth.uid()))))
  with check (household_id = (select public.current_household())
              and ((select public.cafe_role()) = 'barista'
                   or ((select public.cafe_role()) = 'guest' and guest_id = (select auth.uid()))));

grant select, insert, update on public.cafe_orders to authenticated;

-- cafe_push_subscriptions: everyone with a HomeCafe role manages only their
-- own subscriptions.
drop policy if exists "cafe own push subscriptions" on public.cafe_push_subscriptions;
create policy "cafe own push subscriptions" on public.cafe_push_subscriptions
  for all to authenticated
  using (household_id = (select public.current_household())
         and (select public.cafe_role()) is not null
         and user_id = (select auth.uid()))
  with check (household_id = (select public.current_household())
              and (select public.cafe_role()) is not null
              and user_id = (select auth.uid()));

grant select, insert, update, delete on public.cafe_push_subscriptions to authenticated;

-- Realtime: orders (status bar), days and ratings (both phones). Realtime
-- applies the same RLS per subscriber: the guest gets no cafe_days events at
-- all, and order / rating rows carry no recipe id. DELETE events carry only
-- the id.
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'publication supabase_realtime not found; skipping realtime setup';
    return;
  end if;
  foreach t in array array['cafe_orders', 'cafe_days', 'cafe_ratings'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end
$$;


-- ---------------------------------------------------------------------------
-- 6. Read models: guest drinks, calories, pantry availability
-- ---------------------------------------------------------------------------

-- The only way a drink reaches the guest: day, date, name, is_cold and the
-- color layers of the glass, bottom first, each with its share of the volume.
-- No ingredient names, no amounts, no kcal, no recipe id. Days up to today
-- (Europe/Warsaw) for the guest; every day for the barista (to draw the glass
-- of a planned drink).
-- share = layer amount / total amount, rounded to 0.001. A layer without an amount
-- takes the average of the others (equal shares when none has one). Only ml and g layers
-- count (g is taken as ml); pieces ('szt') and ice are not layers: a cold
-- drink gets drawn ice cubes from is_cold.
-- Security definer because the guest cannot read the recipe tables; the
-- function filters by household, role and date itself.
create or replace function public.cafe_guest_drinks()
returns table (day_id uuid, date date, name text, is_cold boolean, layers jsonb)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
declare
  v_role      text;
  v_household uuid;
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  v_role := public.cafe_role();
  if v_role is null then raise exception 'NO_PROFILE'; end if;
  v_household := public.current_household();

  return query
    select d.id,
           d.date,
           coalesce(d.name_override, r.name),
           r.is_cold,
           coalesce((
             select jsonb_agg(jsonb_build_object('color_hex', l.color_hex, 'share', l.share)
                              order by l.position, l.created_at, l.id)
             from (
               select w.color_hex, w.position, w.created_at, w.id,
                      round(w.eff / sum(w.eff) over (), 3) as share
               from (
                 -- an empty amount counts as the average of the others (1 when all are empty)
                 select i.color_hex, ri.position, ri.created_at, ri.id,
                        coalesce(ri.amount, avg(ri.amount) over (), 1) as eff
                 from public.cafe_recipe_items ri
                 join public.cafe_ingredients i
                   on i.household_id = ri.household_id and i.id = ri.ingredient_id
                 where ri.household_id = r.household_id
                   and ri.recipe_id = r.id
                   and i.unit in ('ml', 'g')
                   and i.category <> 'ice'
               ) w
             ) l
           ), '[]'::jsonb)
    from public.cafe_days d
    join public.cafe_recipes r
      on r.household_id = d.household_id and r.id = d.recipe_id
    where d.household_id = v_household
      and (d.date <= public.cafe_today() or v_role = 'barista')
    order by d.date;
end
$$;

-- Calories per recipe: sum(amount * kcal_per_100 / 100), rounded to whole kcal.
-- Items without an amount add nothing.
-- security_invoker: the caller's RLS applies, so only the barista gets rows;
-- the role check in the view is a second lock.
create or replace view public.cafe_recipe_kcal
with (security_invoker = true)
as
  select r.id as recipe_id,
         coalesce(round(sum(ri.amount * i.kcal_per_100 / 100)), 0)::integer as kcal
  from public.cafe_recipes r
  left join public.cafe_recipe_items ri
    on ri.household_id = r.household_id and ri.recipe_id = r.id
  left join public.cafe_ingredients i
    on i.household_id = ri.household_id and i.id = ri.ingredient_id
  where (select public.cafe_role()) = 'barista'
  group by r.id;

revoke all on public.cafe_recipe_kcal from public, anon, authenticated;
grant select on public.cafe_recipe_kcal to authenticated;

-- Which recipes can be made from the Kitchen pantry (barista only), sorted:
-- complete recipes first, then by the number of missing ingredients, then name.
-- An ingredient is available when
--   * it is ice (category 'ice') or water/ice by name: always available; or
--   * pantry_item_id is set: that pantry item is not "low" and its amount is
--     unknown (null) or > 0; or
--   * pantry_item_id is null: some pantry item of the household with the same
--     name_key passes the same test (Kitchen's add_recipe_to_list rule).
-- Security invoker: the barista reads pantry_items through Kitchen's own RLS.
create or replace function public.cafe_recipe_availability()
returns table (recipe_id uuid, can_make boolean, missing_count integer, missing text[])
language plpgsql stable set search_path = public
as $$
#variable_conflict use_column
declare
  v_household uuid;
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if public.cafe_role() is distinct from 'barista' then raise exception 'FORBIDDEN'; end if;
  v_household := public.current_household();

  return query
    select r.id,
           count(m.name) = 0,
           count(m.name)::integer,
           coalesce(array_agg(m.name order by m.position, m.name) filter (where m.name is not null),
                    '{}'::text[])
    from public.cafe_recipes r
    left join lateral (
      select i.name, min(ri.position) as position
      from public.cafe_recipe_items ri
      join public.cafe_ingredients i
        on i.household_id = ri.household_id and i.id = ri.ingredient_id
      where ri.household_id = r.household_id
        and ri.recipe_id = r.id
        and not (
          i.category = 'ice'
          or i.name_key in ('woda', 'woda z kranu', 'gorąca woda', 'lód', 'lod', 'kostki lodu',
                            'water', 'ice')
          or exists (
            select 1 from public.pantry_items p
            where p.household_id = i.household_id
              and not p.low
              and (p.amount is null or p.amount > 0)
              and case when i.pantry_item_id is not null then p.id = i.pantry_item_id
                       else p.name_key = i.name_key end)
        )
      group by i.id, i.name
    ) m on true
    where r.household_id = v_household
    group by r.id
    order by count(m.name), r.name, r.id;
end
$$;


-- ---------------------------------------------------------------------------
-- 7. Function privileges
-- ---------------------------------------------------------------------------
-- Supabase grants EXECUTE on new functions to anon by default: take it back.
-- Trigger functions are not callable by any client (triggers still fire).

revoke execute on function public.cafe_set_updated_at()            from public, anon, authenticated;
revoke execute on function public.cafe_profiles_fill_household()   from public, anon, authenticated;
revoke execute on function public.cafe_ingredients_check_pantry()  from public, anon, authenticated;
revoke execute on function public.cafe_orders_guard()              from public, anon, authenticated;

revoke execute on function public.cafe_date_at(timestamptz)        from public, anon;
revoke execute on function public.cafe_today()                     from public, anon;
revoke execute on function public.cafe_day_open(uuid)              from public, anon;
revoke execute on function public.cafe_role()                      from public, anon;
revoke execute on function public.cafe_guest_drinks()              from public, anon;
revoke execute on function public.cafe_recipe_availability()       from public, anon;

grant execute on function public.cafe_date_at(timestamptz)         to authenticated;
grant execute on function public.cafe_today()                      to authenticated;
grant execute on function public.cafe_day_open(uuid)               to authenticated;
grant execute on function public.cafe_role()                       to authenticated;
grant execute on function public.cafe_guest_drinks()               to authenticated;
grant execute on function public.cafe_recipe_availability()        to authenticated;
