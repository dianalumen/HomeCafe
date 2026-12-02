// Pure geometry for the drink glass: no DOM, so tests can check it directly.
//
// Layers come from the RPC cafe_guest_drinks(): [{ color_hex, share }], bottom layer first
// (ordered by recipe position). share is that ingredient's part of the drink, 0..1, rounded to
// 3 decimals, so the sum is about 1 but not exactly. Ice is not a layer; is_cold draws the cubes.

// The glass, in SVG units (viewBox 0 0 120 160). A straight tumbler, a little wider at the top.
export const GLASS = {
  w: 120, h: 160, cx: 60,
  rimY: 16, rimHalf: 40, rimRy: 5,      // rim ellipse
  baseY: 146, baseHalf: 31, baseRy: 4,  // outside bottom
  wall: 2.6,                           // inside the walls
  floorY: 136,                         // top of the thick glass base = bottom of the drink
  fillTop: 34                          // a full glass stops here, under the rim
};

// Half width of the outside of the glass at height y (straight cone between rim and base).
export function halfWidthAt(y, g = GLASS) {
  const f = (y - g.rimY) / (g.baseY - g.rimY);
  return g.rimHalf + (g.baseHalf - g.rimHalf) * f;
}

// Inside edges at height y.
export const innerLeft = (y, g = GLASS) => g.cx - halfWidthAt(y, g) + g.wall;
export const innerRight = (y, g = GLASS) => g.cx + halfWidthAt(y, g) - g.wall;

// Smallest band a layer may get, as a part of the drink height. A dash of syrup at 2% would be a
// hairline; at least 7% keeps it visible. With many layers the minimum shrinks so they all fit.
export const MIN_BAND = 0.07;

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;

// "#abc", "abc", "#AABBCC" → "#aabbcc"; anything else → null.
export function normHex(v) {
  const m = HEX.exec(String(v == null ? "" : v).trim());
  if (!m) return null;
  let h = m[1].toLowerCase();
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return "#" + h;
}

// Fallback color for a layer whose color_hex is missing or broken: a neutral coffee brown.
export const FALLBACK_HEX = "#8a6a4f";

// Clean the layers: drop entries with no positive share, fix colors, and turn shares into
// fractions that add up to exactly 1. Empty or broken input → [].
export function normalizeLayers(layers) {
  if (!Array.isArray(layers)) return [];
  const ok = layers
    .map((l) => ({ color: normHex(l && l.color_hex) || FALLBACK_HEX, share: Number(l && l.share) }))
    .filter((l) => Number.isFinite(l.share) && l.share > 0);
  const sum = ok.reduce((s, l) => s + l.share, 0);
  if (!(sum > 0)) return [];
  return ok.map((l) => ({ color: l.color, share: l.share / sum }));
}

// Bands of the drink, bottom first: [{ color, share, frac, yb, yt }].
//   share = normalized part of the drink (sums to 1)
//   frac  = part of the drink height the band gets: min + share·(1 − n·min), so every band is at
//           least `min` tall and they still add up to exactly 1
//   yb/yt = bottom and top y in the SVG (yb > yt, y grows downwards)
// The drink always fills the glass to fillTop: the shares say how it is split, not how full it is.
export function layerBands(layers, { bottom = GLASS.floorY, top = GLASS.fillTop, min = MIN_BAND } = {}) {
  const ls = normalizeLayers(layers);
  const n = ls.length;
  if (!n) return [];
  const m = Math.min(min, 1 / n);
  const height = bottom - top;
  let y = bottom;
  return ls.map((l, i) => {
    const frac = m + l.share * (1 - n * m);
    const yb = y;
    const yt = i === n - 1 ? top : y - frac * height; // last band snaps to the top: no rounding gap
    y = yt;
    return { color: l.color, share: l.share, frac, yb, yt };
  });
}

// Relative luminance of a #rrggbb color (WCAG), 0 = black, 1 = white.
export function luminance(hex) {
  const h = normHex(hex) || FALLBACK_HEX;
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

// Mix two #rrggbb colors; t = 0 → a, 1 → b.
export function mixHex(a, b, t) {
  const pa = normHex(a), pb = normHex(b);
  const ch = (h, i) => parseInt(h.slice(i, i + 2), 16);
  return "#" + [1, 3, 5].map((i) => Math.round(ch(pa, i) + (ch(pb, i) - ch(pa, i)) * t)
    .toString(16).padStart(2, "0")).join("");
}

// Color the crayon actually uses. Very light ingredients (milk, tonic, foam) would vanish on the
// cream paper, so they are pulled towards a warm tan: still milky, but visible.
export const LIGHT_LUM = 0.72;
export function crayonColor(hex) {
  const h = normHex(hex) || FALLBACK_HEX;
  return luminance(h) > LIGHT_LUM ? mixHex(h, "#9c8466", 0.38) : h;
}

// Where ice cubes sit: in the top part of the drink, overlapping a little, never past the walls.
// Returns [{ x, y, s, rot }] (center, size, rotation in degrees). Deterministic for a given rnd.
export function iceCubes(rnd, { count = 3, g = GLASS } = {}) {
  const cubes = [];
  const top = g.fillTop + 4;
  for (let i = 0; i < count; i++) {
    const s = 17 + rnd() * 5;
    const y = top + s / 2 + (i % 2) * 13 + rnd() * 6;
    const left = innerLeft(y, g) + s * 0.62, right = innerRight(y, g) - s * 0.62;
    const x = left + ((i + 0.5) / count) * (right - left) + (rnd() - 0.5) * 6;
    cubes.push({ x: Math.min(right, Math.max(left, x)), y, s, rot: (rnd() - 0.5) * 40 });
  }
  return cubes;
}
