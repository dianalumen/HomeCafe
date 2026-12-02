// barista: orders screen. Empty state until step 4; replace mount() with the real screen.
import { t } from "../i18n.js";
import { emptyScreen } from "../shared/screen.js";

export default {
  mount(root) {
    root.innerHTML = emptyScreen({
      kicker: t("orders_kicker"), title: t("orders_title"), accent: t("orders_accent"), text: t("orders_empty_barista"), slot: "cup"
    });
  }
};
