// guest: library screen. Empty state until step 5; replace mount() with the real screen.
import { t } from "../i18n.js";
import { emptyScreen } from "../shared/screen.js";

export default {
  mount(root) {
    root.innerHTML = emptyScreen({
      kicker: t("library_kicker"), title: t("library_title"), accent: t("library_accent"), text: t("library_empty"), slot: "glass"
    });
  }
};
