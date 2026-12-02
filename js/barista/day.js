// Barista: the drink of a day. Full recipe, kcal, the guest's rating and comment.
// Route: #day/<YYYY-MM-DD>. renderDay() is also used by the calendar after 24 December ("Napój dnia").
import { t, fmtDay, fmtNum } from "../i18n.js";
import { esc, toast } from "../ui.js";
import { go } from "../shared/router.js";
import { renderGlass, cupSVG } from "../shared/drawing/index.js";
import { getData, baristaError } from "./data.js";
import { isIso, dayName, dayPhase, kcalOf, layersOf, ratingParts } from "./logic.js";
import { frame, detailHead, emptyBlock, loadingBlock, errorBlock, paintSlots, metaLine, kcalText, unitText, categoryLabel, busy } from "./kit.js";

const longDay = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long" });
};

function cupsRow(n) {
  return '<span class="cups-static" role="img" aria-label="' + esc(t("cups_value", { n, max: 5 })) + '">' +
    [1, 2, 3, 4, 5].map((i) => '<span class="cup-s">' + cupSVG({ fill: i <= n ? 1 : 0, seed: i }) + "</span>").join("") + "</span>";
}

// The rating block: the guest's cups and comment, or why there is none yet.
export function ratingHTML(rating, phase, date) {
  const p = ratingParts(rating);
  if (rating && (p.layered != null || p.mixed != null)) {
    const line = (label, n) => '<div class="rating-line"><span class="rl">' + esc(label) + "</span>" +
      (n != null ? '<div class="rating-row">' + cupsRow(n) + '<span class="num">' + esc(t("barista.rating_of", { n })) + "</span></div>"
        : '<span class="muted">' + esc(t("barista.not_rated")) + "</span>") + "</div>";
    return '<section class="card rating"><h2 class="h">' + esc(t("barista.guest_rating")) + "</h2>" +
      line(t("barista.layered"), p.layered) + line(t("barista.mixed"), p.mixed) +
      (rating.comment ? '<blockquote class="quote hand">' + esc(rating.comment) + "</blockquote>" : '<p class="muted">' + esc(t("barista.no_comment")) + "</p>") +
      "</section>";
  }
  const why = phase === "future" ? t("barista.rating_future", { date: fmtDay(date) }) : t("barista.rating_none");
  return '<section class="card rating"><h2 class="h">' + esc(t("barista.guest_rating")) + '</h2><p class="muted">' + esc(why) + "</p></section>";
}

// Fills `el` (an element inside a barista frame) with the day. `snap` comes from data.load().
export function renderDay(el, snap, date, { animate = true } = {}) {
  const day = snap.dayByDate[date];
  const phase = dayPhase(date, snap.today);
  if (!day) {
    el.innerHTML = emptyBlock(t("barista.day_empty"), "glass",
      '<a class="btn" href="#plan/' + esc(date) + '">' + esc(t("barista.add_drink")) + "</a>");
    paintSlots(el);
    return;
  }
  const recipe = snap.recipeById[day.recipe_id];
  const items = snap.itemsByRecipe[day.recipe_id] || [];
  const name = dayName(day, recipe);
  const rating = snap.ratingByDay[day.id];
  const kcal = snap.kcal[day.recipe_id] ?? kcalOf(items, snap.ingById);
  el.innerHTML =
    '<section class="day-hero rise"><div class="day-glass" id="day-glass"></div>' +
    '<div class="day-info"><div class="kicker">' + esc(longDay(date)) + "</div>" +
    '<h2 class="drink hand">' + esc(name) + "</h2>" +
    (day.name_override && recipe && day.name_override !== recipe.name ? '<p class="muted">' + esc(t("barista.recipe_is", { name: recipe.name })) + "</p>" : "") +
    '<div class="chips"><span class="chip">' + esc(recipe ? metaLine(recipe) : "") + '</span><span class="chip strong">' + esc(kcalText(fmtNum(kcal))) + "</span></div>" +
    (phase === "future" ? '<p class="note">' + esc(t("barista.hidden_until", { date: fmtDay(date) })) + "</p>" : "") +
    "</div></section>" +
    ratingHTML(rating, phase, date) +
    '<section class="card"><h2 class="h">' + esc(t("barista.recipe")) + '</h2><p class="muted small">' + esc(t("barista.from_bottom")) + "</p>" +
    '<ol class="layers">' + items.map((it, i) => {
      const ing = snap.ingById[it.ingredient_id];
      if (!ing) return "";
      return "<li><span class=\"dot\" style=\"background:" + esc(ing.color_hex) + '"></span><span class="nm">' + esc(ing.name) +
        ' <span class="muted small">' + esc(categoryLabel(ing.category)) + '</span></span><span class="amt num">' + esc(unitText(it.amount, ing.unit)) + "</span></li>";
    }).join("") + "</ol>" +
    (recipe && recipe.notes ? '<h3 class="h2">' + esc(t("barista.notes")) + '</h3><p class="notes">' + esc(recipe.notes) + "</p>" : "") + "</section>" +
    '<div class="actions">' +
    '<a class="btn" href="#plan/' + esc(date) + '">' + esc(t("barista.change_drink")) + "</a>" +
    (recipe ? '<a class="btn ghost" href="#recipe/' + esc(recipe.id) + '">' + esc(t("barista.edit_recipe")) + "</a>" : "") +
    '<button type="button" class="btn ghost danger" data-act="remove-day">' + esc(t("barista.remove_day")) + "</button></div>";
  const g = renderGlass(el.querySelector("#day-glass"), { layers: layersOf(items, snap.ingById), is_cold: !!(recipe && recipe.is_cold), seed: day.id, label: name, animate });
  el.dayGlass = g;
  el.onclick = async (e) => {
    const b = e.target.closest("[data-act='remove-day']");
    if (!b) return;
    if (!b.dataset.sure) {
      b.dataset.sure = "1";
      b.textContent = t("barista.remove_day_sure");
      setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = t("barista.remove_day"); } }, 4000);
      return;
    }
    const ok = await busy(b, () => getData().deleteDay(day.id), (err) => baristaError(err));
    if (ok) { toast(t("barista.removed_day", { date: fmtDay(date) })); go("calendar"); }
  };
}

export default {
  tab: false,
  mount(root, params) {
    const date = params[0];
    const el = frame(root);
    if (!isIso(date)) { go("calendar"); return; }
    el.innerHTML = detailHead({ backTo: "calendar", kicker: t("barista.day_kicker"), title: t("barista.day_title") }) + '<div id="body">' + loadingBlock() + "</div>";
    paintSlots(el);
    const body = el.querySelector("#body");
    const load = async () => {
      try {
        const snap = await getData().load();
        if (!body.isConnected) return;
        renderDay(body, snap, date);
      } catch (e) {
        console.warn(e);
        if (body.isConnected) body.innerHTML = errorBlock(baristaError(e));
      }
    };
    el.addEventListener("click", (e) => { if (e.target.closest("[data-act='retry']")) { body.innerHTML = loadingBlock(); paintSlots(body); load(); } });
    load();
  }
};
