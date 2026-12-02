# HomeCafe — prompt do budowy PWA (v1)

Dec 1, 2026 · @Rat

## Kontekst i cel

Zbuduj PWA „HomeCafe”: adwentowy kalendarz napojów dla dwóch osób. Wersja 1 ma działać na telefonach jutro, więc wybieraj najprostsze rozwiązania, które spełniają poniższe wymagania.

- **Barista** (ja) codziennie przygotowuje napój: kawę, matchę, hojichę, czasem z tonikiem albo na zimno.
- **Gość** (partner) widzi napój dnia jako ilustrację, ocenia go i może zamówić ponownie.
- Gość nigdy nie widzi przepisu ani listy składników, tylko nazwę, ilustrację i swoją ocenę.
- Apka powstaje na wzór moich wcześniejszych PWA, zwłaszcza **Kuchni**. Zanim zaczniesz, przejrzyj repo Kuchni i przejmij jej konwencje: strukturę projektu, logowanie, klienta Supabase, deploy i manifest PWA.

## Stack i infrastruktura

Stack jest taki sam jak w Kuchni. Jeśli coś tu się z nią kłóci, wygrywa Kuchnia, a rozbieżność zgłoś mi przed budową.

- **Baza:** ten sam projekt Supabase co Kuchnia. Nowe tabele z prefiksem `cafe_`. Tabel Kuchni nie zmieniaj (żadnych migracji ani nowych kolumn), możesz je tylko czytać.
- **Konta:** te same, które już działają w Kuchni. Rola (`barista` / `guest`) trafia do tabeli `cafe_profiles`, powiązanej z `auth.users`.
- **Bezpieczeństwo:** RLS na wszystkich tabelach `cafe_`. Gość nie może odczytać składników ani ilości w przepisach. Wymuś to na poziomie bazy, np. widokiem albo funkcją RPC zwracającą tylko nazwę i warstwy ilustracji. Samo ukrycie w UI nie wystarczy.
- **Spiżarnia:** sprawdź w repo Kuchni nazwę tabeli i kolumny spiżarni, a składniki kawiarni połącz z jej pozycjami (opcjonalny klucz obcy albo dopasowanie po nazwie).
- **Klucze:** w sekretach GitHub, deploy jak w Kuchni. Nic wrażliwego w repo.
- **Push:** Web Push z kluczami VAPID (w sekretach), subskrypcje w `cafe_push_subscriptions`, wysyłka przez Supabase Edge Function wywoływaną webhookiem bazy. Na iOS push działa tylko w apce dodanej do ekranu głównego (iOS 16.4+), więc pokaż krótką instrukcję instalacji, gdy apka działa w Safari.
- **Strefa czasowa:** Europe/Warsaw. Okienka kalendarza odblokowuj według daty w tej strefie.

## Role i ekrany

Po zalogowaniu apka wybiera widok według roli. Oba widoki mają dolną nawigację z 3–4 pozycjami.

| Ekran | Barista (ja) | Gość (partner) |
| --- | --- | --- |
| Start — kalendarz | Siatka 24 okienek; puste dni z przyciskiem „Dodaj napój”, wypełnione z nazwą i oceną | Siatka 24 okienek; przyszłe dni zamknięte, dzisiejsze „bije” i zaprasza do otwarcia |
| Napój dnia | Pełny przepis, kalorie, ocena i komentarz gościa | Nazwa, rysowana szklanka z warstwami, ocena 1–5 kubków i komentarz |
| Przepisy / Biblioteka | Lista przepisów z sortowaniem po dostępności w spiżarni, edycja, biblioteka składników | Wypite napoje: nazwa, miniatura szklanki, jego ocena, przycisk „Zamów” |
| Ranking | Napoje posortowane po ocenie | To samo |
| Zamówienia | Lista z przyciskami „Przyjmij” i „Gotowe” | Status bieżącego zamówienia z paskiem postępu |

## Funkcje v1

### Kalendarz i napój dnia

- 24 okienka (1–24 grudnia); okienko otwiera się o północy czasu Warszawy. Jeden napój na dzień.
- Po 24 grudnia apka działa dalej jako domowa kawiarnia: „Napój dnia” bez siatki kalendarza.
- Barista może przypisać napój do dnia z wyprzedzeniem; gość widzi go dopiero tego dnia.
- Otwarcie okienka przez gościa: animacja otwierania, potem szklanka rysuje się kreską, a warstwy wypełniają się kolejno od dołu.

### Przepisy i składniki (barista)

- Biblioteka składników: nazwa, kategoria (baza / mleko / tonik / syrop / dodatek / lód), kolor warstwy, kcal na 100 ml lub 100 g, jednostka, opcjonalne powiązanie z pozycją spiżarni Kuchni.
- Przepis: nazwa, typ (kawa / matcha / hojicha / inne), ciepły lub zimny, lista składników z ilościami w kolejności nalewania (od dołu szklanki), notatka.
- Kalorie liczą się automatycznie z ilości i kcal składników; widzi je tylko barista.
- Sortowanie listy przepisów: najpierw te, które da się zrobić w całości ze spiżarni, potem według liczby brakujących składników. Każdy przepis pokazuje „brakuje: …”. Lód i woda liczą się zawsze jako dostępne.
- Z przepisu jednym ruchem tworzysz napój dnia.

### Ocena (gość)

- 1–5 kubków (rysowane ikony kubka), opcjonalny komentarz. Jedna ocena na napój, z możliwością edycji.
- Po ocenie przepis się nie odsłania. W bibliotece gość widzi tylko nazwę i swoją ocenę.

### Ranking

- Wszystkie ocenione napoje posortowane po ocenie, przy remisie po dacie. Podium (top 3) wyróżnione rysunkiem.

### Zamówienia

1. Gość klika „Zamów” przy wypitym napoju (opcjonalnie z uwagą). Status `requested`, push do baristy.
2. Barista klika „Przyjmij”. Status `accepted`, push do gościa; gość widzi animowany pasek postępu „Przygotowuję…” z rysowanymi etapami (mielenie, parzenie, nalewanie).
3. Barista klika „Gotowe”. Status `ready`, push do gościa; pasek dochodzi do końca, a ekran pokazuje „Gotowe do odbioru”.
4. Gość klika „Odebrane” (status `picked_up`). Barista może też zamówienie odrzucić (`declined`) z krótką wiadomością.

- Pasek postępu nie mierzy realnego czasu: animuje się w pętli do 90%, a po „Gotowe” dochodzi do 100%. Statusy odświeżaj przez Supabase Realtime.

## Model danych

To punkt wyjścia; nazwy kolumn dopasuj do konwencji Kuchni. Wszystkie tabele mają `id`, `created_at` i RLS.

| Tabela | Najważniejsze kolumny | Kto czyta / pisze |
| --- | --- | --- |
| `cafe_profiles` | `user_id` → auth.users, `role` (barista / guest), `display_name` | oboje czytają; zmiana tylko ręcznie |
| `cafe_ingredients` | `name`, `category`, `color_hex`, `kcal_per_100`, `unit` (ml / g / szt), `pantry_item_id` → spiżarnia Kuchni (nullable) | tylko barista |
| `cafe_recipes` | `name`, `drink_type`, `is_cold`, `notes` | tylko barista |
| `cafe_recipe_items` | `recipe_id`, `ingredient_id`, `amount`, `position` (kolejność warstw od dołu) | tylko barista |
| `cafe_days` | `date` (unikalna), `recipe_id`, `name_override` | barista pisze; gość czyta tylko dni ≤ dziś i przez widok bez składników |
| `cafe_ratings` | `day_id`, `user_id`, `cups` (1–5), `comment` | gość pisze swoje; oboje czytają |
| `cafe_orders` | `recipe_id`, `guest_id`, `status`, `note`, `barista_message`, `accepted_at`, `ready_at` | gość tworzy; barista zmienia status |
| `cafe_push_subscriptions` | `user_id`, `endpoint`, `keys` | każdy swoje |

- **Widok dla gościa** `cafe_guest_drinks`: `day_id`, `date`, `name`, `is_cold` oraz `layers` jako tablica `{color_hex, share}`, gdzie `share` to udział warstwy w objętości. Bez nazw składników, ilości i kcal. Gość nie ma dostępu do `cafe_recipe_items` ani `cafe_ingredients`.
- **Kalorie** licz w widoku albo funkcji: suma `amount × kcal_per_100 / 100`.
- **Pod wersję 2** (bez budowania UI): `cafe_recipe_items` mają stabilne id, żeby dało się później oznaczać zgadnięte składniki.

## Styl wizualny i animacje

Minimalistycznie, z mocnym kontrastem: kobalt i krem, rysunki kreską jak od ręki, duża typografia z odręcznym akcentem. Dołączam 4 referencje (zrzuty ekranów); traktuj je jako kierunek, a nie wzór do skopiowania.

### Kolory

- Kobalt `#2B3FB0` (okolice) dla ekranów startowych, nagłówków i aktywnych przycisków; na nim białe lub kremowe rysunki i tekst.
- Krem `#F4EFE6` jako tło widoków roboczych, z delikatną papierową teksturą (lekki szum SVG `feTurbulence` albo kafelek PNG ≤ 30 KB, z niskim kryciem).
- Granat lub kobalt jako kolor kreski na kremowym tle. Pomarańczowy `#D9792B` jako jedyny akcent (np. ocena, podium, „Gotowe”).
- Kolory warstw napójów pochodzą ze składników (`color_hex`) i są jedynym miejscem, gdzie pojawia się więcej barw.

### Typografia

- Grotesk do treści i nagłówków (np. Inter Tight albo Schibsted Grotesk) z mieszanymi rozmiarami i przesunięciami jak w referencjach („Welcome to / our coffee / haven!”).
- Odręczny akcent do nazw napojów i kluczowych słów (np. Caveat). Oba fonty muszą mieć polskie znaki; sprawdź ą, ę, ś, ż, ź, ć, ń, ó, ł.

### Ilustracje

- Wszystko rysowane kreską jak od ręki: nierówna grubość, lekko krzywe linie, otwarte zakończenia. Możesz użyć rough.js albo ręcznie przygotowanych ścieżek SVG z filtrem lekko zniekształcającym kreskę.
- **Szklanka** to główny motyw: prosta, stożkowa szklanka z grubszym rantem, narysowana kreską. Warstwy wypełniają ją kredkowym kreskowaniem (scribble/hatching) w kolorze składnika, jak pomarańczowe zamazanie na dnie szklanki w referencji, nie płaskim kolorem. Wysokość warstwy = `share`. Zimne napoje dostają narysowane kostki lodu.
- Doodle w stylu referencji (kubek z rozbryzgiem, ziarna, liście matchy) na ekranach pustych, powitalnych i ładowania.

### Animacje

- Dodanie warstwy: kreskowanie „dorysowuje się” animacją kreski (`stroke-dasharray` / `stroke-dashoffset`), od dołu do góry, ok. 600–900 ms na warstwę.
- Na kobaltowych ekranach: śnieg z małych, rysowanych płatków, wolny i rzadki, w osobnej warstwie canvas lub CSS, która nie blokuje dotyku.
- Otwieranie okienka kalendarza, pasek postępu zamówienia, „kubki” oceny wypełniające się po dotknięciu, delikatne przejścia między ekranami.
- Wszystko lekkie (transform / opacity, bez ciężkich bibliotek); przy `prefers-reduced-motion` śnieg i rysowanie wyłączone, stan końcowy od razu.

## Poza zakresem v1 (wersja 2)

Nie buduj tego teraz, ale nie zamykaj sobie drogi w modelu danych:

- Zgadywanie składników (odznaczanie warstw na szklance jako odgadniętych, podpowiedzi lub quiz).
- Punkty i wymiana punktów na napoje.
- Kwestionariusz „jaką chcesz kawę” jako zamówienie: napój (kawa / matcha / hojicha / zaskocz mnie) → ciepło/zimno → jeśli zimno: mleko/tonik → słodkość → uwagi.

## Kryteria gotowości

Wersja 1 jest gotowa, gdy przejdzie ten scenariusz na dwóch telefonach (iPhone i drugi dowolny):

- [ ] Oboje logujemy się istniejącymi kontami z Kuchni; każde widzi swój widok.
- [ ] Barista dodaje napój na dziś; gość widzi okienko i szklankę z warstwami, bez składników — także po sprawdzeniu odpowiedzi API w narzędziach deweloperskich.
- [ ] Gość ocenia napój i dodaje komentarz; barista widzi ocenę; ranking się aktualizuje.
- [ ] Kalorie liczą się automatycznie z ilości składników.
- [ ] Lista przepisów sortuje się według spiżarni z Kuchni; Kuchnia działa bez zmian.
- [ ] Pełny cykl zamówienia: Zamów → push do baristy → Przyjmij → pasek postępu u gościa → Gotowe → push do gościa.
- [ ] Apka instaluje się na ekranie głównym, ma ikonę i działa offline w trybie podglądu.
- [ ] Animacje są wyłączane przez `prefers-reduced-motion`.
