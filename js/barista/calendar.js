// barista: calendar screen. Empty state until step 4; replace mount() with the real screen.
import { t } from "../i18n.js";
import { emptyScreen } from "../shared/screen.js";

export default {
  mount(root) {
    root.innerHTML = emptyScreen({
      kicker: t("calendar_kicker"), title: t("calendar_title"), accent: t("calendar_accent"), text: t("calendar_empty"), slot: "glass"
    });
  }
};
