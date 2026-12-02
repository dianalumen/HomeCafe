// Line doodles for empty, welcome and loading screens and for the order progress bar.
// The line is currentColor: white/cream on cobalt, navy on cream — set `color` on the parent.
//
//   el.innerHTML = doodle("cup-splash");
//   renderDoodle(el, "beans", { animate: true });
//   fillSlots(root);  // fills every [data-slot] left by the shell (step 2) with its doodle
//
// Names: cup-splash, beans, matcha, grind, brew, pour, ready (see DOODLES).
import { esc } from "../../ui.js";
import { rng, hashSeed, pen, arcPts, overshoot, scribble, polyPath, styled, drawOn } from "./pen.js";
import { glassSVG } from "./glass.js";

const L = (pts, rnd, o = {}) => pen(pts, rnd, { w: 2.2, amp: 0.55, step: 5, ...o });

// A coffee bean: an oval with an S-shaped crease, rotated.
function bean(rnd, x, y, rx, ry, rot, w = 2.1) {
  const a = (rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const tr = (p) => [x + p[0] * c - p[1] * s, y + p[0] * s + p[1] * c];
  const oval = overshoot(arcPts(0, 0, rx, ry, -100, 255, 26), 0, 1.5).map(tr);
  const crease = [[-rx * 0.85, -ry * 0.15], [-rx * 0.35, ry * 0.25], [rx * 0.2, -ry * 0.25], [rx * 0.8, ry * 0.1]].map(tr);
  return L(oval, rnd, { w }) + L(crease, rnd, { w: w * 0.8, second: false });
}

// A matcha leaf: two arcs meeting at the tips, a midrib and a few veins.
function leaf(rnd, x, y, len, wid, rot) {
  const a = (rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const tr = (p) => [x + p[0] * c - p[1] * s, y + p[0] * s + p[1] * c];
  const up = [], down = [];
  for (let i = 0; i <= 14; i++) {
    const u = i / 14, bulge = Math.sin(Math.PI * Math.pow(u, 0.8)) * wid;
    up.push([u * len, -bulge]);
    down.push([u * len, bulge * 0.92]);
  }
  let out = L(overshoot(up.map(tr), 0, 1.5), rnd) + L(overshoot(down.map(tr), 0, -1), rnd);
  out += L([[-6, 1.5], [len * 0.5, 0.3], [len * 0.9, 0]].map(tr), rnd, { w: 1.6, second: false });
  for (let i = 1; i <= 4; i++) {
    const u = 0.18 * i, h = Math.sin(Math.PI * Math.pow(u, 0.8)) * wid * 0.72;
    out += L([[u * len, 0], [u * len + wid * 0.55, -h]].map(tr), rnd, { w: 1.2, second: false });
    out += L([[u * len + 2, 0], [u * len + wid * 0.6, h * 0.95]].map(tr), rnd, { w: 1.2, second: false });
  }
  return out;
}

// Each doodle draws into a 100 × 100 box. rnd keeps the wobble stable.
export const DOODLES = {
  // Mug on a saucer, a splash jumping out, zigzag shading on the coffee.
  "cup-splash"(rnd) {
    const cx = 46;
    let s = L(overshoot([[cx - 24, 46], [cx - 22, 70], [cx - 16, 79], [cx + 16, 79], [cx + 22, 70], [cx + 24, 46]], 1, 1.5), rnd, { w: 2.6 });
    s += L(overshoot(arcPts(cx, 46, 24, 5.5, -6, 186, 22), 1, 2), rnd, { w: 2.4 });
    s += L(arcPts(cx, 46, 24, 5.5, 190, 352, 18), rnd, { w: 1.5, second: false });
    s += L([[cx + 23, 52], [cx + 33, 50], [cx + 35, 59], [cx + 28, 67], [cx + 20, 70]], rnd, { w: 2.3 });
    s += L(overshoot(arcPts(cx + 1, 82, 38, 6, -10, 190, 24), 2, 3), rnd, { w: 2.2 });
    // coffee surface hatching
    const z = scribble(rnd, { yb: 49, yt: 43.5, left: (y) => cx - 20 + (49 - y) * 0.2, right: (y) => cx + 20, gap: 2.2, inset: 0, jitter: 1 });
    s += '<path class="ln" d="' + polyPath(z) + '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>';
    // splash crown and drops
    s += L([[cx - 12, 41], [cx - 15, 30], [cx - 10, 24]], rnd, { w: 2 }) + L([[cx - 2, 40], [cx - 1, 22], [cx + 4, 15]], rnd, { w: 2 }) +
      L([[cx + 9, 41], [cx + 14, 31], [cx + 20, 27]], rnd, { w: 2 });
    s += L(arcPts(cx - 9, 16, 2.6, 3.4, 0, 340, 10), rnd, { w: 1.8, second: false }) +
      L(arcPts(cx + 12, 13, 2, 2.6, 30, 380, 10), rnd, { w: 1.6, second: false }) +
      L(arcPts(cx + 26, 22, 1.8, 2.2, 0, 350, 8), rnd, { w: 1.5, second: false });
    return s;
  },
  // Three coffee beans.
  beans(rnd) {
    return bean(rnd, 32, 56, 15, 10, -30) + bean(rnd, 64, 40, 14, 9.5, 20) + bean(rnd, 66, 72, 12, 8, -65, 1.9);
  },
  // Two matcha leaves and a small bowl of whisked tea.
  matcha(rnd) {
    let s = leaf(rnd, 18, 46, 46, 12, -28) + leaf(rnd, 42, 30, 40, 10, 12);
    s += L(overshoot([[38, 66], [42, 82], [50, 87], [74, 87], [82, 82], [86, 66]], 1, 1), rnd, { w: 2.4 });
    s += L(overshoot(arcPts(62, 66, 24, 4.5, -4, 186, 20), 1, 2), rnd, { w: 2.2 });
    const z = scribble(rnd, { yb: 68.5, yt: 64, left: () => 42, right: () => 82, gap: 2, inset: 0, jitter: 1 });
    s += '<path class="ln" d="' + polyPath(z) + '" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/>';
    return s;
  },
  // Grinding: a hand grinder (box, hopper, crank) with beans going in.
  grind(rnd) {
    let s = L(overshoot([[32, 52], [32, 86], [70, 86], [70, 52], [32, 52]], 0, 2), rnd, { w: 2.5 });
    s += L([[34, 52], [38, 40], [64, 40], [68, 52]], rnd, { w: 2.2 });
    s += L(overshoot(arcPts(51, 40, 13, 3.4, 180, 360, 14), 1, 1), rnd, { w: 1.6, second: false });
    s += L([[51, 40], [51, 30], [76, 22]], rnd, { w: 2.2 }) + L(arcPts(80, 21, 4.2, 4.2, 0, 350, 12), rnd, { w: 2, second: false });
    s += L(arcPts(51, 72, 4, 3, 0, 350, 10), rnd, { w: 1.8, second: false });
    s += bean(rnd, 40, 26, 5, 3.4, -20, 1.6) + bean(rnd, 30, 34, 4.5, 3, 40, 1.5);
    return s;
  },
  // Brewing: a dripper on a cup, drops falling.
  brew(rnd) {
    let s = L(overshoot([[26, 28], [42, 54], [58, 54], [74, 28]], 1, 1), rnd, { w: 2.4 });
    s += L(overshoot(arcPts(50, 28, 24, 4.5, -6, 186, 20), 1, 2), rnd, { w: 2.2 }) + L(arcPts(50, 28, 24, 4.5, 190, 350, 14), rnd, { w: 1.4, second: false });
    s += L([[36, 54], [64, 54]], rnd, { w: 2.4 });
    s += L(arcPts(50, 62, 1.4, 2.2, 0, 350, 8), rnd, { w: 1.6, second: false }) + L(arcPts(50, 69, 1.3, 2, 0, 350, 8), rnd, { w: 1.5, second: false });
    s += L(overshoot([[32, 64], [34, 84], [40, 90], [60, 90], [66, 84], [68, 64]], 1, 1), rnd, { w: 2.4 });
    s += L([[67, 70], [76, 70], [76, 79], [66, 82]], rnd, { w: 2 });
    return s;
  },
  // Pouring: a jug tipping a stream into a glass.
  pour(rnd) {
    let s = L(overshoot([[14, 32], [22, 18], [44, 26], [42, 50], [22, 52], [14, 32]], 0, 2), rnd, { w: 2.4 });
    s += L([[44, 26], [52, 24], [50, 30], [43, 31]], rnd, { w: 2 });
    s += L([[20, 36], [10, 38], [10, 46], [19, 46]], rnd, { w: 2, second: false });
    s += L([[52, 30], [55, 42], [56, 58], [56, 70]], rnd, { w: 1.8, second: false }) + L([[51, 31], [53, 46], [54, 70]], rnd, { w: 1.1, second: false });
    s += L(overshoot([[38, 56], [41, 92], [71, 92], [74, 56]], 1, 1.5), rnd, { w: 2.4 });
    const z = scribble(rnd, { yb: 90, yt: 74, left: (y) => 41 + (90 - y) * 0.06, right: (y) => 71 - (90 - y) * 0.06, gap: 2.6, inset: 1, jitter: 1 });
    s += '<path class="ln" d="' + polyPath(z) + '" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" stroke-opacity=".8"/>';
    return s;
  },
  // Ready: a full cup with steam.
  ready(rnd) {
    let s = L(overshoot([[26, 46], [28, 76], [34, 84], [62, 84], [68, 76], [70, 46]], 1, 1.5), rnd, { w: 2.6 });
    s += L(overshoot(arcPts(48, 46, 22, 5, -6, 186, 20), 1, 2), rnd, { w: 2.4 }) + L(arcPts(48, 46, 22, 5, 190, 352, 16), rnd, { w: 1.4, second: false });
    s += L([[69, 52], [79, 51], [80, 61], [74, 68], [67, 70]], rnd, { w: 2.2 });
    [38, 48, 58].forEach((x, i) => { s += L([[x, 38], [x + 3, 32], [x - 2, 26], [x + 2, 19 - i * 2]], rnd, { w: 1.8, second: false }); });
    return s;
  }
};

// Stages of an order, for the progress bar (step 4 and 5 pick the labels).
export const ORDER_STAGES = ["grind", "brew", "pour", "ready"];

// SVG markup of a doodle. label → role="img" with that name, else hidden from screen readers.
export function doodle(name, { seed, label = "" } = {}) {
  const draw = DOODLES[name];
  if (!draw) return "";
  const rnd = rng(seed != null ? seed : hashSeed(name));
  const aria = label ? ' role="img" aria-label="' + esc(label) + '"' : ' aria-hidden="true" focusable="false"';
  return styled('<svg class="doodle doodle-' + name + '" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"' + aria + ">" +
    draw(rnd) + "</svg>");
}

// Put a doodle into el; animate → the lines draw themselves (all at once, ~900 ms).
export function renderDoodle(el, name, { animate = false, duration = 900, ...o } = {}) {
  el.innerHTML = doodle(name, o);
  const play = () => drawOn([{ els: [...el.querySelectorAll("path")], duration }]);
  if (animate) play();
  return { svg: el.querySelector("svg"), play };
}

// The shell (step 2) left <div data-slot="glass|cups|beans|cup|doodle-cup"> placeholders.
// This fills the empty ones. Steps 4 and 5 call it after mounting a screen.
const SLOT = { "doodle-cup": "cup-splash", cup: "ready", beans: "beans", cups: "ready", matcha: "matcha" };
export function fillSlots(root = document, { animate = false } = {}) {
  root.querySelectorAll("[data-slot]").forEach((el) => {
    if (el.children.length) return;
    const name = el.dataset.slot;
    if (name === "glass") {
      el.innerHTML = glassSVG({ layers: [{ color_hex: "#6b4226", share: 0.4 }, { color_hex: "#c98a4b", share: 0.6 }], seed: 3 });
      return;
    }
    renderDoodle(el, SLOT[name] || name, { animate });
  });
}
