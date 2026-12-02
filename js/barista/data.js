// Barista: data access. Screens call only this file (CONVENTIONS §1); it talks to Supabase through
// state.backend.sb, or to an in-memory copy of the demo data when ?demo is on.
//
//   const data = getData();
//   const snap = await data.load();   // everything the barista screens need, one object
//
// snap = { ingredients, recipes, items, days, ratings, kcal: {recipe_id: n}, avail: [rows], today,
//          ingById, recipeById, itemsByRecipe, dayByDate }   (the last four are lookups built here)
import { state } from "../state.js";
import { t } from "../i18n.js";
import { errorText } from "../ui.js";
import { availability, kcalOf, diffItems, todayWarsaw, nameKey, guessIngredient, amountOf } from "./logic.js";
import { demoSeed } from "./demo-data.js";

const must = async (p) => { const r = await p; if (r.error) throw r.error; return r.data; };
const clean = (v) => (typeof v === "string" ? v.trim() : v);

// Lookups shared by both backends.
function build(raw) {
  const ingById = Object.fromEntries(raw.ingredients.map((i) => [i.id, i]));
  const recipeById = Object.fromEntries(raw.recipes.map((r) => [r.id, r]));
  const itemsByRecipe = {};
  raw.items.slice().sort((a, b) => a.position - b.position).forEach((x) => { (itemsByRecipe[x.recipe_id] ||= []).push(x); });
  const dayByDate = Object.fromEntries(raw.days.map((d) => [d.date, d]));
  const ratingByDay = Object.fromEntries(raw.ratings.map((r) => [r.day_id, r]));
  return { ...raw, ingById, recipeById, itemsByRecipe, dayByDate, ratingByDay };
}

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------
function sbData(sb) {
  // Items typed by name get an ingredient: an existing one with that name, else a new one with a
  // guessed category and color (the barista can fix it in the library). Returns items with ingredient_id.
  async function resolveItems(items) {
    const made = new Map();
    let known = null;
    const out = [];
    for (const it of items) {
      if (it.ingredient_id) { out.push(it); continue; }
      const name = clean(it.name), key = nameKey(name);
      if (!made.has(key)) {
        known ||= await must(sb.from("cafe_ingredients").select("id, name_key"));
        const hit = known.find((x) => x.name_key === key);
        made.set(key, hit ? hit.id : (await must(sb.from("cafe_ingredients").insert({ name, ...guessIngredient(name) }).select("id").single())).id);
      }
      out.push({ ...it, ingredient_id: made.get(key) });
    }
    return out;
  }

  return {
    async load() {
      const [ingredients, recipes, items, days, ratings, kcalRows, avail] = await Promise.all([
        must(sb.from("cafe_ingredients").select("*").order("name_key")),
        must(sb.from("cafe_recipes").select("*").order("name")),
        must(sb.from("cafe_recipe_items").select("*").order("position")),
        must(sb.from("cafe_days").select("*").order("date")),
        must(sb.from("cafe_ratings").select("*")),
        must(sb.from("cafe_recipe_kcal").select("recipe_id, kcal")),
        must(sb.rpc("cafe_recipe_availability"))
      ]);
      const kcal = Object.fromEntries(kcalRows.map((r) => [r.recipe_id, r.kcal]));
      return build({ ingredients, recipes, items, days, ratings, kcal, avail, today: todayWarsaw() });
    },

    // Read only: the Kitchen pantry, for linking an ingredient (decision D-03).
    async pantry() {
      return must(sb.from("pantry_items").select("id, name, amount, unit, low").order("name"));
    },

    async saveIngredient(f) {
      const row = { name: clean(f.name), category: f.category, color_hex: f.color_hex, kcal_per_100: f.kcal_per_100, unit: f.unit, pantry_item_id: f.pantry_item_id || null };
      if (f.id) await must(sb.from("cafe_ingredients").update(row).eq("id", f.id));
      else await must(sb.from("cafe_ingredients").insert(row));
    },
    async deleteIngredient(id) { await must(sb.from("cafe_ingredients").delete().eq("id", id)); },

    // Items keep their id: rows are updated in place and only removed layers are deleted (v2 needs it).
    async saveRecipe(f) {
      const row = { name: clean(f.name), drink_type: f.drink_type, is_cold: !!f.is_cold, notes: clean(f.notes) || null };
      let id = f.id;
      if (id) await must(sb.from("cafe_recipes").update(row).eq("id", id));
      else id = (await must(sb.from("cafe_recipes").insert(row).select("id").single())).id;
      const existing = id === f.id ? (await must(sb.from("cafe_recipe_items").select("id").eq("recipe_id", id))).map((x) => x.id) : [];
      const d = diffItems(existing, await resolveItems(f.items));
      if (d.remove.length) await must(sb.from("cafe_recipe_items").delete().in("id", d.remove));
      await Promise.all(d.update.map((x) => must(sb.from("cafe_recipe_items").update({ ingredient_id: x.ingredient_id, amount: amountOf(x.amount), position: x.position }).eq("id", x.id))));
      if (d.insert.length) await must(sb.from("cafe_recipe_items").insert(d.insert.map((x) => ({ recipe_id: id, ingredient_id: x.ingredient_id, amount: amountOf(x.amount), position: x.position }))));
      return id;
    },
    async deleteRecipe(id) { await must(sb.from("cafe_recipes").delete().eq("id", id)); },

    // One drink per date: upsert on the unique (household_id, date) is not possible from the client
    // (household_id comes from a default), so look the day up first.
    async setDay({ date, recipe_id, name_override }) {
      const row = { recipe_id, name_override: clean(name_override) || null };
      const found = await must(sb.from("cafe_days").select("id").eq("date", date).maybeSingle());
      if (found) await must(sb.from("cafe_days").update(row).eq("id", found.id));
      else await must(sb.from("cafe_days").insert({ date, ...row }));
    },
    async deleteDay(id) { await must(sb.from("cafe_days").delete().eq("id", id)); }
  };
}

// ---------------------------------------------------------------------------
// Demo: the same API on an in-memory copy. Nothing is saved anywhere.
// ---------------------------------------------------------------------------
function demoData() {
  const db = demoSeed();
  // ?demo&empty starts with an empty library, like a fresh database
  if (/[?&]empty\b/.test(location.search)) { db.ingredients = []; db.recipes = []; db.items = []; db.days = []; db.ratings = []; db.pantry = []; }
  let seq = 100;
  const nid = (p) => p + (++seq);
  const dupName = (list, name, except) => list.some((x) => x.id !== except && nameKey(x.name) === nameKey(name));
  const fail = (code) => { const e = new Error(code); e.code = code; throw e; };
  const inUse = (check) => { if (check) fail("23503"); };
  return {
    async load() {
      const ingById = Object.fromEntries(db.ingredients.map((i) => [i.id, i]));
      const kcal = Object.fromEntries(db.recipes.map((r) => [r.id, kcalOf(db.items.filter((x) => x.recipe_id === r.id), ingById)]));
      const avail = availability(db.recipes, db.items, ingById, db.pantry);
      return build({
        ingredients: db.ingredients.map((x) => ({ ...x })), recipes: db.recipes.map((x) => ({ ...x })), items: db.items.map((x) => ({ ...x })),
        days: db.days.map((x) => ({ ...x })), ratings: db.ratings.map((x) => ({ ...x })), kcal, avail, today: todayWarsaw()
      });
    },
    async pantry() { return db.pantry.map((x) => ({ ...x })); },

    async saveIngredient(f) {
      if (dupName(db.ingredients, f.name, f.id)) fail("23505");
      const row = { name: clean(f.name), name_key: nameKey(f.name), category: f.category, color_hex: f.color_hex, kcal_per_100: f.kcal_per_100, unit: f.unit, pantry_item_id: f.pantry_item_id || null };
      const at = db.ingredients.findIndex((x) => x.id === f.id);
      if (at >= 0) db.ingredients[at] = { ...db.ingredients[at], ...row };
      else db.ingredients.push({ id: nid("i-"), ...row });
    },
    async deleteIngredient(id) {
      inUse(db.items.some((x) => x.ingredient_id === id));
      db.ingredients = db.ingredients.filter((x) => x.id !== id);
    },

    async saveRecipe(f) {
      const row = { name: clean(f.name), drink_type: f.drink_type, is_cold: !!f.is_cold, notes: clean(f.notes) || null };
      let id = f.id;
      if (id) db.recipes = db.recipes.map((r) => (r.id === id ? { ...r, ...row } : r));
      else { id = nid("r-"); db.recipes.push({ id, ...row, created_at: new Date().toISOString() }); }
      const resolved = f.items.map((it) => {
        if (it.ingredient_id) return it;
        const name = clean(it.name), key = nameKey(name);
        let ing = db.ingredients.find((x) => x.name_key === key);
        if (!ing) { ing = { id: nid("i-"), name, name_key: key, pantry_item_id: null, ...guessIngredient(name) }; db.ingredients.push(ing); }
        return { ...it, ingredient_id: ing.id };
      });
      const d = diffItems(db.items.filter((x) => x.recipe_id === id).map((x) => x.id), resolved);
      db.items = db.items.filter((x) => !d.remove.includes(x.id));
      d.update.forEach((u) => { const x = db.items.find((i) => i.id === u.id); Object.assign(x, { ingredient_id: u.ingredient_id, amount: amountOf(u.amount), position: u.position }); });
      d.insert.forEach((x) => db.items.push({ id: nid("x"), recipe_id: id, ingredient_id: x.ingredient_id, amount: amountOf(x.amount), position: x.position }));
      return id;
    },
    async deleteRecipe(id) {
      inUse(db.days.some((x) => x.recipe_id === id));
      db.recipes = db.recipes.filter((x) => x.id !== id);
      db.items = db.items.filter((x) => x.recipe_id !== id);
    },

    async setDay({ date, recipe_id, name_override }) {
      const row = { recipe_id, name_override: clean(name_override) || null };
      const at = db.days.find((d) => d.date === date);
      if (at) Object.assign(at, row);
      else db.days.push({ id: nid("d"), date, ...row });
    },
    async deleteDay(id) {
      db.days = db.days.filter((d) => d.id !== id);
      db.ratings = db.ratings.filter((r) => r.day_id !== id);
    }
  };
}

let instance = null, instanceFor = null;
// The data object for the current backend (created once; the demo keeps its edits until reload).
export function getData() {
  const b = state.backend;
  const key = state.demo ? "demo" : b;
  if (instance && instanceFor === key) return instance;
  if (state.demo) instance = demoData();
  else if (b && b.sb) instance = sbData(b.sb);
  else throw new Error("NO_BACKEND");
  instanceFor = key;
  return instance;
}

// Error → Polish text. Adds the unique-violation (23505) that errorText() does not know about.
export function baristaError(e, what = "item") {
  const m = String((e && (e.code || e.message)) || e || "");
  if (/\b23505\b/.test(m)) return t("barista.err_dup_" + what);
  return errorText(e);
}
