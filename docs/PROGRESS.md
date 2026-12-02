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

## Krok 2 zrobiony w repo (2.12.2026): szkielet PWA

Gałąź `claude/step-2-shell-eb9807` (od `step-1-db`), PR do `step-1-db`. Wszystko sprawdzone lokalnie w przeglądarce (375 px, `?demo`, obie role). **Nie sprawdzono** logowania na prawdziwym Supabase ani ekranu „Brak dostępu” z prawdziwym kontem (tylko bramka wywołana ręcznie) ani SW na https.

Pliki: `index.html`, `app.js`, `styles.css`, `sw.js`, `manifest.webmanifest`, `config.example.js`, `i18n/pl.js`, `icons/` (+ `tools/make_icons.py`), `js/`, `tests/`, `.github/workflows/pages.yml`.

**Podział pod kroki 4 i 5 (równolegle, bez konfliktów):**

- `js/barista/*` należy do kroku 4, `js/guest/*` do kroku 5. Każdy ekran to plik `{ mount(root, params), update?, unmount?, tab? }` (domyślny eksport), a `routes.js` roli (`tabs`, `views`, `home`) wylicza ekrany. Nowy ekran = nowy plik + wpis w `routes.js` swojej roli.
- Wspólne (`js/shared/`: `router.js`, `nav.js`, `screen.js`), `app.js`, `index.html`, `sw.js`, `styles.css` i `i18n/pl.js` to pliki, które mogą dotykać oba kroki. Zasada: **dopisywać na końcu własnej sekcji, niczego nie przestawiać**. Teksty UI dopisuj pod komentarzem z nazwą kroku na końcu `i18n/pl.js`, style pod własnym nagłówkiem na końcu `styles.css` (albo osobny `js/<rola>/<rola>.css` podpięty w `index.html`).
- Role ładują się na żądanie (`import()` w `app.js`), więc `index.html` i `SHELL` w `sw.js` **nie** wymieniają ekranów ról: SW zapisuje je do cache przy pierwszym załadowaniu. Workflow kopiuje cały `js/` i `i18n/`. Przy scalaniu dwóch gałęzi podbić `CACHE` w `sw.js` tylko raz.
- Dane ekranów: osobne pliki `js/barista/data.js` i `js/guest/data.js` (dostają backend; `backend.sb` to klient Supabase). Dane demo: `js/barista/demo-data.js` i `js/guest/demo-data.js`. `js/backend.js` i `js/demo.js` zostają małe (logowanie, rola).
- Miejsca na grafikę z kroku 3: `data-slot="glass|cups|beans|cup|doodle-cup"` w `emptyScreen()` i na ekranach logowania, oraz `<div id="fx-snow">` (stały, pełnoekranowy, `pointer-events: none`, widoczny tylko na ekranach kobaltowych `body.gate`).
- Rola: `cafe_role()` przez RPC, potem `display_name` z `cafe_profiles` (kosmetyka, błąd ignorowany). `state.role`, `state.profile`, `state.user` w `js/state.js`.
- Klucze `localStorage`: tylko przez `store()` z `js/ui.js` (prefiks `cafe.`). Używane: `cafe.tab.barista`, `cafe.tab.guest`, `cafe.demoRole`, `cafe.auth` (sesja Supabase).

**Decyzje w tym kroku:**

- Adres po wdrożeniu to `https://dianalumen.github.io/HomeCafe/` (repo nazywa się `HomeCafe`, wielką literą). Plan mówił `/homecafe/`. Apka używa ścieżek względnych, więc działa pod obiema, ale w Supabase (*Redirect URLs*, D-13) wpisz obie pisownie.
- `theme_color` i `background_color` to `#2B3FB0`. Pasek statusu iOS: `black-translucent`.
- Ikony: filiżanka kreską (krem na kobalcie), PNG 192/512, maskable 512, apple-touch 180, SVG. Zrobione skryptem `tools/make_icons.py` bez zależności.
- Fonty: Inter Tight 400–800 + Caveat 500/700 z Google Fonts, `display=swap`, ładowane nieblokująco. Polskie znaki sprawdzone (test `tests/fonts.html` + wzrokowo).
- Tekstura papieru: SVG `feTurbulence` w `body::before`, krycie 0,2 (0,22 na kobalcie), nie łapie dotyku.
- Kolor akcentu `#D9792B` ma na kremie kontrast ok. 2,9:1, więc tylko na elementy graficzne i duży tekst, nie na małe napisy.
- Wylogowanie: okrągły przycisk w nagłówku każdego ekranu (`screenHead()`).
- SW: `homecafe-v1`, w `activate` kasuje tylko `homecafe-*`. Gdy Kuchnia skasuje nasz cache (D-11), a sieci nie ma, pokazuje wbudowaną stronę „Brak połączenia” z linkiem do `?demo`. W `?demo` offline działa z cache.
- `?demo` startuje bez Supabase; przełącznik roli w banerze, `?demo&role=guest` wybiera rolę z adresu.
- Testy (Kuchnia-style, strony HTML, bez runnera): `python3 -m http.server 8000`, potem `/tests/roles.html`, `i18n.html`, `store.html`, `sw.html`, `manifest.html`, `fonts.html` (fonts potrzebuje internetu). Wszystkie przechodzą: 55 + 26 + 10 + 8 + 18 + 8.
- Lokalny serwer podglądu z `launch.json` nie startuje w tej sesji (brak dostępu do `~/Documents`), serwer uruchamiany z powłoki działa.

## Krok 3 zrobiony w repo (2.12.2026): rysunki i animacje

Gałąź `claude/step-3-drawing-1d12c3` (od `claude/step-2-shell-eb9807`), PR do `claude/step-2-shell-eb9807`.
Sprawdzone w przeglądarce przy 375 px, z animacją i bez (`demo.html?motion=reduce`). Testy: `tests/drawing.html` (86 sprawdzeń, wszystkie przechodzą); testy z kroku 2 nadal przechodzą.
**Nie sprawdzono** na prawdziwym iPhonie (Safari) ani z systemowym `prefers-reduced-motion` (panel przeglądarki go nie emuluje, więc ten sam tryb wymusza `?motion=reduce` przez `html[data-motion="reduce"]`).

Pliki: `js/shared/drawing/` (`index.js`, `glass.js`, `cups.js`, `doodles.js`, `snow.js`, `geometry.js`, `pen.js`), `demo.html` (link „Rysunki” w banerze `?demo`; dopisany do allow-listy w workflow), `tests/drawing.html`, sekcja „step 3” na końcu `styles.css` i `i18n/pl.js`.

**API dla kroków 4 i 5** (`import { … } from "../shared/drawing/index.js"`):

- `renderGlass(el, { layers, is_cold, animate, seed, label })` → `{ svg, play(), stop(), bands }`. `layers` = `[{color_hex, share}]` prosto z `cafe_guest_drinks()` (od dołu). `seed` (np. `day_id`) daje stały rysunek; `label` (nazwa napoju) robi z SVG `role="img"`, bez niego `aria-hidden`. Animacja: kontur 700 ms, potem każda warstwa 750 ms od dołu, na końcu lód. `glassSVG(opts)` zwraca sam string, `glassDuration(n, is_cold)` łączny czas w ms.
- `renderCups(el, { value, onChange, label, size })` → `{ value, set(v) }`: radiogroup z natywnymi radio (strzałki, Tab, czytnik), cele 48 px, `onChange(1..5)`. `renderCups(el, { value: 3.6, readonly: true })` to jeden obrazek ze średnią (ranking), z częściowo wypełnionym kubkiem.
- `doodle(name, { seed, label })` → string SVG; `renderDoodle(el, name, { animate, duration })` → `{ play() }`. Nazwy: `cup-splash`, `beans`, `matcha`, `grind`, `brew`, `pour`, `ready`. `ORDER_STAGES` = `["grind", "brew", "pour", "ready"]` (pasek zamówienia; etykiety `dd_stage_*` w `pl.js`). `fillSlots(root)` wypełnia puste `[data-slot]` ze szkieletu.
- `startSnow(layer, { density })` → `{ stop(), running }`. Dla `#fx-snow` ze szkieletu: `startSnow(document.getElementById("fx-snow"))` raz w `app.js` (warstwa jest widoczna tylko przy `body.gate`). Pauza przy ukrytej karcie, przebudowa tylko przy zmianie szerokości.
- `reducedMotion()`: `prefers-reduced-motion` albo `html[data-motion="reduce"]`. Wtedy nie ma śniegu ani rysowania, od razu stan końcowy.
- Kolor kreski to `currentColor` (granat na kremie, krem na kobalcie). Kontenery na kobalcie dostają klasę `.on-cobalt` (albo leżą w `body.gate`): ustawia `--paper` na kobalt, żeby ziarno kredki i lód miały kolor tła.

**Decyzje i uwagi w tym kroku:**

- Bez rough.js i bez filtrów SVG na kreskach. Chrome nie odświeża wyniku `filter` na grupie, w której animuje się `stroke-dashoffset` (zostawały same kropki). Odręczność daje geometria: falująca linia, drugi, cieńszy przebieg pióra, otwarte końce. Ziarno kredki to osobna, nieruchoma warstwa w kolorze papieru z szumem `feTurbulence` nad kreskowaniem.
- Globalna reguła `svg path { stroke-width:1.8; … }` ze szkieletu nadpisuje atrybuty SVG, więc rysunki przenoszą kolor i grubość do `style=""` (`styled()` w `pen.js`).
- Warstwy: `share` normalizowane do sumy 1 (RPC zaokrągla do 3 miejsc), wpisy bez dodatniego `share` odrzucane, zły `color_hex` dostaje brąz `#8a6a4f`. Każda warstwa ma co najmniej 7% wysokości (przy wielu warstwach mniej, żeby się zmieściły). Napój zawsze sięga do tej samej wysokości.
- Bardzo jasne składniki (mleko, tonik, pianka; luminancja > 0,72) kreskuje ciepły beż zamiast prawie białego, inaczej znikałyby na kremie.
- Moduły rysunków ładują się z ekranów ról, więc nie ma ich w `SHELL` w `sw.js` ani w `modulepreload` (tak jak ekrany ról). Gdy szkielet zacznie ich używać od startu (np. śnieg na bramce), dopisać je tam i podbić `CACHE`.

## Akcje po Twojej stronie (⏸)

- **Włączyć GitHub Pages:** repo HomeCafe → Settings → Pages → Source: **GitHub Actions**. Bez tego workflow się nie wdroży (API zwraca 404, Pages jeszcze nie ma). Sekrety `SUPABASE_URL` i `SUPABASE_KEY` już są. `SUPABASE_ANON_KEY` jest zbędny (nic go nie używa) i można go usunąć.
- Deploy rusza po scaleniu do `main` (albo ręcznie: Actions → Deploy to GitHub Pages → Run workflow, z gałęzi `main`). PR kroku 2 celuje w `step-1-db`, więc `main` dostanie szkielet dopiero po scaleniu całego łańcucha.
- **Redirect URL w Supabase (D-13):** Authentication → URL Configuration → Redirect URLs: dopisać `https://dianalumen.github.io/HomeCafe/**`, `https://dianalumen.github.io/homecafe/**` i `http://localhost:8000/**`. Site URL zostaje Kuchni. Bez tego „Nie pamiętam hasła” nie zadziała.

## Akcje po Twojej stronie (⏸, wcześniejsze)


- (Sekrety są dodane. Pages i Redirect URLs: patrz wyżej.)
- **Teraz:** uruchomić `cafe_schema.sql`, `cafe_tests.sql`, wpisać role w `cafe_profiles` i uruchomić `cafe_seed.sql` według `docs/SETUP-DB.md`.
- Klucze VAPID i webhook przed krokiem 6.

## Następny krok

1. Ty: kroki z `docs/SETUP-DB.md` (schemat → testy → role → seed). Jeśli testy dadzą `FAIL`, wiersze `FAIL` wracają do sesji budującej (Opus) do poprawki.
2. Krok 1T (Sonnet 5.5 · high): niezależny test bazy według `PLAN.md`, z diffem schematu Kuchni przed i po.
3. Krok 2: szkielet PWA (zrobiony, patrz wyżej).
4. Krok 3: rysunki i animacje (zrobiony, patrz wyżej). Następnie kroki 4 i 5 równolegle; śnieg na bramce i `fillSlots()` wpinają one albo osobny mały PR.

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
