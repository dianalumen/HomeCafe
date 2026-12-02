// Barista: pure logic, no DOM and no network, so tests/barista.html can check it.
// Mirrors the database rules (supabase/cafe_schema.sql) where the demo has to compute the same
// thing on the client: layers (cafe_guest_drinks), kcal (cafe_recipe_kcal) and availability
// (cafe_recipe_availability).

export const CATEGORIES = ["base", "milk", "tonic", "syrup", "topping", "ice"];
export const UNITS = ["ml", "g", "szt"];
export const DRINK_TYPES = ["coffee", "matcha", "hojicha", "other"];
export const ADVENT_DAYS = 24;

// Same lists as the database function: these are never "missing".
export const ALWAYS_AVAILABLE = ["woda", "woda z kranu", "gorąca woda", "lód", "lod", "kostki lodu", "water", "ice"];

export const nameKey = (s) => String(s ?? "").trim().toLowerCase();

// ---------------------------------------------------------------------------
// Dates (always Europe/Warsaw, like cafe_today() in the database)
// ---------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, "0");
export const isoDate = (y, m, d) => y + "-" + pad(m) + "-" + pad(d);
export const isIso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));

// "Today" in Warsaw as YYYY-MM-DD. The phone's own time zone is irrelevant.
export function todayWarsaw(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(now).filter((x) => x.type !== "literal").map((x) => [x.type, x.value]));
  return p.year + "-" + p.month + "-" + p.day;
}

export function addDays(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return isoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

const parts = (iso) => iso.split("-").map(Number);

// "advent": the grid of 24 windows. "after": 25 to 31 December, the café goes on without a grid.
export function calendarMode(today) {
  const [, m, d] = parts(today);
  return m === 12 && d > ADVENT_DAYS ? "after" : "advent";
}

// The 24 dates of the advent calendar the barista sees now (December of the current year).
export function adventDates(today) {
  const y = parts(today)[0];
  return Array.from({ length: ADVENT_DAYS }, (_, i) => isoDate(y, 12, i + 1));
}

// past | today | future, compared as ISO strings (they sort like dates).
export function dayPhase(date, today) {
  return date === today ? "today" : date < today ? "past" : "future";
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------
// Accepts "1,5" and "1.5"; returns NaN for anything else (including empty).
export function parseNum(s) {
  const v = String(s ?? "").trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(v)) return NaN;
  return Number(v);
}

// ---------------------------------------------------------------------------
// Recipes: layers, kcal, availability
// ---------------------------------------------------------------------------
const byPosition = (a, b) => (a.position ?? 0) - (b.position ?? 0);

// An amount is optional ("to taste"). Empty, zero or not a number all mean "no amount".
export const amountOf = (v) => {
  const n = typeof v === "number" ? v : parseNum(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

// [{ color_hex, share }] from the bottom up, exactly as cafe_guest_drinks() builds them: only ml and g
// ingredients that are not ice, share = amount / sum of those amounts, rounded to 3 decimals. A layer
// without an amount takes the average of the others (1 when none has an amount: equal shares).
export function layersOf(items, ingById) {
  const rows = items.slice().sort(byPosition)
    .map((it) => ({ amount: amountOf(it.amount), ing: ingById[it.ingredient_id] }))
    .filter((x) => x.ing && (x.ing.unit === "ml" || x.ing.unit === "g") && x.ing.category !== "ice");
  const known = rows.filter((x) => x.amount != null);
  const fill = known.length ? known.reduce((s, x) => s + x.amount, 0) / known.length : 1;
  const eff = rows.map((x) => (x.amount != null ? x.amount : fill));
  const total = eff.reduce((s, v) => s + v, 0);
  if (!total) return [];
  return rows.map((x, i) => ({ color_hex: x.ing.color_hex, share: Math.round((eff[i] / total) * 1000) / 1000 }));
}

// Whole kcal: sum(amount × kcal_per_100 / 100), like the cafe_recipe_kcal view.
export function kcalOf(items, ingById) {
  const sum = items.reduce((s, it) => {
    const ing = ingById[it.ingredient_id];
    const a = amountOf(it.amount);
    return ing && a != null ? s + a * Number(ing.kcal_per_100) / 100 : s;
  }, 0);
  return Math.round(sum);
}

// The rule copied from Kitchen: on the shelf and not marked "Mało" and amount unknown or above zero.
export const pantryHas = (p) => !p.low && (p.amount == null || Number(p.amount) > 0);

export function isAvailable(ing, pantry) {
  if (ing.category === "ice" || ALWAYS_AVAILABLE.includes(ing.name_key || nameKey(ing.name))) return true;
  if (ing.pantry_item_id) return pantry.some((p) => p.id === ing.pantry_item_id && pantryHas(p));
  const key = ing.name_key || nameKey(ing.name);
  return pantry.some((p) => nameKey(p.name) === key && pantryHas(p));
}

// Same result as cafe_recipe_availability(): one row per recipe, complete recipes first, then by the
// number of missing ingredients, then name. missing = names in pouring order.
export function availability(recipes, items, ingById, pantry) {
  const rows = recipes.map((r) => {
    const mine = items.filter((it) => it.recipe_id === r.id).sort(byPosition);
    const seen = new Set();
    const missing = [];
    for (const it of mine) {
      const ing = ingById[it.ingredient_id];
      if (!ing || seen.has(ing.id)) continue;
      seen.add(ing.id);
      if (!isAvailable(ing, pantry)) missing.push(ing.name);
    }
    return { recipe_id: r.id, can_make: missing.length === 0, missing_count: missing.length, missing, name: r.name };
  });
  rows.sort((a, b) => a.missing_count - b.missing_count || a.name.localeCompare(b.name, "pl") || (a.recipe_id < b.recipe_id ? -1 : 1));
  return rows.map(({ name, ...row }) => row);
}

// Recipes in the order of the availability rows (the database already sorted them). Recipes that
// have no row (should not happen) go last, by name.
export function sortRecipes(recipes, avail) {
  const rank = new Map(avail.map((a, i) => [a.recipe_id, i]));
  return recipes.slice().sort((a, b) => {
    const ra = rank.has(a.id) ? rank.get(a.id) : Infinity, rb = rank.has(b.id) ? rank.get(b.id) : Infinity;
    return ra - rb || a.name.localeCompare(b.name, "pl");
  });
}

// ---------------------------------------------------------------------------
// Validation (the same limits as the check constraints). Returns an error key or "".
// ---------------------------------------------------------------------------
export function validateIngredient(f) {
  const name = String(f.name ?? "").trim();
  if (!name) return "barista.err_name";
  if (name.length > 60) return "barista.err_name_long";
  if (!CATEGORIES.includes(f.category)) return "barista.err_category";
  if (!UNITS.includes(f.unit)) return "barista.err_unit";
  if (!/^#[0-9A-Fa-f]{6}$/.test(f.color_hex || "")) return "barista.err_color";
  const k = typeof f.kcal_per_100 === "number" ? f.kcal_per_100 : parseNum(f.kcal_per_100);
  if (Number.isNaN(k) || k < 0 || k > 900) return "barista.err_kcal";
  return "";
}

export function validateRecipe(f) {
  const name = String(f.name ?? "").trim();
  if (!name) return "barista.err_name";
  if (name.length > 80) return "barista.err_name_long";
  if (!DRINK_TYPES.includes(f.drink_type)) return "barista.err_type";
  if (String(f.notes ?? "").length > 2000) return "barista.err_notes_long";
  const items = f.items || [];
  if (!items.length) return "barista.err_no_items";
  for (const it of items) {
    if (!it.ingredient_id && !String(it.name ?? "").trim()) return "barista.err_item_ingredient";
    if (String(it.name ?? "").trim().length > 60) return "barista.err_name_long";
    // the amount may stay empty; when it is there it has to make sense
    const raw = it.amount;
    if (raw == null || raw === "") continue;
    const a = typeof raw === "number" ? raw : parseNum(raw);
    if (Number.isNaN(a) || a <= 0 || a >= 10000) return "barista.err_item_amount";
  }
  return "";
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------
// Move one element (pure). Out-of-range targets leave the list as it is.
export function move(list, from, to) {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list.slice();
  const out = list.slice();
  out.splice(to, 0, out.splice(from, 1)[0]);
  return out;
}

// Which database change turns the old items of a recipe into the edited list: items keep their
// id when they are updated in place (v2 marks guessed ingredients by item id).
export function diffItems(existingIds, edited) {
  const have = new Set(existingIds);
  const keep = new Set(edited.filter((x) => x.id && have.has(x.id)).map((x) => x.id));
  return {
    update: edited.map((x, position) => ({ ...x, position })).filter((x) => x.id && have.has(x.id)),
    insert: edited.map((x, position) => ({ ...x, position })).filter((x) => !x.id || !have.has(x.id)),
    remove: existingIds.filter((id) => !keep.has(id))
  };
}

// Ingredients grouped by category, in the order of CATEGORIES, names sorted.
export function groupIngredients(list) {
  return CATEGORIES.map((category) => ({
    category,
    items: list.filter((i) => i.category === category).sort((a, b) => a.name.localeCompare(b.name, "pl"))
  })).filter((g) => g.items.length);
}

// The guest rates a drink twice: layered ("Warstwowo") and stirred ("Po rozmieszaniu"). Either may be empty.
export function ratingParts(r) {
  const ok = (v) => (Number.isInteger(v) && v >= 1 && v <= 5 ? v : null);
  return r ? { layered: ok(r.cups_layered), mixed: ok(r.cups_mixed) } : { layered: null, mixed: null };
}

// Average of the ratings that exist (one decimal), or null.
export function ratingAverage(r) {
  const p = ratingParts(r);
  const v = [p.layered, p.mixed].filter((x) => x != null);
  return v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10 : null;
}

// The shown name of a day: the override, else the recipe's name.
export const dayName = (day, recipe) => (day && day.name_override && day.name_override.trim()) || (recipe && recipe.name) || "";

// ---------------------------------------------------------------------------
// New ingredients typed straight into a recipe: category and color guessed from the name.
// ---------------------------------------------------------------------------
const GUESS_CATEGORY = [
  ["ice", /\b(lód|lod|lodu|lody|ice)\b|kostki lodu/],
  ["tonic", /tonik|tonic/],
  ["milk", /mleko|mleka|milk|napój (owsiany|sojowy|migdałowy|kokosowy)|owsiane|sojowe|migdałowe|kokosowe/],
  ["syrup", /syrop|syrup|karmel|miód|miod|honey|sos /],
  ["base", /espresso|kawa|kawy|coffee|cold brew|lungo|ristretto|americano|matcha|hojicha|herbat|\btea\b|woda|water/]
];
const GUESS_COLOR = [
  [/matcha/, "#6E8B3D"], [/hojicha/, "#8A5A3B"], [/herbat|\btea\b/, "#B07A4B"], [/espresso|kawa|kawy|coffee|cold brew|lungo|ristretto|americano/, "#3B2416"],
  [/woda|water/, "#C9DCE6"], [/tonik|tonic/, "#DCE8DD"], [/karmel/, "#C98A3E"], [/miód|miod|honey/, "#D9A441"],
  [/kakao|cocoa|czekolad/, "#5C3A21"], [/śmietan|cream|piank/, "#FBF7EF"], [/lód|lod|ice/, "#DDEBF2"], [/mleko|milk|owsian/, "#EFE6D8"], [/syrop|syrup/, "#E8C27A"]
];

// { category, color_hex, unit, kcal_per_100 } for a name nobody has described yet. Doubt → topping.
export function guessIngredient(name) {
  const key = nameKey(name);
  const hit = GUESS_CATEGORY.find(([, re]) => re.test(key));
  const col = GUESS_COLOR.find(([re]) => re.test(key));
  return { category: hit ? hit[0] : "topping", color_hex: col ? col[1] : "#C8B79E", unit: "ml", kcal_per_100: 0 };
}
