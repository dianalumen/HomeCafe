// Barista: "Utwórz napój dnia". Route: #plan/<date|->/<recipeId?>.
//   no recipe  → pick one (the list is sorted by the pantry, like the recipes tab), then the form
//   with one  → date (default today in Warsaw, may be in the future) and an optional own name.
// One drink per date: choosing a taken date says so and saving replaces that day's drink.
import { t, fmtDay, fmtNum } from "../i18n.js";
import { esc, toast } from "../ui.js";
import { go } from "../shared/router.js";
import { renderGlass } from "../shared/drawing/index.js";
import { getData, baristaError } from "./data.js";
import { isIso, sortRecipes, dayName, dayPhase, layersOf } from "./logic.js";
import { frame, detailHead, loadingBlock, errorBlock, emptyBlock, paintSlots, glassThumb, metaLine, kcalText, availText, busy } from "./kit.js";

function pickList(snap, date) {
  const avail = Object.fromEntries(snap.avail.map((a) => [a.recipe_id, a]));
  const list = sortRecipes(snap.recipes, snap.avail);
  if (!list.length) return emptyBlock(t("barista.recipes_empty"), "matcha", '<a class="btn" href="#recipe/new">' + esc(t("barista.new_recipe")) + "</a>");
  return '<p class="muted">' + esc(t("barista.pick_recipe")) + "</p>" +
    '<ul class="rlist">' + list.map((r) => {
      const a = avail[r.id];
      return '<li class="rcard' + (a && a.can_make ? " ok" : "") + '"><a class="rbody" href="#plan/' + esc(date) + "/" + esc(r.id) + '">' +
        glassThumb(snap.itemsByRecipe[r.id] || [], snap.ingById, r.is_cold, r.id, "rglass") +
        '<span class="rtext"><span class="rname hand">' + esc(r.name) + '</span><span class="rmeta">' + esc(metaLine(r)) + "</span>" +
        '<span class="rstat ' + (a && a.can_make ? "yes" : "no") + '">' + esc(availText(a)) + "</span></span></a></li>";
    }).join("") + "</ul>";
}

export default {
  tab: false,
  mount(root, params) {
    const el = frame(root);
    const askedDate = params[0] && params[0] !== "-" ? params[0] : "";
    const recipeId = params[1] || "";
    if (askedDate && !isIso(askedDate)) { go("calendar"); return; }
    el.innerHTML = detailHead({ backTo: "calendar", kicker: t("barista.day_kicker"), title: t("barista.plan_title"), accent: t("barista.plan_accent") }) +
      '<div id="body">' + loadingBlock() + "</div>";
    paintSlots(el);
    const body = el.querySelector("#body");
    let alive = true;
    this._stop = () => { alive = false; };

    const start = async () => {
      let snap;
      try { snap = await getData().load(); }
      catch (e) { console.warn(e); if (alive) body.innerHTML = errorBlock(baristaError(e)); return; }
      if (!alive || !body.isConnected) return;
      const date0 = askedDate || snap.today;
      if (!recipeId) { body.innerHTML = pickList(snap, askedDate || "-"); return; }
      const recipe = snap.recipeById[recipeId];
      if (!recipe) { toast(t("err_NOT_FOUND")); go("recipes"); return; }
      const items = snap.itemsByRecipe[recipe.id] || [];
      const existingFor = (d) => snap.dayByDate[d];
      const startDay = existingFor(date0);

      body.innerHTML =
        '<form class="form" id="f" novalidate>' +
        '<section class="live"><div class="live-glass" id="live" aria-hidden="true"></div><div class="live-info">' +
        '<div class="kicker">' + esc(metaLine(recipe)) + '</div><h2 class="drink hand">' + esc(recipe.name) + "</h2>" +
        '<div class="chips"><span class="chip strong">' + esc(kcalText(fmtNum(snap.kcal[recipe.id] ?? 0))) + "</span></div>" +
        '<a class="textlink" href="#plan/' + esc(askedDate || "-") + '">' + esc(t("barista.other_recipe")) + "</a></div></section>" +
        '<div class="field"><label class="lbl" for="p-date">' + esc(t("barista.f_date")) + '</label><input class="fld" type="date" id="p-date" value="' + esc(date0) + '" required>' +
        '<p class="hint" id="date-note"></p></div>' +
        '<div class="field"><label class="lbl" for="p-name">' + esc(t("barista.f_override")) + '</label><input class="fld" id="p-name" maxlength="80" autocomplete="off" value="' + esc(startDay && startDay.name_override || "") + '" placeholder="' + esc(recipe.name) + '">' +
        '<p class="hint">' + esc(t("barista.f_override_hint")) + "</p></div>" +
        '<div class="msg" id="err" role="alert" hidden></div>' +
        '<div class="actions"><button type="submit" class="btn" id="go">' + esc(t("barista.create_day")) + "</button></div></form>";
      const q = (s) => body.querySelector(s);
      renderGlass(q("#live"), { layers: layersOf(items, snap.ingById), is_cold: recipe.is_cold, seed: recipe.id, label: recipe.name, animate: true });

      // Under the date: when the guest will see it, or a warning that the day is taken.
      const note = () => {
        const d = q("#p-date").value;
        const btn = q("#go");
        if (!isIso(d)) { q("#date-note").textContent = t("barista.err_date"); btn.disabled = true; return; }
        btn.disabled = false;
        const taken = existingFor(d);
        const phase = dayPhase(d, snap.today);
        let msg = phase === "future" ? t("barista.hidden_until", { date: fmtDay(d) }) : phase === "today" ? t("barista.visible_now") : t("barista.visible_past");
        if (taken) msg = t("barista.day_taken", { name: dayName(taken, snap.recipeById[taken.recipe_id]) }) + " " + msg;
        q("#date-note").textContent = msg;
        btn.textContent = taken ? t("barista.replace_day") : t("barista.create_day");
      };
      note();
      q("#p-date").addEventListener("input", note);
      q("#f").addEventListener("submit", async (e) => {
        e.preventDefault();
        const date = q("#p-date").value;
        const err = q("#err");
        if (!isIso(date)) { err.hidden = false; err.textContent = t("barista.err_date"); return; }
        err.hidden = true;
        let message = "";
        const ok = await busy(q("#go"), () => getData().setDay({ date, recipe_id: recipe.id, name_override: q("#p-name").value }), (x) => { message = baristaError(x, "day"); return message; });
        if (ok) { toast(t("barista.created_day", { date: fmtDay(date) })); go("day", date); }
        else { err.hidden = false; err.textContent = message; }
      });
    };
    body.addEventListener("click", (e) => { if (e.target.closest("[data-act='retry']")) { body.innerHTML = loadingBlock(); paintSlots(body); start(); } });
    start();
  },
  unmount() { if (this._stop) this._stop(); }
};
