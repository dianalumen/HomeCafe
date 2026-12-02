# HomeCafe — konwencje przejęte z Kuchni

Źródło: repo `~/Documents/code/kitchen` (tylko odczyt), stan na `main` = `2dc1131` (v1.1, M7.3), 2.12.2026.
Opis jest **faktycznym stanem kodu**, a nie samych wytycznych. Tam, gdzie `TECH-GUIDELINES.md` rozmija się z kodem, jest to zaznaczone (⚠).
Nazwy plików, tabel i kluczy zostają po angielsku, tak jak w Kuchni. Opisy po polsku.

## 1. Struktura projektu i ładowanie modułów

- Vanilla HTML + CSS + JS (ES modules). **Bez npm, bundlera i TypeScriptu.** Apka musi działać z dowolnego statycznego serwera.
- Układ repo Kuchni (HomeCafe kopiuje 1:1, zmieniając tylko widoki):

```
index.html              szkielet strony, meta, manifest, <script type="module" src="app.js">
app.js                  punkt wejścia: motyw, start (demo albo Supabase), bramki logowania, realtime, rejestracja SW
styles.css              tokeny kolorów + komponenty
sw.js                   service worker
manifest.webmanifest
config.example.js       wzór configu (commitowany); config.js jest w .gitignore
i18n/pl.js              wszystkie teksty UI (klucze angielskie, wartości polskie)
icons/                  icon.svg, icon-192.png, icon-512.png, maskable-512.png, apple-touch-icon.png
js/                     store.js, backend.js, demo.js, shell.js, gates.js, settings.js, ui.js, i18n.js, ... i views/ (jeden plik na ekran)
supabase/               schema.sql (idempotentny), tests.sql, foods.sql (dane referencyjne), seed/ (ignorowany, poza README)
tests/                  strony HTML z testami w przeglądarce (nie są wdrażane)
tools/                  skrypty Pythona (importy, generator ikon), nie wdrażane
.github/workflows/pages.yml
```

- `index.html` ma `<link rel="modulepreload">` dla **każdego** modułu (żeby graf importów ładował się w jednej rundzie). Nowy moduł trzeba dopisać w czterech miejscach: allow-list w workflow, `SHELL` w `sw.js` (+ podbić `CACHE`), `modulepreload` w `index.html`.
- Moduły importują się statycznie (`import … from "./js/x.js"`); widoki rejestrują się importem „dla efektów ubocznych” w `app.js` (`import "./js/views/list.js"`).
- Skrypt w `<head>` przed pierwszym renderem ustawia motyw i akcent z `localStorage` (brak błysku) i **wstępnie ładuje** `config.js` oraz supabase-js (`<link rel="preload" as="script">`), poza trybem `?demo`.
- Warstwa danych za jednym interfejsem: `sbBackend(sb)` i `demoBackend()` mają to samo API (`load`, `insert`, `update`, `remove`, `subscribe`, `signOut`, RPC-wrappery…). UI woła tylko `backend.*`, nigdy `sb.from(...)`. Mapowanie `fromRow`/`toRow` (snake_case ↔ camelCase) w jednym miejscu, helper `must()` zamienia `{data,error}` w wyjątek.
- Stan lokalny w `store.js`: optymistyczne zapisy z kolejką offline, patchowanie wierszy z realtime (ignorowanie własnego echa po `id` + `updated_at`), pełny reload tylko po reconnect, po nieudanym zapisie i na `visibilitychange`.
- Tryb `?demo`: cała apka na `demoBackend()` z przykładowymi danymi, nic się nie zapisuje, `config.js` i supabase-js nie są ładowane. Każdy PR aktualizuje demo.
- Bezpieczeństwo UI: każdy tekst z bazy przechodzi przez `esc()` zanim trafi do `innerHTML`; linki źródłowe `rel="noopener noreferrer"`, tylko `http(s):`.
- Animacje tylko `transform` i `opacity`; `@media (prefers-reduced-motion: reduce)` wyłącza animacje.
- `?debug` w URL pokazuje nakładkę z rozmiarem viewportu i stemplem buildu (przydatne na telefonie).

## 2. Logowanie i sesja

- Supabase Auth, **email + hasło**: `signInWithPassword`, `signUp` (z `emailRedirectTo: here()`), `resetPasswordForEmail` (`redirectTo: here()`), `updateUser({password})`.
- Bramki w `js/gates.js` (ekrany: logowanie, rejestracja, reset, bramka domu `household`, błędy `setup/offline/db`). `app.js`:
  1. ładuje `config.js` i supabase-js równolegle,
  2. brak/placeholder configu → bramka `setup`; brak supabase-js → bramka `offline`,
  3. `B.getSession()`; jest sesja → `onSignedIn(user)` → `enter()` (load danych); brak → ekran logowania,
  4. `PASSWORD_RECOVERY` (z `onAuthStateChange`) → ekran ustawienia hasła,
  5. po powrocie z linku mailowego `stripAuthHash()` czyści token z paska adresu (`history.replaceState`).
- Sesja: `persistSession`, `autoRefreshToken`, `detectSessionInUrl` = true, **`storageKey: "kitchen.auth"`**. Kuchnia, ogonki i 3d-print siedzą na tym samym origin (`dianalumen.github.io`) i dzielą `localStorage`, więc każda apka ma własny `storageKey`. **HomeCafe: `cafe.auth`.** Konsekwencja: osobna sesja per apka, w HomeCafe trzeba zalogować się osobno (te same dane logowania).
- Wylogowanie: `B.signOut()` (zamyka kanał realtime, potem `sb.auth.signOut()`).
- W Supabase → *Authentication → URL Configuration* jest jedno *Site URL* (Kuchni) i lista *Redirect URLs*. Dla HomeCafe trzeba dopisać `https://dianalumen.github.io/homecafe/**` oraz `http://localhost:8000/**` (⏸ akcja użytkownika).

## 3. Klient Supabase i konfiguracja

- **Wersja przypięta:** `@supabase/supabase-js@2.57.4`, ładowana jako **UMD `<script>`** z jsDelivr:
  `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/dist/umd/supabase.js` (`window.supabase.createClient`).
  ⚠ `TECH-GUIDELINES §2` opisuje `import()` z `+esm`, ale kod (komentarz w `app.js`) przeszedł na UMD (jeden plik ~34 KB gzip zamiast 7 modułów w 3 rundach). **Kopiujemy kod, nie wytyczne.** URL musi być identyczny w `app.js` i w skrypcie preload w `index.html`.
- Konfiguracja: `window.APP_CONFIG = { url, key }` z pliku `config.js`.
  - `config.example.js` jest w repo (placeholdery), `config.js` w `.gitignore`.
  - Lokalnie: `cp config.example.js config.js`, wpisać URL i klucz publishable/anon.
  - Na produkcji `config.js` **powstaje w workflow** z sekretów repo (patrz §7). `getConfig()` odrzuca placeholdery (`/your-project|your-publishable/`).
  - Klucz `service_role` / secret nigdy w configu.
- `createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "…" } })`.
- Przed pierwszym zapytaniem `preconnect` do originu Supabase.
- Realtime: **jeden kanał na dom** (`sb.channel("kitchen-" + householdId)`) z listenerem `postgres_changes` na każdą tabelę, status `SUBSCRIBED` zasila wskaźnik „na żywo / bez połączenia”. Realtime respektuje RLS per subskrybent; zdarzenia DELETE niosą tylko `id`. HomeCafe: kanał `cafe-<id>`.

## 4. Migracje SQL i nazewnictwo

- ⚠ **Kuchnia nie ma katalogu `supabase/migrations/`.** Źródłem prawdy jest **jeden idempotentny `supabase/schema.sql`** (838 linii), uruchamiany ręcznie w *Supabase → SQL Editor*. Ponowne uruchomienie jest bezpieczne (`create table if not exists`, `create or replace function`, `drop policy if exists` + `create policy`, `on conflict do nothing`). Nic nie usuwa danych.
- Wytyczne mówią: gdy pojawią się produkcyjne dane, dokładać numerowane migracje `supabase/migrations/YYYYMMDDHHMMSS_opis.sql` (też idempotentne) i utrzymywać `schema.sql` w stanie docelowym. Tego jeszcze nie zrobiono.
- Zasada: **tabela + RLS + grant + realtime w jednym pliku.** Żadnych luźnych `.sql` w roocie.
- Obok: `supabase/tests.sql` (testy dostępu, patrz §11) i `supabase/foods.sql` (wygenerowane dane referencyjne, nie edytować ręcznie).
- Brak Supabase CLI, brak CI na migracjach: wszystko ręcznie w SQL Editorze.
- **Dla HomeCafe (rekomendacja):** osobne pliki z prefiksem, żeby nie dotykać plików Kuchni: `supabase/cafe_schema.sql` (idempotentny, jedna prawda) + `supabase/cafe_tests.sql`. Numerowane migracje dopiero gdy będą realne dane.
- Konwencje nazw w bazie: `snake_case`, tabele w liczbie mnogiej (`pantry_items`), wartości enumów **po angielsku** w `check (… in (…))` (nie typy `create type`), funkcje bez prefiksu (`current_household`, `add_recipe_to_list`), parametry RPC `p_…`, błędy RPC jako krótkie kody (`NOT_SIGNED_IN`, `BAD_CODE`, `NOT_FOUND`), tłumaczone w UI.
- Standardowe kolumny każdej tabeli danych: `id uuid primary key default gen_random_uuid()`, `household_id uuid not null default public.current_household() references households(id) on delete cascade`, `created_by uuid default auth.uid() references auth.users on delete set null` (tylko do wyświetlania), `created_at timestamptz not null default now()`, `updated_at timestamptz not null default now()` (trigger `set_updated_at`), `name_key text generated always as (lower(trim(name))) stored` tam, gdzie jest nazwa.
- Walidacja `check` w bazie: długości tekstów, zakresy liczb, enumy.
- Funkcje RPC: `security definer set search_path = public`, na początku `auth.uid() is null → raise exception 'NOT_SIGNED_IN'`, `revoke execute … from anon, public; grant execute … to authenticated`.

## 5. RLS w Kuchni

- Włączone na **każdej** tabeli. Model: jedno gospodarstwo domowe (household) na użytkownika; **każdy członek czyta i zmienia każdy wiersz swojego domu**; brak uprawnień per wiersz (`owner_id`) — świadoma decyzja po doświadczeniach z home-app.
- Jedna polityka `"household members"` `for all to authenticated`:
  `using (household_id = (select public.current_household())) with check (household_id = (select public.current_household()))`.
  `(select …)` wokół funkcji, żeby planer policzył ją raz.
- `households` i `household_members`: tylko `select` dla członków; zapisy wyłącznie przez RPC (`create_household`, `join_household`, `new_household_code`, `rename_household`).
- `foods`: tabela globalna bez `household_id`, polityka `select … using (true)` dla `authenticated`, zapis tylko z SQL Editora.
- Referencje w obrębie domu: złożone klucze obce `(household_id, x) → parent (household_id, id)` — kontrola FK **omija RLS**, więc sama polityka nie zabroniłaby wskazania cudzego wiersza.
- **GRANT:** projekt ma wyłączone „Automatically expose new tables”, więc każda tabela dostaje jawny `grant select, insert, update, delete … to authenticated` w tym samym pliku. `revoke all … from public, anon, authenticated` przed grantem (dokładne uprawnienia przy każdym uruchomieniu). **Nigdy nic dla `anon`.** Bez `TRUNCATE`.
- `public.rls_auto_enable()` (włączone „Enable automatic RLS”): Kuchnia robi `revoke execute` z `public, anon, authenticated`, żeby nie wyglądała jak RPC.
- Storage: bucket `recipe-images` (publiczny), ścieżka `<household_id>/<timestamp>-<random>.<ext>`, polityki na `storage.objects` po `(storage.foldername(name))[1] = current_household()::text`. HomeCafe go nie potrzebuje.
- Realtime: tabele dodawane do publikacji `supabase_realtime` w bloku `DO` (idempotentnym, sprawdza `pg_publication_tables`).

## 6. Tabela spiżarni i jej kolumny (z `supabase/schema.sql`, linie 183–207)

**Nazwa: `public.pantry_items`** (nie `pantry`, nie `spizarnia`).

| Kolumna | Typ / ograniczenia |
|---|---|
| `id` | `uuid` PK, `default gen_random_uuid()` |
| `household_id` | `uuid not null default current_household()` → `households(id)` on delete cascade |
| `name` | `text not null`, `char_length(trim(name)) between 1 and 120` |
| `name_key` | `text generated always as (lower(trim(name))) stored` (indeks `(household_id, name_key)`) |
| `amount` | `numeric`, `>= 0 and < 1000000`; **`0` = skończyło się, `null` = nieznana ilość** |
| `unit` | `text`, 1–20 znaków (kod jednostki jak `szt`, `g`, `ml`, `l`, `opak`…; bez FK do `units`) |
| `category_id` | `uuid`, złożony FK `(household_id, category_id) → categories`, `on delete set null (category_id)` |
| `best_before` | `date` |
| `best_before_precision` | `text not null default 'day'` (`'day'` / `'month'`) |
| `low` | `boolean not null default false` (flaga „Mało”) |
| `note` | `text`, ≤ 500 znaków |
| `created_by` | `uuid default auth.uid()` → `auth.users`, `on delete set null` |
| `created_at`, `updated_at` | `timestamptz not null default now()` |

- **Reguła „mamy to” z Kuchni** (`add_recipe_to_list`): składnik jest dostępny, gdy w spiżarni jest pozycja o tym samym `name_key`, która **nie jest `low`** i której `amount` jest nieznane (`null`) **lub** `> 0`. Ilości się nie porównuje, liczy się tylko obecność. HomeCafe użyje tej samej reguły do sortowania przepisów.
- Nazwy pozycji nie da się zmienić w UI Kuchni („usuń i dodaj ponownie”), a usunięcie pozycji kasuje jej `id`. Stąd w DISCREPANCIES rekomendacja dopasowania po `name_key`.
- Kod jednostek w Kuchni (`units`, 12 kodów): `szt, g, dag, kg, ml, l, opak, łyżka, łyżeczka, szklanka, pęczek, plaster`.
- Kuchnia ma też `household_settings`, `categories`, `category_rules`, `units`, `recipes`, `shopping_items`, `recipe_ingredients`, `recipe_steps`, `foods`. **Żadnej z nich HomeCafe nie zmienia.**

## 7. Identyfikacja użytkowników

- Tożsamość = **`auth.users`** (email + hasło). **Kuchnia nie ma tabeli profili.**
- Przynależność do domu: `public.household_members (user_id PK → auth.users, household_id, email, joined_at)` — jeden dom na użytkownika (`user_id` jest kluczem głównym). `current_household()` (`security definer`, `stable`) zwraca `household_id` zalogowanego, a `auth.uid()` jest jedynym źródłem „kim jestem”.
- `created_by` zapisywane tylko do wyświetlania („dodał…”), nigdy do kontroli dostępu.
- Dołączanie: pierwsza osoba robi `create_household(name)`, druga wpisuje 8-znakowy kod (`join_household(code)`).
- Rejestracja w Kuchni jest **otwarta** (`signUp` w UI); wewnątrz chroni dopiero brak domu (RLS zwraca nic). HomeCafe ma własne role w `cafe_profiles`.

## 8. Deploy

- **Hosting:** GitHub Pages, `https://dianalumen.github.io/kitchen/`. Źródło Pages: **GitHub Actions** (*Settings → Pages*).
- **Workflow** `.github/workflows/pages.yml` (nazwa „Deploy to GitHub Pages”): wyzwalacze `push` na `main` + `workflow_dispatch`; `permissions: contents: read, pages: write, id-token: write`; `concurrency: group pages, cancel-in-progress: false`; środowisko `github-pages`; kroki: `actions/checkout@v4` → „Assemble site” → `actions/configure-pages@v5` → `actions/upload-pages-artifact@v3` (`path: _site`) → `actions/deploy-pages@v4`.
- „Assemble site”: sprawdza, że `SUPABASE_URL` i `SUPABASE_KEY` nie są puste (inaczej `::error::` i wyjście 1), kopiuje **jawną listę** `index.html app.js styles.css sw.js manifest.webmanifest icons i18n js` (brakująca ścieżka = błąd; `supabase/`, `docs/`, `tools/`, `tests/` nie są publikowane), po czym zapisuje:
  `printf 'window.APP_CONFIG = { url: "%s", key: "%s" };\n' "$SUPABASE_URL" "$SUPABASE_KEY" > _site/config.js`
- **Sekrety repo** (*Settings → Secrets and variables → Actions*): `SUPABASE_URL`, `SUPABASE_KEY` (klucz publishable/anon). Sekrety są **per repo**, więc w repo HomeCafe trzeba je dodać od nowa (⏸).
- Merge do `main` = deploy. Gałęzie `m<N>-<nazwa>` → PR.
- Ważne: klucz anon i tak trafia do przeglądarki; prawdziwą ochroną jest RLS. Trzymanie go poza repo = brak w historii git, rotacja bez commitów, możliwość wskazania innego projektu.

## 9. Manifest, ikony, service worker

- `manifest.webmanifest`: `name`/`short_name` „Kuchnia”, `description`, `lang: "pl"`, `dir: "ltr"`, `id: "./"`, `start_url: "./"`, `scope: "./"`, `display: "standalone"`, `orientation: "portrait"`, `background_color` i `theme_color` `#FFFFFF`. Ścieżki względne (apka żyje pod `/<repo>/`).
- Ikony: `icons/icon.svg` (any), `icon-192.png`, `icon-512.png` (any), `maskable-512.png` (maskable), `apple-touch-icon.png`. Generowane skryptem `tools/make_icons.py` (czysty Python, bez zależności; rysuje glif ze stylizowanym antyaliasingiem, zapis PNG przez `zlib`).
- `index.html` meta: `viewport` z `viewport-fit=cover`; dwa `theme-color` (jasny i ciemny, `media=prefers-color-scheme`); `apple-mobile-web-app-capable`, `mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style=default`, `apple-mobile-web-app-title`; linki do manifestu, `icon` (svg) i `apple-touch-icon`.
- **Service worker** (`sw.js`), wzorzec **network-first**:
  - `CACHE = "kitchen-v9"` + lista `SHELL`; **podbijać wersję przy każdej zmianie `SHELL`**,
  - `install`: `addAll(SHELL)` + `skipWaiting()`; `activate`: usuwa każdy cache o nazwie **różnej** od `CACHE` + `clients.claim()`,
  - `fetch`: tylko `GET` i tylko ten sam origin (Supabase, CDN, fonty nigdy nie są cachowane); `fetch(req, {cache: "no-cache"})` (rewalidacja, bo GitHub Pages daje 10 min max-age), udana odpowiedź ląduje w cache, przy błędzie sieci `caches.match(req, {ignoreSearch: true})`, dla nawigacji fallback do `./index.html`,
  - `config.js` też przechodzi przez ten mechanizm (zawsze świeży, w cache tylko jako fallback),
  - rejestracja **tylko na `https:`** (`load` → `navigator.serviceWorker.register("sw.js")`), więc lokalnie po `http://localhost` edycje widać po odświeżeniu.
- ⚠ **Kolizja cache między apkami na tym samym originie:** `activate` w Kuchni kasuje każdy cache o innej nazwie niż własny, a cache storage jest per origin (nie per scope). Patrz DISCREPANCIES D-11. HomeCafe: nazwa `homecafe-vN` i kasowanie tylko cache z własnym prefiksem.

## 10. i18n

- Jeden słownik: `i18n/pl.js` (`export default {…}`), klucze **angielskie**, wartości polskie. `js/i18n.js` ładuje go na sztywno (`const dict = pl`); angielski dodałoby się jako `i18n/en.js`.
- `t("key", { n: 3, … })` — wstawia `{placeholdery}`, brak klucza zwraca sam klucz i robi `console.warn("Missing string:")`.
- Liczby mnogie: wartość jako tablica `[one, few, many]`, wybór po `n` wg reguł polskich (1 → 0; 2–4 poza 12–14 → 1; reszta → 2).
- Pomocnicze: `fmtNum` (`1.5 → "1,5"`, maks. 2 miejsca, locale `pl-PL`), `fmtAmount(amount, unit)`, `unitLabel`, `fmtDay` (`"20 lis"`), `fmtMonth`, `daysUntil`; `months_short` i `unit_forms` w słowniku. Daty typu `YYYY-MM-DD` traktowane jako lokalne dni.
- **Żadnych tekstów na sztywno w kodzie.** Zasady UX copy z DESIGN.md §3: liczby jako ułamki (`3/6`), etykiety 1–2 słowa, bez nawiasów i bez `·`, przyciski mówią wynik („Dodaj 3 do listy”), placeholder nazywa akcję. HomeCafe może te zasady przejąć albo świadomie zmienić.
- `<html lang="pl">`, `lang: "pl"` w manifeście.
- Język repo: **wszystko po angielsku poza słownikiem i danymi użytkownika** (kod, komentarze, dokumentacja, SQL, commity, nazwy gałęzi, workflow, klucze `localStorage`, nazwy cache).

## 11. Testy i uruchamianie

- **Testy bazy:** `supabase/tests.sql` (598 linii) wklejany do SQL Editora po `schema.sql`. Podszywa się pod użytkowników tak jak PostgREST (`set local role authenticated/anon` + `request.jwt.claims`), sprawdza dostęp dwóch członków, osoby z innego domu, `anon` i użytkownika bez domu, plus testy statyczne (RLS na każdej tabeli, brak uprawnień `anon`, realtime). Wynik to siatka PASS/FAIL (wiersz 0 to podsumowanie). Wszystko w jednym bloku PL/pgSQL z wymuszonym rollbackiem w subtransakcji, więc nic nie zostaje (fałszywi użytkownicy znikają). Helpery w `pg_temp`.
- **Testy JS w przeglądarce:** `tests/parse.html` i `tests/macros.html` (importują moduły z `js/`, własny mini-runner `check(label, got, want)`, wynik na stronie). Uruchomienie: `python3 -m http.server 8000`, potem `http://localhost:8000/tests/parse.html`. Nie są wdrażane (nie ma ich w allow-liście).
- Brak `package.json`, brak runnera, brak testów w CI.
- Serwer lokalny: `python3 -m http.server 8000`; `?demo` bez configu; w `.claude/launch.json` Kuchni jest własny serwer pod port 8003 (lokalna konfiguracja, nie kopiujemy).
- HomeCafe: `supabase/cafe_tests.sql` w tym samym stylu (gość/barista/anon/użytkownik bez profilu) + diff schematu Kuchni przed/po (krok 1T).

## 12. Fonty i tokeny z `DESIGN.md` / `styles.css`

- Kuchnia: **tylko Instrument Sans** (400/500/600/700) z Google Fonts, `display=swap`, ładowany nieblokująco (`media="print" onload="this.media='all'"` + `<noscript>`), `preconnect` do `fonts.googleapis.com` i `fonts.gstatic.com`, fallback `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` (apka wygląda sensownie offline). Budżet: pierwszy paint < 1 s na 4G, reakcja na dotyk < 100 ms, poza supabase-js jedna rodzina fontów.
- Tokeny Kuchni (kierunek A „Leaflet”, `--accent` Matcha `#D4F09F` / ciemny `#B5DC6E`, `--bg #FFFFFF`, `--soft #F4F3EF`, `--ink #141414`, `--muted #6E6C65`, `--line #E9E7E1`, `--danger #C8323A`, `--warn-dot #E0662E`, `--ease-out cubic-bezier(.2,.8,.2,1)`, `--tabbar-h 62px`) i motyw ciemny (`@media (prefers-color-scheme: dark)` + `[data-theme]`) **należą do Kuchni**. Spec HomeCafe wprost zastępuje je własną paletą (kobalt `#2B3FB0`, krem `#F4EFE6`, akcent `#D9792B`) i fontami (Inter Tight/Schibsted Grotesk + Caveat). Przejmujemy **mechanikę** tokenów (wszystkie kolory przez `--zmienne`, `color-scheme`, `env(safe-area-inset-*)`), nie wartości.
- Do skopiowania z komponentów Kuchni (kształt, nie wygląd): `.app` (jedna kolumna `max-width:480px`, gutter 16 px + safe-area, dolny padding pod tabbar), `.tabbar`, `.sheet` + `.scrim` (dolny panel do formularzy; obsługa klawiatury ekranowej przez `followKeyboard()` w `js/ui.js`: scrim zamyka tylko, gdy dotyk zaczął się na scrimie), `.btn`, `.chip`/`.seg`, przejścia widoków `.enter/.fwd/.bwd` (≤ 0,42 s), `:active{transform:scale(.975)}`.
- Reguły ogólne: kolory tylko przez tokeny; minimalny cel dotyku 44 px; widoczny `:focus-visible`; `font-variant-numeric: tabular-nums` dla liczb; bez ramek i cieni na kartach (to wybór Kuchni, spec HomeCafe może inaczej).
- Znaki polskie: Instrument Sans ma polskie diakrytyki; w HomeCafe trzeba osobno sprawdzić nowe fonty (wymóg specyfikacji: ą ę ś ż ź ć ń ó ł).

## 13. Co HomeCafe kopiuje 1:1

1. Układ plików, `modulepreload`, statyczne ES modules, brak bundlera.
2. `config.example.js` → `config.js` (`window.APP_CONFIG`), `config.js` w `.gitignore`, ten sam sposób generowania w workflow z sekretów `SUPABASE_URL` / `SUPABASE_KEY` + sprawdzenie niepustych + jawna allow-lista kopiowanych ścieżek.
3. Workflow `pages.yml` w całości (te same wersje akcji, `concurrency`, `permissions`).
4. Wersja i sposób ładowania supabase-js (UMD, `2.57.4`, preload w `<head>`), tylko z innym `storageKey` (`cafe.auth`), nazwą kanału realtime (`cafe-…`), kluczami `localStorage` (`cafe.`) i nazwą cache SW (`homecafe-vN`).
5. `sbBackend` / `demoBackend` + `?demo`, `store.js` (optymistyczne zapisy, patche z realtime), `must()`, `esc()`, `fromRow/toRow`.
6. Bramki logowania z `gates.js` (bez rejestracji, patrz D-04), `stripAuthHash`, obsługa `PASSWORD_RECOVERY`.
7. Wzorzec SW: network-first, `GET` + ten sam origin, `no-cache`, fallback do `index.html`, rejestracja tylko na `https:`; lista `SHELL` + podbijanie wersji.
8. Manifest: `id/start_url/scope: "./"`, `display: standalone`, ikony `any` + `maskable`; `index.html` meta (apple-mobile-web-app-*, `viewport-fit=cover`); generator ikon `tools/make_icons.py` (do przerobienia na nowy glif).
9. `i18n/pl.js` + `t()`/plural/`fmt*`, brak tekstów na sztywno.
10. SQL: wzorzec idempotentnego pliku (tabela + RLS + grant + realtime razem), `revoke … from public, anon, authenticated` przed `grant … to authenticated`, `set_updated_at`, `security definer set search_path = public`, kody błędów RPC, `(select current_household())` w politykach, testy PASS/FAIL w SQL Editorze z podszywaniem pod JWT.
11. Język repo: kod, SQL, komentarze, commity po angielsku; teksty UI po polsku w słowniku.
12. Procedura PR: gałąź → PR → merge = deploy; każdy PR aktualizuje demo; po etapie wpis w `CHANGELOG.md`.
