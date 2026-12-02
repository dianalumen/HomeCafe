// Barista: calendar. A grid of 24 windows (1 to 24 December). An empty window offers "Dodaj napój",
// a filled one shows the drink and the guest's rating. After 24 December: "Napój dnia", no grid.
import { t } from "../i18n.js";
import { esc } from "../ui.js";
import { getData, baristaError } from "./data.js";
import { adventDates, calendarMode, dayPhase, dayName, ratingParts } from "./logic.js";
import { frame, screenHead, loadingBlock, errorBlock, paintSlots, glassThumb } from "./kit.js";
import { renderDay } from "./day.js";

function cell(date, snap) {
  const n = Number(date.slice(8));
  const phase = dayPhase(date, snap.today);
  const day = snap.dayByDate[date];
  const cls = "win " + phase + (day ? " filled" : " vacant");
  if (!day) {
    return '<a class="' + cls + '" href="#plan/' + esc(date) + '" aria-label="' + esc(t("barista.add_for", { n })) + '">' +
      '<span class="n hand">' + n + '</span><span class="add">' + esc(t("barista.add_drink")) + "</span></a>";
  }
  const recipe = snap.recipeById[day.recipe_id];
  const name = dayName(day, recipe);
  const r = snap.ratingByDay[day.id];
  const p = ratingParts(r);
  // compact: "W 4  R 5" (a missing one is left out); the spoken label names both
  const rate = r && (p.layered != null || p.mixed != null)
    ? '<span class="rate" aria-label="' + esc([p.layered != null ? t("barista.layered") + ": " + p.layered : "", p.mixed != null ? t("barista.mixed") + ": " + p.mixed : ""].filter(Boolean).join(", ")) + '">' +
      (p.layered != null ? '<span class="rv"><i>' + esc(t("barista.layered_short")) + "</i><b>" + p.layered + "</b></span>" : "") +
      (p.mixed != null ? '<span class="rv"><i>' + esc(t("barista.mixed_short")) + "</i><b>" + p.mixed + "</b></span>" : "") + "</span>"
    : '<span class="rate none">' + esc(phase === "future" ? t("barista.planned") : t("barista.no_rating")) + "</span>";
  return '<a class="' + cls + '" href="#day/' + esc(date) + '" aria-label="' + esc(n + ": " + name) + '">' +
    '<span class="n hand">' + n + "</span>" +
    glassThumb(snap.itemsByRecipe[day.recipe_id] || [], snap.ingById, !!(recipe && recipe.is_cold), day.id, "win-glass") +
    '<span class="nm">' + esc(name) + "</span>" + rate + "</a>";
}

function paint(body, snap) {
  const mode = calendarMode(snap.today);
  if (mode === "after") {
    body.innerHTML = '<div class="today-only"></div>';
    renderDay(body.firstChild, snap, snap.today);
    return;
  }
  const dates = adventDates(snap.today);
  const filled = dates.filter((d) => snap.dayByDate[d]).length;
  body.innerHTML = '<p class="progress muted">' + esc(t("barista.filled_of", { n: filled, total: dates.length })) + "</p>" +
    '<div class="grid" role="list">' + dates.map((d) => '<div role="listitem">' + cell(d, snap) + "</div>").join("") + "</div>";
}

export default {
  mount(root) {
    const el = frame(root);
    const head = (mode) => screenHead(mode === "after"
      ? { kicker: t("barista.today_kicker"), title: t("barista.today_title"), accent: t("barista.today_accent") }
      : { kicker: t("calendar_kicker"), title: t("calendar_title"), accent: t("calendar_accent") });
    el.innerHTML = '<div id="head">' + head("advent") /* corrected once today (Warsaw) is known */ + '</div><div id="body">' + loadingBlock() + "</div>";
    paintSlots(el);
    const body = el.querySelector("#body");
    let alive = true;
    const load = async () => {
      try {
        const snap = await getData().load();
        if (!alive || !body.isConnected) return;
        el.querySelector("#head").innerHTML = head(calendarMode(snap.today));
        paint(body, snap);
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
