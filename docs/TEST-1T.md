# HomeCafe — test 1T: przegląd bezpieczeństwa SQL z kroku 1

Data: 2.12.2026. Gałąź `step-1-db` (PR #2). Recenzent: Sonnet 5.5 (niezależnie od Opusa, który pisał schemat).
Zakres: `supabase/cafe_schema.sql` (731 linii), `supabase/cafe_tests.sql` (686 linii), `supabase/cafe_seed.sql`,
Kuchnia (`kitchen/supabase/schema.sql`) tylko do odczytu.

**Metoda: przegląd statyczny.** Nie miałem dostępu do bazy ani do żadnych kluczy. Nic nie uruchamiałem. Wynik
użytkownika (`cafe_tests.sql`: 191 passed, 0 failed) potwierdza to, co testy sprawdzają, ale nie to, czego nie
sprawdzają (sekcja 4). Tam, gdzie zapytanie rozstrzygnęłoby wątpliwość, jest gotowe zapytanie (sekcja 5).

## 1. Podsumowanie

| FAIL | RYZYKO | Luki w testach |
|---|---|---|
| **0** | **8** (0 wysokich, 2 średnie, 6 niskich) | **10** |

Nie znalazłem drogi, którą gość dostaje nazwy składników, ilości, kcal albo notatki przepisu, ani drogi do dni z
przyszłości. Najważniejsze uwagi:

1. **R-1 (średnie):** gość jest w tym samym household co Kuchnia, więc ma pełny odczyt i zapis `pantry_items`.
   Może zepsuć „dostępność” baristy (usunąć/zmienić pozycje). Wynika z decyzji D-02, a HomeCafe nie może tego
   poprawić bez ruszania tabel Kuchni. Decyzja do podtrzymania świadomie.
2. **R-2 (średnie, przed krokiem 6):** `cafe_push_subscriptions.endpoint` przyjmuje dowolny adres `https://`.
   Edge Function z kroku 6 wysyłałaby żądania pod adres wybrany przez gościa (SSRF). Dodać allowlistę hostów.
3. **R-3 (niskie):** trigger `cafe_ingredients_check_pantry` odpala się przed RLS i działa jako wyrocznia
   „czy para (pantry_item_id, household_id) istnieje” dla każdego zalogowanego.
4. **R-8 (niskie, do sprawdzenia):** `on delete restrict` w łańcuchu tabel może zablokować ręczne usunięcie
   household w Kuchni. Zapytanie w sekcji 5.

## 2. Wyniki według pytań z zadania

Legenda: **PASS** = sprawdziłem w kodzie, że zamknięte. **RYZYKO** = nie jest dziurą w wymaganiu, ale wymaga
decyzji albo poprawki. Numery linii dotyczą plików na `step-1-db`.

### Punkt 1. Czy gość dostaje składniki, ilości, kcal, notatki

| Droga | Wynik | Gdzie | Uzasadnienie |
|---|---|---|---|
| `cafe_ingredients`, `cafe_recipes`, `cafe_recipe_items` | PASS | schema:436–451 | Jedna polityka `for all` tylko dla `barista`. Gość nie ma polityki, więc `select` zwraca 0 wierszy, a zapis kończy się 42501. RLS WITH CHECK jest sprawdzany przed constraintami i unikalnością, więc błędy nie zdradzają danych. |
| `cafe_recipe_kcal` (widok) | PASS | schema:640–654 | `security_invoker = true`, więc działa RLS wywołującego, plus warunek `cafe_role() = 'barista'`. Gość dostaje 0 wierszy. |
| `cafe_guest_drinks()` (security definer) | PASS | schema:594–635 | Zwraca tylko `day_id, date, name, is_cold, layers[{color_hex, share}]`. Brak nazw składników, ilości, kcal, notatki, `recipe_id`. Filtr dnia `date <= cafe_today() or role = 'barista'` jest w funkcji. `name` to `name_override` albo nazwa przepisu (zamierzone). `share` ujawnia proporcje (zamierzone: „kolor i udział”). |
| `cafe_recipe_availability()` | PASS | schema:665–709 | `security invoker` i `FORBIDDEN` dla nie-baristy, przed jakimkolwiek odczytem. |
| `cafe_days` + joiny przez PostgREST (`select=*,cafe_recipes(*)`, filtry na zagnieżdżonych tabelach) | PASS | schema:457–472 | Zagnieżdżone tabele przechodzą własne RLS gościa (0 wierszy), więc ani dane, ani filtr-wyrocznia nie działają. Widoczny jest tylko `recipe_id`, patrz R-5. |
| `cafe_orders` (insert/select gościa) | PASS | schema:326–392, 519–543 | Gość widzi tylko własne zamówienia. `recipe_id` jest nadpisywany z dnia (≤ dziś), więc nie da się zamówić po id przepisu (test 485). Insert zwraca wiersz z nieprzezroczystym `recipe_id`. |
| Realtime: payloady | PASS (do potwierdzenia ręcznie) | schema:559–577 | W publikacji tylko `cafe_orders`, `cafe_days`, `cafe_ratings`. Tabele przepisów i profili nie są (test 198–204). Realtime stosuje RLS na subskrybenta. Wyjątek: zdarzenia DELETE, patrz R-4. |
| Funkcje z domyślnym `execute` dla `public`/`anon` | PASS | schema:718–731 | Wszystkie 8 funkcji `cafe_*` mają `revoke` z `public, anon`. Funkcje wyzwalaczy też z `authenticated`. Test 161–165 i 186–192 to sprawdza. Uwaga: lista jest jawna, nowa funkcja bez `revoke` odziedziczy domyślny grant (luka G-4). |
| Komunikaty błędów | PASS | — | Kody (`NO_PROFILE`, `FORBIDDEN`, `NOT_FOUND`…) nie zawierają danych. `NOT_FOUND` jest jednakowe dla nieistniejącego i przyszłego dnia (schema:352). Szczegóły naruszeń (`Key (...)=(...)`) zawierają tylko wartości wysłane przez wywołującego, a RLS zatrzymuje obce wiersze wcześniej. |
| Sekwencje | PASS | — | Brak sekwencji. Wszystkie id to `gen_random_uuid()`. |
| Ścieżka przez Kuchnię (gość czyta spiżarnię Kuchni) | RYZYKO | zob. R-1 | Nie jest to przepis, ale ujawnia, jakie produkty ma dom. |
| `recipe_id` w `cafe_days`/`cafe_orders` | RYZYKO | zob. R-5 | Ujawnia tylko równość przepisów. |

### Punkt 2. Dni z przyszłości (Europe/Warsaw w bazie)

| Droga | Wynik | Gdzie | Uzasadnienie |
|---|---|---|---|
| `cafe_today()` | PASS | schema:57–62 | `(now() at time zone 'Europe/Warsaw')::date`, w bazie, nie zależy od strefy sesji ani telefonu. DST obsługuje Postgres. |
| `cafe_days` (select gościa) | PASS | schema:465–470 | `date <= (select cafe_today())` w polityce. |
| `cafe_guest_drinks()` | PASS | schema:632 | Ten sam warunek w funkcji. |
| `cafe_orders` insert | PASS | schema:347–352 | `d.date <= cafe_today()`; przyszły dzień daje `NOT_FOUND`. |
| `cafe_ratings` insert/update | PASS | schema:483–505 | `exists` na dniu ≤ dziś, także w `WITH CHECK` update (test 455). |
| Realtime `cafe_days` | PASS (do potwierdzenia ręcznie) | schema:559–561 | RLS stosowane per zdarzenie, więc INSERT/UPDATE przyszłego dnia nie dochodzi do gościa. DELETE: R-4. |
| Dzień przesunięty w przyszłość po fakcie | RYZYKO (info) | schema:183–196, 204–223 | Rating/zamówienie gościa z `day_id` dnia, który barista przesunął na jutro, nadal jest widoczne. Ujawnia tylko id. Zob. G-6. |

### Punkt 3. Obcy zalogowany bez `cafe_profiles` i anon

| Droga | Wynik | Gdzie | Uzasadnienie |
|---|---|---|---|
| anon: tabele, widok, funkcje | PASS | schema:416, 653, 723–726 | `revoke all` dla `public, anon, authenticated`, a potem jawne granty tylko dla `authenticated`. Testy 637–646 sprawdzają 42501. |
| Zalogowany bez profilu (tabele) | PASS | schema:255–263, każda polityka | `cafe_role()` = null, więc każda polityka jest fałszywa. Testy 587–609. |
| Zalogowany bez profilu (RPC) | PASS | schema:604–605, 674 | `NO_PROFILE` / `FORBIDDEN`. |
| Profil z innego household / po zmianie household | PASS (kod), brak testu | schema:259–262 | `cafe_role()` wymaga `p.household_id = current_household()`. Tego warunku nie testuje nic (G-3). |
| Pre-RLS trigger `cafe_ingredients_check_pantry` | RYZYKO | zob. R-3 | Zalogowany bez profilu może go odpalić. |

### Punkt 4. Podniesienie roli, cudze oceny, przejścia statusów

| Droga | Wynik | Gdzie | Uzasadnienie |
|---|---|---|---|
| Gość zmienia rolę / dodaje profil | PASS | schema:424–432 | Tylko `select` na `cafe_profiles`, brak polityk zapisu. Testy 563–566. |
| Rating w cudzym imieniu, przekazanie, usunięcie cudzego | PASS | schema:482–512 | `user_id = auth.uid()` w `WITH CHECK` i `USING`. Testy 451–466. |
| Barista pisze oceny | PASS | — | Brak polityki insert/update dla baristy (test 471–474). |
| Przejścia zamówień | PASS | schema:326–388 | Tabela przejść w jednym triggerze: barista `requested→accepted→ready`, `requested\|accepted→declined`, gość `ready→picked_up`. Reszta `BAD_TRANSITION`. Niezmienne: `id, household_id, guest_id, day_id, recipe_id, created_at`. `note` niezmienne dla baristy, `barista_message` niezmienne dla gościa. `accepted_at`/`ready_at` liczy baza (klient ich nie ustawi). Brak DELETE. |
| Zamówienie w cudzym imieniu / przez baristę | PASS | schema:342–344 | `FORBIDDEN`. |
| Obejście strażnika | RYZYKO (niskie) | schema:334–336 | Zob. R-7. |
| Nadużycie ilości zamówień | RYZYKO (niskie) | zob. R-6 | |

### Punkt 5. Security definer, obiekty Kuchni, FK

| Sprawdzenie | Wynik | Gdzie | Uzasadnienie |
|---|---|---|---|
| `set search_path` w funkcjach security definer | PASS | schema:257, 296, 596 | Wszystkie trzy (`cafe_role`, `cafe_ingredients_check_pantry`, `cafe_guest_drinks`) mają `set search_path = public`, a wszystkie tabele w ich ciele są kwalifikowane `public.`. Hartowanie opcjonalne: `public, pg_temp`. |
| Brak `alter`/`drop`/polityk/triggerów/grantów na obiektach Kuchni | PASS | całe schema | `grep` po `alter`, `drop`, `grant`, `revoke`, `create policy`, `create trigger`: każde trafienie dotyczy obiektu `cafe_*`. Test 221–234 sprawdza polityki i triggery poza `cafe_*`. |
| Publikacja `supabase_realtime` | PASS (z uwagą) | schema:562–577 | Tylko `add table` dla trzech tabel `cafe_*`, bez `drop` i bez `set`. To jedyna modyfikacja obiektu współdzielonego (identycznie robi Kuchnia). |
| FK do Kuchni | PASS (z uwagą) | schema:86, 104, 111 i `household_id` w tabelach | FK do `households(id)` i `pantry_items(id)` dodają wewnętrzne triggery RI po stronie Kuchni. To znana konsekwencja D-01/D-03. Zob. R-8 (kasowanie). |
| FK `pantry_item_id` a cudzy household | PASS | schema:294–311 | Trigger sprawdza `p.household_id = new.household_id`, a `new.household_id` jest wymuszone przez RLS do własnego. Test 380–385. Dodatkowo `cafe_recipe_availability()` porównuje `p.household_id = i.household_id` (schema:697), więc nawet błędny link nic nie da. Luka: R-3. |
| Zależności między household (FK złożone) | PASS | schema:152–156, 177–179, 194–196, 219–223 | `(household_id, id)` w FK uniemożliwia podpięcie przepisu/składnika/dnia z innego household. Testy 628–632. |

### Punkt 6. Luki w `cafe_tests.sql`

Zob. sekcja 4.

## 3. RYZYKA (szczegóły i poprawki)

### R-1. Gość ma pełny dostęp do spiżarni Kuchni (średnie, wynika z D-02)

- Gdzie: Kuchnia `supabase/schema.sql:393–399` (polityka `household members` `for all`, nie do ruszenia). W HomeCafe
  zależy od tego `cafe_recipe_availability()` (schema:665–709) i FK (schema:111).
- Scenariusz: gość (członek household) przez klucz anon + swój JWT robi `delete`/`update` na `pantry_items`.
  (a) Barista widzi fałszywą dostępność („brak mleka”). (b) Skasowanie pozycji powiązanej z `cafe_ingredients`
  cicho zeruje `pantry_item_id` (`on delete set null`), a dopasowanie przechodzi na nazwę. (c) Gość czyta nazwy
  produktów, więc wie, co dom ma w zapasach (np. matcha, mleko owsiane). Nie ujawnia to przepisu, ale podpowiada.
- Poprawka: nie po stronie HomeCafe (nie wolno zmieniać polityk Kuchni). Opcje: (1) świadomie zaakceptować i
  dopisać do `DISCREPANCIES.md`, że dostępność jest informacją pomocniczą; (2) UI baristy nie traktuje
  `can_make = false` jako blokady; (3) osobne household dla gościa to inna architektura (cofnięcie D-02).

> **Decyzja użytkowniczki (2.12.2026): R-1 zostaje bez zmian.** To świadoma decyzja. Spiżarnia należy do Kuchni,
> a polityk Kuchni HomeCafe nie zmienia (D-01, D-02). Dostępność przepisów jest dla baristy tylko informacją pomocniczą.

### R-2. Push: dowolny `endpoint` i `unique` globalny (średnie przed krokiem 6)

- Gdzie: schema:237 (`check (endpoint ~ '^https://' ...)`, `unique`), polityka schema:548–555.
- Scenariusz A (SSRF): gość zapisuje `endpoint = 'https://adres-wewnętrzny-lub-atakującego/…'`. Edge Function z kroku 6
  (service role) wysyła tam żądanie z payloadem i nagłówkami VAPID. B (przejęcie powiadomień na wspólnej
  przeglądarce): po zmianie konta na tym samym telefonie `insert` nowego użytkownika dostaje 23505, bo wiersz
  poprzedniego konta jest `unique` i niewidoczny. Stare konto dalej dostaje powiadomienia z tej przeglądarki.
  C: błąd 23505 działa jak wyrocznia „czy ten endpoint jest zapisany”, ale endpointy są nieodgadywalne, więc to drobiazg.
- Poprawka: w kroku 6 (1) allowlista hostów w `check`, np.
  `endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'`
  oraz ta sama walidacja w Edge Function (nie ufać samej bazie); (2) zapis subskrypcji przez RPC `security definer`,
  które robi `insert … on conflict (endpoint) do update set user_id = auth.uid(), keys = excluded.keys`
  (endpoint przechodzi na ostatnio zalogowanego użytkownika); (3) timeout i brak przekierowań w fetch.

### R-3. Trigger `cafe_ingredients_check_pantry` odpala się przed RLS (niskie)

- Gdzie: schema:294–311 (`security definer`, `before insert or update`).
- Scenariusz: BEFORE ROW trigger wykonuje się przed `WITH CHECK` polityki. Zalogowany użytkownik (gość, członek bez
  profilu, obcy) robi `insert into cafe_ingredients (household_id, name, category, pantry_item_id) values (<H>, 'x', 'base', <P>)`.
  `BAD_PANTRY_ITEM` oznacza „para (P, H) nie istnieje”, a błąd RLS 42501 „istnieje”. Definer czyta `pantry_items`
  bez RLS Kuchni. Id są losowe (122 bity), więc praktycznie nie do wykorzystania, ale to naruszenie zasady „zero
  dostępu bez profilu” przed RLS.
- Poprawka: na początku funkcji:
  ```sql
  if current_user in ('anon', 'authenticated')
     and (public.cafe_role() is distinct from 'barista'
          or new.household_id is distinct from public.current_household()) then
    raise exception 'FORBIDDEN';
  end if;
  ```
  Dodać test: gość i członek bez profilu dostają `FORBIDDEN`/42501 z `pantry_item_id = gen_random_uuid()`.

### R-4. Realtime: zdarzenia DELETE nie podlegają RLS (niskie)

- Gdzie: schema:559–577; komentarz w schemacie to przyznaje.
- Scenariusz: usunięcie dnia (także przyszłego), zamówienia lub oceny wysyła do każdego subskrybenta tabeli
  zdarzenie DELETE z samym `id` (domyślna replica identity). Gość dowiaduje się, że istniało `id` skasowanego
  przyszłego dnia. Obcy zalogowany z prawem `select` na tabeli może subskrybować i dostać id skasowanych wierszy
  innych domów. To tylko losowe uuid, bez treści.
- Poprawka: klient ignoruje DELETE nieznanego id i nie traktuje go jako informacji. Nie zmieniać replica identity
  na `full` (wtedy payload DELETE wyniósłby pełny wiersz). Zapytanie sprawdzające w sekcji 5 (Q2).

### R-5. `recipe_id` widoczny dla gościa w `cafe_days` i `cafe_orders` (niskie)

- Gdzie: schema:465–472 (polityka i grant), schema:211.
- Scenariusz: barista ukrywa powtórkę przez `name_override` („Niespodzianka”), a gość porównuje `recipe_id` z dwóch
  dni i widzi ten sam przepis. Warstwy z `cafe_guest_drinks()` zdradzają to samo, więc strata jest niewielka.
- Poprawka (opcjonalna): przenieść `recipe_id` do tabeli tylko dla baristy (`cafe_day_recipes(day_id, recipe_id)`),
  a zamówienia kopiować przez trigger do tej samej tabeli. Albo zaakceptować i zapisać w `DISCREPANCIES.md`.
  Kolumnowe granty tu nie pomogą, bo barista i gość to ta sama rola bazy `authenticated`.

> **Decyzja użytkowniczki (2.12.2026): R-5 naprawione, `recipe_id` schowane przed gościem.** Gość nie ma już polityki na
> `cafe_days` (zero wierszy, zero zdarzeń Realtime), a `cafe_orders` nie ma kolumny `recipe_id`. Zamówienie składa się
> po `day_id`, a barista znajduje przepis przez `cafe_days`. Szczegóły w `PROGRESS.md`.

### R-6. Brak limitu zamówień (niskie)

- Gdzie: schema:204–228, polityka 526–531.
- Scenariusz: gość wstawia tysiące zamówień (`requested`) na ten sam dzień. W kroku 6 każde może wysyłać push do baristy.
- Poprawka: unikalny indeks częściowy:
  ```sql
  create unique index if not exists cafe_orders_one_open_per_day
    on public.cafe_orders (guest_id, day_id)
    where status in ('requested', 'accepted', 'ready');
  ```
  UI musi obsłużyć 23505. Albo licznik w `cafe_orders_guard` (np. max 5 otwartych).

### R-7. Strażnik zamówień przepuszcza każdą rolę poza `anon`/`authenticated` (niskie)

- Gdzie: schema:334–336 (`if current_user not in ('anon', 'authenticated') then return new`).
- Scenariusz: strażnik pomija m.in. `postgres`, `service_role` i akcje FK (zamierzone). Skutek uboczny: każda
  przyszła funkcja `security definer` (właściciel `postgres`), która robi `update cafe_orders`, omija tabelę przejść.
  Dziś żadna taka funkcja nie istnieje.
- Poprawka: w CONVENTIONS dopisać regułę „RPC zmieniające `cafe_orders` same sprawdzają przejścia (wołają wspólną
  funkcję pomocniczą)”. Nie zmieniać warunku bez testu, bo akcje FK (`on delete set null`) też jadą jako właściciel.

### R-8. `on delete restrict` w łańcuchu przy kasowaniu household (niskie, do sprawdzenia)

- Gdzie: schema:155 (`cafe_recipe_items → cafe_ingredients`), 178 (`cafe_days → cafe_recipes`), 222
  (`cafe_orders → cafe_recipes`), razem z `on delete cascade` na `households` w każdej tabeli.
- Scenariusz: ręczne `delete from households where id = …` (Kuchnia nie ma takiego RPC, więc to tylko SQL Editor)
  kaskaduje po tabelach `cafe_*` po kolei. `RESTRICT` nie jest odraczalny: skasowanie `cafe_ingredients` może się
  wykonać przed skasowaniem `cafe_recipe_items` i dać błąd 23001. Wtedy household z danymi HomeCafe nie da się
  usunąć bez ręcznego sprzątania. Nie jestem pewien kolejności kaskad bez uruchomienia, stąd „do sprawdzenia” (Q6).
- Poprawka, jeśli Q6 zwróci FAIL: zamienić `on delete restrict` na `on delete no action deferrable initially deferred`
  w trzech FK. Test w UI (23503 przy usuwaniu używanego przepisu) działa dalej, tylko błąd pojawia się przy
  `commit`, więc UI musi obsłużyć go po zapisie.

## 4. Luki w `cafe_tests.sql` (czego testy NIE sprawdzają)

| # | Luka | Dotyczy | Co dodać |
|---|---|---|---|
| G-1 | Test `cafe_today()` (tests:236–238) powtarza implementację, więc nie wykryje błędu strefy (np. `current_date`) poza oknem 22:00–02:00. Nie ma testu granicy północy ani DST. | pkt 2 | Parametr testowy: `cafe_today(p_at timestamptz default now())` i asercje dla `2026-12-01 23:30+00` (= 2.12 w Warszawie), `2026-03-28 23:30+00` (przed zmianą czasu) i `2026-10-24 22:30+00`. Albo `set local` zegara przez wrapper. |
| G-2 | Wszystkie testy `cafe_days` gościa sprawdzają liczbę wierszy, nie zestaw kolumn. Nie ma asercji, że gość widzi z `cafe_days` tylko spodziewane pola. | pkt 1 | Test: klucze `to_jsonb(d)` dla gościa = ustalona lista (dziś zawiera `recipe_id`, patrz R-5). Test porówna zmianę przy nowej kolumnie. |
| G-3 | Brak testu `cafe_role()` dla profilu z innego household / po zmianie household (schema:259–262). | pkt 3 | Jako admin zmień `household_members` użytkownika G na H2, a potem sprawdź, że `cafe_role()` i `cafe_guest_drinks()` dają `NULL`/`NO_PROFILE`. |
| G-4 | Audyt funkcji jest jawną listą (tests:186–192). Nowa funkcja `cafe_*` z domyślnym `execute` dla `authenticated` nie zostanie wychwycona. Brak testu `set search_path` we wszystkich `security definer`. | pkt 1, 5 | Dwa testy zbiorowe: (a) `authenticated` może wykonywać tylko 4 znane funkcje; (b) każda `prosecdef` funkcja `cafe_*` ma `proconfig` z `search_path`. Zapytanie Q1. |
| G-5 | Zamówienia: brak testów na (a) gościa zmieniającego własną `note` po złożeniu; (b) klienta podającego `accepted_at`/`ready_at` w insercie lub update; (c) zamówienie na dzień innego household; (d) barista zmieniającego `barista_message` bez zmiany statusu; (e) wielokrotne zamówienie tego samego dnia (R-6). | pkt 4 | Po jednym teście dla każdego. |
| G-6 | Oceny/zamówienia a dzień przesunięty w przyszłość po fakcie: brak testu, co gość widzi. | pkt 2 | Jako B przesuń `d_today` na jutro, jako G sprawdź `cafe_days` (0), `cafe_guest_drinks()` (bez tego dnia) i decyzję, czy `cafe_ratings`/`cafe_orders` mają go pokazywać (dziś pokazują). |
| G-7 | Brak testów Realtime: payload INSERT/UPDATE przyszłego dnia, zdarzenia DELETE, replica identity. SQL tego nie sprawdzi. | pkt 1, 2 | Test ręczny dwóch sesji (lista poniżej) + Q2 dla replica identity. |
| G-8 | Brak testów na poziomie PostgREST: embed `cafe_days?select=*,cafe_recipes(*)`, `Prefer: return=representation`, `OPTIONS`/OpenAPI `/rest/v1/`, filtry na zagnieżdżonych tabelach. Testy SQL zakładają, że PostgREST nie dodaje własnych dróg. | pkt 1, 3 | Test ręczny z kluczem anon i tokenem gościa (lista poniżej). |
| G-9 | Brak diffu obiektów Kuchni przed/po (PLAN.md go wymaga). Testy 221–234 sprawdzają tylko polityki i triggery, nie granty, kolumny, publikację ani ACL funkcji Kuchni. Stanu „przed” już nie ma, bo schemat uruchomiono. | pkt 5 | Uruchomić `kitchen/supabase/tests.sql` (SETUP-DB krok 5) i zapytania Q3. Jeśli wszystkie przechodzą jak przed krokiem 1, regresji Kuchni nie ma. |
| G-10 | Brak testów kasowania: `households` (R-8), `auth.users` (kaskady `cafe_ratings`, `cafe_orders`), usuwanie pozycji spiżarni przez gościa. Brak testu wyroczni z R-3 i endpointów z R-2. | pkt 5 | Q4, Q6 oraz testy z R-2 i R-3 po poprawkach. |

Dodatkowa uwaga o harnessie: `ct_as()` ustawia `request.jwt.claims` z `sub` i `role`, co odpowiada PostgREST, a wynik
przechodzi przez `set local role`, więc impersonacja jest wiarygodna. Test wykonuje się w jednej podtransakcji
cofanej błędem `CT001`, więc nie zostawia danych (zgodnie z opisem w nagłówku).

## 5. Gotowe zapytania do SQL Editora

Wszystkie tylko czytają (poza Q4 i Q6, które po sobie sprzątają).

**Q1. Funkcje `cafe_*`: kto może wykonać i czy mają `search_path`**
Oczekiwane: `anon_exec = false` wszędzie, `auth_exec = true` tylko dla `cafe_today`, `cafe_role`,
`cafe_guest_drinks`, `cafe_recipe_availability`, a każda `definer = true` ma `search_path=public` w `proconfig`.
```sql
select p.oid::regprocedure as fn, p.prosecdef as definer, p.proconfig,
       has_function_privilege('anon', p.oid, 'execute')          as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
from pg_proc p
where p.pronamespace = 'public'::regnamespace and p.proname like 'cafe\_%'
order by 1;
```

**Q2. Realtime: co jest w publikacji i jaka replica identity (R-4)**
Oczekiwane: tylko `cafe_days`, `cafe_orders`, `cafe_ratings` spośród tabel `cafe_*`; `relreplident = 'd'` (default) wszędzie.
```sql
select tablename from pg_publication_tables
where pubname = 'supabase_realtime' and schemaname = 'public' and tablename like 'cafe\_%' order by 1;

select relname, relreplident from pg_class
where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'cafe\_%' order by 1;
```

**Q3. Czy Kuchnia jest nietknięta (G-9)**
Oczekiwane: pierwsze zapytanie zwraca tylko FK z `cafe_*` do `households`, `pantry_items`, `auth.users`; drugie i trzecie
puste; ACL tabel Kuchni (czwarte) ma tylko `authenticated` i role Supabase, bez `anon`.
```sql
-- FK z cafe_ do czegokolwiek poza cafe_ (dozwolone: households, pantry_items, auth.users)
select conrelid::regclass as from_table, confrelid::regclass as to_table, confdeltype
from pg_constraint
where contype = 'f' and conrelid::regclass::text like 'cafe\_%'
  and confrelid::regclass::text not like 'cafe\_%';

-- polityki i triggery użytkownika na tabelach Kuchni, które wspominają cafe
select schemaname || '.' || tablename || ' ' || policyname as policy from pg_policies
where tablename not like 'cafe\_%' and (policyname ilike '%cafe%' or qual ilike '%cafe\_%' or with_check ilike '%cafe\_%');

select g.tgrelid::regclass, g.tgname from pg_trigger g
join pg_proc p on p.oid = g.tgfoid
where not g.tgisinternal and g.tgrelid::regclass::text not like 'cafe\_%'
  and (g.tgname like 'cafe\_%' or p.proname like 'cafe\_%');

-- ACL tabel Kuchni
select c.relname, c.relacl from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not like 'cafe\_%'
order by 1;
```

**Q4. Kaskady po usunięciu użytkownika (sprząta po sobie przez wyjątek)**
Oczekiwane: komunikat `RESULT: OK`. Nie dotyka prawdziwych danych.
```sql
do $$
declare u uuid := gen_random_uuid(); h uuid; msg text;
begin
  begin
    insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated',
            'cafe-del-' || u || '@example.test', '{}', '{}', now(), now());
    insert into public.households (name, code) values ('CT del user', 'YYYYYYYY') returning id into h;
    insert into public.household_members (user_id, household_id) values (u, h);
    insert into public.cafe_profiles (user_id, role) values (u, 'guest');
    delete from auth.users where id = u;
    msg := 'OK';
  exception when others then msg := 'FAIL ' || sqlstate || ' ' || sqlerrm;
  end;
  raise exception 'RESULT: %', msg;   -- zawsze cofa
end $$;
```

**Q5. Wyrocznia z R-3 (gość, rollback)**
Wpisz adres gościa. Dziś: `BAD_PANTRY_ITEM`; po poprawce: `FORBIDDEN` (a bez poprawki dla pary prawdziwej: 42501).
```sql
begin;
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from auth.users where email = 'gosc@example.com'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.cafe_ingredients (name, category, pantry_item_id) values ('x', 'base', gen_random_uuid());
rollback;
```

**Q6. Czy household z danymi HomeCafe da się skasować (R-8, sprząta po sobie)**
Oczekiwane: `RESULT: OK household deleted`. Jeśli `FAIL 23001 …` lub `23503 …`, zob. poprawka w R-8.
```sql
do $$
declare h uuid; r uuid; i uuid; msg text;
begin
  begin
    insert into public.households (name, code) values ('CT del hh', 'XXXXXXXX') returning id into h;
    insert into public.cafe_ingredients (household_id, name, category) values (h, 't', 'base') returning id into i;
    insert into public.cafe_recipes (household_id, name) values (h, 't') returning id into r;
    insert into public.cafe_recipe_items (household_id, recipe_id, ingredient_id, amount) values (h, r, i, 10);
    insert into public.cafe_days (household_id, date, recipe_id) values (h, current_date, r);
    delete from public.households where id = h;
    msg := 'OK household deleted';
  exception when others then msg := 'FAIL ' || sqlstate || ' ' || sqlerrm;
  end;
  raise exception 'RESULT: %', msg;   -- zawsze cofa
end $$;
```

### Test ręczny (G-7, G-8): dwie sesje, bez wklejania kluczy do czatu

1. Zaloguj gościa na telefonie (otwarta apka, albo konsola przeglądarki z klientem Supabase). Zaloguj baristę w drugiej przeglądarce.
2. Barista dodaje dzień na jutro (`cafe_days`). Gość nie powinien dostać zdarzenia Realtime. Barista usuwa ten dzień: gość może
   dostać DELETE z samym `id` (R-4) i nic więcej.
3. Barista zmienia przepis dzisiejszego dnia. Gość dostaje UPDATE `cafe_days` (z `recipe_id`, `updated_at`), nic o składnikach.
4. Gość w konsoli: `sb.from('cafe_days').select('*, cafe_recipes(*)')` (spodziewane: `cafe_recipes: null`),
   `sb.from('cafe_recipes').select('*')` (spodziewane: `[]`), `sb.rpc('cafe_recipe_availability')` (spodziewane: `FORBIDDEN`),
   `sb.from('cafe_orders').insert({ day_id: <jutro>, recipe_id: <dowolny> })` (spodziewane: `NOT_FOUND`).
5. Bez logowania: `GET /rest/v1/cafe_days` z samym kluczem anon (spodziewane: 401/42501) i `GET /rest/v1/` (OpenAPI nie powinno
   wymieniać tabel `cafe_*` dla anon).

## 6. Co jest sprawdzone dobrze (żeby nie robić dwa razy)

- 191 testów wykonanych przez użytkownika pokrywa pełny cykl zamówienia, role, podstawowe RLS dla gościa, obcego,
  członka bez profilu i anon oraz kcal, dostępność i linki do spiżarni.
- `grep` po całym `cafe_schema.sql` i `cafe_seed.sql`: żadnej instrukcji `alter`, `drop`, `create policy`, `create trigger`,
  `grant`, `revoke` na obiekcie spoza `cafe_*`. Jedyna zmiana współdzielonego obiektu to `alter publication … add table` (3 tabele `cafe_*`).
- Schemat jest idempotentny i nie kasuje danych.

## 7. Co poprawić przed krokiem 2 (rekomendacja)

1. R-3 (kilka linii) i test do niego.
2. Q6 oraz, jeśli zwróci FAIL, poprawka FK z R-8.
3. Decyzja użytkowniczki: R-1 (zostawić z adnotacją) i R-5 (zostawić albo schować `recipe_id`).
4. R-2 i R-6 można zrobić w kroku 6, ale R-6 (indeks) jest tani, więc najlepiej od razu.
5. Testy G-1, G-3, G-4, G-5 dopisać razem z poprawkami.
