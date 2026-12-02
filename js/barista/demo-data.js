// Barista: fake data for ?demo. Built fresh on every page load; edits live in memory only.
// Dates follow today in Warsaw, so the calendar always looks sensible: the days of December before
// today are filled and rated, today is empty (so the barista can add the drink of the day).
import { todayWarsaw, isoDate, addDays } from "./logic.js";

const ing = (id, name, category, color_hex, kcal_per_100, unit, pantry_item_id = null) =>
  ({ id, name, name_key: name.toLowerCase(), category, color_hex, kcal_per_100, unit, pantry_item_id });

export function demoSeed(today = todayWarsaw()) {
  const ingredients = [
    ing("i-esp", "Espresso", "base", "#3B2416", 2, "ml", "p-esp"),
    ing("i-cold", "Cold brew", "base", "#4A2F1E", 2, "ml"),
    ing("i-mat", "Matcha", "base", "#6E8B3D", 320, "g", "p-mat"),
    ing("i-hoj", "Hojicha", "base", "#8A5A3B", 300, "g"),
    ing("i-wat", "Woda", "base", "#C9DCE6", 0, "ml"),
    ing("i-mil", "Mleko", "milk", "#EFE6D8", 64, "ml", "p-mil"),
    ing("i-oat", "Mleko owsiane", "milk", "#E9DCC3", 45, "ml"),
    ing("i-ton", "Tonik", "tonic", "#DCE8DD", 35, "ml"),
    ing("i-van", "Syrop waniliowy", "syrup", "#E8C27A", 260, "ml", "p-van"),
    ing("i-car", "Syrop karmelowy", "syrup", "#C98A3E", 270, "ml"),
    ing("i-cre", "Bita śmietana", "topping", "#FBF7EF", 260, "g"),
    ing("i-kak", "Kakao", "topping", "#5C3A21", 230, "g"),
    ing("i-ice", "Kostki lodu", "ice", "#DDEBF2", 0, "szt")
  ];
  // The Kitchen pantry (read only). Vanilla syrup is flagged low, hojicha and tonic are not there.
  const pantry = [
    { id: "p-esp", name: "Espresso (kapsułki)", amount: 20, unit: "szt", low: false },
    { id: "p-mat", name: "Matcha", amount: 80, unit: "g", low: false },
    { id: "p-mil", name: "Mleko 3,2%", amount: 1, unit: "l", low: false },
    { id: "p-van", name: "Syrop waniliowy", amount: null, unit: "ml", low: true },
    { id: "p-kak", name: "Kakao", amount: 250, unit: "g", low: false },
    { id: "p-cre", name: "Bita śmietana", amount: 0, unit: "ml", low: false },
    { id: "p-oat", name: "Mleko owsiane", amount: null, unit: "l", low: false },
    { id: "p-ban", name: "Banany", amount: 4, unit: "szt", low: false }
  ];
  const recipes = [
    { id: "r-lat", name: "Latte waniliowe", drink_type: "coffee", is_cold: false, notes: "Mleko spienić do 65 °C. Syrop na dno.", },
    { id: "r-mat", name: "Matcha latte", drink_type: "matcha", is_cold: false, notes: "Matchę rozbić na pastę w 30 ml wody 80 °C." },
    { id: "r-ice", name: "Iced matcha tonic", drink_type: "matcha", is_cold: true, notes: "Tonik nalewać po łyżce, żeby się nie wymieszał." },
    { id: "r-esp", name: "Espresso tonic", drink_type: "coffee", is_cold: true, notes: "" },
    { id: "r-hoj", name: "Hojicha latte", drink_type: "hojicha", is_cold: false, notes: "Hojicha 3 g na 40 ml wody." },
    { id: "r-kak", name: "Kakao ze śmietaną", drink_type: "other", is_cold: false, notes: "Dla wieczoru bez kofeiny." }
  ].map((r) => ({ ...r, created_at: "2026-11-30T10:00:00Z" }));
  const it = (id, recipe_id, ingredient_id, amount, position) => ({ id, recipe_id, ingredient_id, amount, position });
  const items = [
    it("x1", "r-lat", "i-van", 15, 0), it("x2", "r-lat", "i-esp", 40, 1), it("x3", "r-lat", "i-mil", 180, 2),
    it("x4", "r-mat", "i-mat", 3, 0), it("x5", "r-mat", "i-wat", 30, 1), it("x6", "r-mat", "i-mil", 160, 2),
    it("x7", "r-ice", "i-ice", 4, 0), it("x8", "r-ice", "i-ton", 120, 1), it("x9", "r-ice", "i-mat", 3, 2), it("x10", "r-ice", "i-wat", 30, 3),
    it("x11", "r-esp", "i-ice", 4, 0), it("x12", "r-esp", "i-ton", 120, 1), it("x13", "r-esp", "i-esp", 40, 2),
    it("x14", "r-hoj", "i-hoj", 3, 0), it("x15", "r-hoj", "i-wat", 40, 1), it("x16", "r-hoj", "i-oat", 150, 2),
    it("x17", "r-kak", "i-kak", 20, 0), it("x18", "r-kak", "i-mil", 200, 1), it("x19", "r-kak", "i-cre", 30, 2)
  ];

  // Filled days: the first days of December up to the day before today (at most 6, only in advent).
  const [y, m, d] = today.split("-").map(Number);
  const last = m === 12 ? Math.min(d - 1, 24) : 3;
  const year = m === 12 ? y : y;
  const order = ["r-lat", "r-mat", "r-esp", "r-hoj", "r-ice", "r-kak"];
  const days = [], ratings = [];
  const comments = ["Prawie jak w kawiarni.", "", "Za słodkie, ale pyszne.", "Najlepsze do tej pory!", "", "Dla mnie idealne."];
  for (let n = 1; n <= Math.min(last, 6); n++) {
    const id = "d" + n;
    days.push({ id, date: isoDate(year, 12, n), recipe_id: order[(n - 1) % order.length], name_override: n === 2 ? "Poranna zieleń" : null });
    if (n !== 4) ratings.push({ id: "g" + n, day_id: id, cups_layered: [4, 5, 3, 5, 4, 5][n - 1], cups_mixed: [5, 4, 3, 5, null, 4][n - 1], comment: comments[n - 1] });
  }
  return { ingredients, pantry, recipes, items, days, ratings, today };
}

export { addDays };
