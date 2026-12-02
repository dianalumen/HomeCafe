# HomeCafe — uruchomienie bazy (krok 1)

Wszystko robisz ręcznie w **Supabase → SQL Editor**, w projekcie Kuchni, tak jak przy Kuchni.
Każdy plik wklejasz **w całości** w nowe zapytanie (*New query*) i klikasz **Run**.
Żaden plik nie zmienia tabel Kuchni. Wszystkie obiekty HomeCafe mają prefiks `cafe_`.

## Kolejność

| # | Co | Plik | Czego się spodziewać |
|---|---|---|---|
| 0 | (opcjonalnie) sprawdź, że oba konta są w tym samym domu Kuchni | zapytanie z sekcji „0” poniżej | dwa wiersze z **tym samym** `household_id` |
| 1 | schemat | `supabase/cafe_schema.sql` | „Success. No rows returned” |
| 2 | testy | `supabase/cafe_tests.sql` | wiersz 0: `PASS`, `SUMMARY`, „N passed, 0 failed” (ok. 220 sprawdzeń) |
| 3 | role | zapytanie z sekcji „3” poniżej | dwa wiersze: `barista` i `guest` |
| 4 | przykładowe składniki | `supabase/cafe_seed.sql` | lista 13 składników |
| 5 | (opcjonalnie) testy Kuchni | `supabase/tests.sql` z repo Kuchni | jak dotąd: wiersz 0 `PASS` |

Po każdej zmianie schematu (np. poprawkach z testu 1T) uruchom ponownie krok 1 i krok 2. Kroki 1, 2 i 4 można powtarzać bez szkody (pliki są idempotentne, a testy wszystko po sobie cofają).

## 0. Czy oba konta są w jednym domu?

Wpisz swoje dwa adresy e-mail:

```sql
select u.email, m.household_id
from auth.users u
left join public.household_members m on m.user_id = u.id
where u.email in ('barista@example.com', 'gosc@example.com');
```

Oba wiersze muszą mieć ten sam, niepusty `household_id` (decyzja 2 z 2.12.2026). Jeśli gość nie ma domu,
niech najpierw dołączy do Twojego domu w Kuchni kodem zaproszenia.

## 2. Testy: co znaczy wynik

- Wiersz 0 (`SUMMARY`) mówi `PASS` i „… passed, 0 failed”. To jest oczekiwany wynik.
- Jeśli jest `FAIL`, skopiuj wszystkie wiersze z `FAIL` (kolumna `detail` mówi, co wróciło) i wklej je do sesji.
- Wiersz „test run stopped early at step: …” oznacza, że test przerwał się w danym kroku. Też go skopiuj.
- Testy tworzą fałszywych użytkowników i dane, a na końcu wszystko wycofują. W bazie nic nie zostaje.

## 3. Role w `cafe_profiles`

Rolę zmienia się tylko ręcznie, tutaj. Wpisz swoje adresy i imiona:

```sql
insert into public.cafe_profiles (user_id, role, display_name)
select id, 'barista', 'Barista' from auth.users where email = 'barista@example.com'
union all
select id, 'guest', 'Gość' from auth.users where email = 'gosc@example.com'
on conflict (user_id) do update
  set role = excluded.role, display_name = excluded.display_name;

select u.email, p.role, p.display_name, p.household_id
from public.cafe_profiles p
join auth.users u on u.id = p.user_id;
```

- `household_id` uzupełnia się sam z domu w Kuchni. Jeśli konto nie ma domu, zobaczysz błąd `NO_HOUSEHOLD`.
- Konto bez wiersza w `cafe_profiles` nie ma w HomeCafe żadnego dostępu, nawet gdy jest w Twoim domu w Kuchni.
- Usunięcie dostępu: `delete from public.cafe_profiles where user_id = (select id from auth.users where email = '…');`

## 4. Przykładowe składniki

`cafe_seed.sql` dodaje 13 składników (espresso, cold brew, matcha, hojicha, woda, mleko, mleko owsiane,
tonik, dwa syropy, bita śmietana, kakao, kostki lodu) do domu baristy. Działa dopiero po kroku 3.
Składnik o tej samej nazwie jest pomijany, więc ponowne uruchomienie niczego nie psuje.

## Co jest w schemacie (skrót)

- Tabele: `cafe_profiles`, `cafe_ingredients`, `cafe_recipes`, `cafe_recipe_items`, `cafe_days`,
  `cafe_ratings`, `cafe_orders`, `cafe_push_subscriptions`. Wszystkie mają RLS, `household_id`, `created_at`, `updated_at`.
- `cafe_role()` zwraca `barista`, `guest` albo nic. Wszystkie polityki opierają się na niej.
- Gość dostaje napoje wyłącznie przez RPC `cafe_guest_drinks()`: `day_id`, `date`, `name`, `is_cold`
  i `layers` = `[{color_hex, share}]`, tylko dni do dziś (Europe/Warsaw). Tabele składników i przepisów
  są dla gościa puste, tak samo `cafe_days`. Żaden wiersz, który gość może odczytać (także przez Realtime), nie zawiera `recipe_id` (R-5).
- Kalorie: widok `cafe_recipe_kcal` (tylko barista; dla innych pusty).
- Dostępność ze spiżarni: RPC `cafe_recipe_availability()` (tylko barista): `recipe_id`, `can_make`,
  `missing_count`, `missing` (nazwy brakujących), posortowane od przepisów kompletnych.
  Lód (kategoria `ice`) i woda zawsze są dostępne. Jeśli składnik ma `pantry_item_id`, liczy się ta pozycja,
  a jeśli nie ma, pozycja spiżarni o tej samej nazwie (bez względu na wielkość liter i spacje).
  Pozycja jest dostępna, gdy nie ma flagi „Mało” i jej ilość jest nieznana albo większa od zera.
- Zamówienia: gość tworzy (`requested`, podaje tylko `day_id`; w `cafe_orders` nie ma `recipe_id`, barista znajduje przepis przez `cafe_days`), barista `accepted` → `ready`
  albo `declined`, gość `picked_up`. Inne przejścia baza odrzuca (`BAD_TRANSITION`).
- Realtime: `cafe_orders`, `cafe_days`, `cafe_ratings`. Gość nie dostaje zdarzeń z `cafe_days`, więc nowy napój dnia widzi po odświeżeniu `cafe_guest_drinks()` (np. po powrocie do apki).
- Dzień, który ma zamówienia, nie da się usunąć (`23503`). Przepis dnia można zmienić.

## Kody błędów z bazy (dla UI)

`NOT_SIGNED_IN`, `NO_PROFILE`, `FORBIDDEN`, `NOT_FOUND`, `BAD_TRANSITION`, `READ_ONLY`, `BAD_PANTRY_ITEM`,
`NO_HOUSEHOLD` (tylko przy ręcznym dodawaniu roli).

- `23503`: usunięcie przepisu, składnika albo dnia, który jest w użyciu (dzień z zamówieniami). Te klucze obce są sprawdzane przy zatwierdzeniu
  transakcji (R-8), ale w PostgREST każde żądanie to osobna transakcja, więc błąd wraca w odpowiedzi na to samo żądanie.
- `23505`: gość ma już otwarte zamówienie (`requested`, `accepted` albo `ready`) na ten sam dzień (R-6).
  UI pokazuje wtedy bieżące zamówienie zamiast tworzyć nowe. Ten sam kod wraca przy drugiej ocenie tego samego dnia
  i drugim napoju na tę samą datę.
