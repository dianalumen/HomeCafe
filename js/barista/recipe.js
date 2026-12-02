// Barista: recipe editor. Route: #recipe/<id> or #recipe/new.
// Layers are listed in pouring order, the first row is the bottom of the glass. The glass and the
// kcal update on every change. Existing rows keep their id (they are updated in place on save).
import { t, fmtNum } from "../i18n.js";
import { esc, toast } from "../ui.js";
import { go } from "../shared/router.js";
import { glassSVG } from "../shared/drawing/index.js";
import { getData, baristaError } from "./data.js";
import { DRINK_TYPES, validateRecipe, parseNum, layersOf, kcalOf, move } from "./logic.js";
import { frame, detailHead, loadingBlock, errorBlock, paintSlots, options, typeLabel, svgIcon, ICON, busy } from "./kit.js";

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
            items: (snap.itemsByRecipe[found.id] || []).map((x) => ({ id: x.id, ingredient_id: x.ingredient_id, amount: String(x.amount).replace(".", ",") })) }
        : { name: "", drink_type: "coffee", is_cold: false, notes: "", items: [] };

      const rowHTML = (it, i, n) => {
        const ing = snap.ingById[it.ingredient_id];
        return '<li class="lrow" data-i="' + i + '"><span class="ord num" aria-hidden="true">' + (i + 1) + "</span>" +
          '<div class="lfields"><label class="sr" for="ing-' + i + '">' + esc(t("barista.f_ingredient")) + "</label>" +
          '<select class="fld sm" id="ing-' + i + '" data-f="ingredient">' + options(ings.map((x) => ({ value: x.id, label: x.name })), it.ingredient_id) + "</select>" +
          '<div class="amt-wrap"><label class="sr" for="amt-' + i + '">' + esc(t("barista.f_amount")) + '</label><input class="fld sm" id="amt-' + i + '" data-f="amount" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(it.amount) + '">' +
          '<span class="unit" data-unit>' + esc(ing ? t("barista.unit_" + ing.unit + "_short") : "") + "</span>" +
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
        '<button type="button" class="btn ghost" data-act="add-row">' + svgIcon(ICON.plus) + " " + esc(t("barista.add_layer")) + "</button></div>" +
        '<div class="field"><label class="lbl" for="r-notes">' + esc(t("barista.notes")) + '</label><textarea class="fld area" id="r-notes" maxlength="2000" rows="3" placeholder="' + esc(t("barista.notes_ph")) + '">' + esc(S.notes) + "</textarea></div>" +
        '<div class="msg" id="err" role="alert" hidden></div>' +
        '<div class="actions"><button type="submit" class="btn">' + esc(t("barista.save_recipe")) + "</button>" +
        '<button type="button" class="btn ghost" data-act="save-plan">' + esc(t("barista.save_and_make")) + "</button>" +
        (isNew ? "" : '<button type="button" class="btn ghost danger" data-act="delete">' + esc(t("barista.delete")) + "</button>") + "</div></form>";

      const q = (s) => body.querySelector(s);
      const rows = q("#rows");
      const drawRows = () => { rows.innerHTML = S.items.map((it, i) => rowHTML(it, i, S.items.length)).join("") || '<li class="muted lempty">' + esc(snap.ingredients.length ? t("barista.no_layers") : t("barista.no_ingredients")) + "</li>"; };
      const asItems = () => S.items.map((x) => ({ ...x, amount: parseNum(x.amount) })).filter((x) => x.amount > 0);
      const preview = () => {
        const items = asItems().map((x, position) => ({ ...x, position }));
        q("#live").innerHTML = glassSVG({ layers: layersOf(items, snap.ingById), is_cold: S.is_cold, seed: 11 });
        q("#kcal").textContent = fmtNum(kcalOf(items, snap.ingById));
        q("#kcal-note").textContent = items.length < S.items.length ? t("barista.kcal_skipped") : t("barista.kcal_note");
      };
      drawRows(); preview();
      if (!snap.ingredients.length) q("[data-act='add-row']").insertAdjacentHTML("afterend", '<a class="btn ghost" href="#ingredient/new">' + esc(t("barista.new_ingredient")) + "</a>");

      const showErr = (msg) => { const m = q("#err"); m.hidden = !msg; m.textContent = msg || ""; if (msg) m.scrollIntoView({ block: "nearest" }); };
      const rowOf = (target) => Number(target.closest(".lrow").dataset.i);

      body.addEventListener("input", (e) => {
        const tg = e.target;
        if (tg.id === "r-name") S.name = tg.value;
        else if (tg.id === "r-notes") S.notes = tg.value;
        else if (tg.dataset.f === "amount") { S.items[rowOf(tg)].amount = tg.value; preview(); }
      });
      body.addEventListener("change", (e) => {
        const tg = e.target;
        if (tg.name === "type") S.drink_type = tg.value;
        else if (tg.name === "temp") { S.is_cold = tg.value === "true"; preview(); }
        else if (tg.dataset.f === "ingredient") {
          const i = rowOf(tg);
          S.items[i].ingredient_id = tg.value;
          tg.closest(".lrow").querySelector("[data-unit]").textContent = t("barista.unit_" + snap.ingById[tg.value].unit + "_short");
          preview();
        }
      });
      body.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-act]");
        if (!b) return;
        const act = b.dataset.act;
        if (act === "retry") { body.innerHTML = loadingBlock(); paintSlots(body); start(); return; }
        if (act === "add-row") {
          if (!ings.length) return;
          const used = new Set(S.items.map((x) => x.ingredient_id));
          S.items.push({ ingredient_id: (ings.find((x) => !used.has(x.id)) || ings[0]).id, amount: "" });
          drawRows(); preview();
          const last = rows.querySelector(".lrow:last-child [data-f=amount]");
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
        const f = { ...S, items: S.items.map((x) => ({ ...x })) };
        const bad = validateRecipe(f);
        if (bad) { showErr(t(bad)); return; }
        showErr("");
        f.id = found && found.id;
        f.items = f.items.map((x) => ({ ...x, amount: parseNum(x.amount) }));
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
