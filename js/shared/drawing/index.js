// Drawing kit (step 3): one import for screens.
//   import { renderGlass, renderCups, doodle, renderDoodle, fillSlots, startSnow } from "../shared/drawing/index.js";
export { renderGlass, glassSVG, glassDuration, TIMING } from "./glass.js";
export { renderCups, cupSVG } from "./cups.js";
export { doodle, renderDoodle, fillSlots, DOODLES, ORDER_STAGES } from "./doodles.js";
export { startSnow } from "./snow.js";
export { layerBands, normalizeLayers, crayonColor } from "./geometry.js";
export { reducedMotion } from "./pen.js";
