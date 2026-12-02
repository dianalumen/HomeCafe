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

## Otwarte pytania (blokują krok 1 do czasu decyzji)

1. **D-01** Wspólny projekt Supabase mimo że README Kuchni mówi „nowy projekt”: potwierdzasz?
2. **D-02** Czy oba konta (barista i gość) są w **tym samym domu** (`household`) w Kuchni? Od tego zależy `household_id` w tabelach `cafe_*` i czytanie spiżarni.
3. **D-03** Klucz obcy `pantry_item_id → pantry_items(id)` (zależność od tabeli Kuchni, `on delete set null`) + dopasowanie po `name_key`, czy tylko dopasowanie po nazwie?
4. **D-05/D-06** Czy w v1 robimy push (krok 6) z Edge Function wdrażaną ręcznie przez CLI/panel? Klucz prywatny VAPID tylko w sekretach Supabase, publiczny w `config.js`.
5. **D-11** Zostajemy na `github.io/homecafe/` ze świadomym ryzykiem kasowania cache offline przez SW Kuchni?
6. **D-10** Tylko tryb jasny w v1 i dwa fonty (świadome odstępstwo od „jednej rodziny fontów”)?
7. **D-04** Tylko logowanie i reset hasła, bez rejestracji w HomeCafe?
8. Tryb `?demo` kopiujemy z Kuchni (więcej pracy w każdym kroku, ale ułatwia testy)?
9. Nazwa i adres docelowy: nazwa na ekranie głównym („HomeCafe”?) i kolor `theme-color` (kobalt czy krem).

## Akcje po Twojej stronie (⏸, jeszcze nie teraz)

- Dodać sekrety `SUPABASE_URL` i `SUPABASE_KEY` w repo HomeCafe i włączyć Pages ze źródłem „GitHub Actions” (przed krokiem 2).
- Dopisać `https://dianalumen.github.io/homecafe/**` (oraz `http://localhost:8000/**`) do *Redirect URLs* w Supabase.
- Wpisać role w `cafe_profiles` po kroku 1.
- Klucze VAPID i webhook przed krokiem 6.

## Następny krok

Krok 1 (Opus 5.5 · high): baza i bezpieczeństwo. Zaczyna się dopiero po Twojej decyzji w sprawie punktów oznaczonych 🔴 w `DISCREPANCIES.md`.

## Lista błędów z testów

(brak, testy jeszcze nie ruszyły)
