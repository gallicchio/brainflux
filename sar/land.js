// A made-up valley to fly past: a hill, a tower block, a wood, a pond, a mast, two roads.  Everything
// that sends an echo back is a list of points with a height; the same shapes are drawn in the 3D view.

import { seeded, things, HEIGHT } from './radar.js';

export const LAND = { x0: -55, x1: 55, y0: 37, y1: 123 };
export const TOWER = { x0: 6, x1: 18, y0: 66, y1: 76, h: 18 }, WOOD = { x0: -48, x1: -26, y0: 46, y1: 62 }, POND = { x: -42, y: 84, a: 9, b: 7 }, MAST = { x: -2, y: 104, h: 15 };
export const ROADS = [{ x0: 32, x1: 37, y0: 37, y1: 123 }, { x0: -55, x1: 55, y0: 40, y1: 44 }];
const HILL = { x: -16, y: 96, h: 14, s: 13 };

const hump = (x, y, cx, cy, s) => Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * s * s));
const inBox = (b, x, y, m = 0) => x > b.x0 - m && x < b.x1 + m && y > b.y0 - m && y < b.y1 + m;
const inPond = (x, y) => ((x - POND.x) / POND.a) ** 2 + ((y - POND.y) / POND.b) ** 2 < 1;
/** The height of the bare ground (m). */
export const ground = (x, y) => HILL.h * hump(x, y, HILL.x, HILL.y, HILL.s);
/** How fast the place moves up (m a year): the hill swells, the tower sinks with the ground under it. */
export const rising = (x, y, hill = 0.3, tower = -0.15) => hill * hump(x, y, HILL.x, HILL.y, 12) + tower * hump(x, y, 12, 71, 9);
/** What is at a place, for its colour. */
export const kind = (x, y) => (ROADS.some((r) => inBox(r, x, y)) ? 'road' : inPond(x, y) ? 'pond' : inBox(WOOD, x, y) ? 'wood' : 'grass');

/** The trees: where, how tall, how wide. */
export const TREES = (() => { const u = seeded(12), out = []; for (let i = 0; i < 46; i++) out.push({ x: WOOD.x0 + 2 + u() * (WOOD.x1 - WOOD.x0 - 4), y: WOOD.y0 + 2 + u() * (WOOD.y1 - WOOD.y0 - 4), h: 6 + 4 * u(), r: 1.6 + u() }); return out; })();

// Is the way from (x, y, z) to the radar, at the height h over y = 0, blocked?
function hidden(x, y, z, h) {
  for (let s = y - 0.8; s > 36; s -= 0.8) { const up = z + ((h - z) * (y - s)) / y; if (up > 34) return false; if (inBox(TOWER, x, s) && up < TOWER.h - 0.01) return true; if (ground(x, s) > up + 0.05) return true; }
  return false;
}

/** Everything in the valley that echoes: things() of about ten thousand points.  o: {hill, tower: rates (m a year)}. */
export function valley({ hill = 0.3, tower = -0.15, seed = 4 } = {}) {
  const u = seeded(seed), list = [], put = (x, y, z, a, more = {}) => { if (!hidden(x, y, z, HEIGHT)) list.push({ x, y, z, a, phase: 2 * Math.PI * u(), rise: rising(x, y, hill, tower), ...more }); };
  const step = 0.9;
  for (let y = LAND.y0; y < LAND.y1; y += step) for (let x = LAND.x0; x < LAND.x1; x += step) {
    const px = x + step * u(), py = y + step * u(), k = kind(px, py); if (inBox(TOWER, px, py)) continue;
    const z = ground(px, py), dzdy = (ground(px, py + 0.5) - ground(px, py - 0.5)), face = Math.max(0.15, (HEIGHT * 1 - dzdy * -py) / Math.hypot(HEIGHT, py) / 0.6);     // (a slope turned to the radar is brighter)
    put(px, py, z, (k === 'road' ? 0.035 : k === 'pond' ? 0.015 : k === 'wood' ? 0.16 : 0.2) * face * (0.5 + u()));
  }
  // The tower: rows of windows and balconies on the side towards the radar, the corner at its foot, the edge and clutter of its roof.
  const { x0, x1, y0, y1, h } = TOWER, still = { rise: tower };
  for (let z = 2.5; z < h; z += 2.5) for (let x = x0 + 1; x < x1; x += 1.7) put(x, y0, z, 0.8 + 0.5 * u(), still);
  for (let x = x0; x <= x1; x += 0.9) { put(x, y0, 0, 1.1, still); put(x, y0, h, 0.9, still); }
  for (let y = y0 + 1; y < y1; y += 1.3) for (let x = x0 + 0.5; x < x1; x += 1.3) put(x, y, h, 0.4 * (0.4 + u()), still);
  for (const t of TREES) for (let k = 0; k < 16; k++) put(t.x + (u() - 0.5) * 2 * t.r, t.y + (u() - 0.5) * 2 * t.r, ground(t.x, t.y) + t.h * (0.35 + 0.65 * u()), 0.3 * (0.4 + u()));
  for (let z = 1.5; z <= MAST.h; z += 1.7) put(MAST.x, MAST.y, ground(MAST.x, MAST.y) + z, 1);
  for (let y = 46; y < 122; y += 8) put(38.5, y, 1, 0.9);                                                     // the posts along the road
  return things(list);
}

/** A drawing: points every half metre along strokes [[x, y], ...]. */
export function drawing(strokes, seed = 9) {
  const u = seeded(seed), list = [];
  for (const s of strokes) for (let i = 0; i < s.length; i++) { const a = s[Math.max(0, i - 1)], b = s[i], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.8)); for (let k = i ? 1 : n; k <= n; k++) list.push({ x: a[0] + ((b[0] - a[0]) * k) / n, y: a[1] + ((b[1] - a[1]) * k) / n, a: 0.7 + 0.6 * u(), phase: 6.28 * u() }); }
  return things(list);
}
export const FACE = (() => { const ring = (x, y, a, b, f = 0, t = 1) => Array.from({ length: 41 }, (_, i) => { const p = 2 * Math.PI * (f + ((t - f) * i) / 40); return [x + a * Math.cos(p), y + b * Math.sin(p)]; }); return [ring(0, 80, 26, 26), ring(-9, 88, 2.5, 3.5), ring(9, 88, 2.5, 3.5), ring(0, 78, 14, 13, 0.55, 0.95)]; })();
