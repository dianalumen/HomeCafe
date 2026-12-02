// Guest: the advent calendar. 24 windows, the future ones closed, today's one pulses and invites.
// "Today" is decided by the database (cafe_today()), not by the phone. Opening plays a door
// animation and then the glass draws itself (js/guest/drink.js). After 24 Dec: "Napój dnia", no grid.
import { t } from "../i18n.js";
import { esc, errorText } from "../ui.js";
import { go } from "../shared/router.js";
import { renderGlass, startSnow, fillSlots, reducedMotion } from "../shared/drawing/index.js";
import * as data from "../shared/drinks.js";
import { guestCss, cobaltHead, dayLabel, loadFailed } from "./ui.js";
import { showDrink } from "./drink.js";

let snow = null;
const stopSnow = () => { if (snow) snow.stop(); snow = null; };

function cell(n, state, drink, rating) {
  const label = {
    future: t("guest.win_closed", { n }),
    today: t("guest.win_today", { n }),
    wait: t("guest.win_wait", { n }),
    open: t("guest.win_open", { n, name: drink ? drink.name : "" }),
    empty: t("guest.win_empty", { n })
  }[state];
  const inside = state === "open" ? '<span class="gwin-in" data-glass></span>' : "";
  const stars = state === "open" && rating ? '<span class="gwin-r" aria-hidden="true">' + rating + "</span>" : "";
  return '<li><button type="button" class="gwin" data-state="' + state + '" data-n="' + n + '"' + (drink ? ' data-day="' + esc(drink.day_id) + '"' : "") +
    ((state === "future" || state === "empty" || state === "wait") ? ' aria-disabled="true"' : "") + ' aria-label="' + esc(label) + '">' +
    inside + '<span class="gwin-door"><span class="gwin-num hand">' + n + "</span></span>" + stars + "</button></li>";
}

export default {
  async mount(root) {
    guestCss();
    const head = cobaltHead({ kicker: t("calendar_kicker"), title: t("calendar_title"), accent: t("calendar_accent") });
    root.innerHTML = head + '<p class="rk-load" role="status">' + esc(t("guest.loading")) + "</p>";
    const loading = root.querySelector(".rk-load");
    stopSnow();
    snow = startSnow(root.querySelector(".guest-snow"), { density: 1.3 });
    let today, drinks, mine;
    try {
      [today, drinks, mine] = await Promise.all([data.today(), data.drinks(), data.myRatings()]);
    } catch (e) {
      console.warn(e);
      if (loading.isConnected) loadFailed(root, head, errorText(e), () => this.mount(root));
      return;
    }
    if (!loading.isConnected) return; // the user already went to another screen
    drinks = drinks.filter((d) => d.date <= today); // the database sends no more, this is a second lock
    const byDate = new Map(drinks.map((d) => [d.date, d]));

    if (data.phase(today) === "cafe") { await cafeDay(root, byDate.get(today)); return; }

    const tp = data.parseDay(today);
    const todayState = tp.m === 12 ? data.windowState(tp.d, today, byDate) : "future";
    root.innerHTML = head +
      (todayState === "future" ? "" : '<p class="gcal-hint rise" style="--d:80ms" role="status">' + esc(t(todayState === "today" ? "guest.today_hint" : "guest.today_wait")) + "</p>") +
      '<ol class="gcal rise" style="--d:140ms" aria-label="' + esc(t("calendar_title")) + '">' +
      Array.from({ length: 24 }, (_, i) => {
        const n = i + 1, date = data.parseDay(today).y + "-12-" + String(n).padStart(2, "0");
        const st = data.windowState(n, today, byDate), d = byDate.get(date);
        return cell(n, st, d, d && mine.get(d.day_id) ? mine.get(d.day_id).cups : 0);
      }).join("") + "</ol>";
    stopSnow();
    snow = startSnow(root.querySelector(".guest-snow"), { density: 1.3 });
    const byId = new Map(drinks.map((d) => [d.day_id, d]));
    root.querySelectorAll('.gwin[data-state="open"] [data-glass]').forEach((el) => {
      const d = byId.get(el.closest(".gwin").dataset.day);
      if (d) renderGlass(el, { layers: d.layers, is_cold: d.is_cold, seed: data.seedOf(d) });
    });

    root.querySelector(".gcal").onclick = async (e) => {
      const b = e.target.closest(".gwin");
      if (!b) return;
      const st = b.dataset.state;
      if (st === "future" || st === "empty" || st === "wait") { b.classList.remove("nudge"); void b.offsetWidth; b.classList.add("nudge"); return; }
      if (st === "today" && !reducedMotion() && !(await data.wasOpened(b.dataset.day))) {
        b.classList.add("opening");
        await new Promise((r) => setTimeout(r, 650));
      }
      go("drink", b.dataset.day);
    };
  },
  unmount() { stopSnow(); }
};

// After 24 Dec: only today's drink, no grid.
async function cafeDay(root, drink) {
  if (!drink) {
    root.innerHTML = cobaltHead({ kicker: t("guest.cafe_kicker"), title: t("guest.cafe_title"), accent: t("guest.cafe_accent") }) +
      '<section class="empty rise"><div class="slot" data-slot="cup" aria-hidden="true"></div><p>' + esc(t("guest.cafe_none")) + "</p></section>";
    stopSnow();
    snow = startSnow(root.querySelector(".guest-snow"), { density: 1.3 });
    fillSlots(root);
    return;
  }
  stopSnow();
  root.innerHTML = cobaltHead({ kicker: dayLabel(drink.date), title: t("guest.cafe_title"), accent: t("guest.cafe_accent") }) + '<div class="gcafe"></div>';
  snow = startSnow(root.querySelector(".guest-snow"), { density: 1.3 });
  const animate = !(await data.wasOpened(drink.day_id));
  data.markOpened(drink.day_id);
  await showDrink(root.querySelector(".gcafe"), drink, { animate, kicker: dayLabel(drink.date) });
}
