// Translation lookup. Polish is the only dictionary for now; English can be added as i18n/en.js.
import pl from "../i18n/pl.js";

const dict = pl;
const locale = "pl-PL";

// t("key", { n: 3 }) → string with {placeholders} filled in. Missing keys show the key itself
// so they are easy to spot.
export function t(key, vars) {
  let s = dict[key];
  if (s == null) { console.warn("Missing string:", key); return key; }
  if (Array.isArray(s)) s = s[pluralIndex(vars && vars.n)];
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? fmtVar(vars[k]) : m)) : s;
}

export function has(key) { return dict[key] != null; }
export function list(key) { return dict[key]; }

// Polish plural categories: 1 → one; 2–4 (not 12–14) → few; everything else → many.
export function pluralIndex(n) {
  n = Math.abs(Number(n) || 0);
  if (n === 1) return 0;
  const d = n % 10, h = n % 100;
  return d >= 2 && d <= 4 && (h < 12 || h > 14) ? 1 : 2;
}

function fmtVar(v) { return typeof v === "number" ? fmtNum(v) : String(v); }

// 1.5 → "1,5"; keeps at most 2 decimals.
export function fmtNum(n) {
  return Number(n).toLocaleString(locale, { maximumFractionDigits: 2 });
}

// "2026-12-02" or Date → "2 gru". Plain dates are local days, not UTC midnight.
export function fmtDay(d) {
  if (!(d instanceof Date)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) { const [y, m, day] = d.split("-").map(Number); d = new Date(y, m - 1, day); }
    else d = new Date(d);
  }
  return d.getDate() + " " + dict.months_short[d.getMonth()];
}
