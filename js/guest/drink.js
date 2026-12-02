// Guest: the drink of a day. Name (handwritten), the glass drawn with layers, a 1–5 cups rating
// and an optional comment. One rating per drink, editable (upsert of the guest's own row).
// Nothing about the recipe is ever here: the data is name, date, is_cold and colored layers.
import { t } from "../i18n.js";
import { esc, toast, errorText } from "../ui.js";
import { go } from "../shared/router.js";
import { renderGlass, renderCups, glassDuration, reducedMotion } from "../shared/drawing/index.js";
import * as data from "../shared/drinks.js";
import { guestCss, dayLabel, loadFailed } from "./ui.js";

// Draws the drink card into `root`. opts: { back, animate, kicker }.
export async function showDrink(root, drink, { back = false, animate = false, kicker = "" } = {}) {
  const mine = (await data.myRatings()).get(drink.day_id) || null;
  if (!root.isConnected) return null;
  const dur = animate && !reducedMotion() ? glassDuration(drink.layers.length, drink.is_cold) : 0;
  root.innerHTML =
    '<section class="dk">' +
    '<div class="dk-top">' + (back ? '<button type="button" class="round" data-back aria-label="' + esc(t("guest.back")) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"></path></svg></button>' : "") +
    '<div class="kicker">' + esc(kicker || dayLabel(drink.date)) + "</div></div>" +
    '<h1 class="dk-name hand">' + esc(drink.name) + "</h1>" +
    '<div class="dk-tag">' + esc(t(drink.is_cold ? "guest.cold" : "guest.hot")) + "</div>" +
    '<div class="dk-glass" data-glass></div>' +
    '<form class="dk-rate rise" style="--d:' + Math.max(0, dur - 200) + 'ms" novalidate>' +
    '<h2 class="dk-h">' + esc(t(mine ? "guest.rated" : "guest.rate_title")) + "</h2>" +
    '<div class="dk-kind"><div class="dk-kl" id="dk-l1">' + esc(t("guest.layered")) + '</div><div class="dk-cups" data-cups="layered"></div></div>' +
    '<div class="dk-kind"><div class="dk-kl" id="dk-l2">' + esc(t("guest.mixed")) + '</div><div class="dk-cups" data-cups="mixed"></div></div>' +
    '<p class="dk-hint" data-hint>' + esc(t("guest.rate_hint")) + "</p>" +
    '<label class="lbl" for="dk-comment">' + esc(t("guest.comment_label")) + "</label>" +
    '<textarea id="dk-comment" class="fld dk-comment" rows="3" maxlength="500" placeholder="' + esc(t("guest.comment_ph")) + '">' + esc(mine ? mine.comment : "") + "</textarea>" +
    '<button type="submit" class="btn wide" data-save disabled>' + esc(t(mine ? "guest.save_edit" : "guest.save")) + "</button>" +
    '<button type="button" class="link dk-rank" data-rank' + (mine ? "" : " hidden") + ">" + esc(t("guest.see_ranking")) + "</button>" +
    "</form></section>";

  const glass = renderGlass(root.querySelector("[data-glass]"), { layers: drink.layers, is_cold: drink.is_cold, animate, seed: data.seedOf(drink), label: drink.name });
  let cups = { layered: mine ? mine.layered : null, mixed: mine ? mine.mixed : null };
  let saved = mine ? { ...cups, comment: mine.comment } : null;
  const form = root.querySelector("form"), btn = root.querySelector("[data-save]"), ta = root.querySelector("#dk-comment");
  const hint = root.querySelector("[data-hint]"), rank = root.querySelector("[data-rank]");
  const dirty = () => (cups.layered || cups.mixed) && (!saved || saved.layered !== cups.layered || saved.mixed !== cups.mixed || saved.comment !== ta.value.trim());
  const sync = () => { btn.disabled = !dirty(); };
  for (const kind of ["layered", "mixed"]) {
    renderCups(root.querySelector('[data-cups="' + kind + '"]'), {
      value: cups[kind] || 0, size: 46, label: t("guest." + kind),
      onChange: (v) => { cups[kind] = v; hint.textContent = t("guest.rate_hint_set", { n: v, kind: t("guest." + kind).toLowerCase() }); sync(); }
    });
  }
  ta.addEventListener("input", sync);
  const bk = root.querySelector("[data-back]");
  if (bk) bk.onclick = () => (history.length > 1 ? history.back() : go("calendar"));
  rank.onclick = () => go("ranking");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!dirty()) return;
    btn.disabled = true;
    try {
      await data.saveRating(drink.day_id, { layered: cups.layered, mixed: cups.mixed }, ta.value);
      saved = { ...cups, comment: ta.value.trim() };
      root.querySelector(".dk-h").textContent = t("guest.rated");
      btn.textContent = t("guest.save_edit");
      rank.hidden = false;
      hint.textContent = t("guest.saved");
      toast(t("guest.saved"));
    } catch (err) { console.warn(err); toast(errorText(err)); }
    sync();
  });
  return glass;
}

// Route #drink/<day_id>[/open]: the detail screen with a back button, no tab bar.
export default {
  tab: false,
  async mount(root, params) {
    guestCss();
    const id = params[0];
    root.innerHTML = '<p class="rk-load" role="status">' + esc(t("guest.loading")) + "</p>";
    const loading = root.querySelector(".rk-load");
    try {
      const [drinks, today] = await Promise.all([data.drinks(), data.today()]);
      if (!loading.isConnected) return;
      const drink = drinks.find((d) => d.day_id === id && d.date <= today);
      if (!drink) { go("calendar"); return; }
      const animate = !(await data.wasOpened(id));
      data.markOpened(id);
      await showDrink(root, drink, { back: true, animate });
    } catch (e) {
      console.warn(e);
      if (loading.isConnected) loadFailed(root, "", errorText(e), () => this.mount(root, params));
    }
  }
};
