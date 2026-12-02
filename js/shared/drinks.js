// Drinks and ratings for the screens that show them (guest calendar, drink, library, and the
// ranking of both roles). One place, so the guest never reads anything but these two sources:
//   - the RPC cafe_guest_drinks()  → name, date, is_cold, layers [{color_hex, share}] (no recipe)
//   - the table cafe_ratings        → cups and comment (RLS: both roles read, the guest writes own)
// Never the recipe or ingredient tables (tests/guest.html greps for them). "Today" comes from the database
// (cafe_today(), Europe/Warsaw), never from the phone's clock.
import { state } from "../state.js";
import { store } from "../ui.js";

const must = async (p) => { const r = await p; if (r.error) throw r.error; return r.data; };
const demo = () => import("../guest/demo-data.js");
const sb = () => state.backend.sb;

// "2026-12-07" (date from the database).
export async function today() {
  if (state.demo) return (await demo()).TODAY;
  const d = await must(sb().rpc("cafe_today"));
  return String(d).slice(0, 10);
}

// [{ day_id, date, name, is_cold, layers }] sorted by date. Broken layers become [] (empty glass).
export async function drinks() {
  const rows = state.demo ? (await demo()).DRINKS : await must(sb().rpc("cafe_guest_drinks"));
  return (rows || [])
    .map((r) => ({ day_id: r.day_id, date: String(r.date).slice(0, 10), name: String(r.name || ""), is_cold: !!r.is_cold, layers: Array.isArray(r.layers) ? r.layers : [] }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// Every rating the user may read: [{ day_id, user_id, cups_layered, cups_mixed, comment }]
// (two ratings, 1-5 cups each, either may be null but not both).
export async function ratings() {
  if (state.demo) return (await demo()).RATINGS.map((r) => ({ ...r }));
  return (await must(sb().from("cafe_ratings").select("day_id,user_id,cups_layered,cups_mixed,comment"))) || [];
}

// The guest's own ratings as a Map day_id → { layered, mixed, comment } (layered/mixed: 1-5 or null).
export async function myRatings() {
  const uid = state.user && state.user.id;
  return new Map((await ratings()).filter((r) => r.user_id === uid).map((r) => [r.day_id, { layered: r.cups_layered || null, mixed: r.cups_mixed || null, comment: r.comment || "" }]));
}

// One rating per drink: insert or edit. Only the guest's own row (the database checks it too).
// cups = { layered, mixed }: 1-5 or null, at least one of them.
const cup = (v) => { const n = Math.round(Number(v)); return n >= 1 && n <= 5 ? n : null; };
export async function saveRating(dayId, cups, comment) {
  const layered = cup(cups.layered), mixed = cup(cups.mixed);
  if (layered == null && mixed == null) throw new Error("BAD_CUPS");
  if ((cups.layered != null && layered == null) || (cups.mixed != null && mixed == null)) throw new Error("BAD_CUPS");
  comment = String(comment || "").trim().slice(0, 500);
  if (state.demo) {
    const d = await demo();
    const row = d.RATINGS.find((r) => r.day_id === dayId && r.user_id === state.user.id);
    if (row) { row.cups_layered = layered; row.cups_mixed = mixed; row.comment = comment; }
    else d.RATINGS.push({ day_id: dayId, user_id: state.user.id, cups_layered: layered, cups_mixed: mixed, comment });
    return;
  }
  await must(sb().from("cafe_ratings").upsert(
    { day_id: dayId, user_id: state.user.id, cups_layered: layered, cups_mixed: mixed, comment: comment || null },
    { onConflict: "day_id,user_id" }));
}

// "Opened" windows: only decides whether the opening animation plays. Kept on this device;
// in ?demo only in memory, so the preview can be replayed by reloading.
const mem = new Set();
const key = (id) => "opened." + id;
export async function wasOpened(dayId) {
  if (state.demo) return (await demo()).OPENED.has(dayId) || mem.has(dayId);
  return store(key(dayId)) === "1";
}
export function markOpened(dayId) {
  if (state.demo) mem.add(dayId);
  else store(key(dayId), "1");
}

// Pure helpers (tested in tests/guest.html).

// "2026-12-07" → { y, m, d }
export function parseDay(s) {
  const [y, m, d] = String(s).split("-").map(Number);
  return { y, m, d };
}

// Which calendar to show for the database's today: the 24-window advent grid (Nov–24 Dec, the
// grid is closed until 1 Dec) or the everyday "Napój dnia" (after 24 Dec, and the rest of the year).
export function phase(todayStr) {
  const { m, d } = parseDay(todayStr);
  return (m === 12 && d <= 24) || m === 11 ? "advent" : "cafe";
}

// State of window n (1..24) for today's date and the drinks by date.
//   future: closed · today: today's drink is ready · wait: today but nothing assigned yet
//   open: a past day with a drink · empty: a past day without a drink
export function windowState(n, todayStr, drinkByDate) {
  const t = parseDay(todayStr);
  const date = t.y + "-12-" + String(n).padStart(2, "0");
  if (t.m === 11) return "future";
  const past = date < todayStr, isToday = date === todayStr;
  if (!past && !isToday) return "future";
  const has = drinkByDate.has(date);
  if (isToday) return has ? "today" : "wait";
  return has ? "open" : "empty";
}

// A stable number per drink for the drawings (the same drink is always drawn the same way).
export const seedOf = (d) => (Number(String(d.date).replace(/-/g, "")) % 100000) + 1;
