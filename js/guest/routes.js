// Guest: tabs and screens. Step 5 owns everything in js/guest/.
import calendar from "./calendar.js";
import library from "./library.js";
import ranking from "./ranking.js";
import orders from "./orders.js";
import drink from "./drink.js";

export const home = "calendar";
export const tabs = [
  { name: "calendar", icon: "calendar", label: "tab_calendar" },
  { name: "library", icon: "library", label: "tab_library" },
  { name: "ranking", icon: "ranking", label: "tab_ranking" },
  { name: "orders", icon: "orders", label: "tab_orders" }
];
export const views = { calendar, library, ranking, orders, drink };
