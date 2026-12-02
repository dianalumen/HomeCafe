# HomeCafe — rozbieżności między `SPEC.md` a Kuchnią

Spec mówi: „jeśli coś się kłóci, wygrywa Kuchnia, ale rozbieżność zgłoś przed budową”. Poniżej każda znaleziona rozbieżność z rekomendacją. Szczegóły techniczne Kuchni są w `CONVENTIONS.md`.

Legenda: 🔴 wymaga Twojej decyzji przed krokiem 1, 🟡 rekomendacja jest bezpieczna, wystarczy „ok”, 🟢 tylko informacja.

## Podsumowanie

| # | Temat | Waga | Rekomendacja w jednym zdaniu |
|---|---|---|---|
| D-01 | Ten sam projekt Supabase | 🔴 | Zostać przy jednym projekcie (jak chce spec), z twardymi zabezpieczeniami; Kuchnia tego nie zabrania technicznie, ale jej README mówi „nowy projekt”. |
| D-02 | Role i model dostępu | 🔴 | `cafe_profiles` z rolą + `household_id` w tabelach `cafe_*`; role to świadomy wyjątek od zasady „każdy członek widzi wszystko”. |
| D-03 | `pantry_item_id` jako klucz obcy | 🔴 | Nullable FK `on delete set null` **plus** dopasowanie po `name_key` jako mechanizm główny. |
| D-04 | Rejestracja i logowanie | 🟡 | Tylko logowanie i reset hasła, bez „Utwórz konto”; osobna sesja (`cafe.auth`). |
| D-05 | Sekrety i klucze | 🔴 | URL + anon key jak w Kuchni (sekrety GH); klucz prywatny VAPID **nie** do GitHub Pages, tylko do sekretów Supabase. |
| D-06 | Edge Functions, push, webhook | 🔴 | Kuchnia tego nie ma wcale, to nowa infrastruktura; wdrożenie funkcji ręcznie przez CLI/panel. |
| D-07 | Realtime | 🟢 | Kuchnia używa; kopiujemy wzorzec, dodajemy tylko tabele `cafe_*`. |
| D-08 | Nazewnictwo kolumn i enumów | 🟡 | Angielskie wartości enumów, `household_id`, `created_by`, `updated_at`, `name_key`; lista poniżej. |
| D-09 | Migracje | 🟡 | Idempotentny `supabase/cafe_schema.sql` zamiast katalogu migracji. |
| D-10 | Fonty, kolory, tryb ciemny | 🟡 | Spec wygrywa dla warstwy wizualnej (to osobna apka); tylko tryb jasny w v1. |
| D-11 | Wspólny origin z Kuchnią | 🔴 | Kuchnia kasuje cache innych apek na tym origin; zaakceptować ryzyko lub dać HomeCafe własny origin. |
| D-12 | Język dokumentacji i danych | 🟡 | Kod, SQL, commity po angielsku (jak Kuchnia); `docs/` po polsku (jak plan). |
| D-13 | URL-e przekierowań Supabase Auth | 🟡 | Dopisać adresy HomeCafe do *Redirect URLs* (akcja ⏸ po Twojej stronie). |
| D-14 | Strefa czasowa | 🟢 | Kuchnia jej nie obsługuje; HomeCafe liczy „dziś” w bazie. |

---

## D-01 Ten sam projekt Supabase 🔴

- **Spec:** „ten sam projekt Supabase co Kuchnia, nowe tabele z prefiksem `cafe_`, tabel Kuchni nie zmieniaj”.
- **Kuchnia:** README, krok 1: „Create a **new** Supabase project (not shared with any other app)”; `TECH-GUIDELINES §12` pkt 2 to samo. Czyli projekt został założony jako dedykowany, a założenie „nie współdzielimy” jest w dokumentacji.
- **Co z tego wynika technicznie:** współdzielenie działa (osobne tabele, ten sam `auth.users`). Ale:
  - **Auth jest jedno:** jedno *Site URL* (Kuchni) i wspólna lista *Redirect URLs* (D-13), wspólne szablony maili, wspólne ustawienia rejestracji.
  - **Otwarta rejestracja:** Kuchnia pozwala założyć konto każdemu, kto zna adres. Każdy taki użytkownik trafi też do `auth.users` widzianego przez HomeCafe. RLS HomeCafe musi więc traktować „zalogowany bez wiersza w `cafe_profiles`” jak obcego (zero dostępu).
  - **Publikacja realtime, uprawnienia domyślne i „Automatically expose new tables = OFF”** są ustawieniami projektu: każda tabela i widok `cafe_*` wymaga jawnego `grant … to authenticated` (to samo wymaga zresztą Kuchnia).
  - **Postgres ≥ 15** (Kuchnia używa `on delete set null (kolumna)`), więc ten warunek już jest spełniony.
  - **Ryzyko operacyjne:** błąd w naszym SQL w SQL Editorze może zepsuć Kuchnię (np. `drop policy`, `alter publication`). Dlatego tylko obiekty z prefiksem `cafe_` i nic poza tym; test 1T porównuje schemat Kuchni przed/po.
- **Rekomendacja:** zostać przy jednym projekcie, bo tego chcesz i bo konta „te same” da się inaczej osiągnąć tylko współdzieleniem. Warunki: (a) wszystko z prefiksem `cafe_`; (b) żadnych `alter table` na tabelach Kuchni, żadnych polityk na jej tabelach; (c) dodatkowo zapisać `docs/PROGRESS.md` jako zgodę na odstępstwo od README Kuchni. **Decyzja potrzebna:** potwierdź, że wspólny projekt jest świadomy (alternatywa: osobny projekt i osobne konta, ale to łamie wymóg „te same konta”).

## D-02 Role i model dostępu 🔴

- **Spec:** `cafe_profiles` (`user_id → auth.users`, `role`: `barista`/`guest`, `display_name`), „oboje czytają; zmiana tylko ręcznie”. Dostęp zależy od roli i od `user_id` („gość pisze swoje”).
- **Kuchnia:** **nie ma tabeli profili.** Tożsamość to `auth.users`, przynależność to `household_members(user_id PK, household_id, email)`. Zasada projektowa: *żadnych uprawnień opartych o właściciela wiersza, każdy członek domu czyta i zmienia wszystko*; `created_by` tylko do wyświetlania. Każda tabela danych ma `household_id default current_household()`.
- **Rozbieżność:** HomeCafe musi złamać tę zasadę, bo gość nie może widzieć składników, a barista tak. To uzasadnione, ale to wyjątek, nie konwencja.
- **Rekomendacja:**
  1. `cafe_profiles(user_id PK → auth.users, role, display_name, created_at)`; jedna rola na konto; zmiana tylko ręcznie w SQL (zgodnie ze specem; ⏸ Ty wpisujesz role).
  2. Funkcja `cafe_role()` (`security definer`, `stable`, `set search_path = public`) zwracająca rolę `auth.uid()`; polityki wywołują ją jako `(select public.cafe_role())`.
  3. Dodać `household_id uuid not null default public.current_household()` do tabel `cafe_*` **tylko tam, gdzie potrzebne do spiżarni** (`cafe_ingredients`) albo dla porządku do wszystkich. To nie jest zmiana tabel Kuchni, tylko odczyt `current_household()`. **Pytanie otwarte:** czy oba konta są w tym samym domu w Kuchni (wygląda na to, że tak, skoro dzielą spiżarnię)? Jeśli nie, `household_id` odpada, a spiżarnię czyta tylko konto baristy.
  4. Uwaga: ponieważ oboje są członkami domu w Kuchni, **gość widzi spiżarnię i przepisy Kuchni** bezpośrednio przez API Kuchni. To poza zakresem HomeCafe (przepisy HomeCafe to osobne tabele `cafe_*`), ale warto o tym wiedzieć.

## D-03 `pantry_item_id` jako klucz obcy 🔴

- **Spec:** `cafe_ingredients.pantry_item_id → spiżarnia Kuchni (nullable)`; „opcjonalny klucz obcy albo dopasowanie po nazwie”.
- **Kuchnia:** tabela to **`public.pantry_items`**, PK `id uuid`. Kolumny w `CONVENTIONS.md §6`.
- **Czy FK jest możliwy:** tak. `references public.pantry_items(id) on delete set null` po stronie `cafe_ingredients` **nie zmienia tabeli Kuchni** (to ograniczenie po naszej stronie), ale tworzy zależność: Kuchnia usuwając pozycję uruchamia `set null` na naszej tabeli, a `drop table pantry_items` w przyszłości byłby zablokowany. Kontrola FK omija RLS (można podpiąć `id` z innego domu; w praktyce jeden dom, ale test 1T powinien to sprawdzić).
- **Problem praktyczny:** w UI Kuchni pozycji spiżarni **nie da się przemianować** („usuń i dodaj ponownie”), więc `id` często się zmienia, a FK po usunięciu zamienia się w `null`. Mechanizm dopasowania po nazwie jest więc trwalszy.
- **Reguła dostępności z Kuchni** (do skopiowania): pozycja o tym samym `name_key`, która nie jest `low` i ma `amount is null or amount > 0` (ilości się nie porównuje; `0` = skończyło się, `null` = nieznana ilość).
- **Rekomendacja:** oba. `pantry_item_id` nullable FK (`on delete set null`) jako jawne powiązanie wybierane w UI, **oraz** `name_key` składnika (`lower(trim(name))`) jako dopasowanie awaryjne, gdy FK jest `null`. Dostępność liczy RPC `security definer` tylko dla baristy (gość nie ma po co jej widzieć). Lód i woda zawsze dostępne (flaga w składniku albo lista nazw, do ustalenia w kroku 1).
- **Decyzja:** czy zgadzasz się na FK do tabeli Kuchni (zależność, choć bez zmiany jej schematu)? Jeśli wolisz zero zależności, robimy **wyłącznie** dopasowanie po nazwie i zostawiamy kolumnę `pantry_item_id` jako zwykłe `uuid` bez ograniczenia.

## D-04 Rejestracja i logowanie 🟡

- **Spec:** „oboje logujemy się istniejącymi kontami z Kuchni”.
- **Kuchnia:** ekran logowania ma też „Utwórz konto” (`signUp`) i przycisk `?demo`; `storageKey: "kitchen.auth"`.
- **Skutki:** (1) sesja jest **per apka** (oddzielny `storageKey`, ten sam origin), więc w HomeCafe loguje się osobno (te same dane); (2) nie ma sensu pokazywać rejestracji — nowe konto nie dostanie roli.
- **Rekomendacja:** `storageKey: "cafe.auth"`, ekran z samym logowaniem i „Nie pamiętam hasła” (reset działa wspólnie, bo to to samo konto; wymaga D-13). Bez rejestracji.

## D-05 Sekrety i klucze 🔴

- **Spec:** „klucze w sekretach GitHub, deploy jak w Kuchni; VAPID w sekretach”.
- **Kuchnia:** dwa sekrety repo `SUPABASE_URL` i `SUPABASE_KEY` (publishable/anon). Workflow zapisuje `_site/config.js` w kroku „Assemble site”. Nie ma żadnego innego sekretu.
- **Zgodne:** URL + anon key dokładnie jak w Kuchni, w sekretach repo HomeCafe (sekrety są per repo, więc ⏸ trzeba je dodać od nowa; to te same wartości co w Kuchni). Repo HomeCafe jest **publiczne**, więc nic wrażliwego nie może trafić do plików.
- **Niezgodne / niedoprecyzowane:** VAPID ma dwa klucze. **Klucz publiczny** (potrzebny przeglądarce przy `pushManager.subscribe`) może iść do `config.js` przez sekret/zmienną GH. **Klucz prywatny** nie może trafić do GitHub Pages ani do `config.js` — musi być sekretem **Supabase Edge Functions** (`supabase secrets set VAPID_PRIVATE_KEY=…`) razem z subject (mailto). Spec tego nie rozróżnia.
- **Rekomendacja:** rozszerzyć `config.js` o `vapidPublicKey` (sekret `VAPID_PUBLIC_KEY` w GH) tylko w kroku 6; prywatny klucz tylko w Supabase. ⏸ Wygenerowanie i wpisanie kluczy po Twojej stronie.

## D-06 Edge Functions, push i webhook 🔴

- **Spec:** Web Push z VAPID, `cafe_push_subscriptions`, **Edge Function** wywoływana **webhookiem bazy**.
- **Kuchnia:** **nic z tego nie ma.** Brak `supabase/functions/`, brak push, brak VAPID, brak webhooków, brak `pg_net` (przeszukane repo bez wyników). Kuchnia używa: Auth, Postgres+RLS, Realtime, Storage. Nie ma też Supabase CLI ani CI dla Supabase; wszystko jest ręcznie w SQL Editorze.
- **Skutki:** push w HomeCafe to nowa infrastruktura bez wzorca do skopiowania: katalog `supabase/functions/`, wdrożenie funkcji (CLI `supabase functions deploy` albo panel), sekrety funkcji, webhook (panel *Database → Webhooks* albo trigger z `pg_net`), obsługa `push` i `notificationclick` w `sw.js` (Kuchnia nie ma takich handlerów, a jej SW jest czysto cache'ujący). Workflow Pages nie wdroży funkcji.
- **Rekomendacja:** zostać przy planie z kroku 6, ale: (a) funkcje wdrażane **ręcznie** (CLI) w v1, bez nowego workflow i bez tokenu w sekretach GH; (b) webhook przez panel, jak zakłada plan; (c) w SW dodać handlery push bez zmiany strategii cache; (d) na tę chwilę nic nie jest ryzykowne dla Kuchni, bo funkcja i tabele są osobne. Jeśli chcesz mieć działające v1 jutro bez push (plan: krok 6 może dojść później), nic w krokach 1–5 tego nie wymaga poza tabelą `cafe_push_subscriptions`.

## D-07 Realtime 🟢

- **Spec:** statusy zamówień przez Supabase Realtime.
- **Kuchnia:** używa. Jeden kanał na dom, listener `postgres_changes` na tabelę, status `SUBSCRIBED` zasila wskaźnik, reload po `visibilitychange`. Tabele dodawane do publikacji `supabase_realtime` blokiem `DO` (idempotentnie).
- **Rekomendacja:** skopiować wzorzec: kanał `cafe-<…>`, tabele `cafe_orders` (i `cafe_days`, `cafe_ratings`) do publikacji. Realtime stosuje RLS per subskrybent, więc gość nie dostanie zdarzeń z tabel, do których nie ma `select`. Zdarzenia DELETE niosą tylko `id`.

## D-08 Nazewnictwo kolumn i enumów 🟡

Kuchnia: `snake_case`, angielskie wartości enumów w `check`, `uuid` + `gen_random_uuid()`, `created_by` do wyświetlania, `updated_at` z triggerem `set_updated_at`, `name_key` (generowana), RPC z parametrami `p_…`.

| Spec | Kuchnia mówi | Rekomendacja |
|---|---|---|
| `drink_type` `kawa/matcha/hojicha/inne` | enumy po angielsku | `coffee / matcha / hojicha / other` (etykiety po polsku w `i18n/pl.js`) |
| `category` `baza/mleko/tonik/syrop/dodatek/lód` | j.w. | `base / milk / tonic / syrup / topping / ice` |
| `unit` `ml/g/szt` | `unit` to tekstowy kod (`szt`, `g`, `ml`, `l`…) | zostaje `ml / g / szt` (te same kody co w Kuchni) |
| `status` `requested/accepted/ready/picked_up/declined` | j.w. | bez zmian (już angielskie) |
| `role` `barista/guest` | j.w. | bez zmian |
| `user_id` (oceny, zamówienia) | `created_by` (tylko wyświetlanie) | w `cafe_ratings` i `cafe_orders` zostaje `user_id`/`guest_id` z polityką po `auth.uid()` — **tu to jest kontrola dostępu**, więc inna nazwa niż `created_by` jest celowa |
| `created_at`, `id` | `uuid`, `timestamptz default now()` | bez zmian; dodać `updated_at` + trigger (potrzebny klientowi do ignorowania echa realtime) |
| `date` (unikalna) w `cafe_days` | brak odpowiednika | typ `date`, strefa Warsaw liczona w bazie (D-14) |
| `keys` w `cafe_push_subscriptions` | brak odpowiednika | `jsonb` (`p256dh`, `auth`) + `endpoint text unique` |
| `kcal_per_100`, `color_hex` | brak | `check (color_hex ~ '^#[0-9A-Fa-f]{6}$')`, `kcal_per_100 >= 0` |

Dodatkowo: walidacja `check` na długościach i zakresach jak w Kuchni; `cups between 1 and 5`; `share` warstw w widoku jako `numeric`.

## D-09 Migracje 🟡

- **Spec/plan:** „migracje w `supabase/`”.
- **Kuchnia:** brak `supabase/migrations/`. Jeden idempotentny `schema.sql` + `tests.sql`, uruchamiane ręcznie w SQL Editorze (README Kuchni, krok 1). Numerowane migracje dopiero „gdy pojawią się produkcyjne dane”.
- **Rekomendacja:** `supabase/cafe_schema.sql` (idempotentny, tabela + RLS + grant + realtime razem) i `supabase/cafe_tests.sql` (PASS/FAIL jak `tests.sql`). Osobne pliki z prefiksem, żeby pliki Kuchni w ogóle nie były potrzebne ani modyfikowane. Seed przykładowych składników w osobnym `supabase/cafe_seed.sql` (idempotentny `on conflict do nothing`).

## D-10 Fonty, kolory, tryb ciemny 🟡

- **Spec:** kobalt `#2B3FB0` + krem `#F4EFE6` + akcent `#D9792B`; grotesk (Inter Tight / Schibsted Grotesk) + Caveat; rysunki kreską, śnieg, animacje.
- **Kuchnia:** Instrument Sans jedyny font („jedna rodzina fontów” jako budżet wydajności), tokeny Matcha/biel, **ciemny motyw** (`prefers-color-scheme` + ręczny przełącznik), brak cieni i ramek, przy czym część tego to decyzja wizualna dla Kuchni, a nie konwencja techniczna.
- **Rekomendacja:** spec wygrywa dla warstwy wizualnej (HomeCafe ma inny charakter), ale przejmujemy **mechanikę**: wszystkie kolory przez tokeny na `:root`, `env(safe-area-inset-*)`, cele dotyku ≥ 44 px, `prefers-reduced-motion`. Dwa fonty (grotesk + Caveat) to świadome złamanie budżetu „jedna rodzina”; ładować z `display=swap` i fallbackiem `system-ui` / `cursive`. **Tylko tryb jasny w v1** (spec go nie opisuje; `color-scheme: light`, jeden `theme-color` `#2B3FB0`/`#F4EFE6` do wyboru w kroku 2). Tryb ciemny można dodać w v2.

## D-11 Wspólny origin z Kuchnią 🔴

- **Fakt:** obie apki żyją na `dianalumen.github.io` (`/kitchen/` i `/homecafe/`). Scope SW jest rozdzielony, ale **`localStorage`, IndexedDB i Cache Storage są per origin**.
- **Konkretny problem w kodzie Kuchni:** `sw.js` w zdarzeniu `activate` robi `caches.keys().filter(k => k !== CACHE).map(caches.delete)`, więc przy każdej aktualizacji service workera Kuchni **kasuje wszystkie cache innych apek na tym origin, w tym `homecafe-v*`**. Skutek: po wdrożeniu nowej wersji Kuchni offline-fallback HomeCafe jest pusty, dopóki HomeCafe nie odświeży się online (network-first sam go odbuduje). Kryterium „działa offline w trybie podglądu” może więc zawieść losowo. Kuchni zmienić nie wolno.
- **Pozostałe kolizje (do uniknięcia po naszej stronie):** unikalne `storageKey` (`cafe.auth`), prefiks `localStorage` (`cafe.`), nazwa cache `homecafe-vN`, w `activate` HomeCafe kasuje **tylko** cache zaczynające się od `homecafe-`.
- **Rekomendacja:** zaakceptować ryzyko w v1 (offline podgląd ma sens tylko po wcześniejszym otwarciu apki online) i odnotować je w teście akceptacyjnym. Czyste rozwiązanie to własny origin (domena własna na GitHub Pages albo inny hosting), ale to zmiana „deploy jak w Kuchni” i koszt/ustawienia po Twojej stronie. **Decyzja:** zostajemy na `github.io/homecafe/` z tym ryzykiem?

## D-12 Język dokumentacji i danych 🟡

- **Kuchnia:** wszystko po angielsku poza słownikiem UI i danymi użytkownika (kod, SQL, `.md`, commity, nazwy gałęzi, klucze `localStorage`).
- **Spec/plan:** po polsku; `docs/PLAN.md` i `docs/SPEC.md` są polskie, a sesje piszą do Ciebie po polsku.
- **Rekomendacja:** kod, SQL, komentarze, commity, PR, nazwy gałęzi, klucze po angielsku (jak Kuchnia). Dokumenty robocze w `docs/` (PLAN, SPEC, CONVENTIONS, DISCREPANCIES, PROGRESS) po polsku. Pliki „produktowe” w roocie (README itd.) po angielsku, jak w Kuchni.
## D-13 URL-e przekierowań Supabase Auth 🟡

- Kuchnia ustawia *Site URL* na swój adres i listę *Redirect URLs* (Pages + `http://localhost:8000/**`). `signUp`/`resetPasswordForEmail` używają `emailRedirectTo/redirectTo: here()`.
- **Rekomendacja:** ⏸ dopisać w panelu `https://dianalumen.github.io/homecafe/**` do *Redirect URLs* (Site URL zostaje Kuchni). Bez tego reset hasła z HomeCafe wyśle link na zły adres albo go odrzuci.

## D-14 Strefa czasowa 🟢

- Kuchnia nie ma pojęcia strefy: `fmtDay`/`daysUntil` liczą po lokalnym czasie przeglądarki, `best_before` to `date`.
- Spec wymaga **Europe/Warsaw** w bazie. Zgodne z planem kroku 1: `now() at time zone 'Europe/Warsaw'`, nigdy zegar telefonu. Nic nie koliduje; w HomeCafe nie używać `daysUntil` z Kuchni do okienek kalendarza.

---

## Drobne rzeczy bez wagi decyzyjnej

- **Wytyczne vs kod Kuchni:** `TECH-GUIDELINES §2` mówi o ESM `+esm`, a kod używa UMD (`dist/umd/supabase.js`); kopiujemy kod (patrz `CONVENTIONS.md §3`). Podobnie wytyczne mówią „kanał per household”; kod tak robi.
- **Tryb `?demo`:** spec go nie zawiera; rekomenduję skopiować (przydatny w testach 3T i 4+5T bez kont i do podglądu widoku gościa). Dopisuje pracy w każdym kroku, więc do potwierdzenia.
- **Widok gościa `cafe_guest_drinks`:** w Postgresie widok domyślnie działa z uprawnieniami właściciela (omija RLS tabel), co tu jest zamierzone (gość nie ma dostępu do tabel źródłowych), ale wymaga `revoke all … from anon, public` + `grant select … to authenticated` i filtra po roli i dacie w samym widoku. To do kroku 1, nie rozbieżność.
