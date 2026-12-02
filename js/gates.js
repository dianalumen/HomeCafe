// Full-screen gates shown instead of the app, all on cobalt: sign in, password recovery,
// "no access" (account without a role) and the boot error screens. There is no sign-up:
// accounts come from Kitchen and roles are set by hand in cafe_profiles.
import { t } from "./i18n.js";
import { $, esc } from "./ui.js";

let ctx = null; // { backend, onSignedIn(user), signOut() }
let authState = { email: "", err: "", note: "" };

export function initGates(c) { ctx = c; }

function show(html) {
  document.body.classList.add("gate");
  $("app").hidden = true;
  $("tabbar").hidden = true;
  $("gate").hidden = false;
  $("gate").innerHTML = '<div class="app"><div class="gate">' + html + "</div></div>";
  const first = $("gate").querySelector("[autofocus]");
  if (first && matchMedia("(hover: hover)").matches) first.focus();
}

export function hideGates() {
  document.body.classList.remove("gate");
  $("gate").hidden = true;
  $("gate").innerHTML = "";
  $("app").hidden = false;
  $("tabbar").hidden = false;
}

const msgs = (err, note) =>
  (err ? '<div class="msg" role="alert">' + esc(err) + "</div>" : "") +
  (note ? '<div class="msg ok" role="status">' + esc(note) + "</div>" : "");

// "Witaj w / naszej / kawiarni!": three lines in mixed sizes, the last one handwritten.
// data-slot="doodle-cup" is the place for the step 3 illustration (cup with a splash).
const hero = () =>
  '<div class="hero rise" data-slot="doodle-cup">' +
  '<span class="h1">' + esc(t("hero_1")) + '</span><span class="h2">' + esc(t("hero_2")) + '</span><span class="h3 hand">' + esc(t("hero_3")) + "</span></div>";

function busy(btn) {
  btn.disabled = true;
  btn.dataset.label = btn.textContent;
  btn.textContent = t("working");
}

// ---------------------------------------------------------------------------
// Sign in
// ---------------------------------------------------------------------------
export function authGate(err = "", note = "") {
  authState = { ...authState, err, note };
  show(
    hero() +
    '<p class="lead rise" style="--d:80ms">' + esc(t("app_tagline")) + "</p>" +
    msgs(err, note) +
    '<form class="rise" style="--d:120ms" novalidate>' +
    '<div><label class="lbl" for="au-mail">' + esc(t("auth_email")) + '</label><input class="fld" id="au-mail" name="email" type="email" autocomplete="username" inputmode="email" autocapitalize="off" spellcheck="false" placeholder="' + esc(t("auth_email_ph")) + '" value="' + esc(authState.email) + '"' + (authState.email ? "" : " autofocus") + "></div>" +
    '<div><label class="lbl" for="au-pass">' + esc(t("auth_password")) + '</label><input class="fld" id="au-pass" name="password" type="password" autocomplete="current-password" placeholder="••••••••"' + (authState.email ? " autofocus" : "") + "></div>" +
    '<button class="btn on-cobalt wide" type="submit">' + esc(t("auth_signin")) + "</button></form>" +
    '<button type="button" class="link" data-forgot>' + esc(t("auth_forgot")) + "</button>" +
    '<button type="button" class="link soft" data-demo>' + esc(t("demo_open")) + "</button>"
  );
  const g = $("gate");
  g.querySelector("[data-demo]").addEventListener("click", () => { location.href = location.pathname + "?demo"; });
  g.querySelector("[data-forgot]").addEventListener("click", (e) => sendReset(e.currentTarget));
  g.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); submitAuth(e.target); });
}

async function submitAuth(form) {
  const email = form.email.value.trim();
  const password = form.password.value;
  authState.email = email;
  if (!email || !password) return authGate(t("auth_err_fill"));
  busy(form.querySelector("[type=submit]"));
  try {
    const res = await ctx.backend.signIn(email, password);
    if (res.error) throw res.error;
    await ctx.onSignedIn(res.data.session.user);
  } catch (e) {
    authGate(authError(e));
  }
}

async function sendReset(btn) {
  const email = $("au-mail").value.trim();
  authState.email = email;
  if (!email) return authGate(t("auth_err_email"));
  busy(btn);
  const { error } = await ctx.backend.sendReset(email);
  if (error) return authGate(authError(error));
  authGate("", t("auth_reset_sent"));
}

// Supabase Auth messages → Polish.
export function authError(e) {
  const m = String((e && e.message) || e || "").toLowerCase();
  if ((e && e.status === 429) || m.includes("rate limit")) return t("auth_err_rate");
  if (m.includes("invalid login")) return t("auth_err_login");
  if (m.includes("not confirmed")) return t("auth_err_unconfirmed");
  if (m.includes("weak") || m.includes("at least")) return t("auth_err_weak");
  if (m.includes("expired") || m.includes("otp")) return t("auth_err_link");
  if (m.includes("fetch") || m.includes("network")) return t("toast_not_saved");
  return t("err_generic");
}

// ---------------------------------------------------------------------------
// Password recovery: the e-mail link signs the user in with a PASSWORD_RECOVERY event
// ---------------------------------------------------------------------------
export function resetGate(err = "") {
  show(
    '<div class="hero small rise"><span class="h2">' + esc(t("auth_reset_title")) + "</span></div>" +
    '<p class="lead">' + esc(t("auth_reset_lead")) + "</p>" + msgs(err) +
    '<form novalidate><div><label class="lbl" for="np-pass">' + esc(t("auth_password_new")) + '</label><input class="fld" id="np-pass" name="password" type="password" autocomplete="new-password" placeholder="' + esc(t("auth_password_hint")) + '" autofocus></div>' +
    '<button class="btn on-cobalt wide" type="submit">' + esc(t("auth_reset_save")) + "</button></form>"
  );
  $("gate").querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const p = e.target.password.value;
    if (p.length < 6) return resetGate(t("auth_err_short"));
    busy(e.target.querySelector("[type=submit]"));
    const { data, error } = await ctx.backend.setPassword(p);
    if (error) return resetGate(authError(error));
    await ctx.onSignedIn(data.user);
  });
}

// ---------------------------------------------------------------------------
// Signed in, but cafe_role() is null: a Kitchen account without a HomeCafe profile
// ---------------------------------------------------------------------------
export function noAccessGate(user) {
  show(
    '<div class="hero small rise" data-slot="doodle-cup"><span class="h2">' + esc(t("noaccess_title")) + "</span></div>" +
    '<p class="lead">' + esc(t("noaccess_lead")) + "</p>" +
    (user && user.email ? '<p class="who">' + esc(t("noaccess_who", { email: user.email })) + "</p>" : "") +
    '<button type="button" class="btn on-cobalt wide" data-signout>' + esc(t("signout")) + "</button>"
  );
  $("gate").querySelector("[data-signout]").addEventListener("click", () => ctx.signOut());
}

// ---------------------------------------------------------------------------
// Boot errors
// ---------------------------------------------------------------------------
export function errorGate(kind, detail = "") {
  // kind: "setup" (no config.js), "offline" (supabase-js could not load), "db" (the role check failed)
  show(
    '<div class="hero small rise"><span class="h2">' + esc(t("boot_" + kind + "_title")) + "</span></div>" +
    '<p class="lead">' + esc(t("boot_" + kind + "_lead")) + "</p>" + msgs(detail) +
    (kind !== "setup" ? '<button type="button" class="btn on-cobalt wide" data-retry>' + esc(t("retry")) + "</button>" : "") +
    (kind === "db" ? '<button type="button" class="link" data-signout>' + esc(t("signout")) + "</button>" : "") +
    '<button type="button" class="link soft" data-demo>' + esc(t("demo_open")) + "</button>"
  );
  const g = $("gate");
  const retry = g.querySelector("[data-retry]");
  if (retry) retry.addEventListener("click", () => location.reload());
  const so = g.querySelector("[data-signout]");
  if (so) so.addEventListener("click", () => ctx && ctx.signOut());
  g.querySelector("[data-demo]").addEventListener("click", () => { location.href = location.pathname + "?demo"; });
}
