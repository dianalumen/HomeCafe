// Guest: library of drunk drinks. Name, glass thumbnail, the guest's own rating and an "Order"
// button (inactive until step 6 builds the orders). The guest sees nothing else about the drink.
import { t } from "../i18n.js";
import { esc, errorText } from "../ui.js";
import { go } from "../shared/router.js";
import { screenHead, emptyScreen } from "../shared/screen.js";
import { renderGlass, renderCups, fillSlots } from "../shared/drawing/index.js";
import * as data from "../shared/drinks.js";
import { guestCss, dayLabel, loadFailed } from "./ui.js";

export default {
  async mount(root) {
    guestCss();
    const head = screenHead({ kicker: t("library_kicker"), title: t("library_title"), accent: t("library_accent") });
    root.innerHTML = head + '<p class="rk-load" role="status">' + esc(t("guest.loading")) + "</p>";
    const loading = root.querySelector(".rk-load");
    let today, drinks, mine;
    try { [today, drinks, mine] = await Promise.all([data.today(), data.drinks(), data.myRatings()]); }
    catch (e) { console.warn(e); if (loading.isConnected) loadFailed(root, head, errorText(e), () => this.mount(root)); return; }
    // drunk = days before today, plus today's drink once its window was opened
    const opened = new Set();
    for (const d of drinks) if (d.date === today && await data.wasOpened(d.day_id)) opened.add(d.day_id);
    if (!loading.isConnected) return;
    const list = drinks.filter((d) => d.date < today || opened.has(d.day_id)).reverse();
    if (!list.length) {
      root.innerHTML = emptyScreen({ kicker: t("library_kicker"), title: t("library_title"), accent: t("library_accent"), text: t("guest.lib_empty"), slot: "glass" });
      fillSlots(root);
      return;
    }
    root.innerHTML = head + '<ul class="lib rise">' + list.map((d) => {
      const r = mine.get(d.day_id);
      return '<li class="lib-item" data-day="' + esc(d.day_id) + '">' +
        '<button type="button" class="lib-open" data-open aria-label="' + esc(d.name) + '"><span class="lib-thumb" data-glass></span></button>' +
        '<div class="lib-body"><div class="lib-name hand">' + esc(d.name) + '</div><div class="lib-date">' + esc(dayLabel(d.date)) + "</div>" +
        (r ? '<div class="lib-cups" data-cups></div>' : '<div class="lib-none">' + esc(t("guest.not_rated")) + "</div>") + "</div>" +
        '<button type="button" class="btn lib-order" disabled title="' + esc(t("guest.order_soon")) + '"><span>' + esc(t("guest.order")) + '</span><small>' + esc(t("guest.order_soon")) + "</small></button></li>";
    }).join("") + "</ul>";
    const byId = new Map(list.map((d) => [d.day_id, d]));
    root.querySelectorAll(".lib-item").forEach((li) => {
      const d = byId.get(li.dataset.day), r = mine.get(d.day_id);
      renderGlass(li.querySelector("[data-glass]"), { layers: d.layers, is_cold: d.is_cold, seed: data.seedOf(d) });
      if (r) renderCups(li.querySelector("[data-cups]"), { value: r.cups, readonly: true, size: 22 });
      li.querySelector("[data-open]").onclick = () => go("drink", d.day_id);
    });
  }
};
