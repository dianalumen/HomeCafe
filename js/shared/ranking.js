// Ranking of rated drinks, shared by both roles (js/barista/ranking.js and js/guest/ranking.js
// are one-liners). Data: cafe_guest_drinks() + cafe_ratings only, so the guest sees exactly what
// the database lets them see. Sorted by rating, ties by date (the newer drink first).
// The top 3 stand on a hand-drawn podium in the accent color.
import { t, fmtNum, fmtDay } from "../i18n.js";
import { esc, errorText } from "../ui.js";
import { state } from "../state.js";
import { screenHead, emptyScreen } from "./screen.js";
import { renderGlass, renderCups, fillSlots, reducedMotion } from "./drawing/index.js";
import { rng, pen, scribble, polyPath, styled, drawOn } from "./drawing/pen.js";
import * as data from "./drinks.js";

function css() {
  if (document.getElementById("ranking-css")) return;
  const l = document.createElement("link");
  l.id = "ranking-css"; l.rel = "stylesheet"; l.href = new URL("./ranking.css", import.meta.url).href;
  document.head.appendChild(l);
}

// Pure: drinks + ratings → ranked items. A rating row has two optional values, cups_layered and
// cups_mixed (1-5). avg is the mean of every value that exists (so a drink rated only "layered"
// still ranks); layered and mixed are the means of each kind (null when nobody gave one).
// Drinks without any rating are left out.
export function rankDrinks(drinks, ratings) {
  const ok = (v) => { const c = Number(v); return v != null && c >= 1 && c <= 5 ? c : null; };
  const by = new Map();
  for (const r of ratings) {
    const l = ok(r.cups_layered), m = ok(r.cups_mixed);
    if (l == null && m == null) continue;
    const a = by.get(r.day_id) || { l: [], m: [] };
    if (l != null) a.l.push(l);
    if (m != null) a.m.push(m);
    by.set(r.day_id, a);
  }
  const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  return drinks
    .filter((d) => by.has(d.day_id))
    .map((d) => {
      const a = by.get(d.day_id), all = a.l.concat(a.m);
      return { ...d, avg: mean(all), layered: mean(a.l), mixed: mean(a.m), count: all.length };
    })
    .sort((a, b) => (b.avg - a.avg) || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .map((d, i) => ({ ...d, place: i + 1 }));
}

// The podium block under one winner: an outlined step with an orange crayon scribble and the place.
function stepSVG(place, seed) {
  const h = { 1: 74, 2: 54, 3: 40 }[place], w = 92;
  const rnd = rng(seed * 31 + place);
  const body = pen([[3, h - 1], [3.5, 3], [w - 3, 2.5], [w - 3.5, h - 1]], rnd, { w: 2.2, amp: 0.5, step: 8, cls: "ln" });
  const base = pen([[0, h - 0.5], [w, h - 0.5]], rnd, { w: 2.4, amp: 0.4, cls: "ln", second: false });
  const sc = scribble(rnd, { yb: h - 4, yt: 7, left: () => 6, right: () => w - 6, gap: 5, slant: 7, inset: 0.5, jitter: 2 });
  return styled('<svg class="step" viewBox="0 0 ' + w + " " + h + '" aria-hidden="true" focusable="false">' +
    '<path class="sc" d="' + polyPath(sc) + '" fill="none" stroke="#D9792B" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" stroke-opacity=".85"/>' +
    '<rect x="26" y="' + (h / 2 - 15) + '" width="40" height="30" rx="6" fill="var(--cream, #F4EFE6)" stroke="none"/>' +
    body + base + "</svg>");
}

function podiumHTML(top) {
  // Visual order: 2nd, 1st, 3rd.
  const order = [top[1], top[0], top[2]].filter(Boolean);
  return '<ol class="rk-podium" aria-label="' + esc(t("ranking.podium")) + '">' + order.map((d) =>
    '<li class="rk-win p' + d.place + '" data-day="' + esc(d.day_id) + '" style="--d:' + (d.place === 1 ? 0 : d.place * 140) + 'ms">' +
    '<span class="sr">' + esc(t("ranking.place", { n: d.place })) + ". </span>" +
    '<div class="rk-glass" data-glass></div>' +
    '<div class="rk-name hand">' + esc(d.name) + "</div>" +
    '<div class="rk-cups" data-cups></div>' +
    '<div class="rk-step"><span class="rk-place hand" aria-hidden="true">' + d.place + "</span>" + stepSVG(d.place, d.place) + "</div></li>").join("") + "</ol>";
}

function rowHTML(d) {
  return '<li class="rk-row" data-day="' + esc(d.day_id) + '">' +
    '<span class="rk-n hand" aria-hidden="true">' + d.place + "</span>" +
    '<span class="rk-thumb" data-glass></span>' +
    '<span class="rk-info"><span class="rk-title hand">' + esc(d.name) + '</span><span class="rk-date">' + esc(fmtDay(d.date)) + "</span></span>" +
    '<span class="rk-cups" data-cups></span></li>';
}

const splitLabel = (d, r1) => [d.layered != null ? t("ranking.layered") + " " + r1(d.layered) : "", d.mixed != null ? t("ranking.mixed") + " " + r1(d.mixed) : ""].filter(Boolean).join(", ");

// Fill glasses and cups after the markup is in the DOM.
function paint(root, items) {
  const byId = new Map(items.map((d) => [d.day_id, d]));
  root.querySelectorAll("[data-day]").forEach((li) => {
    const d = byId.get(li.dataset.day);
    if (!d) return;
    const g = li.querySelector("[data-glass]");
    renderGlass(g, { layers: d.layers, is_cold: d.is_cold, seed: data.seedOf(d) });
    const c = li.querySelector("[data-cups]");
    renderCups(c, { value: d.avg, readonly: true, size: li.classList.contains("rk-win") ? 22 : 20 });
    // numeric rating next to the cups for people who prefer digits (and screen readers)
    const r1 = (v) => fmtNum(Math.round(v * 10) / 10);
    c.insertAdjacentHTML("beforeend", '<span class="rk-avg">' + esc(r1(d.avg)) + "</span>" +
      '<span class="rk-split" aria-label="' + esc(splitLabel(d, r1)) + '">' +
      (d.layered != null ? '<abbr title="' + esc(t("ranking.layered")) + '">' + esc(t("ranking.layered_short")) + "</abbr> " + esc(r1(d.layered)) : "") +
      (d.layered != null && d.mixed != null ? " · " : "") +
      (d.mixed != null ? '<abbr title="' + esc(t("ranking.mixed")) + '">' + esc(t("ranking.mixed_short")) + "</abbr> " + esc(r1(d.mixed)) : "") + "</span>");
  });
}

export function rankingView() {
  let stopDraw = null;
  return {
    async mount(root) {
      css();
      const head = screenHead({ kicker: t("ranking_kicker"), title: t("ranking_title"), accent: t("ranking_accent") });
      root.innerHTML = head + '<p class="rk-load" role="status">' + esc(t("ranking.loading")) + "</p>";
      const loading = root.querySelector(".rk-load");
      let items;
      try {
        const [drinks, rs] = await Promise.all([data.drinks(), data.ratings()]);
        items = rankDrinks(drinks, rs);
      } catch (e) {
        console.warn(e);
        if (!loading.isConnected) return;
        root.innerHTML = head + '<section class="empty"><p>' + esc(errorText(e)) + '</p><button type="button" class="btn" data-retry>' + esc(t("ranking.retry")) + "</button></section>";
        root.querySelector("[data-retry]").onclick = () => this.mount(root);
        return;
      }
      if (!loading.isConnected) return;
      if (!items.length) {
        root.innerHTML = emptyScreen({
          kicker: t("ranking_kicker"), title: t("ranking_title"), accent: t("ranking_accent"),
          text: t(state.role === "barista" ? "ranking.empty_barista" : "ranking.empty_guest"), slot: "cups"
        });
        fillSlots(root);
        return;
      }
      const top = items.slice(0, 3), rest = items.slice(3);
      root.innerHTML = head + '<div class="rk rise">' + podiumHTML(top) + '<p class="rk-legend">' + esc(t("ranking.legend")) + "</p>" +
        (rest.length ? '<ol class="rk-list" start="4" aria-label="' + esc(t("ranking.list")) + '">' + rest.map(rowHTML).join("") + "</ol>" : "") + "</div>";
      paint(root, items);
      if (!reducedMotion()) {
        const anims = drawOn([{ els: [...root.querySelectorAll(".step .ln, .step .sc")], duration: 700, delay: 150 }]);
        stopDraw = () => anims.forEach((a) => a.cancel());
      }
    },
    unmount() { if (stopDraw) stopDraw(); stopDraw = null; }
  };
}
