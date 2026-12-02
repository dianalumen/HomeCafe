-- HomeCafe — access tests for supabase/cafe_schema.sql
--
-- How to run: Supabase → SQL Editor → paste this whole file → Run (after
-- cafe_schema.sql). The result grid lists every check as PASS or FAIL; row 0 is
-- the summary. If anything FAILs, copy the FAIL rows (the detail column says
-- what came back).
--
-- Cast (all fake, created and removed by the test):
--   barista  B   household H, cafe role barista
--   guest    G   household H, cafe role guest
--   guest    G2  household H, cafe role guest (a second guest: "only your own")
--   member   M   household H, NO cafe_profiles row (signed in, Kitchen member)
--   outsider O   own household H2, cafe role barista there
--   loner    L   signed in, no Kitchen household at all
--   anon         signed out
--
-- What it checks:
--   * static: RLS on every cafe_ table, nothing for anon, no TRUNCATE etc.,
--     internal functions not callable, realtime tables, the guest read model is
--     security definer and the kcal view is security invoker, and no Kitchen
--     table got a cafe policy or trigger;
--   * the guest never sees ingredients, recipes, recipe items, amounts or kcal,
--     not even through cafe_guest_drinks(), and never a future day;
--   * the guest writes only their own rating, only for an open day;
--   * the order life cycle per role (requested → accepted → ready → picked_up,
--     declined), and that nobody rewrites what is not theirs;
--   * calories and pantry availability (D-03 rule: ice and water always count)
--     for the barista only;
--   * M, O, L and anon get nothing.
--
-- Nothing is kept. The tests run inside one PL/pgSQL block whose subtransaction
-- is always rolled back at the end (a forced error, caught), so the fake users,
-- households, pantry items and cafe rows all disappear. The helper functions
-- live in pg_temp and vanish when the editor's session ends.
--
-- Users are impersonated the way PostgREST does it: `set local role
-- authenticated` (or anon) plus the request.jwt.claims setting that auth.uid()
-- reads. Same technique as Kitchen's supabase/tests.sql.

-- Switch to a user (p_uid) or to a signed-out caller (p_uid null).
create or replace function pg_temp.ct_as(p_uid uuid, p_role text default 'authenticated')
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_uid is null then json_build_object('role', p_role)
         else json_build_object('sub', p_uid, 'role', p_role) end::text, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
  if p_role = 'anon' then
    set local role anon;
  else
    set local role authenticated;
  end if;
end $$;

-- Back to the editor's own role.
create or replace function pg_temp.ct_admin()
returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- Run a statement as the current role: 'ok <row count>' or 'error <sqlstate> <message>'.
create or replace function pg_temp.ct_exec(p_sql text)
returns text language plpgsql as $$
declare
  n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return 'ok ' || n;
exception when others then
  return 'error ' || sqlstate || ' ' || sqlerrm;
end $$;

-- Like ct_exec, but also runs the deferred constraint checks (the "in use"
-- foreign keys are deferred to commit, and this test never commits), then
-- defers them again. On an error the subtransaction undoes the statement.
create or replace function pg_temp.ct_exec_now(p_sql text)
returns text language plpgsql as $$
declare
  n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  execute 'set constraints all immediate';
  execute 'set constraints all deferred';
  return 'ok ' || n;
exception when others then
  return 'error ' || sqlstate || ' ' || sqlerrm;
end $$;

-- Run a query as the current role and return its first value as text
-- ('NULL' for null), or 'error <sqlstate> <message>'.
create or replace function pg_temp.ct_val(p_sql text)
returns text language plpgsql as $$
declare
  v text;
begin
  execute p_sql into v;
  return coalesce(v, 'NULL');
exception when others then
  return 'error ' || sqlstate || ' ' || sqlerrm;
end $$;

create or replace function pg_temp.ct_res(p_ok boolean, p_test text, p_detail text default null)
returns jsonb language sql as $$
  select jsonb_build_object('result', case when coalesce(p_ok, false) then 'PASS' else 'FAIL' end,
                            'test', p_test, 'detail', p_detail)
$$;

-- The helpers are called while impersonating anon / authenticated.
grant execute on function pg_temp.ct_as(uuid, text), pg_temp.ct_admin(), pg_temp.ct_exec(text), pg_temp.ct_exec_now(text),
                          pg_temp.ct_val(text), pg_temp.ct_res(boolean, text, text)
  to anon, authenticated;

create or replace function pg_temp.ct_run()
returns table (nr integer, outcome text, check_name text, detail text)
language plpgsql as $$
#variable_conflict use_column
declare
  u_b  uuid := gen_random_uuid();   -- barista
  u_g  uuid := gen_random_uuid();   -- guest
  u_g2 uuid := gen_random_uuid();   -- second guest
  u_m  uuid := gen_random_uuid();   -- Kitchen member without a cafe profile
  u_o  uuid := gen_random_uuid();   -- outsider: other household, barista there
  u_l  uuid := gen_random_uuid();   -- signed in, no household
  h    uuid;
  h2   uuid;
  code_h text;
  -- pantry items (Kitchen table, household H unless noted)
  p_espresso uuid; p_milk uuid; p_syrup uuid; p_tonic uuid; p_matcha_powder uuid; p_other uuid;
  -- cafe ingredients
  i_espresso uuid; i_milk uuid; i_ice uuid; i_syrup uuid; i_tonic uuid; i_water uuid;
  i_matcha uuid; i_oat uuid;
  -- recipes, items, days, orders
  r_latte uuid; r_tonic uuid; r_matcha uuid; r_out uuid; r_blank uuid;
  ri_first uuid;
  d_past uuid; d_today uuid; d_future uuid; d_blank uuid;
  o1 uuid; o2 uuid; o3 uuid; o4 uuid;
  d_out uuid;
  s text;
  k0 text;
  fn text;
  step text := 'start';
  log jsonb := '[]'::jsonb;
  cafe_tables constant text[] := array[
    'cafe_profiles', 'cafe_ingredients', 'cafe_recipes', 'cafe_recipe_items',
    'cafe_days', 'cafe_ratings', 'cafe_orders', 'cafe_push_subscriptions'];
  secret_tables constant text[] := array['cafe_ingredients', 'cafe_recipes', 'cafe_recipe_items'];
  client_calls constant text[] := array[
    'select public.cafe_today()::text',
    'select public.cafe_date_at(now())::text',
    'select public.cafe_day_open(gen_random_uuid())::text',
    'select public.cafe_role()',
    'select count(*) from public.cafe_guest_drinks()',
    'select count(*) from public.cafe_recipe_availability()',
    'select count(*) from public.cafe_recipe_kcal'];
begin
  begin
    -- -----------------------------------------------------------------------
    step := '0 static checks';
    s := pg_temp.ct_val($q$
      select string_agg(c.relname, ', ') from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
        and c.relname like 'cafe\_%' and not c.relrowsecurity$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'RLS is enabled on every cafe_ table', 'tables without RLS: ' || s);

    s := pg_temp.ct_val(format($q$
      select string_agg(t, ', ') from unnest(%L::text[]) t where to_regclass('public.' || t) is null$q$,
      cafe_tables));
    log := log || pg_temp.ct_res(s = 'NULL', 'all 8 cafe_ tables exist', 'missing: ' || s);

    s := pg_temp.ct_val($q$
      select string_agg(c.relname, ', ') from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm')
        and c.relname like 'cafe\_%'
        and has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'anon has no privileges on any cafe_ table or view', 'anon can use: ' || s);

    s := pg_temp.ct_val($q$
      select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname like 'cafe\_%'
        and has_function_privilege('anon', p.oid, 'execute')$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'anon can execute no cafe_ function', 'functions anon can run: ' || s);

    s := pg_temp.ct_val($q$
      select string_agg(c.relname, ', ') from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
        and c.relname like 'cafe\_%'
        and has_table_privilege('authenticated', c.oid, 'truncate, references, trigger')$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'authenticated has no TRUNCATE/REFERENCES/TRIGGER on cafe_', 'tables: ' || s);

    s := pg_temp.ct_val($q$
      select string_agg(c.relname, ', ') from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relname in ('cafe_profiles', 'cafe_orders', 'cafe_recipe_kcal')
        and has_table_privilege('authenticated', c.oid, 'delete')$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'no client DELETE on cafe_profiles, cafe_orders, cafe_recipe_kcal', 'tables: ' || s);

    s := pg_temp.ct_val($q$
      select string_agg(c.relname, ', ') from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relname = 'cafe_profiles'
        and has_table_privilege('authenticated', c.oid, 'insert, update')$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'cafe_profiles is read-only for clients', 'tables: ' || s);

    s := pg_temp.ct_val($q$
      select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.proname in ('cafe_set_updated_at', 'cafe_profiles_fill_household',
                          'cafe_ingredients_check_pantry', 'cafe_orders_guard')
        and has_function_privilege('authenticated', p.oid, 'execute')$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'cafe trigger functions are not callable by clients', 'callable: ' || s);

    s := pg_temp.ct_val($q$
      select string_agg(t, ', ' order by t) from unnest(array['cafe_orders', 'cafe_days', 'cafe_ratings']) t
      where not exists (select 1 from pg_publication_tables p
                        where p.pubname = 'supabase_realtime' and p.schemaname = 'public' and p.tablename = t)$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'cafe_orders, cafe_days, cafe_ratings are in supabase_realtime', 'missing: ' || s);

    s := pg_temp.ct_val($q$
      select string_agg(p.tablename, ', ') from pg_publication_tables p
      where p.pubname = 'supabase_realtime' and p.schemaname = 'public'
        and p.tablename in ('cafe_ingredients', 'cafe_recipes', 'cafe_recipe_items', 'cafe_profiles')$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'recipe tables and profiles are not in realtime', 'present: ' || s);

    s := pg_temp.ct_val($q$
      select string_agg(t, ', ') from unnest(array[
        'cafe_profiles', 'cafe_ingredients', 'cafe_recipes', 'cafe_recipe_items',
        'cafe_days', 'cafe_ratings', 'cafe_orders', 'cafe_push_subscriptions']) t
      where not exists (select 1 from pg_trigger g
                        where g.tgrelid = ('public.' || t)::regclass and g.tgname = t || '_updated_at')$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'every cafe_ table has its updated_at trigger', 'missing: ' || s);

    s := pg_temp.ct_val($q$select prosecdef::text from pg_proc where oid = 'public.cafe_guest_drinks()'::regprocedure$q$);
    log := log || pg_temp.ct_res(s = 'true', 'cafe_guest_drinks() is security definer (filters itself)', s);

    s := pg_temp.ct_val($q$
      select coalesce(array_to_string(reloptions, ','), '') from pg_class where oid = 'public.cafe_recipe_kcal'::regclass$q$);
    log := log || pg_temp.ct_res(s like '%security_invoker=true%', 'cafe_recipe_kcal runs with the caller''s RLS', s);

    s := pg_temp.ct_val($q$
      select string_agg(schemaname || '.' || tablename || ' ' || policyname, ', ') from pg_policies
      where tablename not like 'cafe\_%'
        and (policyname ilike '%cafe%' or coalesce(qual, '') ilike '%cafe\_%'
             or coalesce(with_check, '') ilike '%cafe\_%')$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'no policy outside cafe_ tables mentions cafe', 'policies: ' || s);

    s := pg_temp.ct_val($q$
      select string_agg(g.tgrelid::regclass::text || ' ' || g.tgname, ', ') from pg_trigger g
      join pg_class c on c.oid = g.tgrelid
      join pg_proc p on p.oid = g.tgfoid
      where not g.tgisinternal and c.relname not like 'cafe\_%'
        and (g.tgname like 'cafe\_%' or p.proname like 'cafe\_%')$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'no cafe trigger on any Kitchen (non-cafe_) table', 'triggers: ' || s);

    s := pg_temp.ct_val($q$
      select string_agg(conname, ', ' order by conname) from pg_constraint
      where conname in ('cafe_recipe_items_ingredient_fkey', 'cafe_days_recipe_fkey', 'cafe_orders_day_fkey')
        and contype = 'f' and condeferrable and condeferred and confdeltype = 'a'$q$);
    log := log || pg_temp.ct_res(s = 'cafe_days_recipe_fkey, cafe_orders_day_fkey, cafe_recipe_items_ingredient_fkey',
      'the 3 "in use" foreign keys are NO ACTION, deferred (R-8, R-5)', s);

    -- R-5: no recipe id in any row the guest can read.
    s := pg_temp.ct_val($q$
      select string_agg(table_name || '.' || column_name, ', ') from information_schema.columns
      where table_schema = 'public' and column_name = 'recipe_id'
        and table_name in ('cafe_orders', 'cafe_ratings', 'cafe_profiles', 'cafe_push_subscriptions')$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'guest-readable tables have no recipe_id column (R-5)', s);
    s := pg_temp.ct_val($q$select string_agg(policyname, ', ') from pg_policies
                           where schemaname = 'public' and tablename = 'cafe_days' and policyname <> 'cafe barista'$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'cafe_days has only the barista policy (R-5)', 'other policies: ' || s);

    -- G-4: the exact list of client-callable cafe functions, and search_path on
    -- every security definer one.
    s := pg_temp.ct_val($q$
      select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text) from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname like 'cafe\_%'
        and has_function_privilege('authenticated', p.oid, 'execute')$q$);
    log := log || pg_temp.ct_res(s = 'cafe_date_at(timestamp with time zone), cafe_day_open(uuid), cafe_guest_drinks(), cafe_recipe_availability(), cafe_role(), cafe_today()',
      'authenticated can run exactly the 6 known cafe functions (G-4)', s);
    s := pg_temp.ct_val($q$
      select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname like 'cafe\_%' and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'every security definer cafe function pins search_path (G-4)', 'without: ' || s);

    -- G-1: Warsaw dates around midnight and both DST switches.
    s := pg_temp.ct_val($q$
      select string_agg(public.cafe_date_at(t)::text, ' ' order by t) from unnest(array[
        '2026-03-28 22:59:00+00', '2026-03-28 23:30:00+00',
        '2026-07-01 21:59:00+00', '2026-07-01 22:00:00+00',
        '2026-10-24 21:59:00+00', '2026-10-24 22:30:00+00',
        '2026-12-01 22:59:00+00', '2026-12-01 23:30:00+00']::timestamptz[]) t$q$);
    log := log || pg_temp.ct_res(
      s = '2026-03-28 2026-03-29 2026-07-01 2026-07-02 2026-10-24 2026-10-25 2026-12-01 2026-12-02',
      'cafe_date_at(): midnight in Warsaw in winter, summer and on both DST days (G-1)', s);

    s := pg_temp.ct_val($q$
      select string_agg(c.conrelid::regclass::text || '.' || c.conname, ', ') from pg_constraint c
      where c.contype = 'f' and c.conrelid::regclass::text like 'cafe\_%' and c.confdeltype = 'r'$q$);
    log := log || pg_temp.ct_res(s = 'NULL', 'no cafe_ foreign key is ON DELETE RESTRICT', s);

    s := pg_temp.ct_val($q$select indexdef from pg_indexes where schemaname = 'public' and indexname = 'cafe_orders_one_open_per_day'$q$);
    log := log || pg_temp.ct_res(s like 'CREATE UNIQUE INDEX%', 'one open order per guest and day is a unique index (R-6)', s);

    s := pg_temp.ct_val($q$
      select (public.cafe_today() = public.cafe_date_at(now())
              and public.cafe_today() = (now() at time zone 'Europe/Warsaw')::date)::text$q$);
    log := log || pg_temp.ct_res(s = 'true', 'cafe_today() is cafe_date_at(now()), the date in Europe/Warsaw', s);

    -- -----------------------------------------------------------------------
    step := '1 fake users and households';
    insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data,
                            created_at, updated_at)
    select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated',
           'cafe-test-' || u || '@example.test', '{}'::jsonb, '{}'::jsonb, now(), now()
    from unnest(array[u_b, u_g, u_g2, u_m, u_o, u_l]) as u;

    perform pg_temp.ct_as(u_b);
    h := pg_temp.ct_val('select (public.create_household(''CT cafe'')).id')::uuid;
    code_h := pg_temp.ct_val('select code from public.households');
    foreach fn in array array[u_g::text, u_g2::text, u_m::text] loop
      perform pg_temp.ct_as(fn::uuid);
      s := pg_temp.ct_val(format('select (public.join_household(%L)).id', code_h));
      log := log || pg_temp.ct_res(s = h::text, 'fixture: user joins household H', s);
    end loop;
    perform pg_temp.ct_as(u_o);
    h2 := pg_temp.ct_val('select (public.create_household(''CT other'')).id')::uuid;

    -- Roles, the way docs/SETUP-DB.md tells the user to add them.
    perform pg_temp.ct_admin();
    s := pg_temp.ct_exec(format($q$
      insert into public.cafe_profiles (user_id, role, display_name) values
        (%L, 'barista', 'Barista'), (%L, 'guest', 'Gość'), (%L, 'guest', 'Gość 2'), (%L, 'barista', 'Obcy')$q$,
      u_b, u_g, u_g2, u_o));
    log := log || pg_temp.ct_res(s = 'ok 4', 'admin adds four cafe profiles', s);
    s := pg_temp.ct_val(format('select household_id from public.cafe_profiles where user_id = %L', u_g));
    log := log || pg_temp.ct_res(s = h::text, 'profile household is filled from household_members', s);
    s := pg_temp.ct_exec(format($q$insert into public.cafe_profiles (user_id, role) values (%L, 'guest')$q$, u_l));
    log := log || pg_temp.ct_res(s like '%NO_HOUSEHOLD%', 'a user without a Kitchen household cannot get a profile', s);
    s := pg_temp.ct_exec(format($q$insert into public.cafe_profiles (user_id, role) values (%L, 'owner')$q$, u_m));
    log := log || pg_temp.ct_res(s like 'error 23514%', 'role must be barista or guest', s);

    -- -----------------------------------------------------------------------
    step := '2 barista builds the library';
    perform pg_temp.ct_as(u_b);
    s := pg_temp.ct_val('select public.cafe_role()');
    log := log || pg_temp.ct_res(s = 'barista', 'B has the barista role', s);

    -- Kitchen pantry of H (written through Kitchen's own RLS, as a member).
    p_espresso := pg_temp.ct_val($q$insert into public.pantry_items (name, amount) values ('Espresso', null) returning id$q$)::uuid;
    p_milk := pg_temp.ct_val($q$insert into public.pantry_items (name, amount, unit) values ('Mleko', 1, 'l') returning id$q$)::uuid;
    p_syrup := pg_temp.ct_val($q$insert into public.pantry_items (name, amount, low) values ('Syrop waniliowy', 1, true) returning id$q$)::uuid;
    p_tonic := pg_temp.ct_val($q$insert into public.pantry_items (name, amount) values ('Tonik Kinley', 0) returning id$q$)::uuid;
    p_matcha_powder := pg_temp.ct_val($q$insert into public.pantry_items (name, amount, unit) values ('Proszek matcha', 30, 'g') returning id$q$)::uuid;
    log := log || pg_temp.ct_res(p_matcha_powder is not null, 'fixture: pantry items in H', null);

    i_espresso := pg_temp.ct_val($q$insert into public.cafe_ingredients (name, category, color_hex, kcal_per_100, unit)
                                    values ('Espresso', 'base', '#3B2416', 2, 'ml') returning id$q$)::uuid;
    i_milk     := pg_temp.ct_val($q$insert into public.cafe_ingredients (name, category, color_hex, kcal_per_100, unit)
                                    values ('Mleko', 'milk', '#EFE6D8', 64, 'ml') returning id$q$)::uuid;
    i_ice      := pg_temp.ct_val($q$insert into public.cafe_ingredients (name, category, color_hex, kcal_per_100, unit)
                                    values ('Kostki lodu', 'ice', '#DDEBF2', 0, 'szt') returning id$q$)::uuid;
    i_syrup    := pg_temp.ct_val($q$insert into public.cafe_ingredients (name, category, color_hex, kcal_per_100, unit)
                                    values ('Syrop waniliowy', 'syrup', '#E8C27A', 260, 'ml') returning id$q$)::uuid;
    i_tonic    := pg_temp.ct_val(format($q$insert into public.cafe_ingredients (name, category, color_hex, kcal_per_100, unit, pantry_item_id)
                                    values ('Tonik', 'tonic', '#F2F5F0', 35, 'ml', %L) returning id$q$, p_tonic))::uuid;
    i_water    := pg_temp.ct_val($q$insert into public.cafe_ingredients (name, category, color_hex, kcal_per_100, unit)
                                    values ('Woda', 'base', '#E4EEF3', 0, 'ml') returning id$q$)::uuid;
    i_matcha   := pg_temp.ct_val(format($q$insert into public.cafe_ingredients (name, category, color_hex, kcal_per_100, unit, pantry_item_id)
                                    values ('Matcha', 'base', '#6E8B3D', 320, 'g', %L) returning id$q$, p_matcha_powder))::uuid;
    i_oat      := pg_temp.ct_val($q$insert into public.cafe_ingredients (name, category, color_hex, kcal_per_100, unit)
                                    values ('Mleko owsiane', 'milk', '#E9DCC3', 45, 'ml') returning id$q$)::uuid;
    log := log || pg_temp.ct_res(i_oat is not null and i_espresso is not null, 'B adds 8 ingredients', null);

    s := pg_temp.ct_exec($q$insert into public.cafe_ingredients (name, category) values ('  espresso ', 'base')$q$);
    log := log || pg_temp.ct_res(s like 'error 23505%', 'ingredient names are unique per household (name_key)', s);
    s := pg_temp.ct_exec($q$insert into public.cafe_ingredients (name, category, color_hex) values ('Zły kolor', 'base', 'red')$q$);
    log := log || pg_temp.ct_res(s like 'error 23514%', 'color_hex must be #RRGGBB', s);
    s := pg_temp.ct_exec($q$insert into public.cafe_ingredients (name, category) values ('Zła kategoria', 'baza')$q$);
    log := log || pg_temp.ct_res(s like 'error 23514%', 'category must be an English enum value', s);

    r_latte := pg_temp.ct_val($q$insert into public.cafe_recipes (name, drink_type, is_cold, notes)
                                 values ('Latte z lodem', 'coffee', true, 'Sekretna notatka') returning id$q$)::uuid;
    r_tonic := pg_temp.ct_val($q$insert into public.cafe_recipes (name, drink_type) values ('Espresso tonic', 'coffee') returning id$q$)::uuid;
    r_matcha := pg_temp.ct_val($q$insert into public.cafe_recipes (name, drink_type) values ('Matcha owsiana', 'matcha') returning id$q$)::uuid;

    -- Latte: espresso 30 ml (bottom), milk 150 ml, 5 ice cubes.
    ri_first := pg_temp.ct_val(format($q$insert into public.cafe_recipe_items (recipe_id, ingredient_id, amount, position)
                                         values (%L, %L, 30, 0) returning id$q$, r_latte, i_espresso))::uuid;
    perform pg_temp.ct_exec(format($q$insert into public.cafe_recipe_items (recipe_id, ingredient_id, amount, position)
                                      values (%L, %L, 150, 1), (%L, %L, 5, 2)$q$, r_latte, i_milk, r_latte, i_ice));
    -- Espresso tonic: syrup (low), tonic (linked, amount 0), water (always), espresso.
    perform pg_temp.ct_exec(format($q$insert into public.cafe_recipe_items (recipe_id, ingredient_id, amount, position)
                                      values (%L, %L, 20, 0), (%L, %L, 120, 1), (%L, %L, 30, 2), (%L, %L, 30, 3)$q$,
                                   r_tonic, i_syrup, r_tonic, i_tonic, r_tonic, i_water, r_tonic, i_espresso));
    -- Matcha: matcha (linked to "Proszek matcha"), oat milk (not in pantry).
    perform pg_temp.ct_exec(format($q$insert into public.cafe_recipe_items (recipe_id, ingredient_id, amount, position)
                                      values (%L, %L, 4, 0), (%L, %L, 200, 1)$q$, r_matcha, i_matcha, r_matcha, i_oat));
    s := pg_temp.ct_val('select count(*) from public.cafe_recipe_items');
    log := log || pg_temp.ct_res(s = '9', 'B adds 9 recipe items', s);

    -- Stable item ids (v2): reordering and changing amounts keeps the id.
    s := pg_temp.ct_exec(format('update public.cafe_recipe_items set amount = 35, position = 0 where id = %L', ri_first));
    s := pg_temp.ct_val(format('select amount::text from public.cafe_recipe_items where id = %L', ri_first));
    log := log || pg_temp.ct_res(s = '35', 'recipe items are updated in place (stable id)', s);
    perform pg_temp.ct_exec(format('update public.cafe_recipe_items set amount = 30 where id = %L', ri_first));

    s := pg_temp.ct_exec_now(format('delete from public.cafe_ingredients where id = %L', i_milk));
    log := log || pg_temp.ct_res(s like 'error 23503%', 'an ingredient used in a recipe cannot be deleted', s);

    -- Days: yesterday, today, tomorrow (Warsaw).
    d_past := pg_temp.ct_val(format($q$insert into public.cafe_days (date, recipe_id) values (public.cafe_today() - 1, %L) returning id$q$, r_tonic))::uuid;
    d_today := pg_temp.ct_val(format($q$insert into public.cafe_days (date, recipe_id, name_override) values (public.cafe_today(), %L, 'Poranna latte') returning id$q$, r_latte))::uuid;
    d_future := pg_temp.ct_val(format($q$insert into public.cafe_days (date, recipe_id, name_override) values (public.cafe_today() + 1, %L, 'Niespodzianka jutra') returning id$q$, r_matcha))::uuid;
    log := log || pg_temp.ct_res(d_future is not null and d_today is not null and d_past is not null, 'B plans yesterday, today and tomorrow', null);

    -- Optional amounts: a layer without an amount takes the average of the others.
    -- Temporary recipe and day, removed again so later counts stay as they were.
    r_blank := pg_temp.ct_val($q$insert into public.cafe_recipes (name, drink_type) values ('Bez ilości', 'coffee') returning id$q$)::uuid;
    perform pg_temp.ct_exec(format($q$insert into public.cafe_recipe_items (recipe_id, ingredient_id, amount, position) values (%L, %L, 30, 0)$q$, r_blank, i_espresso));
    d_blank := pg_temp.ct_val(format($q$insert into public.cafe_days (date, recipe_id) values (public.cafe_today() - 2, %L) returning id$q$, r_blank))::uuid;
    k0 := pg_temp.ct_val(format('select kcal::text from public.cafe_recipe_kcal where recipe_id = %L', r_blank));
    s := pg_temp.ct_exec(format($q$insert into public.cafe_recipe_items (recipe_id, ingredient_id, amount, position) values (%L, %L, null, 1)$q$, r_blank, i_milk));
    log := log || pg_temp.ct_res(s = 'ok 1', 'a recipe item may have no amount', s);
    s := pg_temp.ct_exec(format('update public.cafe_recipe_items set amount = 0 where recipe_id = %L and position = 1', r_blank));
    log := log || pg_temp.ct_res(s like 'error 23514%', 'an amount of 0 is still rejected', s);
    s := pg_temp.ct_exec(format('update public.cafe_recipe_items set amount = 10000 where recipe_id = %L and position = 1', r_blank));
    log := log || pg_temp.ct_res(s like 'error 23514%', 'an amount of 10000 is still rejected', s);
    s := pg_temp.ct_val(format($q$select (count(*) = 2 and bool_and((e->>'share')::numeric = 0.5))::text
                                  from public.cafe_guest_drinks() g, jsonb_array_elements(g.layers) e where g.day_id = %L$q$, d_blank));
    log := log || pg_temp.ct_res(s = 'true', 'empty amount takes the average of the others (30 + empty → 50/50)', s);
    s := pg_temp.ct_val(format('select kcal::text from public.cafe_recipe_kcal where recipe_id = %L', r_blank));
    log := log || pg_temp.ct_res(s = k0, 'kcal skips items without an amount', k0 || ' vs ' || s);
    perform pg_temp.ct_exec(format('update public.cafe_recipe_items set amount = null where recipe_id = %L', r_blank));
    s := pg_temp.ct_val(format($q$select (count(*) = 2 and bool_and((e->>'share')::numeric = 0.5))::text
                                  from public.cafe_guest_drinks() g, jsonb_array_elements(g.layers) e where g.day_id = %L$q$, d_blank));
    log := log || pg_temp.ct_res(s = 'true', 'all amounts empty → equal shares', s);
    perform pg_temp.ct_exec(format('delete from public.cafe_days where id = %L', d_blank));
    perform pg_temp.ct_exec(format('delete from public.cafe_recipes where id = %L', r_blank));
    s := pg_temp.ct_exec(format($q$insert into public.cafe_days (date, recipe_id) values (public.cafe_today(), %L)$q$, r_matcha));
    log := log || pg_temp.ct_res(s like 'error 23505%', 'one drink per day', s);
    s := pg_temp.ct_exec_now(format('delete from public.cafe_recipes where id = %L', r_latte));
    log := log || pg_temp.ct_res(s like 'error 23503%', 'a recipe used by a day cannot be deleted', s);

    -- -----------------------------------------------------------------------
    step := '3 barista: calories and pantry availability';
    s := pg_temp.ct_val(format('select kcal::text from public.cafe_recipe_kcal where recipe_id = %L', r_latte));
    log := log || pg_temp.ct_res(s = '97', 'kcal latte = 30*2/100 + 150*64/100 + 0 = 96.6 -> 97', s);
    s := pg_temp.ct_val(format('select kcal::text from public.cafe_recipe_kcal where recipe_id = %L', r_tonic));
    log := log || pg_temp.ct_res(s = '95', 'kcal tonic = 52 + 42 + 0 + 0.6 = 94.6 -> 95', s);
    s := pg_temp.ct_val('select count(*) from public.cafe_recipe_kcal');
    log := log || pg_temp.ct_res(s = '3', 'B sees kcal of all 3 recipes', s);

    s := pg_temp.ct_val($q$select string_agg(missing_count::text, ',' order by ord) from public.cafe_recipe_availability() with ordinality as a(recipe_id, can_make, missing_count, missing, ord)$q$);
    log := log || pg_temp.ct_res(s = '0,1,2', 'availability sorted: complete first, then by missing count', s);
    s := pg_temp.ct_val(format('select can_make::text || '' '' || array_to_string(missing, ''|'') from public.cafe_recipe_availability() where recipe_id = %L', r_latte));
    log := log || pg_temp.ct_res(s = 'true ', 'latte can be made (espresso amount unknown, milk > 0, ice always)', s);
    s := pg_temp.ct_val(format('select array_to_string(missing, ''|'') from public.cafe_recipe_availability() where recipe_id = %L', r_tonic));
    log := log || pg_temp.ct_res(s = 'Syrop waniliowy|Tonik',
      'tonic misses the low syrup and the linked tonic with amount 0; water counts as available', s);
    s := pg_temp.ct_val(format('select array_to_string(missing, ''|'') from public.cafe_recipe_availability() where recipe_id = %L', r_matcha));
    log := log || pg_temp.ct_res(s = 'Mleko owsiane', 'matcha is available through its pantry link despite another name', s);

    -- Pantry item deleted in Kitchen: link becomes null, name fallback applies.
    perform pg_temp.ct_exec(format('delete from public.pantry_items where id = %L', p_matcha_powder));
    s := pg_temp.ct_val(format('select coalesce(pantry_item_id::text, ''null'') from public.cafe_ingredients where id = %L', i_matcha));
    log := log || pg_temp.ct_res(s = 'null', 'deleting the pantry item sets pantry_item_id to null', s);
    s := pg_temp.ct_val(format('select array_to_string(missing, ''|'') from public.cafe_recipe_availability() where recipe_id = %L', r_matcha));
    log := log || pg_temp.ct_res(s = 'Matcha|Mleko owsiane', 'without the link, matcha is matched by name and missing', s);
    perform pg_temp.ct_exec($q$insert into public.pantry_items (name, amount) values ('  MATCHA ', null)$q$);
    s := pg_temp.ct_val(format('select array_to_string(missing, ''|'') from public.cafe_recipe_availability() where recipe_id = %L', r_matcha));
    log := log || pg_temp.ct_res(s = 'Mleko owsiane', 'name fallback matches name_key (case and spaces ignored)', s);

    -- Pantry link to another household's item is refused.
    perform pg_temp.ct_as(u_o);
    p_other := pg_temp.ct_val($q$insert into public.pantry_items (name, amount) values ('Cudzy tonik', 5) returning id$q$)::uuid;
    perform pg_temp.ct_as(u_b);
    s := pg_temp.ct_exec(format('update public.cafe_ingredients set pantry_item_id = %L where id = %L', p_other, i_tonic));
    log := log || pg_temp.ct_res(s like '%BAD_PANTRY_ITEM%', 'B cannot link an ingredient to another household''s pantry item', s);

    -- -----------------------------------------------------------------------
    step := '4 guest: no recipe, no future, no kcal';
    perform pg_temp.ct_as(u_g);
    s := pg_temp.ct_val('select public.cafe_role()');
    log := log || pg_temp.ct_res(s = 'guest', 'G has the guest role', s);
    foreach fn in array secret_tables loop
      s := pg_temp.ct_val(format('select count(*) from public.%I', fn));
      log := log || pg_temp.ct_res(s = '0', 'G reads no rows of ' || fn, s);
      s := pg_temp.ct_exec(format('update public.%I set updated_at = now()', fn));
      log := log || pg_temp.ct_res(s = 'ok 0', 'G updates no rows of ' || fn, s);
      s := pg_temp.ct_exec(format('delete from public.%I', fn));
      log := log || pg_temp.ct_res(s = 'ok 0', 'G deletes no rows of ' || fn, s);
    end loop;
    s := pg_temp.ct_exec($q$insert into public.cafe_ingredients (name, category) values ('Gościnny', 'base')$q$);
    log := log || pg_temp.ct_res(s like 'error 42501%', 'G cannot add an ingredient', s);
    s := pg_temp.ct_exec(format($q$insert into public.cafe_ingredients (household_id, name, category, pantry_item_id)
                                   values (%L, 'Wyrocznia', 'base', %L)$q$, h, gen_random_uuid()));
    log := log || pg_temp.ct_res(s like '%FORBIDDEN%' or s like 'error 42501%',
      'G probing a random pantry id gets FORBIDDEN, not BAD_PANTRY_ITEM (R-3)', s);
    s := pg_temp.ct_exec(format($q$insert into public.cafe_ingredients (household_id, name, category, pantry_item_id)
                                   values (%L, 'Wyrocznia', 'base', %L)$q$, h, p_milk));
    log := log || pg_temp.ct_res(s like '%FORBIDDEN%' or s like 'error 42501%',
      'G probing an existing pantry id gets the same answer (R-3)', s);
    s := pg_temp.ct_exec($q$insert into public.cafe_recipes (name) values ('Gościnny')$q$);
    log := log || pg_temp.ct_res(s like 'error 42501%', 'G cannot add a recipe', s);
    s := pg_temp.ct_val('select count(*) from public.cafe_recipe_kcal');
    log := log || pg_temp.ct_res(s = '0', 'G sees no kcal', s);
    s := pg_temp.ct_val('select count(*) from public.cafe_recipe_availability()');
    log := log || pg_temp.ct_res(s like '%FORBIDDEN%', 'G cannot call cafe_recipe_availability()', s);

    s := pg_temp.ct_val('select count(*) from public.cafe_days');
    log := log || pg_temp.ct_res(s = '0', 'G reads no rows of cafe_days, not even today (R-5)', s);
    s := pg_temp.ct_val('select count(*) from public.cafe_guest_drinks()');
    log := log || pg_temp.ct_res(s = '2', 'G gets yesterday and today through cafe_guest_drinks()', s);
    s := pg_temp.ct_val(format('select count(*) from public.cafe_days where id = %L or date > public.cafe_today()', d_future));
    log := log || pg_temp.ct_res(s = '0', 'G does not see tomorrow in cafe_days', s);
    s := pg_temp.ct_exec(format($q$insert into public.cafe_days (date, recipe_id) values (public.cafe_today() + 5, %L)$q$, r_latte));
    log := log || pg_temp.ct_res(s like 'error 42501%', 'G cannot add a day', s);
    s := pg_temp.ct_exec(format($q$update public.cafe_days set name_override = 'X' where id = %L$q$, d_today));
    log := log || pg_temp.ct_res(s = 'ok 0', 'G cannot rename a day', s);

    s := pg_temp.ct_val('select string_agg(name || ''@'' || (date - public.cafe_today()), '', '' order by date) from public.cafe_guest_drinks()');
    log := log || pg_temp.ct_res(s = 'Espresso tonic@-1, Poranna latte@0', 'cafe_guest_drinks(): yesterday and today, name_override wins', s);
    s := pg_temp.ct_val(format('select count(*) from public.cafe_guest_drinks() where day_id = %L or date > public.cafe_today()', d_future));
    log := log || pg_temp.ct_res(s = '0', 'cafe_guest_drinks(): tomorrow is not there', s);
    s := pg_temp.ct_val($q$select string_agg(distinct k, ',' order by k) from (select jsonb_object_keys(to_jsonb(g)) k from public.cafe_guest_drinks() g) x$q$);
    log := log || pg_temp.ct_res(s = 'date,day_id,is_cold,layers,name', 'cafe_guest_drinks() returns exactly day_id, date, name, is_cold, layers', s);
    s := pg_temp.ct_val(format($q$select layers::text from public.cafe_guest_drinks() where day_id = %L$q$, d_today));
    log := log || pg_temp.ct_res(s = '[{"share": 0.167, "color_hex": "#3B2416"}, {"share": 0.833, "color_hex": "#EFE6D8"}]',
      'latte layers: espresso 30 / milk 150 bottom-up; ice cubes are not a layer', s);
    s := pg_temp.ct_val($q$
      select count(*) from public.cafe_guest_drinks() g, jsonb_array_elements(g.layers) e
      where (select array_agg(k order by k) from jsonb_object_keys(e) k) <> array['color_hex', 'share']$q$);
    log := log || pg_temp.ct_res(s = '0', 'every layer has only color_hex and share', s);
    s := pg_temp.ct_val(format($q$select is_cold::text from public.cafe_guest_drinks() where day_id = %L$q$, d_today));
    log := log || pg_temp.ct_res(s = 'true', 'is_cold comes through', s);
    s := pg_temp.ct_val($q$select coalesce(jsonb_agg(to_jsonb(g))::text, '') from public.cafe_guest_drinks() g$q$);
    log := log || pg_temp.ct_res(s !~* '(espresso"|mleko|syrop|tonik"|woda|kostki|sekretna|kcal|amount|ingredient|recipe)',
      'the whole guest payload names no ingredient, amount, note or kcal', left(s, 300));
    s := pg_temp.ct_val($q$select sum((e->>'share')::numeric)::text from public.cafe_guest_drinks() g, jsonb_array_elements(g.layers) e where g.name = 'Espresso tonic'$q$);
    log := log || pg_temp.ct_res(s = '1.000' or s = '0.999' or s = '1.001', 'tonic layer shares add up to 1', s);

    -- -----------------------------------------------------------------------
    step := '5 ratings';
    s := pg_temp.ct_exec(format('insert into public.cafe_ratings (day_id, cups_layered, comment) values (%L, 5, %L)', d_today, 'Pyszne!'));
    log := log || pg_temp.ct_res(s = 'ok 1', 'G rates today''s drink', s);
    s := pg_temp.ct_exec(format('insert into public.cafe_ratings (day_id, cups_layered) values (%L, 3)', d_today));
    log := log || pg_temp.ct_res(s like 'error 23505%', 'one rating per day and user', s);
    s := pg_temp.ct_exec(format('update public.cafe_ratings set cups_layered = 4, comment = %L where day_id = %L', 'Jednak 4', d_today));
    log := log || pg_temp.ct_res(s = 'ok 1', 'G edits their rating', s);
    s := pg_temp.ct_exec(format('update public.cafe_ratings set cups_layered = 6 where day_id = %L', d_today));
    log := log || pg_temp.ct_res(s like 'error 23514%', 'layered cups must be 1-5', s);
    s := pg_temp.ct_exec(format('insert into public.cafe_ratings (day_id, cups_layered) values (%L, 5)', d_future));
    log := log || pg_temp.ct_res(s like 'error 42501%' or s like 'error 23503%', 'G cannot rate tomorrow''s drink', s);
    s := pg_temp.ct_exec(format('insert into public.cafe_ratings (day_id, user_id, cups_layered) values (%L, %L, 1)', d_past, u_g2));
    log := log || pg_temp.ct_res(s like 'error 42501%', 'G cannot rate in G2''s name', s);
    s := pg_temp.ct_exec(format('update public.cafe_ratings set user_id = %L where day_id = %L', u_g2, d_today));
    log := log || pg_temp.ct_res(s like 'error 42501%', 'G cannot hand their rating over to G2', s);
    s := pg_temp.ct_exec(format('update public.cafe_ratings set day_id = %L where day_id = %L', d_future, d_today));
    log := log || pg_temp.ct_res(s like 'error 42501%' or s like 'error 23503%', 'G cannot move their rating to tomorrow', s);
    s := pg_temp.ct_exec(format('insert into public.cafe_ratings (day_id, cups_layered) values (%L, 2)', d_past));
    log := log || pg_temp.ct_res(s = 'ok 1', 'G rates yesterday''s drink', s);
    s := pg_temp.ct_exec(format('update public.cafe_ratings set cups_mixed = 4 where day_id = %L', d_past));
    log := log || pg_temp.ct_res(s = 'ok 1', 'G adds the stirred rating to the same drink', s);
    s := pg_temp.ct_exec(format('update public.cafe_ratings set cups_mixed = 7 where day_id = %L', d_past));
    log := log || pg_temp.ct_res(s like 'error 23514%', 'mixed cups must be 1-5', s);
    s := pg_temp.ct_exec(format('update public.cafe_ratings set cups_layered = null, cups_mixed = null where day_id = %L', d_past));
    log := log || pg_temp.ct_res(s like 'error 23514%', 'a rating needs at least one of the two', s);
    s := pg_temp.ct_exec(format('update public.cafe_ratings set cups_layered = null where day_id = %L', d_past));
    log := log || pg_temp.ct_res(s = 'ok 1', 'a stirred-only rating is allowed', s);
    s := pg_temp.ct_exec(format('update public.cafe_ratings set cups_layered = 2 where day_id = %L', d_past));
    log := log || pg_temp.ct_res(s = 'ok 1', 'G puts the layered rating back', s);

    perform pg_temp.ct_as(u_g2);
    s := pg_temp.ct_val('select count(*) from public.cafe_ratings');
    log := log || pg_temp.ct_res(s = '2', 'G2 reads the ratings (ranking)', s);
    s := pg_temp.ct_exec('update public.cafe_ratings set cups_layered = 1');
    log := log || pg_temp.ct_res(s = 'ok 0', 'G2 cannot change G''s ratings', s);
    s := pg_temp.ct_exec('delete from public.cafe_ratings');
    log := log || pg_temp.ct_res(s = 'ok 0', 'G2 cannot delete G''s ratings', s);

    perform pg_temp.ct_as(u_b);
    s := pg_temp.ct_val(format('select cups_layered || '' '' || comment from public.cafe_ratings where day_id = %L', d_today));
    log := log || pg_temp.ct_res(s = '4 Jednak 4', 'B sees G''s rating and comment', s);
    s := pg_temp.ct_exec(format('insert into public.cafe_ratings (day_id, cups_layered) values (%L, 5)', d_future));
    log := log || pg_temp.ct_res(s like 'error 42501%', 'B cannot rate', s);
    s := pg_temp.ct_exec('update public.cafe_ratings set cups_layered = 5');
    log := log || pg_temp.ct_res(s = 'ok 0', 'B cannot change G''s rating', s);

    -- -----------------------------------------------------------------------
    step := '6 orders';
    perform pg_temp.ct_as(u_g);
    o1 := pg_temp.ct_val(format($q$insert into public.cafe_orders (day_id, note) values (%L, 'Mniej mleka') returning id$q$, d_today))::uuid;
    log := log || pg_temp.ct_res(o1 is not null, 'G orders today''s drink (requested)', null);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set note = 'Jednak więcej mleka' where id = %L$q$, o1));
    log := log || pg_temp.ct_res(s like '%BAD_TRANSITION%', 'G cannot edit the note of a placed order (G-5a)', s);
    o2 := pg_temp.ct_val(format($q$insert into public.cafe_orders (day_id, accepted_at, ready_at) values (%L, now(), now()) returning id$q$, d_past))::uuid;
    log := log || pg_temp.ct_res(o2 is not null, 'G orders yesterday''s drink', null);
    s := pg_temp.ct_val(format('select (accepted_at is null and ready_at is null)::text from public.cafe_orders where id = %L', o2));
    log := log || pg_temp.ct_res(s = 'true', 'accepted_at / ready_at sent by the guest are dropped (G-5b)', s);
    s := pg_temp.ct_exec(format('insert into public.cafe_orders (day_id, recipe_id) values (%L, %L)', d_past, r_matcha));
    log := log || pg_temp.ct_res(s like 'error 42703%', 'orders have no recipe_id: the guest cannot send one (R-5)', s);
    s := pg_temp.ct_exec(format('insert into public.cafe_orders (day_id) values (%L)', d_today));
    log := log || pg_temp.ct_res(s like 'error 23505%', 'a second open order for the same day is refused (R-6)', s);
    s := pg_temp.ct_exec(format('insert into public.cafe_orders (day_id) values (%L)', d_future));
    log := log || pg_temp.ct_res(s like '%NOT_FOUND%', 'G cannot order tomorrow''s drink', s);
    s := pg_temp.ct_exec($q$insert into public.cafe_orders (note) values ('Bez dnia')$q$);
    log := log || pg_temp.ct_res(s like '%NOT_FOUND%' or s like 'error 23502%', 'an order needs a day', s);
    s := pg_temp.ct_exec(format($q$insert into public.cafe_orders (day_id, status) values (%L, 'ready')$q$, d_today));
    log := log || pg_temp.ct_res(s like '%BAD_TRANSITION%', 'a new order must start as requested', s);
    s := pg_temp.ct_exec(format('insert into public.cafe_orders (day_id, guest_id) values (%L, %L)', d_today, u_g2));
    log := log || pg_temp.ct_res(s like '%FORBIDDEN%' or s like 'error 42501%', 'G cannot order in G2''s name', s);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'accepted' where id = %L$q$, o1));
    log := log || pg_temp.ct_res(s like '%BAD_TRANSITION%', 'G cannot accept an order', s);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'picked_up' where id = %L$q$, o1));
    log := log || pg_temp.ct_res(s like '%BAD_TRANSITION%', 'G cannot pick up an order that is not ready', s);
    s := pg_temp.ct_exec(format('delete from public.cafe_orders where id = %L', o1));
    log := log || pg_temp.ct_res(s like 'error 42501%', 'nobody deletes orders (G)', s);

    perform pg_temp.ct_as(u_g2);
    s := pg_temp.ct_val('select count(*) from public.cafe_orders');
    log := log || pg_temp.ct_res(s = '0', 'G2 does not see G''s orders', s);
    s := pg_temp.ct_exec($q$update public.cafe_orders set status = 'picked_up'$q$);
    log := log || pg_temp.ct_res(s = 'ok 0', 'G2 cannot touch G''s orders', s);

    perform pg_temp.ct_as(u_b);
    s := pg_temp.ct_val(format('select d.recipe_id from public.cafe_orders o join public.cafe_days d on d.id = o.day_id where o.id = %L', o2));
    log := log || pg_temp.ct_res(s = r_tonic::text, 'B finds the order''s recipe through its day', s);
    s := pg_temp.ct_val('select count(*) from public.cafe_orders');
    log := log || pg_temp.ct_res(s = '2', 'B sees both orders', s);
    s := pg_temp.ct_exec(format('insert into public.cafe_orders (day_id) values (%L)', d_today));
    log := log || pg_temp.ct_res(s like '%FORBIDDEN%' or s like 'error 42501%', 'B cannot place an order', s);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'ready' where id = %L$q$, o1));
    log := log || pg_temp.ct_res(s like '%BAD_TRANSITION%', 'B cannot skip requested -> ready', s);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'accepted', accepted_at = '2000-01-01' where id = %L$q$, o1));
    log := log || pg_temp.ct_res(s = 'ok 1', 'B accepts: requested -> accepted', s);
    s := pg_temp.ct_val(format($q$select (accepted_at > now() - interval '1 minute')::text from public.cafe_orders where id = %L$q$, o1));
    log := log || pg_temp.ct_res(s = 'true', 'accepted_at is set by the database, not by the client (G-5b)', s);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set note = 'Zmieniona' where id = %L$q$, o1));
    log := log || pg_temp.ct_res(s like '%BAD_TRANSITION%' or s like '%READ_ONLY%', 'B cannot rewrite the guest''s note', s);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'ready', note = 'Zmieniona' where id = %L$q$, o1));
    log := log || pg_temp.ct_res(s like '%READ_ONLY%', 'B cannot rewrite the note while changing status', s);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'ready', day_id = %L where id = %L$q$, d_past, o1));
    log := log || pg_temp.ct_res(s like '%READ_ONLY%', 'B cannot move an order to another day', s);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'ready' where id = %L$q$, o1));
    log := log || pg_temp.ct_res(s = 'ok 1', 'B marks ready: accepted -> ready', s);
    s := pg_temp.ct_val(format('select (ready_at is not null)::text from public.cafe_orders where id = %L', o1));
    log := log || pg_temp.ct_res(s = 'true', 'ready_at is set', s);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'picked_up' where id = %L$q$, o1));
    log := log || pg_temp.ct_res(s like '%BAD_TRANSITION%', 'B cannot mark picked_up (the guest does)', s);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'declined', barista_message = 'Brak toniku' where id = %L$q$, o2));
    log := log || pg_temp.ct_res(s = 'ok 1', 'B declines with a message: requested -> declined', s);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set barista_message = 'Inna wiadomość' where id = %L$q$, o2));
    log := log || pg_temp.ct_res(s like '%BAD_TRANSITION%', 'B cannot change barista_message without a status change (G-5d)', s);
    s := pg_temp.ct_exec(format('delete from public.cafe_orders where id = %L', o2));
    log := log || pg_temp.ct_res(s like 'error 42501%', 'nobody deletes orders (B)', s);

    perform pg_temp.ct_as(u_g);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'picked_up', barista_message = 'Hej' where id = %L$q$, o1));
    log := log || pg_temp.ct_res(s like '%READ_ONLY%', 'G cannot write barista_message', s);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'picked_up' where id = %L$q$, o1));
    log := log || pg_temp.ct_res(s = 'ok 1', 'G picks up: ready -> picked_up', s);
    o4 := pg_temp.ct_val(format('insert into public.cafe_orders (day_id) values (%L) returning id', d_today))::uuid;
    log := log || pg_temp.ct_res(o4 is not null, 'after pickup, G can order the same day again', null);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'requested' where id = %L$q$, o2));
    log := log || pg_temp.ct_res(s like '%BAD_TRANSITION%', 'a declined order stays declined', s);
    s := pg_temp.ct_val(format('select status || '' '' || barista_message from public.cafe_orders where id = %L', o2));
    log := log || pg_temp.ct_res(s = 'declined Brak toniku', 'G sees the decline and the barista''s message', s);
    s := pg_temp.ct_val($q$select string_agg(k, ',' order by k) from (select distinct jsonb_object_keys(to_jsonb(o)) k from public.cafe_orders o) x$q$);
    log := log || pg_temp.ct_res(s !~ 'recipe', 'the guest''s order rows carry no recipe field (R-5, realtime sends the same row)', s);
    s := pg_temp.ct_val($q$
      select concat_ws(' ',
        (select jsonb_agg(to_jsonb(x))::text from public.cafe_orders x),
        (select jsonb_agg(to_jsonb(x))::text from public.cafe_ratings x),
        (select jsonb_agg(to_jsonb(x))::text from public.cafe_profiles x),
        (select jsonb_agg(to_jsonb(x))::text from public.cafe_days x),
        (select jsonb_agg(to_jsonb(x))::text from public.cafe_push_subscriptions x),
        (select jsonb_agg(to_jsonb(x))::text from public.cafe_guest_drinks() x))$q$);
    log := log || pg_temp.ct_res(position(r_latte::text in s) = 0 and position(r_tonic::text in s) = 0
                                 and position(r_matcha::text in s) = 0,
      'no recipe id anywhere in what the guest can read (R-5)', left(s, 200));
    o3 := pg_temp.ct_val(format('insert into public.cafe_orders (day_id) values (%L) returning id', d_past))::uuid;

    perform pg_temp.ct_as(u_b);
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'accepted' where id = %L$q$, o3));
    s := pg_temp.ct_exec(format($q$update public.cafe_orders set status = 'declined' where id = %L$q$, o3));
    log := log || pg_temp.ct_res(s = 'ok 1', 'B declines an accepted order: accepted -> declined', s);

    -- A day with orders stays (the barista finds the order's recipe through it);
    -- a day without orders can be deleted.
    s := pg_temp.ct_exec_now(format('delete from public.cafe_days where id = %L', d_past));
    log := log || pg_temp.ct_res(s like 'error 23503%', 'a day with orders cannot be deleted', s);
    s := pg_temp.ct_exec_now(format('delete from public.cafe_days where id = %L', d_future));
    log := log || pg_temp.ct_res(s = 'ok 1', 'B deletes tomorrow''s day (no orders)', s);

    -- -----------------------------------------------------------------------
    step := '7 profiles and push subscriptions';
    perform pg_temp.ct_as(u_g);
    s := pg_temp.ct_val('select count(*) from public.cafe_profiles');
    log := log || pg_temp.ct_res(s = '3', 'G reads the 3 profiles of the household', s);
    s := pg_temp.ct_exec($q$update public.cafe_profiles set role = 'barista'$q$);
    log := log || pg_temp.ct_res(s like 'error 42501%', 'G cannot promote themselves to barista', s);
    s := pg_temp.ct_exec(format($q$insert into public.cafe_profiles (user_id, role) values (%L, 'barista')$q$, u_m));
    log := log || pg_temp.ct_res(s like 'error 42501%', 'G cannot add profiles', s);
    s := pg_temp.ct_exec($q$insert into public.cafe_push_subscriptions (endpoint, keys)
                            values ('https://push.example.test/g', '{"p256dh": "x", "auth": "y"}')$q$);
    log := log || pg_temp.ct_res(s = 'ok 1', 'G saves a push subscription', s);
    s := pg_temp.ct_exec(format($q$insert into public.cafe_push_subscriptions (user_id, endpoint, keys)
                            values (%L, 'https://push.example.test/fake', '{"p256dh": "x", "auth": "y"}')$q$, u_b));
    log := log || pg_temp.ct_res(s like 'error 42501%', 'G cannot save a subscription for B', s);
    s := pg_temp.ct_exec($q$insert into public.cafe_push_subscriptions (endpoint, keys)
                            values ('https://push.example.test/bad', '{"p256dh": "x"}')$q$);
    log := log || pg_temp.ct_res(s like 'error 23514%', 'push keys need p256dh and auth', s);
    perform pg_temp.ct_as(u_b);
    s := pg_temp.ct_val('select count(*) from public.cafe_push_subscriptions');
    log := log || pg_temp.ct_res(s = '0', 'B does not see G''s push subscription', s);

    -- -----------------------------------------------------------------------
    step := '8 member without a cafe profile';
    perform pg_temp.ct_as(u_m);
    s := pg_temp.ct_val('select public.cafe_role()');
    log := log || pg_temp.ct_res(s = 'NULL', 'M (Kitchen member, no profile) has no cafe role', s);
    s := pg_temp.ct_val('select public.current_household()');
    log := log || pg_temp.ct_res(s = h::text, 'fixture: M is in household H', s);
    foreach fn in array cafe_tables loop
      s := pg_temp.ct_val(format('select count(*) from public.%I', fn));
      log := log || pg_temp.ct_res(s = '0', 'M reads no rows of ' || fn, s);
    end loop;
    s := pg_temp.ct_val('select count(*) from public.cafe_recipe_kcal');
    log := log || pg_temp.ct_res(s = '0', 'M sees no kcal', s);
    s := pg_temp.ct_val('select count(*) from public.cafe_guest_drinks()');
    log := log || pg_temp.ct_res(s like '%NO_PROFILE%', 'M gets NO_PROFILE from cafe_guest_drinks()', s);
    s := pg_temp.ct_val('select count(*) from public.cafe_recipe_availability()');
    log := log || pg_temp.ct_res(s like '%FORBIDDEN%', 'M gets FORBIDDEN from cafe_recipe_availability()', s);
    s := pg_temp.ct_exec($q$insert into public.cafe_ingredients (name, category) values ('Intruz', 'base')$q$);
    log := log || pg_temp.ct_res(s like 'error 42501%', 'M cannot add an ingredient', s);
    s := pg_temp.ct_exec(format($q$insert into public.cafe_ingredients (household_id, name, category, pantry_item_id)
                                   values (%L, 'Wyrocznia', 'base', %L)$q$, h, gen_random_uuid()));
    log := log || pg_temp.ct_res(s like '%FORBIDDEN%' or s like 'error 42501%',
      'M probing a random pantry id gets FORBIDDEN, not BAD_PANTRY_ITEM (R-3)', s);
    s := pg_temp.ct_exec(format($q$insert into public.cafe_ingredients (household_id, name, category, pantry_item_id)
                                   values (%L, 'Wyrocznia', 'base', %L)$q$, h, p_milk));
    log := log || pg_temp.ct_res(s like '%FORBIDDEN%' or s like 'error 42501%',
      'M probing an existing pantry id gets the same answer (R-3)', s);
    s := pg_temp.ct_exec(format('insert into public.cafe_ratings (day_id, cups_layered) values (%L, 5)', d_today));
    log := log || pg_temp.ct_res(s like 'error 42501%', 'M cannot rate', s);
    s := pg_temp.ct_exec(format('insert into public.cafe_orders (day_id) values (%L)', d_today));
    log := log || pg_temp.ct_res(s like '%NO_PROFILE%' or s like 'error 42501%', 'M cannot order', s);
    s := pg_temp.ct_exec($q$insert into public.cafe_push_subscriptions (endpoint, keys)
                            values ('https://push.example.test/m', '{"p256dh": "x", "auth": "y"}')$q$);
    log := log || pg_temp.ct_res(s like 'error 42501%', 'M cannot save a push subscription', s);
    foreach fn in array secret_tables || array['cafe_days', 'cafe_ratings', 'cafe_orders'] loop
      s := pg_temp.ct_exec(format('update public.%I set updated_at = now()', fn));
      log := log || pg_temp.ct_res(s = 'ok 0' or s like 'error 42501%', 'M updates no rows of ' || fn, s);
    end loop;

    -- G-3: G moves to another Kitchen household; their profile (still for H)
    -- stops counting.
    perform pg_temp.ct_admin();
    update public.household_members set household_id = h2 where user_id = u_g;
    perform pg_temp.ct_as(u_g);
    s := pg_temp.ct_val('select public.cafe_role()');
    log := log || pg_temp.ct_res(s = 'NULL', 'G in another household has no cafe role (G-3)', s);
    s := pg_temp.ct_val('select count(*) from public.cafe_guest_drinks()');
    log := log || pg_temp.ct_res(s like '%NO_PROFILE%', 'G in another household gets NO_PROFILE (G-3)', s);
    s := pg_temp.ct_val(format('select count(*) from public.cafe_ratings where household_id = %L', h));
    log := log || pg_temp.ct_res(s = '0', 'G in another household reads no ratings of H (G-3)', s);
    s := pg_temp.ct_val(format('select count(*) from public.cafe_orders where household_id = %L', h));
    log := log || pg_temp.ct_res(s = '0', 'G in another household reads not even their own old orders (G-3)', s);
    perform pg_temp.ct_admin();
    update public.household_members set household_id = h where user_id = u_g;

    -- -----------------------------------------------------------------------
    step := '9 outsider from another household';
    perform pg_temp.ct_as(u_o);
    s := pg_temp.ct_val('select public.cafe_role()');
    log := log || pg_temp.ct_res(s = 'barista', 'O is a barista, but in household H2', s);
    foreach fn in array cafe_tables loop
      s := pg_temp.ct_val(format('select count(*) from public.%I where household_id = %L', fn, h));
      log := log || pg_temp.ct_res(s = '0', 'O reads no rows of H in ' || fn, s);
      s := pg_temp.ct_exec(format('update public.%I set updated_at = now() where household_id = %L', fn, h));
      log := log || pg_temp.ct_res(s = 'ok 0' or s like 'error 42501%', 'O updates no rows of H in ' || fn, s);
    end loop;
    s := pg_temp.ct_val('select count(*) from public.cafe_guest_drinks()');
    log := log || pg_temp.ct_res(s = '0', 'O sees none of H''s drinks', s);
    s := pg_temp.ct_val(format('select count(*) from public.cafe_recipe_kcal where recipe_id = %L', r_latte));
    log := log || pg_temp.ct_res(s = '0', 'O sees no kcal of H''s recipes', s);
    s := pg_temp.ct_exec(format($q$insert into public.cafe_ingredients (household_id, name, category) values (%L, 'Podrzutek', 'base')$q$, h));
    log := log || pg_temp.ct_res(s like 'error 42501%', 'O cannot write into H', s);
    s := pg_temp.ct_exec_now(format($q$insert into public.cafe_days (date, recipe_id) values (public.cafe_today(), %L)$q$, r_latte));
    log := log || pg_temp.ct_res(s like 'error 23503%', 'O cannot use H''s recipe for their own day', s);
    r_out := pg_temp.ct_val($q$insert into public.cafe_recipes (name) values ('Obca kawa') returning id$q$)::uuid;
    s := pg_temp.ct_exec_now(format('insert into public.cafe_recipe_items (recipe_id, ingredient_id, amount) values (%L, %L, 10)', r_out, i_milk));
    log := log || pg_temp.ct_res(s like 'error 23503%', 'O cannot use H''s ingredient in their recipe', s);
    d_out := pg_temp.ct_val(format($q$insert into public.cafe_days (date, recipe_id) values (public.cafe_today() - 3, %L) returning id$q$, r_out))::uuid;
    perform pg_temp.ct_as(u_g);
    s := pg_temp.ct_exec(format('insert into public.cafe_orders (day_id) values (%L)', d_out));
    log := log || pg_temp.ct_res(s like '%NOT_FOUND%', 'G cannot order a day of another household (G-5c)', s);
    s := pg_temp.ct_exec(format('insert into public.cafe_ratings (day_id, cups_layered) values (%L, 5)', d_out));
    log := log || pg_temp.ct_res(s like 'error 42501%' or s like 'error 23503%', 'G cannot rate a day of another household', s);

    -- -----------------------------------------------------------------------
    step := '10 signed out and no user id';
    perform pg_temp.ct_as(null, 'anon');
    foreach fn in array cafe_tables || array['cafe_recipe_kcal'] loop
      s := pg_temp.ct_val(format('select count(*) from public.%I', fn));
      log := log || pg_temp.ct_res(s like 'error 42501%', 'anon cannot read ' || fn, s);
    end loop;
    foreach fn in array client_calls loop
      s := pg_temp.ct_val(fn);
      log := log || pg_temp.ct_res(s like 'error 42501%', 'anon cannot run: ' || fn, s);
    end loop;
    s := pg_temp.ct_exec($q$insert into public.cafe_orders (day_id) values (gen_random_uuid())$q$);
    log := log || pg_temp.ct_res(s like 'error 42501%', 'anon cannot order', s);

    perform pg_temp.ct_as(null, 'authenticated');
    s := pg_temp.ct_val('select count(*) from public.cafe_guest_drinks()');
    log := log || pg_temp.ct_res(s like '%NOT_SIGNED_IN%', 'authenticated without a user id gets NOT_SIGNED_IN', s);
    s := pg_temp.ct_val('select count(*) from public.cafe_days');
    log := log || pg_temp.ct_res(s = '0', 'authenticated without a user id reads no days', s);

    perform pg_temp.ct_as(u_l);
    s := pg_temp.ct_val('select count(*) from public.cafe_guest_drinks()');
    log := log || pg_temp.ct_res(s like '%NO_PROFILE%', 'L (no household) gets NO_PROFILE', s);
    s := pg_temp.ct_val('select count(*) from public.cafe_profiles');
    log := log || pg_temp.ct_res(s = '0', 'L reads no profiles', s);

    -- -----------------------------------------------------------------------
    -- -----------------------------------------------------------------------
    step := '11 deleting a whole household (R-8)';
    perform pg_temp.ct_admin();
    s := pg_temp.ct_exec_now(format('delete from public.households where id = %L', h));
    log := log || pg_temp.ct_res(s = 'ok 1', 'household H with all its HomeCafe data can be deleted (cascade, deferred checks pass)', s);
    s := pg_temp.ct_val(format($q$
      select string_agg(t, ', ') from (
        select 'cafe_profiles' t, count(*) n from public.cafe_profiles where household_id = %1$L
        union all select 'cafe_ingredients', count(*) from public.cafe_ingredients where household_id = %1$L
        union all select 'cafe_recipes', count(*) from public.cafe_recipes where household_id = %1$L
        union all select 'cafe_recipe_items', count(*) from public.cafe_recipe_items where household_id = %1$L
        union all select 'cafe_days', count(*) from public.cafe_days where household_id = %1$L
        union all select 'cafe_ratings', count(*) from public.cafe_ratings where household_id = %1$L
        union all select 'cafe_orders', count(*) from public.cafe_orders where household_id = %1$L
        union all select 'cafe_push_subscriptions', count(*) from public.cafe_push_subscriptions where household_id = %1$L
      ) x where n > 0$q$, h));
    log := log || pg_temp.ct_res(s = 'NULL', 'no cafe_ rows of H are left', 'tables with rows: ' || s);

    -- -----------------------------------------------------------------------
    step := 'done';
    perform pg_temp.ct_admin();
    raise exception using errcode = 'CT001', message = 'roll back all test data';
  exception
    when sqlstate 'CT001' then
      null;   -- expected: everything above is rolled back
    when others then
      log := log || pg_temp.ct_res(false, 'test run stopped early at step: ' || step, sqlstate || ' ' || sqlerrm);
  end;

  perform pg_temp.ct_admin();

  return query
    select 0,
           case when count(*) filter (where e->>'result' = 'FAIL') = 0 then 'PASS' else 'FAIL' end,
           'SUMMARY',
           format('%s passed, %s failed', count(*) filter (where e->>'result' = 'PASS'),
                                           count(*) filter (where e->>'result' = 'FAIL'))
    from jsonb_array_elements(log) as e
    union all
    select x.i::integer, x.e->>'result', x.e->>'test', x.e->>'detail'
    from jsonb_array_elements(log) with ordinality as x(e, i)
    order by 1;
end $$;

select * from pg_temp.ct_run();
