// Barista: small building blocks shared by the barista screens (heads, chips, glass thumbnails,
// loading and error states). Screens stay short; markup details live here.
import { t, fmtNum } from "../i18n.js";
import { esc, toast } from "../ui.js";
import { screenHead } from "../shared/screen.js";
import { glassSVG, fillSlots } from "../shared/drawing/index.js";
import { layersOf } from "./logic.js";

// Own stylesheet, loaded by routes.js before any screen mounts.
export const ARROW_LEFT = "M15 5l-7 7 7 7";
export const svgIcon = (d, cls = "") =>
  '<svg viewBox="0 0 24 24" aria-hidden="true"' + (cls ? ' class="' + cls + '"' : "") + '><path d="' + d + '"></path></svg>';
export const ICON = {
  back: ARROW_LEFT,
  plus: "M12 5v14M5 12h14",
  up: "M6 14l6-6 6 6",
  down: "M6 10l6 6 6-6",
  close: "M6 6l12 12M18 6L6 18",
  check: "M5 12.5l4.5 4.5L19 7"
};

// The wrapper every screen mounts into: the router reuses #view, so listeners go on a fresh child.
export function frame(root) {
  const el = document.createElement("div");
  el.className = "bs";
  root.appendChild(el);
  return el;
}

// Head of a detail screen (tab bar hidden): back button on the left, title, optional accent.
export function detailHead({ backTo, backLabel, kicker = "", title, accent = "" }) {
  return '<header class="bs-head">' +
    '<a class="round" href="#' + esc(backTo) + '" aria-label="' + esc(backLabel || t("barista.back")) + '">' + svgIcon(ICON.back) + "</a>" +
    '<div class="titles">' + (kicker ? '<div class="kicker">' + esc(kicker) + "</div>" : "") +
    '<h1 class="ttl sm">' + esc(title) + "</h1>" +
    (accent ? '<div class="accent hand" aria-hidden="true">' + esc(accent) + "</div>" : "") + "</div></header>";
}

export { screenHead };

// A doodle with a sentence, for loading and empty states. slot: beans | matcha | cup | glass | doodle-cup.
export function emptyBlock(text, slot = "beans", action = "") {
  return '<section class="empty rise" style="--d:60ms"><div class="slot bs-doodle" data-slot="' + esc(slot) + '" aria-hidden="true"></div>' +
    "<p>" + esc(text) + "</p>" + action + "</section>";
}

export function loadingBlock() { return emptyBlock(t("working"), "beans"); }

export function errorBlock(message) {
  return '<section class="empty"><div class="msg" role="alert">' + esc(message) + "</div>" +
    '<button type="button" class="btn" data-act="retry">' + esc(t("retry")) + "</button></section>";
}

export const paintSlots = (el) => fillSlots(el);

// A thumbnail glass from a recipe's items (no animation: lists should not redraw on every visit).
export function glassThumb(items, ingById, is_cold, seed, cls = "") {
  return '<span class="gthumb ' + cls + '">' + glassSVG({ layers: layersOf(items, ingById), is_cold, seed }) + "</span>";
}

export const unitText = (amount, unit) => fmtNum(amount) + " " + t("barista.unit_" + unit + "_short");

export const typeLabel = (type) => t("barista.type_" + type);
export const categoryLabel = (c) => t("barista.cat_" + c);

// "Latte · zimny"
export const metaLine = (r) => typeLabel(r.drink_type) + " · " + t(r.is_cold ? "barista.cold" : "barista.hot");

export const kcalText = (n) => t("barista.kcal", { n });

// "brakuje: mleko, tonik" or "wszystko jest"
export function availText(a) {
  if (!a) return "";
  return a.can_make ? t("barista.can_make") : t("barista.missing", { list: a.missing.join(", ") });
}

// A <select> for a closed list: [{ value, label }].
export function options(list, selected) {
  return list.map((o) => '<option value="' + esc(o.value) + '"' + (o.value === selected ? " selected" : "") + ">" + esc(o.label) + "</option>").join("");
}

// Run an async action with the button disabled; toast the Polish error on failure. Returns true on success.
export async function busy(btn, fn, onError) {
  if (btn) btn.disabled = true;
  try { await fn(); return true; }
  catch (e) { console.warn(e); toast(onError ? onError(e) : t("err_generic")); return false; }
  finally { if (btn) btn.disabled = false; }
}
