// Hash router shared by both roles. A role supplies its own routes (js/barista/routes.js or
// js/guest/routes.js): { tabs, views, home }. The router knows nothing about screens.
//
// A view is { tab?, mount(root, params), update?(root), unmount?(root) }. `tab: false` hides the
// tab bar (detail screens). Navigation is by hash ("#calendar", "#recipe/123"), so it works from
// any static host.
import { $, store } from "../ui.js";
import { buildTabbar, paintTabbar } from "./nav.js";

let routes = null;  // { tabs, views, home }
let role = "";
let current = null; // { name, params, view }

// "#recipe/123" → { name: "recipe", params: ["123"] }; unknown screens give name: null.
export function parseHash(hash, views) {
  const [name, ...params] = String(hash).replace(/^#\/?/, "").split("/").filter(Boolean);
  return { name: Object.prototype.hasOwnProperty.call(views, name) ? name : null, params };
}

export function go(name, ...params) {
  const hash = "#" + [name, ...params].join("/");
  if (location.hash === hash) render();
  else location.hash = hash;
}

export function currentRoute() { return current; }

export function startRouter(roleName, r) {
  if (current && current.view.unmount) current.view.unmount($("view"));
  current = null;
  role = roleName;
  routes = r;
  buildTabbar(r.tabs, go);
  render();
}

window.addEventListener("hashchange", () => { if (routes) render(); });

function render() {
  const r = parseHash(location.hash, routes.views);
  if (!r.name) {
    const last = store("tab." + role);
    r.name = routes.tabs.some((x) => x.name === last) ? last : routes.home;
    history.replaceState(null, "", location.pathname + location.search + "#" + r.name);
  }
  const view = routes.views[r.name];
  const prev = current;
  current = { name: r.name, params: r.params, view };
  if (routes.tabs.some((x) => x.name === r.name)) store("tab." + role, r.name);
  const root = $("view");
  if (prev && prev.view.unmount) prev.view.unmount(root);
  root.className = "view" + (prev && prev.name !== r.name ? " enter" : "");
  root.innerHTML = "";
  view.mount(root, r.params);
  document.body.classList.toggle("no-tabbar", view.tab === false);
  paintTabbar(r.name);
  if (prev && prev.name !== r.name) window.scrollTo(0, 0);
}
