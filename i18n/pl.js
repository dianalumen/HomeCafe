// All UI text. Keys are English, values Polish. No strings in code (CONVENTIONS §10).
// An array value is [one, few, many] for Polish plurals: t("key", { n: 3 }).
export default {
  app_name: "HomeCafe",
  app_tagline: "Adwentowy kalendarz napojów dla dwojga.",
  working: "Chwileczkę…",
  retry: "Spróbuj ponownie",
  err_generic: "Coś poszło nie tak. Spróbuj jeszcze raz.",
  toast_not_saved: "Brak połączenia. Spróbuj jeszcze raz.",

  // Welcome hero: three lines in mixed sizes, the last one handwritten.
  hero_1: "Witaj w",
  hero_2: "naszej",
  hero_3: "kawiarni!",

  // Sign in (sign-up does not exist: accounts come from Kitchen, roles from the barista)
  auth_email: "E-mail",
  auth_email_ph: "twoj@adres.pl",
  auth_password: "Hasło",
  auth_signin: "Zaloguj się",
  auth_forgot: "Nie pamiętam hasła",
  auth_err_fill: "Wpisz e-mail i hasło.",
  auth_err_email: "Najpierw wpisz swój e-mail.",
  auth_err_login: "Nieprawidłowy e-mail lub hasło.",
  auth_err_rate: "Za dużo prób. Poczekaj chwilę.",
  auth_err_unconfirmed: "Adres e-mail nie jest jeszcze potwierdzony.",
  auth_err_link: "Ten link wygasł. Poproś o nowy.",
  auth_err_short: "Hasło musi mieć co najmniej 6 znaków.",
  auth_err_weak: "To hasło jest zbyt słabe.",
  auth_reset_sent: "Wysłaliśmy link do zmiany hasła. Sprawdź skrzynkę.",
  auth_reset_title: "Nowe hasło",
  auth_reset_lead: "Wpisz nowe hasło do konta.",
  auth_password_new: "Nowe hasło",
  auth_password_hint: "Co najmniej 6 znaków",
  auth_reset_save: "Zapisz hasło",

  // No role in cafe_profiles
  noaccess_title: "Brak dostępu",
  noaccess_lead: "To konto nie ma jeszcze roli w HomeCafe. Poproś baristę o dodanie.",
  noaccess_who: "Zalogowano jako {email}",
  signout: "Wyloguj się",

  // Boot errors
  boot_setup_title: "Brak konfiguracji",
  boot_setup_lead: "Nie znaleziono pliku config.js z danymi Supabase.",
  boot_offline_title: "Brak połączenia",
  boot_offline_lead: "Nie udało się wczytać biblioteki logowania. Sprawdź internet.",
  boot_db_title: "Nie udało się wczytać",
  boot_db_lead: "Nie możemy teraz sprawdzić Twojej roli.",

  // Database error codes (supabase/SETUP-DB.md)
  err_NOT_SIGNED_IN: "Sesja wygasła. Zaloguj się ponownie.",
  err_NO_PROFILE: "To konto nie ma roli w HomeCafe.",
  err_FORBIDDEN: "Nie masz do tego uprawnień.",
  err_NOT_FOUND: "Nie znaleziono.",
  err_BAD_TRANSITION: "Tego statusu nie można teraz zmienić.",
  err_READ_ONLY: "To jest tylko do odczytu.",
  err_BAD_PANTRY_ITEM: "Ta pozycja spiżarni nie należy do Waszego domu.",
  err_NO_HOUSEHOLD: "To konto nie należy do żadnego domu w Kuchni.",
  err_23503: "To jest jeszcze w użyciu, więc nie można tego usunąć.",

  // Preview (?demo)
  demo_open: "Zobacz podgląd",
  demo_banner: "Podgląd z przykładowymi danymi",
  demo_exit: "Wyjdź",
  demo_role_label: "Widok",

  // Roles and navigation
  role_barista: "Barista",
  role_guest: "Gość",
  tabs_label: "Menu główne",
  tab_calendar: "Kalendarz",
  tab_recipes: "Przepisy",
  tab_library: "Biblioteka",
  tab_ranking: "Ranking",
  tab_orders: "Zamówienia",
  account: "Konto",

  // Screens (empty states until steps 4 and 5)
  calendar_kicker: "24 okienka",
  calendar_title: "Kalendarz",
  calendar_accent: "adwentowy",
  calendar_empty: "Tutaj pojawi się siatka okienek z napojami.",
  recipes_kicker: "Barista",
  recipes_title: "Przepisy",
  recipes_accent: "i składniki",
  recipes_empty: "Tutaj pojawią się przepisy i biblioteka składników.",
  library_kicker: "Wypite",
  library_title: "Biblioteka",
  library_accent: "smaków",
  library_empty: "Tutaj pojawią się napoje, które już wypiłeś.",
  ranking_kicker: "Ocena 1 do 5",
  ranking_title: "Ranking",
  ranking_accent: "napojów",
  ranking_empty: "Tutaj pojawi się lista napojów od najlepiej ocenianych.",
  orders_kicker: "Na bieżąco",
  orders_title: "Zamówienia",
  orders_accent: "w drodze",
  orders_empty_barista: "Tutaj pojawią się zamówienia gościa.",
  orders_empty_guest: "Tutaj zobaczysz status swojego zamówienia.",

  // Step 3: drawing kit (cups rating, demo page)
  cups_label: "Ocena",
  cups_n: ["{n} kubek", "{n} kubki", "{n} kubków"],
  cups_value: "Ocena {n} na {max}",
  demo_drawings: "Rysunki",
  dd_title: "Rysunki",
  dd_accent: "i animacje",
  dd_kicker: "Krok 3",
  dd_glasses: "Szklanki",
  dd_replay: "Odtwórz animację",
  dd_cups: "Ocena kubkami",
  dd_cups_avg: "Średnia w rankingu",
  dd_doodles: "Doodle",
  dd_stages: "Pasek zamówienia",
  dd_snow: "Śnieg na kobalcie",
  dd_back: "Wróć do podglądu",
  dd_stage_grind: "Mielenie",
  dd_stage_brew: "Parzenie",
  dd_stage_pour: "Nalewanie",
  dd_stage_ready: "Gotowe",
  dd_chosen: "Wybrano: {n}",
  dd_reduced: "Ograniczony ruch jest włączony: bez śniegu i bez rysowania.",

  // Month names (short), for fmtDay
  months_short: ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"]
};
