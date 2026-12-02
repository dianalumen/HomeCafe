// Rating with 1–5 hand-drawn cups. Tapping a cup fills it (and the ones before it) with an orange
// crayon scribble. Native radio inputs underneath: arrow keys, Home/End, Tab and screen readers
// work out of the box; each cup is a 48 px target.
//
//   const r = renderCups(el, { value: 3, label: "Ocena", onChange: (v) => save(v) });
//   r.set(4);      // change without calling onChange
//   r.value;       // current value (0 = none)
//
//   renderCups(el, { value: 3.6, readonly: true })   // ranking: partial fill, one image
import { t } from "../../i18n.js";
import { esc } from "../../ui.js";
import { rng, pen, scribble, polyPath, grainFilter, grainLayer, nextId, styled, drawOn, reducedMotion } from "./pen.js";

// Mug geometry, viewBox 0 0 48 48. Body is a slightly tapered cup with a handle on the right.
const M = { top: 13, bottom: 39, topHalf: 13, bottomHalf: 10.5, cx: 22 };
const half = (y) => M.topHalf + (M.bottomHalf - M.topHalf) * ((y - M.top) / (M.bottom - M.top));

// One mug. fill: 0..1 (how much of it is hatched). seed keeps each of the five cups a little different.
export function cupSVG({ fill = 0, seed = 1, accent = "var(--accent, #D9792B)", title = "" } = {}) {
  const rnd = rng(seed * 7919);
  const grain = nextId("cg"), clip = nextId("cp");
  const { cx, top, bottom } = M;
  const body = pen([[cx - M.topHalf - 0.6, top - 0.8], [cx - M.bottomHalf, bottom - 2.5], [cx - M.bottomHalf + 2.5, bottom],
    [cx + M.bottomHalf - 2.5, bottom], [cx + M.bottomHalf, bottom - 2.5], [cx + M.topHalf + 0.4, top + 0.6]], rnd, { w: 2.1, amp: 0.35, step: 4, cls: "ln" });
  const rim = pen([[cx - M.topHalf - 1.6, top + 0.4], [cx, top - 0.5], [cx + M.topHalf + 1.8, top - 0.2]], rnd, { w: 2.4, amp: 0.3, step: 5, cls: "ln", second: false });
  const handle = pen([[cx + M.topHalf - 0.6, top + 5], [cx + M.topHalf + 6, top + 4.5], [cx + M.topHalf + 7, top + 11],
    [cx + M.topHalf + 2.5, top + 17], [cx + M.bottomHalf + 1, top + 18.5]], rnd, { w: 2, amp: 0.3, step: 4, cls: "ln", second: false });
  const steam = pen([[cx - 3, top - 4], [cx - 1.5, top - 7], [cx - 3.5, top - 9.5], [cx - 1.8, top - 12]], rnd, { w: 1.4, amp: 0.2, step: 3, cls: "st", second: false });
  const hatch = scribble(rnd, { yb: bottom - 1.6, yt: top + 2.2, left: (y) => cx - half(y), right: (y) => cx + half(y), gap: 3.2, slant: 5, inset: 0.4, jitter: 1 });
  const f = Math.max(0, Math.min(1, fill));
  const clipY = bottom + 1 - f * (bottom + 1 - top);
  const hatchSvg = f > 0
    ? '<g class="fill" clip-path="url(#' + clip + ')"><path class="sc" d="' + polyPath(hatch) +
      '" fill="none" stroke="' + accent + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></g>'
    : "";
  return styled('<svg class="cup-ico" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">' +
    (title ? "<title>" + esc(title) + "</title>" : "") +
    "<defs>" + grainFilter(grain, { seed: seed + 3, freq: 0.9 }) +
    '<clipPath id="' + clip + '"><rect x="0" y="' + clipY.toFixed(2) + '" width="48" height="48"/></clipPath></defs>' +
    hatchSvg + (f > 0 ? grainLayer({ filterId: grain, clipId: clip, w: 48, h: 48 }) : "") +
    "<g>" + body + rim + handle + (f > 0 ? steam : "") + "</g></svg>");
}

let groupN = 0;

export function renderCups(el, { value = 0, label, onChange, readonly = false, size = 48, max = 5 } = {}) {
  const name = "cups-" + (++groupN);
  label = label || t("cups_label");
  el.classList.add("cups");
  el.style.setProperty("--cup", size + "px");
  let current = Number(value) || 0;

  if (readonly) {
    el.innerHTML = '<div class="cups-row" role="img" aria-label="' + esc(t("cups_value", { n: Math.round(current * 10) / 10, max })) + '">' +
      Array.from({ length: max }, (_, i) => '<span class="cup">' + cupSVG({ fill: current - i, seed: i + 1 }) + "</span>").join("") + "</div>";
    return { el, value: current, set(v) { current = v; renderCups(el, { value: v, readonly, size, max }); } };
  }

  el.innerHTML = '<div class="cups-row" role="radiogroup" aria-label="' + esc(label) + '">' +
    Array.from({ length: max }, (_, i) => {
      const n = i + 1;
      return '<label class="cup"><input type="radio" class="sr" name="' + name + '" value="' + n + '"' + (n === current ? " checked" : "") +
        ' aria-label="' + esc(t("cups_n", { n })) + '"><span class="cup-art" data-n="' + n + '">' + cupSVG({ fill: n <= current ? 1 : 0, seed: n }) + "</span></label>";
    }).join("") + "</div>";

  // Repaint the cups; the ones that just got filled draw their scribble, left to right.
  function paint(v, animate) {
    const prev = current;
    current = v;
    el.querySelectorAll(".cup-art").forEach((s) => {
      const n = Number(s.dataset.n);
      const was = n <= prev, now = n <= v;
      if (was === now) return;
      s.innerHTML = cupSVG({ fill: now ? 1 : 0, seed: n });
      if (now && animate) {
        const delay = (n - Math.max(prev, 0) - 1) * 110;
        drawOn([{ els: [...s.querySelectorAll(".fill path")], duration: 420, delay }, { els: [...s.querySelectorAll(".st")], duration: 260, delay: delay + 300 }]);
        if (s.animate && !reducedMotion())
          s.animate([{ transform: "scale(1)" }, { transform: "scale(1.12) rotate(-4deg)" }, { transform: "scale(1)" }], { duration: 320, delay, easing: "ease-out" });
      }
    });
    el.querySelectorAll("input").forEach((i) => { i.checked = Number(i.value) === v; });
  }

  el.addEventListener("change", (e) => {
    if (!e.target.matches("input[type=radio]")) return;
    const v = Number(e.target.value);
    paint(v, true);
    if (onChange) onChange(v);
  });

  return {
    el,
    get value() { return current; },
    set(v) { paint(Number(v) || 0, false); }
  };
}
