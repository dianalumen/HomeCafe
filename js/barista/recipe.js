// Barista: recipe editor. Route: #recipe/<id> or #recipe/new.
// Layers are listed in pouring order, the first row is the bottom of the glass. The glass and the
// kcal update on every change. Existing rows keep their id (they are updated in place on save).
import { t, fmtNum } from "../i18n.js";
import { esc, toast } from "../ui.js";
import { go } from "../shared/router.js";
import { glassSVG } from "../shared/drawing/index.js";
import { getData, baristaError } from "./data.js";
import { DRINK_TYPES, validateRecipe, parseNum, layersOf, kcalOf, move, nameKey, guessIngredient, amountOf } from "./logic.js";
import { frame, detailHead, loadingBlock, errorBlock, paintSlots, typeLabel, svgIcon, ICON, busy } from "./kit.js";

export default {
  tab: false,
  mount(root, params) {
    const id = params[0];
    const isNew = !id || id === "new";
    const el = frame(root);
    el.innerHTML = detailHead({ backTo: "recipes", kicker: t("recipes_kicker"), title: t(isNew ? "barista.new_recipe" : "barista.edit_recipe") }) +
      '<div id="body">' + loadingBlock() + "</div>";
    paintSlots(el);
    const body = el.querySelector("#body");
    let alive = true;
    this._stop = () => { alive = false; };

    const start = async () => {
      let snap;
      try { snap = await getData().load(); }
      catch (e) { console.warn(e); if (alive) body.innerHTML = errorBlock(baristaError(e)); return; }
      if (!alive || !body.isConnected) return;
      const found = isNew ? null : snap.recipeById[id];
      if (!isNew && !found) { toast(t("err_NOT_FOUND")); go("recipes"); return; }
      const ings = snap.ingredients.slice().sort((a, b) => a.name.localeCompare(b.name, "pl"));
      const S = found
        ? { name: found.name, drink_type: found.drink_type, is_cold: found.is_cold, notes: found.notes || "",
            items: (snap.itemsByRecipe[found.id] || []).map((x) => ({ id: x.id, name: (snap.ingById[x.ingredient_id] || {}).name || "", amount: x.amount == null ? "" : String(x.amount).replace(".", ",") })) }
        : { name: "", drink_type: "coffee", is_cold: false, notes: "", items: [] };

      // The name typed in a row is matched to the library (case and spaces ignored). A name that is not
      // there yet becomes a new ingredient on save, with a category and color guessed from the name.
      const byKey = Object.fromEntries(snap.ingredients.map((x) => [x.name_key || nameKey(x.name), x]));
      const matchOf = (it) => byKey[nameKey(it.name)] || null;
      const unitOf = (it) => (matchOf(it) || guessIngredient(it.name)).unit;
      const isNewName = (it) => !!nameKey(it.name) && !matchOf(it);

      const rowHTML = (it, i, n) => {
        return '<li class="lrow" data-i="' + i + '"><span class="ord num" aria-hidden="true">' + (i + 1) + "</span>" +
          '<div class="lfields"><label class="sr" for="ing-' + i + '">' + esc(t("barista.f_ingredient")) + "</label>" +
          '<input class="fld sm" id="ing-' + i + '" data-f="ingredient" list="ing-list" maxlength="60" autocomplete="off" autocapitalize="sentences" placeholder="' + esc(t("barista.f_ingredient_ph")) + '" value="' + esc(it.name) + '">' +
          '<p class="newtag" data-new' + (isNewName(it) ? "" : " hidden") + ">" + esc(t("barista.new_ingredient_tag")) + "</p>" +
          '<div class="amt-wrap"><label class="sr" for="amt-' + i + '">' + esc(t("barista.f_amount")) + '</label><input class="fld sm" id="amt-' + i + '" data-f="amount" inputmode="decimal" autocomplete="off" placeholder="' + esc(t("barista.f_amount_ph")) + '" value="' + esc(it.amount) + '">' +
          '<span class="unit" data-unit>' + esc(t("barista.unit_" + unitOf(it) + "_short")) + "</span>" +
          '<button type="button" class="mini" data-act="del" aria-label="' + esc(t("barista.remove_layer")) + '">' + svgIcon(ICON.close) + "</button></div></div>" +
          '<div class="lbtns"><button type="button" class="mini" data-act="up" aria-label="' + esc(t("barista.move_up")) + '"' + (i === 0 ? " disabled" : "") + ">" + svgIcon(ICON.up) + "</button>" +
          '<button type="button" class="mini" data-act="down" aria-label="' + esc(t("barista.move_down")) + '"' + (i === n - 1 ? " disabled" : "") + ">" + svgIcon(ICON.down) + "</button>" +
          "</div></li>";
      };

      body.innerHTML =
        '<form class="form" id="f" novalidate>' +
        '<section class="live"><div class="live-glass" id="live" aria-hidden="true"></div><div class="live-info">' +
        '<div class="kicker">' + esc(t("barista.live_kcal")) + '</div><div class="bigkcal num" id="kcal">0</div>' +
        '<p class="hint" id="kcal-note"></p></div></section>' +
        '<div class="field"><label class="lbl" for="r-name">' + esc(t("barista.f_name")) + '</label><input class="fld" id="r-name" maxlength="80" autocomplete="off" value="' + esc(S.name) + '" placeholder="' + esc(t("barista.r_name_ph")) + '"></div>' +
        '<div class="field"><span class="lbl" id="l-type">' + esc(t("barista.f_type")) + '</span><div class="chipset" role="radiogroup" aria-labelledby="l-type">' +
        DRINK_TYPES.map((d) => '<label class="pick"><input type="radio" name="type" value="' + d + '"' + (S.drink_type === d ? " checked" : "") + "><span>" + esc(typeLabel(d)) + "</span></label>").join("") + "</div></div>" +
        '<div class="field"><span class="lbl" id="l-temp">' + esc(t("barista.f_temp")) + '</span><div class="chipset" role="radiogroup" aria-labelledby="l-temp">' +
        [false, true].map((c) => '<label class="pick"><input type="radio" name="temp" value="' + c + '"' + (S.is_cold === c ? " checked" : "") + "><span>" + esc(t(c ? "barista.cold" : "barista.hot")) + "</span></label>").join("") + "</div></div>" +
        '<div class="field"><div class="lbl-row"><span class="lbl" id="l-layers">' + esc(t("barista.f_layers")) + '</span></div><p class="hint">' + esc(t("barista.layers_hint")) + "</p>" +
        '<ol class="lrows" id="rows" aria-labelledby="l-layers"></ol>' +
        '<datalist id="ing-list">' + ings.map((x) => '<option value="' + esc(x.name) + '"></option>').join("") + "</datalist>" +
        '<button type="button" class="btn ghost" data-act="add-row">' + svgIcon(ICON.plus) + " " + esc(t("barista.add_layer")) + "</button></div>" +
        '<div class="field"><label class="lbl" for="r-notes">' + esc(t("barista.notes")) + '</label><textarea class="fld area" id="r-notes" maxlength="2000" rows="3" placeholder="' + esc(t("barista.notes_ph")) + '">' + esc(S.notes) + "</textarea></div>" +
        '<div class="msg" id="err" role="alert" hidden></div>' +
        '<div class="actions"><button type="submit" class="btn">' + esc(t("barista.save_recipe")) + "</button>" +
        '<button type="button" class="btn ghost" data-act="save-plan">' + esc(t("barista.save_and_make")) + "</button>" +
        (isNew ? "" : '<button type="button" class="btn ghost danger" data-act="delete">' + esc(t("barista.delete")) + "</button>") + "</div></form>";

      const q = (s) => body.querySelector(s);
      const rows = q("#rows");
      const drawRows = () => { rows.innerHTML = S.items.map((it, i) => rowHTML(it, i, S.items.length)).join("") || '<li class="muted lempty">' + esc(t("barista.no_layers")) + "</li>"; };
      // Items as the glass and the kcal see them. A name that is not in the library yet is drawn with its guess.
      const previewItems = () => {
        const map = { ...snap.ingById };
        const items = S.items.filter((x) => nameKey(x.name)).map((x, position) => {
          const m = matchOf(x);
          const id = m ? m.id : "new:" + nameKey(x.name);
          if (!m) map[id] = { id, name: x.name, ...guessIngredient(x.name) };
          return { id: x.id, ingredient_id: id, amount: x.amount, position };
        });
        return { items, map };
      };
      const preview = () => {
        const { items, map } = previewItems();
        q("#live").innerHTML = glassSVG({ layers: layersOf(items, map), is_cold: S.is_cold, seed: 11 });
        q("#kcal").textContent = fmtNum(kcalOf(items, map));
        q("#kcal-note").textContent = items.some((x) => amountOf(x.amount) == null) ? t("barista.kcal_skipped") : t("barista.kcal_note");
      };
      drawRows(); preview();

      const showErr = (msg) => { const m = q("#err"); m.hidden = !msg; m.textContent = msg || ""; if (msg) m.scrollIntoView({ block: "nearest" }); };
      const rowOf = (target) => Number(target.closest(".lrow").dataset.i);

      body.addEventListener("input", (e) => {
        const tg = e.target;
        if (tg.id === "r-name") S.name = tg.value;
        else if (tg.id === "r-notes") S.notes = tg.value;
        else if (tg.dataset.f === "amount") { S.items[rowOf(tg)].amount = tg.value; preview(); }
        else if (tg.dataset.f === "ingredient") {
          const it = S.items[rowOf(tg)], row = tg.closest(".lrow");
          it.name = tg.value;
          row.querySelector("[data-unit]").textContent = t("barista.unit_" + unitOf(it) + "_short");
          row.querySelector("[data-new]").hidden = !isNewName(it);
          preview();
        }
      });
      body.addEventListener("change", (e) => {
        const tg = e.target;
        if (tg.name === "type") S.drink_type = tg.value;
        else if (tg.name === "temp") { S.is_cold = tg.value === "true"; preview(); }
      });
      body.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-act]");
        if (!b) return;
        const act = b.dataset.act;
        if (act === "retry") { body.innerHTML = loadingBlock(); paintSlots(body); start(); return; }
        if (act === "add-row") {
          S.items.push({ name: "", amount: "" });
          drawRows(); preview();
          const last = rows.querySelector(".lrow:last-child [data-f=ingredient]");
          if (last) last.focus();
        } else if (act === "up" || act === "down") {
          const i = rowOf(b);
          S.items = move(S.items, i, act === "up" ? i - 1 : i + 1);
          drawRows(); preview();
          const nb = rows.querySelector('.lrow[data-i="' + (act === "up" ? i - 1 : i + 1) + '"] [data-act=' + act + "]");
          if (nb && !nb.disabled) nb.focus();
        } else if (act === "del") {
          S.items.splice(rowOf(b), 1);
          drawRows(); preview();
        } else if (act === "delete") {
          if (!b.dataset.sure) {
            b.dataset.sure = "1"; b.textContent = t("barista.delete_sure");
            setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = t("barista.delete"); } }, 4000);
            return;
          }
          let message = "";
          const ok = await busy(b, () => getData().deleteRecipe(found.id), (err) => { message = /23503/.test(String(err && (err.code || err.message))) ? t("barista.err_recipe_used") : baristaError(err); return message; });
          if (ok) { toast(t("barista.deleted")); go("recipes"); } else showErr(message);
        } else if (act === "save-plan") save(b, true);
      });
      q("#f").addEventListener("submit", (e) => { e.preventDefault(); save(q("[type=submit]"), false); });

      async function save(btn, thenPlan) {
        // rows left completely empty are dropped; everything else is checked
        const f = { ...S, items: S.items.filter((x) => nameKey(x.name) || String(x.amount).trim()).map((x) => ({ ...x, name: String(x.name).trim() })) };
        const bad = validateRecipe(f);
        if (bad) { showErr(t(bad)); return; }
        showErr("");
        f.id = found && found.id;
        // an existing name keeps its ingredient; a new one is created by the data layer
        f.items = f.items.map((x) => {
          const m = byKey[nameKey(x.name)];
          return { id: x.id, name: x.name, ingredient_id: m ? m.id : undefined, amount: amountOf(x.amount) };
        });
        let message = "", savedId = f.id;
        const ok = await busy(btn, async () => { savedId = await getData().saveRecipe(f); }, (err) => { message = baristaError(err, "recipe"); return message; });
        if (!ok) { showErr(message); return; }
        toast(t("barista.saved"));
        go(thenPlan ? "plan/-/" + savedId : "recipes");
      }
    };
    start();
  },
  unmount() { if (this._stop) this._stop(); }
};
