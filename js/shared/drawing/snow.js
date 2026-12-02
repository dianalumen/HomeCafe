// Snow for cobalt screens: a few small hand-drawn flakes falling slowly. Lives in its own layer
// (the shell's #fx-snow: fixed, full screen, pointer-events none). Only transform and opacity move.
// Pauses while the tab is hidden; under prefers-reduced-motion nothing is drawn at all.
//
//   const snow = startSnow(document.getElementById("fx-snow"));
//   snow.stop();
import { rng, pen, styled, reducedMotion } from "./pen.js";

// One flake: three crossing strokes (sometimes with little ticks), slightly uneven.
export function flakeSVG(rnd) {
  let s = "";
  const arms = 3, base = rnd() * 60;
  for (let i = 0; i < arms; i++) {
    const a = ((base + (i * 180) / arms + (rnd() - 0.5) * 14) * Math.PI) / 180;
    const r = 7 + rnd() * 2.5, c = Math.cos(a), sn = Math.sin(a);
    s += pen([[12 - c * r, 12 - sn * r], [12 + c * r * (0.85 + rnd() * 0.2), 12 + sn * r * (0.85 + rnd() * 0.2)]], rnd, { w: 1.6, amp: 0.35, step: 4, second: false });
    if (rnd() < 0.45) {
      const tx = 12 + c * r * 0.6, ty = 12 + sn * r * 0.6, b = a + Math.PI / 2;
      s += pen([[tx - Math.cos(b) * 2.2, ty - Math.sin(b) * 2.2], [tx + Math.cos(b) * 2.2, ty + Math.sin(b) * 2.2]], rnd, { w: 1.2, amp: 0.1, step: 4, second: false });
    }
  }
  return styled('<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">' + s + "</svg>");
}

// How many flakes for a screen: sparse, about one per 16 000 px², between 8 and 26.
export function flakeCount(w, h, density = 1) {
  return Math.max(8, Math.min(26, Math.round(((w * h) / 16000) * density)));
}

export function startSnow(layer, { density = 1, seed = 11 } = {}) {
  const noop = { stop() {}, running: false };
  if (!layer || typeof layer.animate !== "function") return noop;
  const mq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  let anims = [], flakes = [];

  function build() {
    clear();
    if (reducedMotion()) return;
    const rnd = rng(seed);
    const w = layer.clientWidth || window.innerWidth, h = layer.clientHeight || window.innerHeight;
    const n = flakeCount(w, h, density);
    for (let i = 0; i < n; i++) {
      const f = document.createElement("span");
      f.className = "flake";
      const size = 9 + rnd() * 9;
      f.style.cssText = "position:absolute;top:0;left:0;width:" + size.toFixed(1) + "px;height:" + size.toFixed(1) + "px;will-change:transform;";
      f.innerHTML = flakeSVG(rnd);
      layer.appendChild(f);
      flakes.push(f);
      const x = rnd() * w, sway = 14 + rnd() * 26, dur = 16000 + rnd() * 14000, spin = (rnd() - 0.5) * 220;
      const op = 0.45 + rnd() * 0.4;
      const a = f.animate([
        { transform: `translate(${x}px, -24px) rotate(0deg)`, opacity: 0 },
        { transform: `translate(${x + sway}px, ${h * 0.25}px) rotate(${spin * 0.25}deg)`, opacity: op, offset: 0.12 },
        { transform: `translate(${x - sway * 0.6}px, ${h * 0.55}px) rotate(${spin * 0.55}deg)`, opacity: op, offset: 0.5 },
        { transform: `translate(${x + sway * 0.4}px, ${h * 0.85}px) rotate(${spin * 0.85}deg)`, opacity: op, offset: 0.85 },
        { transform: `translate(${x}px, ${h + 24}px) rotate(${spin}deg)`, opacity: 0 }
      ], { duration: dur, iterations: Infinity, delay: -rnd() * dur, easing: "linear" });
      anims.push(a);
    }
    if (document.hidden) anims.forEach((a) => a.pause());
  }

  function clear() { anims.forEach((a) => a.cancel()); flakes.forEach((f) => f.remove()); anims = []; flakes = []; }
  const onVis = () => anims.forEach((a) => (document.hidden ? a.pause() : a.play()));
  // Rebuild only when the width changes: phones resize the height while scrolling (URL bar).
  let rt, lastW = window.innerWidth;
  const onResize = () => {
    if (window.innerWidth === lastW) return;
    lastW = window.innerWidth;
    clearTimeout(rt); rt = setTimeout(build, 300);
  };
  const onMotion = () => build();

  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("resize", onResize);
  if (mq && mq.addEventListener) mq.addEventListener("change", onMotion);
  build();

  return {
    get running() { return anims.length > 0; },
    stop() {
      clear();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("resize", onResize);
      if (mq && mq.removeEventListener) mq.removeEventListener("change", onMotion);
    }
  };
}
