// Barista: tabs and screens. Step 4 owns everything in js/barista/.
// Detail screens (day, recipe, ingredient, plan) are views that are not tabs: they hide the tab bar.
import calendar from "./calendar.js";
import recipes from "./recipes.js";
import ranking from "./ranking.js";
import orders from "./orders.js";
import day from "./day.js";
import recipe from "./recipe.js";
import ingredient from "./ingredient.js";
import plan from "./plan.js";

// The barista stylesheet belongs to this role, so it is loaded here (not from index.html, which
// the guest screens share). Awaiting it means no screen is ever painted unstyled.
await new Promise((resolve) => {
  const href = new URL("barista.css", import.meta.url).href;
  if (document.querySelector('link[href="' + href + '"]')) return resolve();
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = href;
  l.onload = l.onerror = () => resolve();
  document.head.appendChild(l);
});

export const home = "calendar";
export const tabs = [
  { name: "calendar", icon: "calendar", label: "tab_calendar" },
  { name: "recipes", icon: "book", label: "tab_recipes" },
  { name: "ranking", icon: "ranking", label: "tab_ranking" },
  { name: "orders", icon: "orders", label: "tab_orders" }
];
export const views = { calendar, recipes, ranking, orders, day, recipe, ingredient, plan };
