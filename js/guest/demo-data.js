// Fake data for ?demo (guest side). "Today" is fixed here, the same way the real app takes it
// from the database (cafe_today()), never from the phone's clock. Nothing is saved: ratings live
// in memory until the page is reloaded.
export const TODAY = "2026-12-07";
export const DEMO_UID = "demo-user";

const L = (color_hex, share) => ({ color_hex, share });
const MILK = "#f3ead8", OAT = "#e9dcc0", ESP = "#5a3a28";

// Same shape as cafe_guest_drinks(): day_id, date, name, is_cold, layers [{color_hex, share}].
// Day 8 is not here on purpose: the database never sends the guest a day after today.
export const DRINKS = [
  { day_id: "demo-d1", date: "2026-12-01", name: "Flat white", is_cold: false, layers: [L(ESP, 0.35), L(MILK, 0.65)] },
  { day_id: "demo-d2", date: "2026-12-02", name: "Matcha latte", is_cold: false, layers: [L("#8fae5a", 0.3), L(OAT, 0.7)] },
  { day_id: "demo-d3", date: "2026-12-03", name: "Cold brew z tonikiem", is_cold: true, layers: [L("#e6efe0", 0.55), L("#3b2619", 0.45)] },
  { day_id: "demo-d4", date: "2026-12-04", name: "Hojicha latte", is_cold: false, layers: [L("#8b5a3c", 0.3), L(OAT, 0.7)] },
  { day_id: "demo-d5", date: "2026-12-05", name: "Espresso tonic", is_cold: true, layers: [L("#e6efe0", 0.65), L(ESP, 0.35)] },
  { day_id: "demo-d6", date: "2026-12-06", name: "Mokka z bitą śmietaną", is_cold: false, layers: [L("#4a2c20", 0.25), L(ESP, 0.2), L(MILK, 0.35), L("#fbf6ea", 0.2)] },
  { day_id: "demo-d7", date: "2026-12-07", name: "Miodowe latte", is_cold: false, layers: [L("#d9a03f", 0.15), L(ESP, 0.25), L(MILK, 0.6)] }
];

// Ratings of the guest (cafe_ratings). Today's drink (day 7) is not rated yet.
export const RATINGS = [
  { day_id: "demo-d1", user_id: DEMO_UID, cups_layered: 5, cups_mixed: 4, comment: "Idealny na start." },
  { day_id: "demo-d2", user_id: DEMO_UID, cups_layered: 4, cups_mixed: 5, comment: "" },
  { day_id: "demo-d3", user_id: DEMO_UID, cups_layered: 3, cups_mixed: 3, comment: "Trochę za gorzki." },
  { day_id: "demo-d4", user_id: DEMO_UID, cups_layered: 4, cups_mixed: null, comment: "" },
  { day_id: "demo-d5", user_id: DEMO_UID, cups_layered: 5, cups_mixed: 5, comment: "" },
  { day_id: "demo-d6", user_id: DEMO_UID, cups_layered: 2, cups_mixed: 3, comment: "" }
];

export const OPENED = new Set(["demo-d1", "demo-d2", "demo-d3", "demo-d4", "demo-d5", "demo-d6"]);
