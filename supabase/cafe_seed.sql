-- HomeCafe — sample ingredients
--
-- Run in the Supabase SQL Editor AFTER cafe_schema.sql and AFTER the barista's
-- row exists in cafe_profiles (docs/SETUP-DB.md). The ingredients go to the
-- barista's household. Idempotent: an ingredient whose name already exists in
-- that household is skipped (on conflict do nothing), so running it again or
-- after editing ingredients in the app changes nothing.
--
-- Names are user data, so they are Polish. kcal_per_100 is per 100 ml / 100 g
-- (rounded, typical values). Ice and water are always counted as available.

do $$
declare
  v_household uuid;
begin
  select household_id into v_household
  from public.cafe_profiles
  where role = 'barista'
  order by created_at
  limit 1;

  if v_household is null then
    raise exception 'No barista in cafe_profiles yet: add the roles first (docs/SETUP-DB.md)';
  end if;

  insert into public.cafe_ingredients (household_id, name, category, color_hex, kcal_per_100, unit)
  values
    (v_household, 'Espresso',          'base',    '#3B2416',   2, 'ml'),
    (v_household, 'Cold brew',         'base',    '#4A2F1E',   2, 'ml'),
    (v_household, 'Matcha',            'base',    '#6E8B3D', 320, 'g'),
    (v_household, 'Hojicha',           'base',    '#8A5A3B', 300, 'g'),
    (v_household, 'Woda',              'base',    '#E4EEF3',   0, 'ml'),
    (v_household, 'Mleko',             'milk',    '#EFE6D8',  64, 'ml'),
    (v_household, 'Mleko owsiane',     'milk',    '#E9DCC3',  45, 'ml'),
    (v_household, 'Tonik',             'tonic',   '#F2F5F0',  35, 'ml'),
    (v_household, 'Syrop waniliowy',   'syrup',   '#E8C27A', 260, 'ml'),
    (v_household, 'Syrop karmelowy',   'syrup',   '#C98A3E', 270, 'ml'),
    (v_household, 'Bita śmietana',     'topping', '#FBF7EF', 260, 'g'),
    (v_household, 'Kakao',             'topping', '#5C3A21', 230, 'g'),
    (v_household, 'Kostki lodu',       'ice',     '#DDEBF2',   0, 'szt')
  on conflict (household_id, name_key) do nothing;
end
$$;

select name, category, color_hex, kcal_per_100, unit
from public.cafe_ingredients
order by category, name;
