// The drink glass: a slightly tapered tumbler with a thick rim, drawn with a felt-tip line, filled
// from the bottom with crayon scribbles in the colors of the ingredients. Cold drinks get ice.
//
//   const g = renderGlass(el, { layers, is_cold, animate: true, seed: day_id, label: name });
//   g.play();  // draw it again
//   g.stop();  // jump to the finished drawing
//
// layers: [{ color_hex, share }] bottom first, as cafe_guest_drinks() returns them.
// The line is currentColor (navy on cream, white on cobalt); layer colors come from the data.
import { esc } from "../../ui.js";
import { GLASS as G, layerBands, halfWidthAt, innerLeft, innerRight, crayonColor, iceCubes } from "./geometry.js";
import { rng, hashSeed, pen, arcPts, overshoot, scribble, polyPath, grainFilter, grainLayer, nextId, styled, drawOn, fadeIn, reducedMotion } from "./pen.js";

export const TIMING = { outline: 700, layer: 750, layerGap: 60, ice: 450 };

// SVG markup for a glass. Pure: the same input gives the same string (apart from filter ids).
export function glassSVG({ layers = [], is_cold = false, seed, label = "" } = {}) {
  const bands = layerBands(layers);
  const rnd = rng(seed != null ? seed : hashSeed(JSON.stringify(layers) + (is_cold ? "c" : "h")));
  const grain = nextId("gg"), clip = nextId("gk");
  const cx = G.cx;

  // --- outline pieces (drawn first) ---
  const backRim = pen(arcPts(cx, G.rimY, G.rimHalf, G.rimRy, 186, 356, 20), rnd, { w: 1.4, amp: 0.4, cls: "ln" });
  const frontRim =
    pen(overshoot(arcPts(cx, G.rimY, G.rimHalf, G.rimRy, -4, 184, 24), 1.5, 2.5), rnd, { w: 3.2, amp: 0.5, cls: "ln" }) +
    pen(arcPts(cx, G.rimY + 2.6, G.rimHalf - 2.2, G.rimRy - 0.6, 14, 168, 20), rnd, { w: 1.2, amp: 0.4, cls: "ln", second: false });
  const side = (s) => pen(overshoot([[cx + s * G.rimHalf, G.rimY + 0.5], [cx + s * G.baseHalf, G.baseY - 1]], -1.5 + rnd() * 2, 2.5),
    rnd, { w: 2.4, amp: 0.7, step: 9, cls: "ln" });
  const base = pen(overshoot(arcPts(cx, G.baseY - 1, G.baseHalf, G.baseRy, 4, 176, 20), 2, 1), rnd, { w: 2.6, amp: 0.5, cls: "ln" });
  const floorHalf = halfWidthAt(G.floorY) - G.wall;
  const floor = pen(arcPts(cx, G.floorY - 1, floorHalf - 1, 3, 12, 168, 16), rnd, { w: 1.2, amp: 0.4, cls: "ln", second: false });
  // a short reflection stroke inside the right wall, with a gap: reads as glass
  const shineX = (y) => innerRight(y) - 5;
  const shine = pen([[shineX(46), 46], [shineX(78), 78]], rnd, { w: 1.6, amp: 0.3, cls: "ln", second: false }) +
    pen([[shineX(86), 86], [shineX(94), 94]], rnd, { w: 1.6, amp: 0.2, cls: "ln", second: false });

  // --- the drink: one crayon scribble per layer, bottom → top ---
  const dip = (x) => 3 * Math.sqrt(Math.max(0, 1 - ((x - cx) / floorHalf) ** 2));
  const bandSvg = bands.map((b, i) => {
    const color = crayonColor(b.color);
    const main = scribble(rnd, { yb: b.yb, yt: b.yt, left: innerLeft, right: innerRight, gap: 4.2, slant: 9, inset: 0.6, jitter: 2, dip: i === 0 ? dip : null });
    // a sparser second pass slanted the other way (mirrored), lighter: the crayon goes over it twice
    const mirror = (pts) => pts.map(([x, y]) => [2 * cx - x, y]);
    const cross = mirror(scribble(rnd, { yb: b.yb - 0.5, yt: b.yt + 0.5, left: (y) => innerLeft(y) + 2, right: (y) => innerRight(y) - 2, gap: 8, slant: 14, inset: 2, jitter: 3 }));
    return '<g class="band" data-layer="' + i + '">' +
      '<path class="sc" d="' + polyPath(main) + '" fill="none" stroke="' + color + '" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" stroke-opacity=".9"/>' +
      '<path class="sc" d="' + polyPath(cross) + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" stroke-opacity=".6"/>' +
      "</g>";
  }).join("");
  // the surface of the drink: a light open ellipse at the top
  const surface = bands.length
    ? pen(overshoot(arcPts(cx, G.fillTop, halfWidthAt(G.fillTop) - G.wall - 1, 3.4, 196, 520, 30), 0, -6), rnd, { w: 1.1, amp: 0.3, cls: "sf", second: false })
    : "";

  // --- ice: rounded cubes with an off-register paper fill and a corner glint ---
  const ice = is_cold ? iceCubes(rnd, { count: bands.length ? 3 : 2 }).map((c) => {
    const r = c.s / 2, k = r * 0.35;
    const sq = [[-r + k, -r], [r - k, -r], [r, -r + k], [r, r - k], [r - k, r], [-r + k, r], [-r, r - k], [-r, -r + k], [-r + k + 1.5, -r - 0.6]];
    const fill = '<path class="ice-fill" d="' + polyPath(sq.slice(0, 8)) + 'Z" fill="var(--glass-ice, #F4EFE6)" fill-opacity=".72" stroke="none" transform="translate(1.2 1.4)"/>';
    const outline = pen(sq, rnd, { w: 1.7, amp: 0.45, step: 4, cls: "ice" });
    const glint = pen([[-r + 3.5, -r + 7.5], [-r + 3.5, -r + 4.5], [-r + 6.5, -r + 3.3]], rnd, { w: 1.3, amp: 0.2, cls: "ice", second: false });
    return '<g transform="translate(' + c.x.toFixed(1) + " " + c.y.toFixed(1) + ") rotate(" + c.rot.toFixed(1) + ')">' + fill + outline + glint + "</g>";
  }).join("") : "";

  // inside of the glass, for the grain layer
  const interior = [[innerLeft(G.fillTop - 6) - 1, G.fillTop - 6], [innerRight(G.fillTop - 6) + 1, G.fillTop - 6],
    [innerRight(G.floorY + 4) + 1, G.floorY + 4], [innerLeft(G.floorY + 4) - 1, G.floorY + 4]];
  const aria = label ? ' role="img" aria-label="' + esc(label) + '"' : ' aria-hidden="true"';
  return styled('<svg class="glass" viewBox="0 0 ' + G.w + " " + G.h + '" xmlns="http://www.w3.org/2000/svg"' + aria + ">" +
    "<defs>" + grainFilter(grain, { seed: 7 + (rnd() * 50 | 0) }) +
    '<clipPath id="' + clip + '"><path d="' + polyPath(interior) + 'Z"/></clipPath></defs>' +
    '<g class="outline-back">' + backRim + "</g>" +
    '<g class="drink">' + bandSvg + "</g>" +
    (bands.length ? grainLayer({ filterId: grain, clipId: clip, w: G.w, h: G.h }) : "") +
    '<g class="surface">' + surface + "</g>" +
    '<g class="ice-cubes">' + ice + "</g>" +
    '<g class="outline">' + side(-1) + side(1) + base + floor + frontRim + shine + "</g>" +
    "</svg>");
}

// Put a glass into `el` (its content is replaced). Returns { svg, play, stop, bands }.
export function renderGlass(el, opts = {}) {
  el.innerHTML = glassSVG(opts);
  const svg = el.querySelector("svg");
  let anims = [];

  function stop() { anims.forEach((a) => a.cancel()); anims = []; svg.querySelectorAll("path").forEach((p) => { p.style.strokeDasharray = ""; }); }

  // Outline first, then each layer from the bottom (750 ms each), then the ice.
  function play() {
    stop();
    if (reducedMotion()) return Promise.resolve();
    const q = (s) => [...svg.querySelectorAll(s)];
    const groups = [{ els: q(".outline-back path, .outline path"), duration: TIMING.outline, delay: 0 }];
    let t = TIMING.outline - 120;
    q(".band").forEach((b) => {
      groups.push({ els: [...b.querySelectorAll("path")], duration: TIMING.layer, delay: t });
      t += TIMING.layer + TIMING.layerGap;
    });
    groups.push({ els: q(".surface path"), duration: 400, delay: t - TIMING.layerGap - 200 });
    groups.push({ els: q(".ice-cubes path.ice"), duration: TIMING.ice, delay: t });
    anims = drawOn(groups).concat(fadeIn(q(".ice-fill"), { duration: TIMING.ice, delay: t + 150 }));
    return Promise.all(anims.map((a) => a.finished.catch(() => {}))).then(() => {});
  }

  if (opts.animate) play();
  return { svg, play, stop, bands: layerBands(opts.layers || []) };
}

// Total time of the draw animation for a glass with n layers (ms), e.g. to time a "ready" label.
export function glassDuration(n, is_cold = false) {
  return TIMING.outline - 120 + n * (TIMING.layer + TIMING.layerGap) + (is_cold ? TIMING.ice + 150 : 0);
}
