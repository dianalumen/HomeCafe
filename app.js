// homecafe — app entry point. Boots demo or Supabase, runs the sign-in gate, reads the role
// (cafe_role()) and starts the router with that role's screens (js/barista/* or js/guest/*).
import { t } from "./js/i18n.js";
import { $, esc, store, toast, errorText } from "./js/ui.js";
import { state } from "./js/state.js";
import { sbBackend } from "./js/backend.js";
import { demoBackend, DEMO_USER, DEMO_ROLES } from "./js/demo.js";
import { initGates, hideGates, authGate, resetGate, noAccessGate, errorGate, authError } from "./js/gates.js";
import { startRouter } from "./js/shared/router.js";

// One file (UMD build, ~34 KB gzip) instead of the +esm entry, which pulls 7 modules in 3 round trips.
// Must match the preload URL in index.html.
const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/dist/umd/supabase.js";

let B = null;

// ---------------------------------------------------------------------------
// Entering the app with a role
// ---------------------------------------------------------------------------
// Role screens load on demand: a guest never downloads the barista code.
const ROUTES = {
  barista: () => import("./js/barista/routes.js"),
  guest: () => import("./js/guest/routes.js")
};

async function enter(role) {
  state.role = role;
  state.backend = B; // screens reach their data through it (js/barista/data.js, js/shared/drinks.js)
  const routes = await ROUTES[role]();
  hideGates();
  paintDemoBanner();
  startRouter(role, routes);
}

// ---------------------------------------------------------------------------
// Demo banner with the role switch (demo only)
// ---------------------------------------------------------------------------
function paintDemoBanner() {
  $("banner").innerHTML = state.demo
    ? '<div class="demo" role="status"><span>' + esc(t("demo_banner")) + "</span>" +
      '<div class="seg" role="group" aria-label="' + esc(t("demo_role_label")) + '">' +
      DEMO_ROLES.map((r) => '<button type="button" data-role="' + r + '" aria-pressed="' + (state.role === r) + '">' + esc(t("role_" + r)) + "</button>").join("") +
      '</div><a class="exit" href="demo.html">' + esc(t("demo_drawings")) + "</a>" +
      '<button type="button" class="exit" data-act="demo-exit">' + esc(t("demo_exit")) + "</button></div>"
    : "";
}

// ---------------------------------------------------------------------------
// Shell actions (data-act="name")
// ---------------------------------------------------------------------------
async function signOut() {
  if (state.demo) { location.replace(location.pathname); return; }
  try { await B.signOut(); } catch (e) { console.warn(e); }
  store("tab.barista", null);
  store("tab.guest", null);
  location.replace(location.pathname);
}

document.addEventListener("click", (e) => {
  const roleBtn = e.target.closest("[data-role]");
  if (roleBtn && state.demo) {
    store("demoRole", roleBtn.dataset.role);
    enter(roleBtn.dataset.role);
    return;
  }
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  if (el.dataset.act === "signout") signOut();
  if (el.dataset.act === "demo-exit") location.replace(location.pathname);
});

window.addEventListener("online", () => { state.online = true; });
window.addEventListener("offline", () => { state.online = false; toast(t("boot_offline_title")); });

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
function loadScript(src) {
  return new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = s.onerror = () => resolve();
    document.head.appendChild(s);
  });
}

function preconnect(url) {
  try {
    const l = document.createElement("link");
    l.rel = "preconnect";
    l.href = new URL(url).origin;
    l.crossOrigin = "";
    document.head.appendChild(l);
  } catch (e) { /* bad URL: getConfig already filtered placeholders */ }
}

function getConfig() {
  const c = window.APP_CONFIG;
  return c && c.url && c.key && !/your-project|your-publishable/i.test(c.url + c.key) ? c : null;
}

// Remove auth tokens (and errors) from the address bar after an e-mail link.
function stripAuthHash() {
  if (/access_token|refresh_token|type=|error=|error_code=/.test(location.hash)) {
    history.replaceState(null, "", location.pathname + location.search);
  }
}

async function start() {
  const params = new URLSearchParams(location.search);
  if (params.has("demo")) {
    // Demo never loads config.js or supabase-js. Role: ?demo&role=guest, else the last one used.
    state.demo = true;
    state.user = DEMO_USER;
    B = demoBackend();
    const asked = params.get("role") || store("demoRole");
    const { role, displayName } = await B.loadRole(DEMO_USER, DEMO_ROLES.includes(asked) ? asked : "barista");
    state.profile = { displayName };
    await enter(role);
    return;
  }

  // config.js and supabase-js load side by side; neither waits for the other.
  const sbLoaded = loadScript(SUPABASE_JS);
  await loadScript("config.js");
  const cfg = getConfig();
  initGates({ backend: null, onSignedIn, signOut });
  if (!cfg) { errorGate("setup"); return; }
  preconnect(cfg.url); // the session check goes there next

  await sbLoaded;
  const createClient = window.supabase && window.supabase.createClient;
  if (!createClient) { errorGate("offline"); return; }

  // Own storageKey: Kitchen and HomeCafe share an origin and therefore localStorage (D-04, D-11).
  const sb = createClient(cfg.url, cfg.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "cafe.auth" }
  });
  B = sbBackend(sb);
  initGates({ backend: B, onSignedIn, signOut });

  const hash = location.hash;
  let recovering = /type=recovery/.test(hash);
  const linkError = /error_code=|error=/.test(hash) ? t("auth_err_link") : "";
  B.onAuth((event, session) => {
    if (event === "PASSWORD_RECOVERY") {
      recovering = true;
      state.user = session && session.user;
      stripAuthHash();
      resetGate();
    }
  });

  let session = null;
  try { session = await B.getSession(); }
  catch (e) { stripAuthHash(); authGate(authError(e)); return; }
  stripAuthHash();
  if (recovering && session) { state.user = session.user; resetGate(); return; }
  if (session && session.user) { await onSignedIn(session.user); return; }
  authGate(linkError);
}

// After sign-in: the role decides the view. No profile → "Brak dostępu".
async function onSignedIn(user) {
  state.user = { id: user.id, email: user.email };
  let res;
  try { res = await B.loadRole(state.user); }
  catch (e) { console.warn(e); errorGate("db", errorText(e)); return; }
  if (!res.role) { noAccessGate(state.user); return; }
  state.profile = { displayName: res.displayName };
  await enter(res.role);
}

// Service worker: only on https (GitHub Pages), never in local previews over http.
if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}

start().catch((e) => { console.error(e); errorGate("db", errorText(e)); });
