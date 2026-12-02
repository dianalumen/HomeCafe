// Barista: the "Przepisy" tab. Two lists behind one segmented control:
//   #recipes              recipes sorted by what the Kitchen pantry allows (cafe_recipe_availability)
//   #recipes/ingredients  the ingredient library
import { t, fmtNum } from "../i18n.js";
import { esc } from "../ui.js";
import { getData, baristaError } from "./data.js";
import { sortRecipes, groupIngredients } from "./logic.js";
import { frame, screenHead, emptyBlock, loadingBlock, errorBlock, paintSlots, glassThumb, metaLine, kcalText, availText, categoryLabel, svgIcon, ICON } from "./kit.js";

const seg = (which) =>
  '<div class="seg2" role="group" aria-label="' + esc(t("barista.section")) + '">' +
  '<a href="#recipes"' + (which === "recipes" ? ' aria-current="true"' : "") + ">" + esc(t("tab_recipes")) + "</a>" +
  '<a href="#recipes/ingredients"' + (which === "ingredients" ? ' aria-current="true"' : "") + ">" + esc(t("barista.ingredients")) + "</a></div>";

function recipeCard(r, snap, avail) {
  const a = avail[r.id];
  const items = snap.itemsByRecipe[r.id] || [];
  return '<li class="rcard' + (a && a.can_make ? " ok" : "") + '">' +
    '<a class="rbody" href="#recipe/' + esc(r.id) + '">' +
    glassThumb(items, snap.ingById, r.is_cold, r.id, "rglass") +
    '<span class="rtext"><span class="rname hand">' + esc(r.name) + "</span>" +
    '<span class="rmeta">' + esc(metaLine(r)) + ' · <span class="num">' + esc(kcalText(fmtNum(snap.kcal[r.id] ?? 0))) + "</span></span>" +
    '<span class="rstat ' + (a && a.can_make ? "yes" : "no") + '">' + esc(availText(a)) + "</span></span></a>" +
    '<a class="rplan" href="#plan/-/' + esc(r.id) + '" aria-label="' + esc(t("barista.make_today_for", { name: r.name })) + '">' +
    svgIcon(ICON.plus) + "<span>" + esc(t("barista.make_drink")) + "</span></a></li>";
}

function paintRecipes(body, snap) {
  const avail = Object.fromEntries(snap.avail.map((a) => [a.recipe_id, a]));
  const list = sortRecipes(snap.recipes, snap.avail);
  const add = '<a class="btn" href="#recipe/new">' + esc(t("barista.new_recipe")) + "</a>";
  if (!list.length) {
    body.innerHTML = emptyBlock(snap.ingredients.length ? t("barista.recipes_empty") : t("barista.recipes_need_ingredients"), "matcha",
      snap.ingredients.length ? add : '<a class="btn" href="#ingredient/new">' + esc(t("barista.new_ingredient")) + "</a>");
    paintSlots(body);
    return;
  }
  const ready = list.filter((r) => avail[r.id] && avail[r.id].can_make).length;
  body.innerHTML = '<div class="toolbar">' + add + "</div>" +
    '<p class="progress muted">' + esc(t("barista.ready_of", { n: ready, total: list.length })) + "</p>" +
    '<ul class="rlist">' + list.map((r) => recipeCard(r, snap, avail)).join("") + "</ul>";
}

function paintIngredients(body, snap) {
  const add = '<a class="btn" href="#ingredient/new">' + esc(t("barista.new_ingredient")) + "</a>";
  if (!snap.ingredients.length) {
    body.innerHTML = emptyBlock(t("barista.ingredients_empty"), "beans", add);
    paintSlots(body);
    return;
  }
  body.innerHTML = '<div class="toolbar">' + add + "</div>" +
    groupIngredients(snap.ingredients).map((g) =>
      '<section class="igroup"><h2 class="h">' + esc(categoryLabel(g.category)) + '</h2><ul class="ilist">' +
      g.items.map((i) => '<li><a class="irow" href="#ingredient/' + esc(i.id) + '"><span class="dot" style="background:' + esc(i.color_hex) + '"></span>' +
        '<span class="nm">' + esc(i.name) + '</span><span class="muted small num">' + esc(fmtNum(i.kcal_per_100) + " kcal/100 " + t("barista.unit_" + i.unit + "_short")) + "</span>" +
        (i.pantry_item_id ? '<span class="link-badge" title="' + esc(t("barista.pantry_linked")) + '">' + esc(t("barista.pantry_short")) + "</span>" : "") +
        "</a></li>").join("") + "</ul></section>").join("");
}

export default {
  mount(root, params) {
    const which = params[0] === "ingredients" ? "ingredients" : "recipes";
    const el = frame(root);
    const head = which === "ingredients"
      ? { kicker: t("barista.ingredients_kicker"), title: t("barista.ingredients"), accent: t("barista.ingredients_accent") }
      : { kicker: t("recipes_kicker"), title: t("recipes_title"), accent: t("barista.recipes_accent") };
    el.innerHTML = screenHead(head) + seg(which) + '<div id="body">' + loadingBlock() + "</div>";
    paintSlots(el);
    const body = el.querySelector("#body");
    let alive = true;
    const load = async () => {
      try {
        const snap = await getData().load();
        if (!alive || !body.isConnected) return;
        (which === "ingredients" ? paintIngredients : paintRecipes)(body, snap);
      } catch (e) {
        console.warn(e);
        if (alive && body.isConnected) body.innerHTML = errorBlock(baristaError(e));
      }
    };
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-act='retry']")) { body.innerHTML = loadingBlock(); paintSlots(body); load(); }
    });
    this._stop = () => { alive = false; };
    load();
  },
  unmount() { if (this._stop) this._stop(); }
};
