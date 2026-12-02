// Barista: tabs and screens. Step 4 owns everything in js/barista/.
import calendar from "./calendar.js";
import recipes from "./recipes.js";
import ranking from "./ranking.js";
import orders from "./orders.js";

export const home = "calendar";
export const tabs = [
  { name: "calendar", icon: "calendar", label: "tab_calendar" },
  { name: "recipes", icon: "book", label: "tab_recipes" },
  { name: "ranking", icon: "ranking", label: "tab_ranking" },
  { name: "orders", icon: "orders", label: "tab_orders" }
];
export const views = { calendar, recipes, ranking, orders };
