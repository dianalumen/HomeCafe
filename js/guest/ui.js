// Small pieces shared by the guest screens.
import { t, fmtDay } from "../i18n.js";
import { esc, icon } from "../ui.js";

// Loads js/guest/guest.css once (the styles of the guest screens live next to them).
export function guestCss() {
  if (document.getElementById("guest-css")) return;
  const l = document.createElement("link");
  l.id = "guest-css"; l.rel = "stylesheet"; l.href = new URL("./guest.css", import.meta.url).href;
  document.head.appendChild(l);
  // ?motion=reduce shows the still version where the browser cannot emulate prefers-reduced-motion
  if (new URLSearchParams(location.search).get("motion") === "reduce") document.documentElement.dataset.motion = "reduce";
}

export const dayLabel = (date) => fmtDay(date);

// Cobalt header with its own snow layer (the caller starts the snow in `.guest-snow`).
export function cobaltHead({ kicker, title, accent }) {
  return '<header class="guest-hero on-cobalt"><div class="guest-snow" aria-hidden="true"></div>' +
    '<div class="titles"><div class="kicker">' + esc(kicker) + '</div><h1 class="ttl">' + esc(title) + "</h1>" +
    (accent ? '<div class="accent hand" aria-hidden="true">' + esc(accent) + "</div>" : "") + "</div>" +
    '<button type="button" class="round" data-act="signout" aria-label="' + esc(t("signout")) + '">' + icon("signOut") + "</button></header>";
}

export function loadFailed(root, head, e, retry) {
  root.innerHTML = head + '<section class="empty"><p>' + esc(e) + '</p><button type="button" class="btn" data-retry>' + esc(t("guest.retry")) + "</button></section>";
  root.querySelector("[data-retry]").onclick = retry;
}
