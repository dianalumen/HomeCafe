// Shared building blocks for screens: the big header (kicker, title with a handwritten accent,
// account button) and the empty state. Steps 4 and 5 replace the empty state with real content
// and keep using screenHead() so every screen looks the same.
import { t } from "../i18n.js";
import { esc, icon } from "../ui.js";

// kicker: small line above; title: the big word; accent: handwritten words under it, slightly offset.
export function screenHead({ kicker = "", title, accent = "" }) {
  return '<header class="screen-head">' +
    '<div class="titles">' +
    (kicker ? '<div class="kicker">' + esc(kicker) + "</div>" : "") +
    '<h1 class="ttl">' + esc(title) + "</h1>" +
    (accent ? '<div class="accent hand" aria-hidden="true">' + esc(accent) + "</div>" : "") +
    "</div>" +
    '<button type="button" class="round" data-act="signout" aria-label="' + esc(t("signout")) + '">' + icon("signOut") + "</button>" +
    "</header>";
}

// An empty screen with a reserved spot for a doodle. slot: name of the future illustration.
export function emptyScreen({ kicker, title, accent, text, slot = "doodle-cup" }) {
  return screenHead({ kicker, title, accent }) +
    '<section class="empty rise" style="--d:60ms">' +
    '<div class="slot" data-slot="' + esc(slot) + '" aria-hidden="true"></div>' +
    '<p>' + esc(text) + "</p></section>";
}
