// The hand-drawn pen: seeded randomness, wobbly lines and the "draw the stroke" animation.
// Everything here returns plain SVG markup strings, so drawings can be built in a test page or
// in innerHTML without touching the DOM. Lines use currentColor unless a color is given.

// Seeded random numbers (mulberry32), so the same drink always gets the same drawing.
export function rng(seed) {
  let a = (typeof seed === "number" ? seed : hashSeed(String(seed))) >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// FNV-1a hash of a string → 32-bit seed.
export function hashSeed(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

const r1 = (n) => Math.round(n * 10) / 10;

// The shell's styles.css has a global `svg path { fill:none; stroke:currentColor; stroke-width:1.8 }`
// for its icons, and CSS beats SVG presentation attributes. So paint attributes of drawing paths
// are moved into style="", which wins. Call on finished markup.
const PAINT = /\s(fill|stroke|stroke-width|stroke-opacity|fill-opacity|stroke-linecap|stroke-linejoin)="([^"]*)"/g;
export function styled(markup) {
  return markup.replace(/<path\b[^>]*>/g, (tag) => {
    const css = [];
    const rest = tag.replace(PAINT, (m, k, v) => { css.push(k + ":" + v); return ""; });
    return css.length ? rest.replace(/^<path/, '<path style="' + css.join(";") + '"') : rest;
  });
}

// Smooth path through points (Catmull-Rom turned into cubic Béziers).
export function smoothPath(pts) {
  if (pts.length < 2) return "";
  let d = "M" + r1(pts[0][0]) + " " + r1(pts[0][1]);
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += "C" + r1(c1x) + " " + r1(c1y) + " " + r1(c2x) + " " + r1(c2y) + " " + r1(p2[0]) + " " + r1(p2[1]);
  }
  return d;
}

// Straight polyline path (for zigzag scribbles, whose sharp turns are the point).
export function polyPath(pts) {
  return pts.map((p, i) => (i ? "L" : "M") + r1(p[0]) + " " + r1(p[1])).join("");
}

// Resample a polyline every `step` units and push each point sideways by a slow wave plus a little
// noise: a line drawn by a hand that is not quite steady. amp = how far it wanders.
export function wobble(pts, rnd, { amp = 0.8, step = 6 } = {}) {
  const out = [];
  const phase = rnd() * 6.28, freq = 0.05 + rnd() * 0.06;
  let dist = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k < n; k++) {
      const f = k / n, d = dist + f * len;
      const off = amp * (Math.sin(d * freq + phase) * 0.7 + (rnd() - 0.5) * 0.6);
      out.push([x0 + (x1 - x0) * f + nx * off, y0 + (y1 - y0) * f + ny * off]);
    }
    dist += len;
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// Points along an ellipse arc, angles in degrees (0 = right, 90 = down).
export function arcPts(cx, cy, rx, ry, a0, a1, n = 24) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + (a1 - a0) * (i / n)) * Math.PI) / 180;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return pts;
}

// Extend a polyline a little past both ends (or pull it short): open, not-quite-meeting line ends.
export function overshoot(pts, a = 0, b = a) {
  const ext = (p, q, by) => {
    const len = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
    return [p[0] + ((p[0] - q[0]) / len) * by, p[1] + ((p[1] - q[1]) / len) * by];
  };
  const out = pts.slice();
  out[0] = ext(pts[0], pts[1], a);
  out[out.length - 1] = ext(pts[pts.length - 1], pts[pts.length - 2], b);
  return out;
}

// One hand-drawn stroke = two passes of the pen: a main line and a thinner second pass that wanders
// off it a little. Where they part, the line looks thicker, which gives the uneven weight of a
// felt-tip. Returns path markup; `cls` lets the animation find strokes that belong together.
export function pen(pts, rnd, { w = 2, amp = 0.8, step = 6, cls = "ln", color = "", second = true, smooth = true } = {}) {
  const mk = (p, width, op) => {
    const d = smooth ? smoothPath(p) : polyPath(p);
    return '<path class="' + cls + '" d="' + d + '" fill="none" stroke="' + (color || "currentColor") +
      '" stroke-width="' + r1(width) + '" stroke-linecap="round" stroke-linejoin="round"' +
      (op < 1 ? ' stroke-opacity="' + op + '"' : "") + "/>";
  };
  let out = mk(wobble(pts, rnd, { amp, step }), w * (0.9 + rnd() * 0.25), 1);
  if (second) out += mk(wobble(pts, rnd, { amp: amp * 1.3, step: step * 1.4 }), w * 0.55, 0.75);
  return out;
}

// Zigzag scribble filling a band between two y values (bottom yb > top yt), edges given by
// left(y) and right(y). Strokes are slanted both ways (an "N" scribble, like a felt-tip filling a
// shape fast): left → up to the right by `slant`, then back down to the left, rising `gap` per
// pair. Ends stop short of the edges by a random amount, so it never looks like a filled box.
// Goes bottom → top, so drawing it with a dash reveals it upwards.
export function scribble(rnd, { yb, yt, left, right, gap = 5, slant = 0, inset = 1.5, jitter = 1.2, dip = null }) {
  const pts = [];
  const h = yb - yt;
  const s = Math.min(slant, h * 0.6);
  const pairs = Math.max(1, Math.round((h - s) / gap) + 1);
  const g = pairs > 1 ? (h - s) / (pairs - 1) : 0;
  const clampY = (y) => Math.min(yb, Math.max(yt, y));
  for (let i = 0; i < pairs; i++) {
    const y0 = clampY(yb - i * g + (rnd() - 0.5) * jitter * 0.5);
    const y1 = clampY(y0 - s - (rnd() - 0.3) * jitter);
    const xl = left(y0) + inset + rnd() * jitter * 2.2;
    const xr = right(y1) - inset - rnd() * jitter * 2.2;
    pts.push([xl, y0 + (dip && i === 0 ? dip(xl) : 0)]);
    pts.push([xr, y1 + (dip && i === 0 ? dip(xr) * 0.3 : 0)]);
  }
  return pts;
}

// ---------------------------------------------------------------------------- crayon grain
// Why no filter on the strokes themselves: Chrome caches a filtered group's output and does not
// repaint it while stroke-dashoffset animates inside, so a drawn-on line stays invisible. The
// roughness therefore comes from the geometry (wobble, two passes), and the crayon's grain from a
// separate, static layer: a rect in the paper color with noisy alpha, laid over the scribbles.
// It punches tiny "paper tooth" holes into the crayon. The layer never animates, so caching is fine.
let uid = 0;
export function nextId(prefix) { uid += 1; return prefix + "-" + uid; }

export function grainFilter(id, { seed = 5, freq = 0.75, amount = 1 } = {}) {
  // alpha = k·noise + b: mostly transparent, with specks where the noise is high
  const k = (2.6 * amount).toFixed(2), b = (-1.25 * amount).toFixed(2);
  return '<filter id="' + id + '" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">' +
    '<feTurbulence type="fractalNoise" baseFrequency="' + freq + '" numOctaves="2" seed="' + seed + '" result="n"/>' +
    '<feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ' + k + ' 0 0 0 ' + b + '" result="m"/>' +
    '<feComposite in="SourceGraphic" in2="m" operator="in"/></filter>';
}

// The grain layer: paper-colored specks over a clip region. paper defaults to the --paper token.
export function grainLayer({ filterId, clipId, x = 0, y = 0, w, h }) {
  return '<rect class="grain" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="var(--paper, #F4EFE6)"' +
    ' filter="url(#' + filterId + ')" clip-path="url(#' + clipId + ')" pointer-events="none"/>';
}

// ---------------------------------------------------------------------------- motion
// True under prefers-reduced-motion, or when <html data-motion="reduce"> is set (an in-app switch,
// and how demo.html?motion=reduce shows the still version where the browser cannot emulate it).
export function reducedMotion() {
  if (typeof document !== "undefined" && document.documentElement.dataset.motion === "reduce") return true;
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Draw strokes on with stroke-dashoffset. groups: [{ els, duration, delay }]. Each group's strokes
// start together. Returns the Animation objects (cancel them to stop). Under reduced motion it does
// nothing and the drawing stays as it is: the final state.
export function drawOn(groups, { easing = "cubic-bezier(.45,.05,.35,1)" } = {}) {
  if (reducedMotion()) return [];
  const anims = [];
  for (const g of groups) {
    for (const el of g.els) {
      if (typeof el.getTotalLength !== "function" || typeof el.animate !== "function") continue;
      const len = Math.ceil(el.getTotalLength()) + 2;
      el.style.strokeDasharray = len + " " + len;
      const a = el.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
        { duration: g.duration, delay: g.delay || 0, easing, fill: "both" });
      a.onfinish = () => { el.style.strokeDasharray = ""; a.cancel(); };
      anims.push(a);
    }
  }
  return anims;
}

// Fade (opacity only) for parts that should appear rather than be drawn.
export function fadeIn(els, { duration = 300, delay = 0 } = {}) {
  if (reducedMotion()) return [];
  return els.filter((el) => typeof el.animate === "function").map((el) => {
    const a = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration, delay, easing: "ease-out", fill: "both" });
    a.onfinish = () => a.cancel();
    return a;
  });
}
