# HomeCafe — postęp kroku 4 (ekrany baristy)

Gałąź `claude/step-4-barista-c1247d` (od `claude/step-3-drawing-1d12c3`). Krok 5 (gość) idzie równolegle w innej gałęzi, więc ten plik jest osobny od `PROGRESS.md`.

## Zrobione

Wszystko w `js/barista/` (+ minimalne dopiski poza nim, patrz niżej). Sprawdzone w przeglądarce przy 375 px w `?demo`: dodanie składnika, przepisu (z kolejnością warstw i kcal na żywo) i napoju na dziś, sortowanie listy, ekran dnia, zastępowanie dnia. **Nie sprawdzono** na prawdziwym Supabase (zapytania i RPC napisane wg `cafe_schema.sql`, ale niezweryfikowane na żywej bazie) ani na iPhonie.

| Plik | Co |
|---|---|
| `logic.js` | czysta logika: daty Warszawy, tryb kalendarza, warstwy / kcal / dostępność (lustro funkcji SQL), walidacja, przesuwanie warstw, diff pozycji przepisu |
| `data.js` | dostęp do danych: `getData()` → Supabase (`state.backend.sb`) albo pamięciowe demo; `baristaError()` (dodaje `23505`) |
| `demo-data.js` | dane `?demo` liczone względem dzisiejszej daty (dni przed dzisiaj wypełnione i ocenione, dziś puste) |
| `kit.js` | wspólne klocki HTML (nagłówek ze strzałką, puste stany z doodlami, miniatury szklanki) |
| `calendar.js` | siatka 24 okienek (3 kolumny); po 24.12 „Napój dnia” bez siatki |
| `day.js` | `#day/<data>`: przepis od dołu, kcal, ocena i komentarz gościa, zmiana / usunięcie dnia |
| `recipes.js` | `#recipes` (lista wg `cafe_recipe_availability()`, „brakuje: …”, kcal, miniatura) i `#recipes/ingredients` (biblioteka) |
| `recipe.js` | `#recipe/<id\|new>`: edytor, szklanka i kcal na żywo, zmiana kolejności, usuwanie |
| `ingredient.js` | `#ingredient/<id\|new>`: kategoria, jednostka, kcal, kolor z podglądem kreskowania, powiązanie ze spiżarnią (tylko odczyt) |
| `plan.js` | `#plan/<data\|->/<przepis?>`: „Utwórz napój dnia” (data domyślnie dziś wg Warszawy, może być przyszła, własna nazwa) |
| `barista.css` | style ekranów; ładowany z `routes.js` (top-level `await`), więc bez zmian w `index.html` |

Testy: `tests/barista.html` (156 sprawdzeń: daty, warstwy, kcal, dostępność i sortowanie, walidacja, diff pozycji, cała ścieżka demo, teksty). Pozostałe strony testów przechodzą (roles 55, i18n 26, store 10, manifest 18, sw 8, drawing 86).

## Zmiany poza `js/barista/` (minimalne)

- `app.js`: jedna linia w `enter()`: `state.backend = B;` (ekrany sięgają po klienta przez `state.backend.sb`). Krok 5 może zrobić to samo; wystarczy jedna kopia.
- `i18n/pl.js`: blok „step 4” na końcu, wszystkie klucze z prefiksem `barista.`.
- `tests/roles.html`: sprawdzenie „widok na każdą zakładkę” jest teraz „każda zakładka ma widok” (są dodatkowe widoki szczegółów: `day`, `recipe`, `ingredient`, `plan`).
- `styles.css`, `index.html`, `sw.js` bez zmian.

## Decyzje

- Ranking i Zamówienia baristy zostają pustymi ekranami z kroku 2 (ranking = krok 5, zamówienia = krok 6).
- Ingredient i recipe to osobne ekrany (nie panele), bo klawiatura ekranowa i długie formularze lepiej działają na pełnym ekranie. Ukrywają dolną nawigację (`tab: false`).
- „Składniki” to podsekcja zakładki „Przepisy” (`#recipes/ingredients`), dzięki temu zakładka zostaje podświetlona.
- Pozycje przepisu zapisują się w miejscu (te same `id`, pod v2); kasowane są tylko usunięte warstwy. Zapis nie jest transakcją: gdy padnie w środku, ekran pokazuje błąd i dane trzeba odświeżyć.
- Jeden napój na dzień: `setDay` najpierw szuka dnia po dacie (RLS nie pozwala na upsert z `household_id` z domyślnej wartości), potem `update` albo `insert`. Ekran pokazuje ostrzeżenie „Zapisanie go zastąpi”.
- Tryb „po 24.12” włącza się tylko dla 25–31 grudnia. Od stycznia do listopada barista widzi siatkę (przyszły grudzień). Gdy będzie potrzeba, zmienić `calendarMode()` w `logic.js`.
- Kcal w liście i na ekranie dnia pochodzą z widoku `cafe_recipe_kcal`; w edytorze liczone na żywo w `logic.kcalOf()` (te same wzory, zaokrąglenie do pełnych kcal).
- Usunięcie składnika albo przepisu w użyciu kończy się `23503`, pokazywane jako osobny, czytelny komunikat.

## Co zostało / uwagi dla testu 4+5T

- Przejść scenariusz na prawdziwej bazie: składnik z powiązaniem do `pantry_items`, przepis, „Napój dnia”, kolejność z „brakuje: …” po zmianie spiżarni w Kuchni.
- Ocena gościa pojawia się na kafelku i w ekranie dnia po odświeżeniu (realtime przyjdzie w kroku 6).
- Brak zmiany kolejności przeciąganiem; są strzałki (dostępność i prostota).
- Nie ma edycji `name_override` bez zmiany przepisu (robi się to przez „Zmień napój”, ten sam przepis, nowa nazwa).

## Poprawki po teście na żywej apce (gałąź `fix-barista-feedback`)

- **Składnik wpisywany z ręki.** W edytorze przepisu pole składnika to input z `datalist` (podpowiedzi z `cafe_ingredients`). Nazwy nie ma w bibliotece → zapis tworzy składnik (`resolveItems()` w `data.js`) z kategorią i kolorem zgadniętymi z nazwy (`guessIngredient()` w `logic.js`: mleko→milk, tonik→tonic, lód→ice, espresso/kawa/matcha/herbata/woda→base, syrop→syrup, reszta→topping), `kcal_per_100 = 0`, jednostka `ml`. Nazwa pasuje do istniejącej bez względu na wielkość liter i spacje. Działa od pustej bazy (`?demo&empty` pokazuje ten scenariusz).
- **Ilość opcjonalna.** `cafe_recipe_items.amount` jest nullable (`check amount is null or (amount > 0 and amount < 10000)`), plik schematu dokłada `alter ... drop not null` i podmienia constraint (idempotentnie). `cafe_guest_drinks()`: pusta ilość = średnia pozostałych warstw, a gdy wszystkie puste, równe udziały; kontrakt dla gościa bez zmian (`color_hex`, `share`). Kcal pomija wiersze bez ilości. UI liczy tak samo (`layersOf`, `kcalOf`).
- **Kalendarz.** Przyczyna: komórka miała klasę `.empty`, tę samą co pusty stan z szablonu (`styles.css`: `margin-top: 36px`, kolumna wyśrodkowana), więc puste okienka były przesunięte o 24 px względem wypełnionego (dzień 1 „wystawał”). Klasa to teraz `.vacant`. Sprawdzone przy 375 px z napojem na dzień 1 i bez niego: wszystkie komórki w rzędzie na jednej wysokości.
- Testy: `tests/barista.html` 183 sprawdzeń (przybyło: puste ilości, zgadywanie, tworzenie składników z nazw), `cafe_tests.sql` dostał 6 sprawdzeń na pustą ilość i udziały.
- `tests/roles.html` ma na `main` 5 niepowiązanych porażek (guest ma dodatkowy widok `drink`, ekrany ranking i guest/calendar/library nie mają `data-slot`). To zmiany kroku 5, nie tej gałęzi.

## Dwie oceny gościa (gałąź `barista-two-ratings`)

Ekran napoju dnia pokazuje „Warstwowo” i „Po rozmieszaniu” (kubki + „n z 5”, brakująca ocena: „Nie oceniono.”) oraz wspólny komentarz. Kafelek kalendarza ma kompaktowo „W 4  R 5” (brakująca pominięta, etykieta dla czytnika opisuje obie). Pola `cups_layered` / `cups_mixed` z `cafe_ratings`; `logic.ratingParts()` i `ratingAverage()` (średnia gotowa do użycia, jeszcze niewyświetlana). Baza bez zmian. `tests/barista.html`: 196 sprawdzeń.
