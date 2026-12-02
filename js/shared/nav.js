// Bottom navigation, built from the tabs of the current role: [{ name, icon, label }].
import { t } from "../i18n.js";
import { $, esc, icon } from "../ui.js";

export function buildTabbar(tabs, go) {
  const bar = $("tabbar");
  bar.innerHTML = '<nav aria-label="' + esc(t("tabs_label")) + '">' +
    tabs.map((x) =>
      '<button type="button" data-tab="' + esc(x.name) + '">' + icon(x.icon) + "<span>" + esc(t(x.label)) + "</span></button>").join("") +
    "</nav>";
  bar.onclick = (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) go(b.dataset.tab);
  };
}

export function paintTabbar(name) {
  document.querySelectorAll("#tabbar [data-tab]").forEach((b) => {
    if (b.dataset.tab === name) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
}
