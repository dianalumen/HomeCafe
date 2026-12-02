# HomeCafe — postęp

Następna sesja startuje od: `docs/PLAN.md` + `docs/PROGRESS.md` + `docs/CONVENTIONS.md` (+ `docs/DISCREPANCIES.md`), nie od historii czatu.

## Krok 0 zrobiony (2.12.2026)

Rekonesans Kuchni, bez budowy aplikacji.

- Repo `dianalumen/HomeCafe` było **puste** (publiczne, bez gałęzi). Nic nie nadpisano. Klon w `~/Documents/code/homecafe`.
- Dodano `docs/PLAN.md`, `docs/SPEC.md` (kopie), `docs/CONVENTIONS.md`, `docs/DISCREPANCIES.md`, ten plik oraz `.gitignore` (`config.js`).
- Kuchnia przeczytana **tylko do odczytu** (`main` = `2dc1131`, brak zmian w jej repo; żadnych wartości z `config.js` nie odczytywano ani nie zapisano).
- Najważniejsze ustalenia:
  - Tabela spiżarni to **`public.pantry_items`** (kolumny w `CONVENTIONS.md §6`); `amount = 0` to „skończyło się”, `null` to „nieznana ilość”, `low` to flaga „Mało”.
  - Kuchnia **nie ma tabeli profili**: tożsamość to `auth.users` + `household_members` (jeden dom na użytkownika).
  - Kuchnia **nie ma** Edge Functions, push, VAPID ani webhooków; ma Realtime i Storage.
  - Schemat to jeden idempotentny `supabase/schema.sql` (bez katalogu migracji), testy bazy w `supabase/tests.sql`.
  - Deploy: GitHub Actions → Pages, sekrety `SUPABASE_URL` + `SUPABASE_KEY`, `config.js` generowany w workflow.
  - Obie apki są na tym samym origin (`dianalumen.github.io`), a SW Kuchni kasuje cudze cache (D-11).

## Decyzje (2.12.2026)

Przyjęte wszystkie rekomendacje z `DISCREPANCIES.md`:

1. **D-01** Wspólny projekt Supabase z Kuchnią: TAK (świadome odstępstwo od README Kuchni).
2. **D-02** Oba konta (barista i gość) są w tym samym `household` w Kuchni: TAK. Tabele `cafe_*` mają `household_id default public.current_household()`.
3. **D-03** `pantry_item_id`: nullable FK do `public.pantry_items(id)` `on delete set null` + dopasowanie po `name_key`, gdy FK jest `null`.
4. **D-05/D-06** Push w kroku 6. Edge Function wdrażana ręcznie, prywatny klucz VAPID tylko w sekretach Supabase. W kroku 1 tylko tabela `cafe_push_subscriptions`.
5. **D-11** Hosting `github.io/homecafe/`, ryzyko kasowania cache przez SW Kuchni zaakceptowane.
6. **D-10** Tylko tryb jasny, dwa fonty.
7. **D-04** Tylko logowanie i reset hasła.
8. Tryb `?demo` kopiujemy z Kuchni.
9. Nazwa „HomeCafe”, `theme-color` `#2B3FB0`.

## Krok 1 zrobiony w repo (2.12.2026), czeka na uruchomienie w Supabase

Gałąź `step-1-db` (od `step-0-recon`). Pliki:

- `supabase/cafe_schema.sql`: idempotentny schemat (8 tabel `cafe_*`, RLS, granty, `updated_at`, realtime, RPC i widok).
- `supabase/cafe_tests.sql`: testy PASS/FAIL (ok. 190 sprawdzeń, wszystko wycofywane).
- `supabase/cafe_seed.sql`: 13 przykładowych składników do domu baristy.
- `docs/SETUP-DB.md`: co wkleić, w jakiej kolejności, jak wpisać role i jakie wyniki są oczekiwane.

Ustalenia podjęte w tym kroku (do wiadomości kolejnych sesji):

- **Brak dostępu bez profilu.** `cafe_role()` (security definer) zwraca rolę tylko, gdy wiersz `cafe_profiles` należy do bieżącego domu użytkownika w Kuchni. Każda polityka wymaga roli, więc członek domu bez profilu, obcy i anon widzą zero wierszy.
- **`cafe_profiles`** ma klucz `user_id` (bez osobnego `id`, zgodnie z D-02). `household_id` wypełnia trigger z `household_members`. Klient ma tylko `select`.
- **Gość i napoje:** RPC `cafe_guest_drinks()` (security definer) zamiast widoku, żeby uniknąć widoku z uprawnieniami właściciela i wycieku przez filtry. Zwraca `day_id, date, name, is_cold, layers [{color_hex, share}]`. Dla gościa tylko `date <= cafe_today()` (Europe/Warsaw), dla baristy wszystkie dni. `share` liczony z warstw `ml` i `g` (gram ≈ ml). Składniki w `szt` i kategoria `ice` nie są warstwami, bo lód rysuje się z `is_cold`.
- **`cafe_days`** gość czyta bezpośrednio tylko dla dni ≤ dziś (potrzebne do realtime). Widzi tam `recipe_id` jako nieprzezroczyste id, bez dostępu do tabel przepisów.
- **Kalorie:** widok `cafe_recipe_kcal` z `security_invoker = true` i dodatkowym warunkiem roli, więc tylko barista dostaje wiersze. Zaokrąglone do pełnych kcal.
- **Dostępność:** `cafe_recipe_availability()` (security invoker, tylko barista). Lód: kategoria `ice` albo nazwa `lód`/`kostki lodu`. Woda: nazwy `woda`, `woda z kranu`, `gorąca woda`. Gdy jest `pantry_item_id`, liczy się tylko ta pozycja, w przeciwnym razie dopasowanie po `name_key`. Regułę „mamy to” skopiowano z Kuchni (`not low` i `amount is null or > 0`). Link do pozycji spiżarni z innego domu blokuje trigger (`BAD_PANTRY_ITEM`).
- **Zamówienia:** gość podaje `day_id` (dzień ≤ dziś), a `recipe_id` przepisuje trigger z dnia. Przejścia pilnuje trigger `cafe_orders_guard`: barista `requested→accepted→ready`, `requested|accepted→declined`, gość `ready→picked_up`. `accepted_at`/`ready_at` ustawia baza. Nikt nie kasuje zamówień. Usunięcie dnia zostawia zamówienia z `day_id = null`.
- **Usuwanie:** przepis użyty w dniu lub zamówieniu i składnik użyty w przepisie są chronione (`on delete restrict`, błąd `23503`). UI kroku 4 musi to obsłużyć.
- **Stabilne id** w `cafe_recipe_items`: UI edytora ma aktualizować wiersze w miejscu, a nie kasować i wstawiać od nowa.
- **Własna funkcja `cafe_set_updated_at()`** zamiast `set_updated_at()` Kuchni, żeby nie zależeć od jej funkcji.
- **Zależność od Kuchni:** FK do `households(id)` i `pantry_items(id)` dodają wewnętrzne triggery RI po stronie tabel Kuchni. To skutek decyzji 3, a nie zmiana ich definicji. Test 1T powinien to uwzględnić przy diffie schematu.
- **Nie zweryfikowano na żywej bazie.** Lokalnie nie ma Postgresa, więc SQL nie był uruchomiony. Pierwsze uruchomienie `cafe_schema.sql` i `cafe_tests.sql` robi użytkownik.

## Akcje po Twojej stronie (⏸, jeszcze nie teraz)

- Dodać sekrety `SUPABASE_URL` i `SUPABASE_KEY` w repo HomeCafe i włączyć Pages ze źródłem „GitHub Actions” (przed krokiem 2).
- Dopisać `https://dianalumen.github.io/homecafe/**` (oraz `http://localhost:8000/**`) do *Redirect URLs* w Supabase.
- **Teraz:** uruchomić `cafe_schema.sql`, `cafe_tests.sql`, wpisać role w `cafe_profiles` i uruchomić `cafe_seed.sql` według `docs/SETUP-DB.md`.
- Klucze VAPID i webhook przed krokiem 6.

## Następny krok

1. Ty: kroki z `docs/SETUP-DB.md` (schemat → testy → role → seed). Jeśli testy dadzą `FAIL`, wiersze `FAIL` wracają do sesji budującej (Opus) do poprawki.
2. Krok 1T (Sonnet 5.5 · high): niezależny test bazy według `PLAN.md`, z diffem schematu Kuchni przed i po.
3. Krok 2: szkielet PWA.

## Lista błędów z testów

### Test 1T (2.12.2026, Sonnet 5.5, przegląd statyczny, szczegóły w `docs/TEST-1T.md`)

Wynik: **0 FAIL, 8 RYZYK, 10 luk w testach.** Nie znaleziono drogi gościa do składników, ilości, kcal, notatek ani do dni z przyszłości. Obcy i anon nie mają dostępu. Kuchnia nietknięta (poza `add table` do publikacji i FK).

- **R-1 (średnie)** gość ma pełny zapis do `pantry_items` Kuchni (D-02), więc może fałszować „dostępność”. Decyzja do podtrzymania.
- **R-2 (średnie, krok 6)** `cafe_push_subscriptions.endpoint` bez allowlisty hostów: SSRF z Edge Function.
- **R-3** trigger `cafe_ingredients_check_pantry` działa przed RLS jako wyrocznia (poprawka: kilka linii).
- **R-4** Realtime DELETE nie podlega RLS (tylko `id`). **R-5** gość widzi `recipe_id` w `cafe_days`/`cafe_orders`. **R-6** brak limitu zamówień. **R-7** strażnik zamówień pomija inne role bazy. **R-8** `on delete restrict` może zablokować ręczne kasowanie household (do sprawdzenia zapytaniem Q6).
- Do zrobienia przez użytkownika: zapytania Q1–Q6 z `TEST-1T.md` i test ręczny dwóch sesji (Realtime, PostgREST). Poprawki wracają do sesji budującej (Opus).

### Poprawki po 1T (2.12.2026, Opus 5.5, commit „Fix TEST-1T R-3, R-6, R-8”)

- **R-3 naprawione.** `cafe_ingredients_check_pantry()` przy niepustym `pantry_item_id` najpierw sprawdza, czy klient (`role` = `anon`/`authenticated`) jest baristą własnego domu. Jeśli nie, zwraca `FORBIDDEN`, więc nie da się już sprawdzić przed RLS, czy dane id pozycji spiżarni istnieje. Funkcja jest `security definer`, dlatego warunek czyta ustawienie `role`, a nie `current_user`. Testy: gość i członek bez profilu dostają tę samą odpowiedź dla losowego i dla istniejącego id.
- **R-6 naprawione.** Unikalny indeks częściowy `cafe_orders_one_open_per_day (guest_id, day_id) where status in ('requested','accepted','ready')`. Drugie otwarte zamówienie na ten sam dzień daje `23505` (opisane w `SETUP-DB.md`). Testy: drugie zamówienie jest odrzucone, a po odbiorze można zamówić ponownie. Jeśli w bazie byłyby już dwa otwarte zamówienia na ten sam dzień, indeks się nie utworzy (dziś danych brak).
- **R-8 naprawione zachowawczo.** Q6 nie zostało uruchomione, bo ta sesja nie ma dostępu do bazy, więc nie wiadomo, czy błąd faktycznie występował. Trzy klucze obce „w użyciu” (`cafe_recipe_items → cafe_ingredients`, `cafe_days → cafe_recipes`, `cafe_orders → cafe_recipes`) dostały nazwy (`*_ingredient_fkey`, `*_recipe_fkey`) i `on delete no action deferrable initially deferred`. Blok `DO` w schemacie podmienia stare klucze `RESTRICT` w już utworzonej bazie (wyłącznie na tabelach `cafe_*`). Usunięcie używanego przepisu albo składnika nadal daje `23503`, tylko przy zatwierdzeniu żądania. Testy: helper `ct_exec_now` wymusza sprawdzenie odroczonych kluczy, testy statyczne pilnują, że żaden klucz `cafe_*` nie jest `RESTRICT`, a nowy krok 11 kasuje cały dom H z danymi HomeCafe i sprawdza, że nic nie zostało. Krok 11 zastępuje Q6.
- **R-5 naprawione (decyzja użytkowniczki).** Gość nie dostaje `recipe_id` żadną drogą, także przez Realtime:
  - `cafe_days` jest tylko dla baristy (polityka gościa usunięta), a napoje gość dostaje wyłącznie z `cafe_guest_drinks()`;
  - z `cafe_orders` usunięto kolumnę `recipe_id` (`drop column if exists` przy ponownym uruchomieniu schematu), a `day_id` jest wymagane. Barista znajduje przepis przez `cafe_days`;
  - FK `cafe_orders_day_fkey` ma `no action deferrable initially deferred`, więc dnia z zamówieniami nie da się usunąć (`23503`), bo zamówienie straciłoby przepis. Zmienić przepis dnia można;
  - nowa funkcja `cafe_day_open(day_id)` (security definer, tak/nie) zastępuje w politykach ocen i w strażniku zamówień czytanie `cafe_days` przez gościa;
  - skutek dla kroku 5: gość nie dostaje zdarzeń Realtime z `cafe_days`. Nowy napój dnia widzi po odświeżeniu `cafe_guest_drinks()` (`visibilitychange`, start, północ).
- **R-1 bez zmian (świadoma decyzja użytkowniczki).** Spiżarnia należy do Kuchni, a jej polityk nie zmieniamy. Gość jako członek domu ma do niej pełny dostęp, więc dostępność przepisów jest dla baristy tylko informacją pomocniczą. Adnotacja dopisana też w `TEST-1T.md`.
- R-2, R-4, R-7: bez zmian.
- **Nowe testy z raportu:**
  - G-1: `cafe_date_at(timestamptz)` sprawdzone dla północy zimą i latem oraz w dniach zmiany czasu;
  - G-3: gość przeniesiony do innego domu w Kuchni traci rolę i dostęp;
  - G-4: dokładna lista funkcji `cafe_*` dostępnych dla `authenticated` i `search_path` we wszystkich `security definer`;
  - G-5: notatka gościa po złożeniu zamówienia, `accepted_at`/`ready_at` od klienta, dzień z innego domu, `barista_message` bez zmiany statusu, drugie otwarte zamówienie;
  - R-5: brak `recipe_id` w kolumnach i w całej treści, którą gość może odczytać.
- **Do zrobienia przez użytkowniczkę:** ponownie uruchomić `cafe_schema.sql`, a potem `cafe_tests.sql`. Wiersz 0 powinien pokazać `PASS` (ok. 220 sprawdzeń, 0 failed).
