# HomeCafe v1 — plan pracy w sesjach

Źródło: „HomeCafe — prompt do budowy PWA (v1)” + 4 referencje wizualne.
Repo: `github.com/<user>/HomeCafe` (pusty/świeży) → klon do `~/Documents/code/homecafe`.
Wzorzec: `~/Documents/code/kitchen` (vanilla JS bez bundlera: `index.html`, `app.js`, `js/`, `sw.js`,
`manifest.webmanifest`, `config.js`, `supabase/`, `tests/`, `TECH-GUIDELINES.md`, `DESIGN.md`).

## Zasady dla każdej sesji

1. **Budżet kontekstu: 30%.** Gdy sesja zbliża się do 30%, kończy bieżący pod-krok, dopisuje
   notatkę do `docs/PROGRESS.md` (co zrobione, co dalej, otwarte pytania), commituje i się zatrzymuje.
   Następna sesja startuje od `docs/PLAN.md` + `docs/PROGRESS.md` + `docs/CONVENTIONS.md` — nie od historii czatu.
2. **Kuchnia tylko do odczytu.** Żadnych zmian w jej repo ani w jej tabelach.
3. **Testuje inny model niż ten, który budował.** Sesja testowa nie poprawia kodu — tylko raportuje
   (lista błędów do `docs/PROGRESS.md`); poprawki robi sesja budująca albo osobna sesja „fix”.
4. Każdy krok = osobna gałąź i PR do `main` (łatwy przegląd i rollback).
5. Kroki oznaczone ⏸ wymagają Twojej decyzji albo akcji (sekrety, role, telefon).

## Kroki

| # | Sesja | Model / effort | Zakres | Wynik („gotowe gdy”) |
|---|---|---|---|---|
| 0 | **Rekonesans Kuchni** | Sonnet 5.5 · medium | Klon HomeCafe; przegląd Kuchni: struktura, logowanie, klient Supabase, deploy (GH Actions/Pages?), manifest, SW, testy; nazwa tabeli spiżarni i jej kolumny. | `docs/CONVENTIONS.md`, `docs/PLAN.md` (ten plik), **lista rozbieżności z promptem** ⏸ — czekam na Twoją decyzję przed budową. |
| 1 | **Baza i bezpieczeństwo** | Opus 5.5 · high | Migracje `cafe_*`, RLS na wszystkich, widok/RPC `cafe_guest_drinks` (warstwy `{color_hex, share}`, bez składników/kcal), funkcja kalorii, filtr dni ≤ dziś wg Europe/Warsaw, odczyt spiżarni Kuchni, stabilne id w `cafe_recipe_items` pod v2. Seed przykładowych składników. | Migracje w `supabase/`, zastosowane na projekcie. ⏸ Ty ustawiasz role w `cafe_profiles`. |
| 1T | Test bazy | Sonnet 5.5 · high | Zapytania jako gość (JWT/anon): brak dostępu do `cafe_recipe_items`, `cafe_ingredients`, przyszłych dni; widok nie zdradza nazw/ilości; tabele Kuchni bez zmian (diff schematu). | Raport PASS/FAIL. |
| 2 | **Szkielet PWA** | Sonnet 5.5 · medium | Struktura jak w Kuchni, logowanie tymi samymi kontami, routing wg roli, dolna nawigacja (3–4), tokeny kolorów, fonty (Inter Tight/Schibsted + Caveat — sprawdzone ąęśżźćńół), tekstura papieru, manifest + ikony, SW z offline podglądem, deploy jak w Kuchni, sekrety w GH. | Apka loguje i pokazuje pusty widok baristy/gościa na produkcji. |
| 3 | **Zestaw rysunków i animacji** | Opus 5.5 · high | Komponent szklanki (stożek, gruby rant, kreskowanie warstw wg `share`, kostki lodu), rysowanie `stroke-dashoffset` od dołu (600–900 ms/warstwa), kubki oceny 1–5, doodle (kubek z rozbryzgiem, ziarna, liście), śnieg na kobalcie (bez blokowania dotyku), `prefers-reduced-motion`. Strona demo `/demo.html`. | Demo działa w mobile viewport; reduced-motion pokazuje stan końcowy. |
| 3T | Test wizualny | Sonnet 5.5 · medium | Przegląd demo w przeglądarce (375 px, light), reduced-motion, wydajność animacji, polskie znaki. | Raport + zrzuty. |
| 4 | **Ekrany baristy** | Sonnet 5.5 · high | Biblioteka składników, edytor przepisów (kolejność warstw, kcal auto), lista przepisów z sortowaniem wg spiżarni i „brakuje: …” (lód/woda zawsze dostępne), „utwórz napój dnia” z przepisu, kalendarz 24 okienek z „Dodaj napój”, napój dnia z oceną gościa. | Barista dodaje napój na dziś. |
| 5 | **Ekrany gościa + ranking** | Sonnet 5.5 · high | Kalendarz (przyszłe zamknięte, dziś „bije”), animacja otwierania okienka → rysowanie szklanki, ocena + komentarz (edytowalna), biblioteka wypitych, ranking z podium, tryb po 24.12 („Napój dnia” bez siatki). | Gość otwiera, ocenia; ranking się aktualizuje. |
| 4+5T | Test funkcjonalny | Opus 5.5 · medium | Scenariusz barista → gość w przeglądarce (2 karty, 2 konta), sprawdzenie odpowiedzi API w DevTools (brak składników), kalorie. | Raport PASS/FAIL. |
| 6 | **Zamówienia, Realtime, Push** | Opus 5.5 · high | `cafe_orders` + przejścia statusów, pasek postępu (pętla do 90% → 100%, etapy mielenie/parzenie/nalewanie), Realtime, subskrypcje push, Edge Function + webhook bazy, VAPID w sekretach, instrukcja instalacji iOS w Safari. ⏸ Ty dodajesz klucze VAPID do sekretów i ewentualnie webhook w panelu Supabase. | Pełny cykl zamówienia na dwóch kartach. |
| 7 | **Test akceptacyjny** | Opus 5.5 · high (inny model niż w krokach 4–5) | Cała lista „Kryteria gotowości”, instalacja PWA, offline, reduced-motion. ⏸ Ty: iPhone + drugi telefon (push na iOS testowalny tylko na urządzeniu). | Checklista z prompta odhaczona albo lista błędów. |
| 8 | Poprawki | Sonnet 5.5 · medium | Błędy z 1T/3T/4+5T/7. | Zielony test akceptacyjny. |

### Dlaczego taki dobór modeli
- **Opus 5.5 · high** tam, gdzie błąd jest drogi albo trudno go zauważyć: RLS i widok gościa (wyciek przepisu),
  rysunki odręczne (jakość wizualna), push/Edge Function/Realtime (wiele ruchomych części).
- **Sonnet 5.5** do ekranów CRUD i szkieletu — dużo kodu wg ustalonych wzorców, szybciej i taniej.
- **Testy** zawsze robi model, który danego kroku nie pisał (Opus ↔ Sonnet).

### Równoległość
- Po kroku 2: **1T** i **3** mogą iść równolegle (różne pliki).
- Po kroku 3: **4** i **5** mogą iść równolegle w osobnych worktree, jeśli krok 2 rozdzieli router
  i nawigację na pliki per rola. Reszta sekwencyjnie.

## Ryzyka i uwagi
- **Czas:** dziś 2.12 — okienka 1 i 2 już „otwarte”; barista może je uzupełnić wstecz. Na dziś realny
  cel minimum to kroki 0–5 (kalendarz + ocena); zamówienia i push (6) mogą dojść jutro.
- **Push na iOS** działa tylko z ekranu głównego (iOS 16.4+) — nie da się go przetestować w przeglądarce w apce.
- **Wspólny projekt Supabase z Kuchnią:** migracje tylko z prefiksem `cafe_`; test 1T porównuje schemat Kuchni przed/po.
- **Strefa czasowa:** „dziś” liczone w bazie (`now() at time zone 'Europe/Warsaw'`), nie na telefonie.
