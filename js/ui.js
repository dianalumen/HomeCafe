// Small UI helpers shared by every screen: element lookup, escaping, icons, toast, local storage.
import { t } from "./i18n.js";

export const $ = (id) => document.getElementById(id);

// Every string from the database or the user goes through esc() before innerHTML.
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// localStorage with the "cafe." prefix (the origin is shared with other apps). store("tab") reads,
// store("tab", "x") writes, store("tab", null) removes. Never throws (private mode, blocked storage).
export function store(key, val) {
  const k = "cafe." + key;
  try {
    if (val === undefined) return localStorage.getItem(k);
    if (val === null) localStorage.removeItem(k);
    else localStorage.setItem(k, val);
  } catch (e) { /* storage unavailable */ }
  return val === undefined ? null : val;
}

// Stroke icons, 24×24, drawn with currentColor. Hand-drawn versions come with step 3.
const PATHS = {
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01",
  book: "M4 19V5a2 2 0 0 1 2-2h14v14H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h14M9 7h7",
  library: "M5 4v16M10 4v16M15 6l4 14M3 20h18",
  ranking: "M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5L12 16.2 7 19l1.1-5.5L4 9.7 9.6 9z",
  orders: "M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h2a2.5 2.5 0 0 1 0 5h-2.3M9 3v2M13 3v2",
  signOut: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11"
};

export function icon(name, cls) {
  const d = PATHS[name] || PATHS.orders;
  return '<svg viewBox="0 0 24 24" aria-hidden="true"' + (cls ? ' class="' + cls + '"' : "") + '><path d="' + d + '"></path></svg>';
}

// Short message at the bottom of the screen.
let toastTimer = 0;
export function toast(msg) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
}

// A database or network error → Polish text. Looks for a known code (NO_PROFILE, 23503, …) in the message.
export function errorText(e) {
  const m = String((e && (e.code || e.message)) || e || "");
  const code = (m.match(/\b(NOT_SIGNED_IN|NO_PROFILE|FORBIDDEN|NOT_FOUND|BAD_TRANSITION|READ_ONLY|BAD_PANTRY_ITEM|NO_HOUSEHOLD|23503)\b/) || [])[1];
  if (code) return t("err_" + code);
  if (/fetch|network/i.test(m)) return t("toast_not_saved");
  return t("err_generic");
}
