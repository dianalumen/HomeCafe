// Barista: add or edit one ingredient. Route: #ingredient/<id> or #ingredient/new.
// The layer color has a live preview: a small glass filled with the crayon hatching of that color.
// The pantry link is read-only on the Kitchen side (decision D-03): we only pick an id from pantry_items.
import { t, fmtNum } from "../i18n.js";
import { esc, toast } from "../ui.js";
import { go } from "../shared/router.js";
import { glassSVG } from "../shared/drawing/index.js";
import { getData, baristaError } from "./data.js";
import { CATEGORIES, UNITS, validateIngredient, parseNum, pantryHas } from "./logic.js";
import { frame, detailHead, loadingBlock, errorBlock, paintSlots, options, categoryLabel, busy } from "./kit.js";

// Pen-and-crayon colors that read well on cream, one per kind of drink.
export const PALETTE = ["#3B2416", "#6B4226", "#8A5A3B", "#C98A3E", "#E8C27A", "#EFE6D8", "#FBF7EF", "#6E8B3D", "#A9C27A", "#C9DCE6", "#DCE8DD", "#D9792B", "#B8574A", "#8E6AA8"];
const DEFAULT = { name: "", category: "base", color_hex: "#6B4226", kcal_per_100: "0", unit: "ml", pantry_item_id: "" };

const form = (f, pantry, isNew) =>
  '<form class="form" id="f" novalidate>' +
  '<div class="field"><label class="lbl" for="f-name">' + esc(t("barista.f_name")) + '</label><input class="fld" id="f-name" name="name" maxlength="60" autocomplete="off" value="' + esc(f.name) + '" placeholder="' + esc(t("barista.f_name_ph")) + '"></div>' +
  '<div class="field"><span class="lbl" id="l-cat">' + esc(t("barista.f_category")) + '</span><div class="chipset" role="radiogroup" aria-labelledby="l-cat">' +
  CATEGORIES.map((c) => '<label class="pick"><input type="radio" name="category" value="' + c + '"' + (f.category === c ? " checked" : "") + "><span>" + esc(categoryLabel(c)) + "</span></label>").join("") + "</div></div>" +
  '<div class="row2"><div class="field"><span class="lbl" id="l-unit">' + esc(t("barista.f_unit")) + '</span><div class="chipset" role="radiogroup" aria-labelledby="l-unit">' +
  UNITS.map((u) => '<label class="pick"><input type="radio" name="unit" value="' + u + '"' + (f.unit === u ? " checked" : "") + "><span>" + esc(t("barista.unit_" + u)) + "</span></label>").join("") + "</div></div>" +
  '<div class="field"><label class="lbl" for="f-kcal" id="l-kcal">' + esc(t("barista.f_kcal", { unit: t("barista.unit_" + f.unit + "_100") })) + '</label><input class="fld" id="f-kcal" name="kcal_per_100" inputmode="decimal" autocomplete="off" value="' + esc(f.kcal_per_100) + '"></div></div>' +
  '<div class="field"><span class="lbl">' + esc(t("barista.f_color")) + '</span><div class="colorrow"><div class="swatch-glass" id="prev" aria-hidden="true"></div><div class="colors">' +
  '<div class="palette" role="radiogroup" aria-label="' + esc(t("barista.f_color")) + '">' +
  PALETTE.map((c) => '<label class="sw"><input type="radio" name="color" value="' + c + '"' + (f.color_hex.toLowerCase() === c.toLowerCase() ? " checked" : "") + '><span style="background:' + c + '"><span class="sr">' + c + "</span></span></label>").join("") + "</div>" +
  '<label class="own"><span>' + esc(t("barista.f_color_own")) + '</span><input type="color" id="f-color" value="' + esc(f.color_hex) + '"></label></div></div>' +
  '<p class="hint">' + esc(t("barista.f_color_hint")) + "</p></div>" +
  '<div class="field"><label class="lbl" for="f-pantry">' + esc(t("barista.f_pantry")) + '</label><select class="fld" id="f-pantry" name="pantry_item_id">' +
  '<option value="">' + esc(t("barista.f_pantry_none")) + "</option>" +
  options(pantry.map((p) => ({ value: p.id, label: p.name + (p.amount == null ? "" : " · " + fmtNum(p.amount) + " " + (p.unit || "")) + (pantryHas(p) ? "" : " · " + t("barista.pantry_out")) })), f.pantry_item_id) +
  '</select><p class="hint">' + esc(t("barista.f_pantry_hint")) + "</p></div>" +
  '<div class="msg" id="err" role="alert" hidden></div>' +
  '<div class="actions"><button type="submit" class="btn">' + esc(t(isNew ? "barista.add_ingredient" : "barista.save")) + "</button>" +
  (isNew ? "" : '<button type="button" class="btn ghost danger" data-act="delete">' + esc(t("barista.delete")) + "</button>") + "</div></form>";

export default {
  tab: false,
  mount(root, params) {
    const id = params[0];
    const isNew = !id || id === "new";
    const el = frame(root);
    el.innerHTML = detailHead({ backTo: "recipes/ingredients", kicker: t("barista.ingredients_kicker"), title: t(isNew ? "barista.new_ingredient" : "barista.edit_ingredient") }) +
      '<div id="body">' + loadingBlock() + "</div>";
    paintSlots(el);
    const body = el.querySelector("#body");
    let alive = true;
    this._stop = () => { alive = false; };

    const start = async () => {
      let snap, pantry = [];
      try {
        const data = getData();
        snap = await data.load();
        try { pantry = await data.pantry(); } catch (e) { console.warn("Pantry not loaded", e); } // linking is optional
      } catch (e) {
        console.warn(e);
        if (alive) body.innerHTML = errorBlock(baristaError(e));
        return;
      }
      if (!alive || !body.isConnected) return;
      const found = isNew ? null : snap.ingById[id];
      if (!isNew && !found) { toast(t("err_NOT_FOUND")); go("recipes/ingredients"); return; }
      const f = found ? { ...found, kcal_per_100: String(found.kcal_per_100).replace(".", ","), pantry_item_id: found.pantry_item_id || "" } : { ...DEFAULT };
      body.innerHTML = form(f, pantry, isNew);
      const q = (s) => body.querySelector(s);
      const read = () => ({
        name: q("#f-name").value, category: q("[name=category]:checked").value, unit: q("[name=unit]:checked").value,
        kcal_per_100: q("#f-kcal").value, color_hex: q("#f-color").value, pantry_item_id: q("#f-pantry").value
      });
      const preview = () => { q("#prev").innerHTML = glassSVG({ layers: [{ color_hex: q("#f-color").value, share: 1 }], is_cold: false, seed: 5 }); };
      preview();
      // Ice has no layer: the color is still stored, but tell it.
      body.addEventListener("input", (e) => {
        if (e.target.name === "color") { q("#f-color").value = e.target.value; preview(); }
        if (e.target.id === "f-color") { body.querySelectorAll("[name=color]").forEach((r) => { r.checked = r.value.toLowerCase() === e.target.value.toLowerCase(); }); preview(); }
        if (e.target.name === "unit") q("#l-kcal").textContent = t("barista.f_kcal", { unit: t("barista.unit_" + e.target.value + "_100") });
      });
      body.addEventListener("change", (e) => {
        if (e.target.name === "color") { q("#f-color").value = e.target.value; preview(); }
        if (e.target.name === "unit") q("#l-kcal").textContent = t("barista.f_kcal", { unit: t("barista.unit_" + e.target.value + "_100") });
      });
      const showErr = (msg) => { const m = q("#err"); m.hidden = !msg; m.textContent = msg || ""; if (msg) m.scrollIntoView({ block: "nearest" }); };
      q("#f").addEventListener("submit", async (e) => {
        e.preventDefault();
        const v = read();
        const bad = validateIngredient(v);
        if (bad) { showErr(t(bad)); return; }
        showErr("");
        const row = { ...v, id: found && found.id, kcal_per_100: parseNum(v.kcal_per_100) };
        let message = "";
        const ok = await busy(q("[type=submit]"), () => getData().saveIngredient(row), (err) => { message = baristaError(err, "ingredient"); return message; });
        if (ok) { toast(t(isNew ? "barista.added_ingredient" : "barista.saved")); go("recipes/ingredients"); }
        else showErr(message);
      });
      body.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-act='delete']");
        if (!b) return;
        if (!b.dataset.sure) {
          b.dataset.sure = "1"; b.textContent = t("barista.delete_sure");
          setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = t("barista.delete"); } }, 4000);
          return;
        }
        let message = "";
        const ok = await busy(b, () => getData().deleteIngredient(found.id), (err) => { message = err && /23503/.test(String(err.code || err.message)) ? t("barista.err_ingredient_used") : baristaError(err); return message; });
        if (ok) { toast(t("barista.deleted")); go("recipes/ingredients"); }
        else showErr(message);
      });
    };
    body.addEventListener("click", (e) => { if (e.target.closest("[data-act='retry']")) { body.innerHTML = loadingBlock(); paintSlots(body); start(); } });
    start();
  },
  unmount() { if (this._stop) this._stop(); }
};
