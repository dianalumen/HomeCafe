// barista: recipes screen. Empty state until step 4; replace mount() with the real screen.
import { t } from "../i18n.js";
import { emptyScreen } from "../shared/screen.js";

export default {
  mount(root) {
    root.innerHTML = emptyScreen({
      kicker: t("recipes_kicker"), title: t("recipes_title"), accent: t("recipes_accent"), text: t("recipes_empty"), slot: "beans"
    });
  }
};
