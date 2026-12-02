// barista: ranking screen. Empty state until step 4; replace mount() with the real screen.
import { t } from "../i18n.js";
import { emptyScreen } from "../shared/screen.js";

export default {
  mount(root) {
    root.innerHTML = emptyScreen({
      kicker: t("ranking_kicker"), title: t("ranking_title"), accent: t("ranking_accent"), text: t("ranking_empty"), slot: "cups"
    });
  }
};
