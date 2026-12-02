# Krok 5: ekrany gościa i ranking (postęp)

Gałąź `claude/step-5-guest-21fcf5`, PR do `claude/step-3-drawing-1d12c3`.

## Zrobione (w kodzie)

- `js/shared/drinks.js`: jedyne źródło danych gościa i rankingu. Napoje tylko z RPC `cafe_guest_drinks()`, oceny z `cafe_ratings` (upsert własnej), "dziś" z RPC `cafe_today()`. Nigdy `cafe_recipes`, `cafe_recipe_items`, `cafe_ingredients`. W `?demo` dane z `js/guest/demo-data.js` (dziś = 7.12.2026, dzisiejszy napój nieoceniony).
- `js/guest/calendar.js`: kobaltowy nagłówek ze śniegiem, siatka 24 okienek (stany: future, today, wait, open, empty), pulsacja dzisiejszego, animacja drzwiczek, po 24.12 "Napój dnia" bez siatki.
- `js/guest/drink.js` (trasa `#drink/<day_id>`): nazwa (Caveat), szklanka rysowana kreską, 1-5 kubków, komentarz, zapis/edycja oceny.
- `js/guest/library.js`: wypite napoje, miniatura, własna ocena, przycisk "Zamów" nieaktywny ("wkrótce", krok 6).
- `js/shared/ranking.js` + `ranking.css`: ranking dla obu ról (remis: nowszy napój wyżej), podium top 3 z pomarańczowym `#D9792B` kreskowaniem. `js/barista/ranking.js` i `js/guest/ranking.js` to jednolinijkowce.
- Minimalne zmiany we wspólnych plikach: `app.js` (+1 linia: `state.backend = B`), `js/state.js` (+1 pole), `js/guest/routes.js` (+widok `drink`), `i18n/pl.js` (klucze `guest.*`, `ranking.*` na końcu).
- CSS ładuje się leniwie z ekranów (`js/guest/guest.css`, `js/shared/ranking.css`), więc `index.html` i `styles.css` bez zmian.
- Testy: `tests/guest.html` (logika rankingu i kalendarza, dane demo, brak tabel przepisów i słów o składnikach w kodzie gościa, klucze i18n).

## Niesprawdzone

- **Nic z tego nie było uruchomione**: w tej sesji nie dało się wystartować serwera HTTP (klasyfikator odmówił, a `preview_start` nie ma dostępu do `~/Documents`). Brak testów w przeglądarce, brak sprawdzenia 375 px, otwierania okienka i oceny. Kod przejrzany tylko statycznie.
- Brak sprawdzenia na prawdziwym Supabase (upsert do `cafe_ratings`, RLS).

## Co dalej

1. Uruchomić `python3 -m http.server 8000` w katalogu repo, otworzyć `tests/guest.html` (oczekiwane: PASS), potem `/?demo&role=guest` przy 375 px.
2. Poprawić ewentualne błędy wizualne (najbardziej ryzykowne: CSS drzwiczek okienka, podium, rozmiary kubków w rankingu).
3. `?motion=reduce` w `?demo` wyłącza pulsację i rysowanie.

## Dwie oceny: warstwowo i po rozmieszaniu (branch `rating-layered-mixed`)

- Baza: `cafe_ratings.cups` zastąpione przez `cups_layered` i `cups_mixed` (1-5, każda nullable) + `cafe_ratings_one_check` (co najmniej jedna). Migracja idempotentna w `cafe_schema.sql`: stare `cups` trafia do `cups_layered`, potem kolumna jest usuwana. RLS i realtime bez zmian. Testy w `cafe_tests.sql` zaktualizowane i rozszerzone (**niezweryfikowane na żywej bazie**).
- Ranking: `avg` = średnia ze wszystkich dostępnych wartości, remis po dacie (nowszy wyżej). Pokazuje też średnie `W` i `R`.
- Dla widoku baristy: czytać `cafe_ratings.day_id, cups_layered, cups_mixed, comment` (obie nullable); średnia dnia jak w `rankDrinks()` z `js/shared/ranking.js`.
- Sprawdzone w `?demo` przy 375 px: ekran napoju (dwa rzędy kubków), zapis, biblioteka, ranking; `tests/guest.html` 63/63.
