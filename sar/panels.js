// The flat pictures: maps from above, what was recorded, the arrows laid end to end, cuts seen from the side.
// Each draws one canvas from what it is given and returns the frames it used, so that the page can turn a
// click back into metres.

import { fitCanvas, Frame, themeColors } from '../lib/plot.js';
import { arrow, haloText, handle, phaseColour, compass, wheel, FONT, SMALL, BOLD } from '../mri/draw.js';
import { colorOf } from '../lib/complexcolor.js';
import { HEIGHT, REACH } from './radar.js';
import { LAND, TOWER, MAST, ROADS, POND, WOOD, ground } from './land.js';
import { title } from './view3d.js';

/** The page's colours, with this demo's own. */
export function colours() {
  const cs = getComputedStyle(document.documentElement), get = (n) => cs.getPropertyValue(n).trim();
  return { ...themeColors(), beam: get('--r-beam'), wave: get('--r-wave'), one: get('--r-one'), two: get('--r-two'), three: get('--r-three'), truck: get('--r-truck'), first: get('--r-first'), second: get('--r-second'), sum: get('--r-sum'), up: get('--r-up'), down: get('--r-down') };
}
const TAU = 2 * Math.PI;

/** Colours for heights (0 to 1): deep blue, green, sand, white. */
export function heightColour(f) {
  const S = [[46, 74, 140], [44, 130, 150], [96, 170, 100], [214, 196, 96], [226, 132, 62], [196, 60, 60]], t = Math.max(0, Math.min(0.9999, f)) * (S.length - 1), i = Math.floor(t), u = t - i; return S[i].map((v, k) => v + (S[i + 1][k] - v) * u);
}
/** Colours for sinking (0), still (0.5), rising (1). */
export function rateColour(f) {
  const S = [[28, 92, 196], [110, 160, 220], [178, 180, 178], [232, 150, 96], [206, 52, 36]], t = Math.max(0, Math.min(0.9999, f)) * (S.length - 1), i = Math.floor(t), u = t - i; return S[i].map((v, k) => v + (S[i + 1][k] - v) * u);
}

function blank(canvas, c) { const f = fitCanvas(canvas); f.ctx.fillStyle = c.panel; f.ctx.fillRect(0, 0, f.width, f.height); return f; }
const line = (ctx, pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); };
const off = new WeakMap();
/** Pixels painted once for a key and kept: paint(data) fills w x h RGBA. */
function kept(canvas, key, w, h, paint) {
  let k = off.get(canvas); if (!k) off.set(canvas, (k = { cv: document.createElement('canvas'), key: '' }));
  if (k.key !== key) { k.key = key; if (k.cv.width !== w || k.cv.height !== h) { k.cv.width = w; k.cv.height = h; } const g = k.cv.getContext('2d'); if (!k.img || k.img.width !== w || k.img.height !== h) k.img = g.createImageData(w, h); paint(k.img.data); g.putImageData(k.img, 0, 0); }
  return k.cv;
}

/** A frame with the same scale both ways, as large as fits. */
function evenFrame(ctx, w, h, m, x0, x1, y0, y1) {
  const W = w - m.left - m.right, H = h - m.top - m.bottom, k = Math.min(W / (x1 - x0), H / (y1 - y0)), a = (W - k * (x1 - x0)) / 2, b = (H - k * (y1 - y0)) / 2;
  const f = new Frame(ctx, w, h, { left: m.left + a, right: m.right + a, top: m.top + b, bottom: m.bottom + b }); Object.assign(f, { x0, x1, y0, y1, k }); return f;
}

// ------------------------------------------------------------------ the map from above

/** The outlines of what is in the valley, for a picture that does not show them well by itself. */
function outlines(ctx, f, c) {
  ctx.lineWidth = 1; ctx.strokeStyle = c.accent; ctx.globalAlpha = 0.7; const { x0, x1, y0, y1 } = TOWER; ctx.strokeRect(f.X(x0), f.Y(y1), f.X(x1) - f.X(x0), f.Y(y0) - f.Y(y1)); ctx.setLineDash([3, 3]);
  ctx.strokeRect(f.X(WOOD.x0), f.Y(WOOD.y1), f.X(WOOD.x1) - f.X(WOOD.x0), f.Y(WOOD.y0) - f.Y(WOOD.y1)); ctx.beginPath(); ctx.ellipse(f.X(POND.x), f.Y(POND.y), POND.a * f.k, POND.b * f.k, 0, 0, TAU); ctx.stroke();
  for (const r of ROADS) ctx.strokeRect(f.X(r.x0), f.Y(r.y1), f.X(r.x1) - f.X(r.x0), f.Y(r.y0) - f.Y(r.y1)); ctx.setLineDash([]); ctx.beginPath(); ctx.arc(f.X(MAST.x), f.Y(MAST.y), 3, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
}

/**
 * The map.  o: {title, sub, image: {key, w, h, paint, box: [x0, x1, y0, y1]}, arcs: [{x, r (from the radar, m), h, colour, wide}],
 * marks: [{x, y, colour, name}], guess: {x, y}, pin: {x, y}, from: {x, y} -> to (an arrow), outline, u, roads, inset}.
 */
export function drawMap(canvas, c, o) {
  const { ctx, width: w, height: h } = blank(canvas, c), f = evenFrame(ctx, w, h, { left: 44, right: 12, top: 26, bottom: 36 }, LAND.x0, LAND.x1, LAND.y0, LAND.y1);
  f.clip();
  if (o.image) { const g = o.image, cv = kept(canvas, g.key, g.w, g.h, g.paint), [a, b, d, e] = g.box; ctx.imageSmoothingEnabled = true; ctx.drawImage(cv, f.X(a), f.Y(e), f.X(b) - f.X(a), f.Y(d) - f.Y(e)); }
  if (o.roads) { ctx.fillStyle = o.image ? 'rgba(140,170,255,0.16)' : c.line; for (const r of ROADS.slice(0, 1)) ctx.fillRect(f.X(r.x0), f.Y(r.y1), f.X(r.x1) - f.X(r.x0), f.Y(r.y0) - f.Y(r.y1)); }
  if (o.outline) outlines(ctx, f, c);
  for (const a of o.arcs || []) { const q = Math.sqrt(Math.max(0, a.r * a.r - (a.h ?? HEIGHT) ** 2)); if (!q) continue; ctx.strokeStyle = a.colour; ctx.globalAlpha = a.fade ?? 1; ctx.lineWidth = a.wide || 2; ctx.beginPath(); ctx.arc(f.X(a.x), f.Y(0), q * f.k, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1; }
  ctx.restore();
  if (o.used) { ctx.strokeStyle = c.accent; ctx.lineWidth = 4; ctx.globalAlpha = 0.5; const y = f.bottom - 3; line(ctx, [[Math.max(f.left, f.X(o.used[0])), y], [Math.min(f.right, f.X(o.used[1])), y]]); ctx.globalAlpha = 1; }
  f.axes({ colors: c, xlabel: 'x, along the flight (m)', ylabel: 'y, away from it (m)' });
  if (o.u !== undefined && o.u > LAND.x0 && o.u < LAND.x1) { ctx.fillStyle = c.ink; const x = f.X(o.u), y = f.bottom - 1; ctx.beginPath(); ctx.moveTo(x, y - 9); ctx.lineTo(x - 5, y); ctx.lineTo(x + 5, y); ctx.closePath(); ctx.fill(); }
  ctx.font = SMALL; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  for (const m of o.marks || []) { const x = f.X(m.x), y = f.Y(m.y); if (m.drag) handle(ctx, x, y, 6.5, m.colour, c.panel); else { ctx.strokeStyle = m.colour; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 8, 0, TAU); ctx.stroke(); } if (m.name) haloText(ctx, m.name, x + 12, y, o.image ? '#fff' : c.ink, o.image ? '#000' : c.panel); }
  if (o.shift) { const { from, to, name } = o.shift, a = [f.X(from.x), f.Y(from.y)], b = [Math.max(f.left + 4, Math.min(f.right - 4, f.X(to.x))), f.Y(to.y)]; if (Math.abs(a[0] - b[0]) > 14) { ctx.strokeStyle = ctx.fillStyle = c.truck; arrow(ctx, a[0] + Math.sign(b[0] - a[0]) * 9, a[1], b[0] - Math.sign(b[0] - a[0]) * 7, b[1], 8, 1.8); if (name) { ctx.textAlign = 'center'; haloText(ctx, name, (a[0] + b[0]) / 2, a[1] - 12, '#fff', '#000'); } } }
  if (o.guess) { const x = f.X(o.guess.x), y = f.Y(o.guess.y); ctx.lineWidth = 2; ctx.strokeStyle = c.warn; line(ctx, [[x - 13, y], [x - 5, y]]); line(ctx, [[x + 5, y], [x + 13, y]]); line(ctx, [[x, y - 13], [x, y - 5]]); line(ctx, [[x, y + 5], [x, y + 13]]); ctx.beginPath(); ctx.arc(x, y, 9, 0, TAU); ctx.stroke(); if (o.guess.name) { ctx.textAlign = x > f.right - 60 ? 'right' : 'left'; haloText(ctx, o.guess.name, x + (x > f.right - 60 ? -14 : 14), y - 12, o.image ? '#ff9a90' : c.warn, o.image ? '#000' : c.panel); } }
  title(ctx, o.title, c, o.sub);
  if (o.inset) { const r = 24, n = o.inset.length, x = f.right - 8 - n * (2 * r + 8), y = f.top + r + 8; ctx.fillStyle = c.panel; ctx.globalAlpha = 0.88; ctx.beginPath(); ctx.roundRect(x - 4, y - r - 5, n * (2 * r + 8) + 4, 2 * r + 24, 6); ctx.fill(); ctx.globalAlpha = 1; o.inset.forEach((q, i) => { const cx = x + r + 2 + i * (2 * r + 8); compass(ctx, cx, y, r - 2, q.phase, 0.92, c.line); ctx.font = SMALL; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = c.ink2; ctx.fillText(q.name, cx, y + r + 8); }); }
  if (o.wheel) { wheel(ctx, f.right - 24, f.bottom - 26, 16); ctx.strokeStyle = c.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(f.right - 24, f.bottom - 26, 16, 0, TAU); ctx.stroke(); }
  return f;
}

// Greys for a size, by its square over the brightest's: ( ... ) ** 0.6 without a root for every pixel.
const GREY = Uint8Array.from({ length: 4097 }, (_, i) => 255 * (i / 4096) ** 0.3);
/** Pixels for a map from a picture on (x, r), as it lies if everything is at the height z.  mode 'size' or 'arrow'. */
export function paintFocus(pic, W, H, { bright, mode = 'size', z = 0, box = [LAND.x0, LAND.x1, LAND.y0, LAND.y1] }) {
  const { grid: { x0, dx, nx, r0, dr, nr }, re, im, h } = pic, [a, b, d0, e0] = box, col = new Int32Array(W), part = new Float32Array(W), k2 = 4096 / (bright * bright);
  for (let i = 0; i < W; i++) { const u = (a + ((b - a) * (i + 0.5)) / W - x0) / dx, m = Math.floor(u); col[i] = m < 0 || m >= nx - 1 ? -1 : m; part[i] = u - m; }
  return (d) => {
    const px = new Uint32Array(d.buffer), black = 0xff000000;
    for (let j = 0; j < H; j++) {
      const r = Math.hypot(e0 - ((e0 - d0) * (j + 0.5)) / H, h - z), v = (r - r0) / dr, q = Math.floor(v), t = v - q, f = ((2 * TAU) / pic.lambda) * r, co = Math.cos(f), si = Math.sin(f), o = j * W; if (q < 0 || q >= nr - 1) { px.fill(black, o, o + W); continue; }
      for (let i = 0; i < W; i++) {
        const m = col[i]; if (m < 0) { px[o + i] = black; continue; } const s = part[i], k = q * nx + m, l = k + nx, p0 = re[k] + (re[k + 1] - re[k]) * s, p1 = re[l] + (re[l + 1] - re[l]) * s, q0 = im[k] + (im[k + 1] - im[k]) * s, q1 = im[l] + (im[l + 1] - im[l]) * s, x = p0 + (p1 - p0) * t, y = q0 + (q1 - q0) * t;
        if (mode === 'arrow') { const g = colorOf(x * co - y * si, x * si + y * co, bright * 0.5); px[o + i] = (0xff000000 | (g[2] << 16) | (g[1] << 8) | g[0]) >>> 0; } else { const e = (x * x + y * y) * k2, g = GREY[e < 4096 ? e | 0 : 4096]; px[o + i] = (0xff000000 | (g << 16) | (g << 8) | g) >>> 0; }
      }
    }
  };
}
/** Pixels for a map of angles from compare() (or of a height): cells on (x, r).  colour: (q) => [r, g, b] or null. */
export function paintCells(cells, W, H, h0, colour) {
  const { x0, dx, nx, r0, dr, nr } = cells;
  return (d) => { for (let j = 0; j < H; j++) { const y = LAND.y1 - ((LAND.y1 - LAND.y0) * (j + 0.5)) / H, k = Math.round((Math.hypot(y, h0) - r0) / dr); for (let i = 0, o = j * W * 4; i < W; i++, o += 4) { const m = Math.round((LAND.x0 + ((LAND.x1 - LAND.x0) * (i + 0.5)) / W - x0) / dx), g = k >= 0 && k < nr && m >= 0 && m < nx ? colour(k * nx + m) : null; d[o] = g ? g[0] : 0; d[o + 1] = g ? g[1] : 0; d[o + 2] = g ? g[2] : 0; d[o + 3] = g ? 255 : 0; } } };
}

// ------------------------------------------------------------------ what is recorded

/** Every echo of a pass, side by side: across, where the radar was; up, the distance; colour, the arrow's angle.  Shown up to u. */
export function drawRecord(canvas, c, o) {
  const { ctx, width: w, height: h } = blank(canvas, c), f = new Frame(ctx, w, h, { left: 44, right: 12, top: 26, bottom: 36 }); Object.assign(f, { x0: -REACH, x1: REACH, y0: o.lo, y1: o.hi });
  const { rec } = o, n = rec.u.length, W = n, H = 260, cv = kept(canvas, o.key, W, H, (d) => {
    for (let i = 0; i < W; i++) for (let j = 0; j < H; j++) { const R = o.hi - ((o.hi - o.lo) * (j + 0.5)) / H, [a, b] = rec.at(i, R), g = colorOf(a, b, o.bright), q = (j * W + i) * 4; d[q] = g[0]; d[q + 1] = g[1]; d[q + 2] = g[2]; d[q + 3] = 255; }
  });
  const upto = Math.max(1, Math.min(n, Math.round(((o.u - rec.u[0]) / (rec.u[n - 1] - rec.u[0])) * (n - 1)) + 1)); ctx.fillStyle = '#000'; ctx.fillRect(f.left, f.top, f.w, f.h); ctx.imageSmoothingEnabled = true; ctx.drawImage(cv, 0, 0, upto, H, f.left, f.top, (f.w * upto) / n, f.h);
  f.axes({ colors: c, xlabel: 'where the radar is (m)', ylabel: 'distance (m)' }); const x = f.X(o.u); ctx.strokeStyle = c.accent; ctx.lineWidth = 2; line(ctx, [[x, f.top], [x, f.bottom]]);
  ctx.font = SMALL; ctx.textBaseline = 'middle'; for (const m of o.marks || []) { const R = Math.hypot(m.x - o.u, m.y, HEIGHT); if (R > o.lo && R < o.hi) handle(ctx, x, f.Y(R), 4.5, m.colour, '#fff'); }
  wheel(ctx, f.right - 24, f.top + 24, 16); title(ctx, o.title, c, o.sub); return f;
}

/** Strength against distance for one echo, filled with the colour of its angle.  o: {rec, i, lo, hi, marks: [{R, colour}], fine, title}. */
export function drawEcho(canvas, c, o) {
  const { ctx, width: w, height: h } = blank(canvas, c), f = new Frame(ctx, w, h, { left: 44, right: 12, top: 28, bottom: 36 }); Object.assign(f, { x0: o.lo, x1: o.hi, y0: 0, y1: 1.12 * o.top });
  const n = Math.round(f.w), y = new Float32Array(n), v = Array.from(y, (_, i) => o.rec.at(o.i, f.invX(f.left + i))); v.forEach(([a, b], i) => { y[i] = Math.hypot(a, b); f.y1 = Math.max(f.y1, 1.12 * y[i]); });
  for (let i = 0; i < n; i++) { const [a, b] = v[i]; if (y[i] > 0.004 * o.top) { ctx.fillStyle = phaseColour(Math.atan2(b, a)); ctx.fillRect(f.left + i, f.Y(y[i]), 1.4, f.bottom - f.Y(y[i])); } }
  ctx.strokeStyle = c.ink; ctx.lineWidth = 1.4; line(ctx, Array.from(y, (v, i) => [f.left + i, f.Y(v)])); f.axes({ colors: c, xlabel: 'distance (m)', ylabel: 'how strong', yTicks: false });
  for (const m of o.marks) { const x = f.X(m.R); if (x < f.left || x > f.right) continue; ctx.strokeStyle = m.colour; ctx.lineWidth = 2; ctx.setLineDash([4, 3]); line(ctx, [[x, f.top], [x, f.bottom]]); ctx.setLineDash([]); }
  const a = f.X(o.marks[0].R - o.fine / 2), b = f.X(o.marks[0].R + o.fine / 2), yy = f.top + 8; ctx.strokeStyle = ctx.fillStyle = c.ink; if (b - a > 6) { ctx.lineWidth = 1.3; line(ctx, [[a, yy], [b, yy]]); line(ctx, [[a, yy - 4], [a, yy + 4]]); line(ctx, [[b, yy - 4], [b, yy + 4]]); } ctx.font = SMALL; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; haloText(ctx, `c / 2B = ${o.fine.toFixed(1)} m`, b + 8, yy, c.ink2, c.panel);
  title(ctx, o.title, c, o.sub); return f;
}

// ------------------------------------------------------------------ arrows

/** One big arrow and its angle.  o: {phase, title, sub, lines: [text]}. */
export function drawDial(canvas, c, o) {
  const { ctx, width: w, height: h } = blank(canvas, c), r = Math.min(0.42 * (h - 30), w < 420 ? 0.15 * w : 0.2 * w), x = r + (w < 420 ? 12 : 26), y = 24 + (h - 24) / 2;
  dial(ctx, x, y, r, o.phase, c); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = FONT; ctx.fillStyle = c.ink; const L = o.lines, lh = Math.min(21, (h - 34) / L.length); L.forEach((t, i) => { ctx.fillStyle = i ? c.ink2 : c.ink; ctx.font = i ? FONT : BOLD; ctx.fillText(t, x + r + (w < 420 ? 14 : 26), y + (i - (L.length - 1) / 2) * lh); }); title(ctx, o.title, c, o.sub);
}
function dial(ctx, x, y, r, phase, c, size = 1) {
  ctx.strokeStyle = c.line; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke(); for (let i = 0; i < 12; i++) { const a = (TAU * i) / 12; line(ctx, [[x + r * Math.cos(a), y - r * Math.sin(a)], [x + (r - 5) * Math.cos(a), y - (r - 5) * Math.sin(a)]]); }
  if (size > 0.01) { ctx.strokeStyle = ctx.fillStyle = phaseColour(phase); arrow(ctx, x, y, x + r * size * 0.94 * Math.cos(phase), y - r * size * 0.94 * Math.sin(phase), 13, 4.5); }
}

/**
 * The arrow now, big; and how many turns it has made, against where the radar is: a curve in the arrow's own colours, whose slope is how fast it turns.
 * o: {turns: (u) => turns since it stood straight across, phase: (u), from, to, now: {phase, size}, u, title, sub}.
 */
export function drawFlight(canvas, c, o) {
  const { ctx, width: w, height: h } = blank(canvas, c), r = Math.min(0.36 * (h - 30), 0.15 * w), x = r + 16, y = 26 + (h - 26) / 2; dial(ctx, x, y, r, o.now.phase, c, o.now.size);
  const f = new Frame(ctx, w, h, { left: 2 * r + 74, right: 12, top: 28, bottom: 36 }), low = Math.min(o.turns(Math.max(-REACH, o.from)), o.turns(Math.min(REACH, o.to))); Object.assign(f, { x0: -REACH, x1: REACH, y0: Math.min(1.12 * low, -2), y1: Math.max(1, -0.08 * low) });
  // (Steps short enough that the colour runs smoothly: a sixteenth of a turn.)
  f.clip(); const a = Math.max(-REACH, o.from), b = Math.min(REACH, o.to), n = 900; let p = null; ctx.lineCap = 'butt'; for (let i = 0; i <= n; i++) { const u = a + ((b - a) * i) / n, q = [f.X(u), f.Y(o.turns(u))]; if (p) { const now = u <= o.u; ctx.strokeStyle = now ? phaseColour(o.phase(u)) : c.line; ctx.lineWidth = now ? 6 : 2; line(ctx, [p, q]); } p = q; }
  if (o.u >= a && o.u <= b) { const du = 9, s = (o.turns(o.u + 0.5) - o.turns(o.u - 0.5)); ctx.strokeStyle = c.ink; ctx.lineWidth = 1.6; line(ctx, [[f.X(o.u - du), f.Y(o.turns(o.u) - s * du)], [f.X(o.u + du), f.Y(o.turns(o.u) + s * du)]]); handle(ctx, f.X(o.u), f.Y(o.turns(o.u)), 5, o.colour, c.panel); } ctx.restore();
  f.axes({ colors: c, xlabel: 'where the radar is (m)', ylabel: undefined }); ctx.save(); ctx.translate(f.left - 34, f.top + f.h / 2); ctx.rotate(-Math.PI / 2); ctx.font = SMALL; ctx.fillStyle = c.ink2; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('turns of the arrow', 0, 0); ctx.restore(); title(ctx, o.title, c, o.sub); return f;
}

/**
 * Arrows laid end to end.  o: {list: [{re, im}], title, sub, note, all (the length they are drawn to fit; the sum of their sizes if left out)}.  The whole is turned so that the sum
 * points to the right.  In the box (x, y, w, h) of ctx.
 */
export function chain(ctx, c, list, x, y, w, h, o = {}) {
  let a = 0, b = 0, L = 0; for (const q of list) { a += q.re; b += q.im; L += Math.hypot(q.re, q.im); } const sum = Math.hypot(a, b), all = o.all || L || 1; if (!list.length) return { sum: 0, all: 0 };
  const t = sum > 1e-9 ? -Math.atan2(b, a) : 0, co = Math.cos(t), si = Math.sin(t); let k = (0.9 * w) / all, px = 0, py = 0, y0 = 0, y1 = 0, x0 = 0, x1 = 0; const P = [[0, 0]];
  for (const q of list) { px += q.re * co - q.im * si; py += q.re * si + q.im * co; P.push([px, py]); y0 = Math.min(y0, py); y1 = Math.max(y1, py); x0 = Math.min(x0, px); x1 = Math.max(x1, px); }
  h -= 22; k = Math.min(k, (0.86 * h) / Math.max(1e-9, y1 - y0), (0.94 * w) / Math.max(1e-9, x1 - x0)); const ox = x + 0.05 * w - k * Math.min(0, x0), oy = y + h / 2 + (k * (y0 + y1)) / 2, X = (p) => [ox + k * p[0], oy - k * p[1]];
  const thick = list.length > 60 ? 2.4 : 3.2; for (let i = 0; i < list.length; i++) { const q = list[i], p = X(P[i]), e = X(P[i + 1]); ctx.strokeStyle = ctx.fillStyle = phaseColour(Math.atan2(q.im, q.re)); const d = Math.hypot(e[0] - p[0], e[1] - p[1]); if (d > 7) arrow(ctx, ...p, ...e, Math.min(9, 0.5 * d), thick); else { ctx.lineWidth = thick; line(ctx, [p, e]); } }
  // Under it, to one scale: how long the sum is, and how long it would be if all lined up.
  const e = X(P[P.length - 1]), gy = y + h + 12, full = 0.9 * w, gx = x + 0.05 * w; ctx.lineCap = 'round'; ctx.strokeStyle = c.line; ctx.lineWidth = 9; line(ctx, [[gx, gy], [gx + full, gy]]); if (sum / all > 0.004) { ctx.strokeStyle = c.sum; line(ctx, [[gx, gy], [gx + (full * sum) / all, gy]]); } ctx.lineCap = 'butt';
  if (sum / all < 0.97 && Math.hypot(e[0] - ox, e[1] - oy) > 3) { ctx.strokeStyle = ctx.fillStyle = c.sum; ctx.globalAlpha = 0.8; ctx.setLineDash([4, 4]); ctx.lineWidth = 1.6; line(ctx, [[ox, oy], e]); ctx.setLineDash([]); ctx.globalAlpha = 1; } return { sum, all };
}
export function drawChain(canvas, c, o) {
  const { ctx, width: w, height: h } = blank(canvas, c), right = o.profile ? Math.min(210, 0.42 * w) : 0, r = chain(ctx, c, o.list, 8, 26, w - right - 16, h - 52, o); ctx.font = SMALL; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillStyle = c.ink2;
  const n = o.list.length, room = w - right - 16, share = Math.round((100 * r.sum) / Math.max(r.all, 1e-9)), long = `${n} arrow${n > 1 ? 's' : ''}; the bar: their sum is ${share}% as long as if all lined up`;
  ctx.fillText(!n ? 'nothing measured yet' : ctx.measureText(long).width <= room ? long : `the sum: ${share}% of all lined up`, 10, h - 8, room); title(ctx, o.title, c, o.sub); if (!o.profile) return null;
  // How well they line up for every guess of the height.
  const p = o.profile, f = new Frame(ctx, w, h, { left: w - right + 40, right: 10, top: 28, bottom: 34 }); Object.assign(f, { x0: 0, x1: 1.08 * p.top, y0: p.zs[0], y1: p.zs[p.zs.length - 1] }); ctx.strokeStyle = c.accent; ctx.lineWidth = 2; line(ctx, p.zs.map((z, i) => [f.X(p.y[i]), f.Y(z)])); f.axes({ colors: c, xTicks: false, ylabel: undefined });
  ctx.font = SMALL; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = c.ink2; ctx.fillText('length of the sum', f.left + f.w / 2, f.bottom + 8); ctx.save(); ctx.translate(f.left - 32, f.top + f.h / 2); ctx.rotate(-Math.PI / 2); ctx.textBaseline = 'middle'; ctx.fillText('height (m)', 0, 0); ctx.restore(); const Y = f.Y(p.z); ctx.strokeStyle = c.warn; ctx.lineWidth = 1.5; line(ctx, [[f.left, Y], [f.right, Y]]); handle(ctx, f.right - 8, Y, 6.5, c.warn, c.panel); return f;
}

/** For each place of the radar: the arrow measured, the arrow the guess predicts, and the first turned back by the second.  o: {list: [{u, got, want, size}], u, title, sub}. */
export function drawRows(canvas, c, o) {
  const { ctx, width: w, height: h } = blank(canvas, c), f = new Frame(ctx, w, h, { left: 92, right: 12, top: 28, bottom: 34 }), names = [['measured'], ['the guess', 'predicts'], ['turned back', 'by that']]; const n = Math.max(6, Math.floor(f.w / Math.min(32, f.h / 3))), R = Math.min(f.w / n / 2 - 1.5, f.h / 6 - 3), span = Math.max(8, o.half) * (1 + 1.1 / n); Object.assign(f, { x0: o.x - span, x1: o.x + span, y0: 0, y1: 3 });
  const last = o.list.length - 1, m = o.list.length ? Math.min(o.list.length, 1 + Math.floor((f.X(o.list[last].u) - f.X(o.list[0].u)) / (2 * R + 3))) : 0, pick = Array.from({ length: m }, (_, i) => o.list[Math.round((i * last) / Math.max(1, m - 1))]);
  ctx.font = SMALL; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; names.forEach((t, j) => { ctx.fillStyle = j === 2 ? c.ink : c.ink2; t.forEach((s, i) => ctx.fillText(s, f.left - 8, f.top + ((j + 0.5) * f.h) / 3 + (i - (t.length - 1) / 2) * 13)); });
  ctx.fillStyle = c.bg; ctx.fillRect(f.left, f.top + (2 * f.h) / 3, f.w, f.h / 3); for (const q of pick) { const x = f.X(q.u); if (x < f.left + R - 2 || x > f.right - R + 2) continue; compass(ctx, x, f.top + f.h / 6, R, q.got, q.size, c.line); compass(ctx, x, f.top + f.h / 2, R, q.want, 0.9, c.line); compass(ctx, x, f.top + (5 * f.h) / 6, R, q.got - q.want, q.size, c.line); }
  f.axes({ colors: c, yTicks: false, xlabel: 'where the radar was (m)' }); title(ctx, o.title, c, o.sub); return f;
}

// ------------------------------------------------------------------ turns a second

/** How fast each arrow turns against where the radar is.  o: {lines: [{f: (u) => turns a second, colour, name, dash, from, to}], u, top, title, sub, note}. */
export function drawTurns(canvas, c, o) {
  const { ctx, width: w, height: h } = blank(canvas, c), f = new Frame(ctx, w, h, { left: 48, right: 12, top: 28, bottom: 36 }); Object.assign(f, { x0: -REACH, x1: REACH, y0: -o.top, y1: o.top });
  ctx.strokeStyle = c.ink3; ctx.lineWidth = 1; line(ctx, [[f.left, f.Y(0)], [f.right, f.Y(0)]]); f.clip(); const labels = [];
  for (const l of o.lines) { ctx.strokeStyle = l.colour; ctx.setLineDash(l.dash ? [6, 5] : []); const all = [], got = []; for (let u = Math.max(-REACH, l.from); u <= Math.min(REACH, l.to); u += 1) { const p = [f.X(u), f.Y(l.f(u))]; all.push(p); if (u <= o.u) got.push(p); } ctx.globalAlpha = l.dash ? 0.9 : 0.35; ctx.lineWidth = l.dash ? 2 : 1.5; if (all.length > 1) line(ctx, all); ctx.globalAlpha = 1; ctx.lineWidth = 3; if (!l.dash && got.length > 1) line(ctx, got); ctx.setLineDash([]); if (o.u >= l.from && o.u <= l.to && !l.dash) handle(ctx, f.X(o.u), f.Y(l.f(o.u)), 5, l.colour, c.panel); if (l.cross !== undefined) { ctx.fillStyle = l.colour; ctx.fillRect(f.X(l.cross) - 1, f.Y(0) - 6, 2, 12); } if (l.name && all.length) labels.push([l, all[Math.floor(all.length * (l.where ?? 0.12))]]); }
  ctx.restore(); f.axes({ colors: c, xlabel: 'where the radar is (m)', ylabel: 'turns a second' }); ctx.font = SMALL; ctx.textBaseline = 'middle'; for (const [l, p] of labels) { ctx.textAlign = l.side || 'left'; haloText(ctx, l.name, p[0] + (l.side === 'right' ? -8 : 8), p[1], l.colour, c.panel); }
  ctx.fillStyle = c.ink3; ctx.textAlign = 'right'; haloText(ctx, 'coming closer', f.right - 5, f.top + 10, c.ink2, c.panel); haloText(ctx, 'going away', f.right - 5, f.bottom - 10, c.ink2, c.panel); title(ctx, o.title, c, o.sub); return f;
}

// ------------------------------------------------------------------ from the side

/**
 * A cut across the valley at x, seen along the flight.  o: {x, flat, passes: [{h, colour, wide, R}] (R: the measured distance, drawn as an arc), slice: {key, w, h, paint, box: [y0, y1, z0, z1]}, dot: {y, z},
 * ghosts: [{y, z}], guess: {y, z}, near (show only the valley's part), title, sub}.
 */
export function drawSide(canvas, c, o) {
  const { ctx, width: w, height: h } = blank(canvas, c), near = o.near, f = evenFrame(ctx, w, h, { left: 40, right: 8, top: 26, bottom: 36 }, near ? 44 : -6, near ? 122 : 124, near ? -4 : -3, near ? 26 : Math.max(66, ...o.passes.map((p) => p.h + 10)));
  f.clip(); if (o.slice) { const g = o.slice, cv = kept(canvas, g.key, g.w, g.h, g.paint), [a, b, d, e] = g.box; ctx.fillStyle = '#000'; ctx.fillRect(f.left, f.top, f.w, f.h); ctx.imageSmoothingEnabled = true; ctx.drawImage(cv, f.X(a), f.Y(e), f.X(b) - f.X(a), f.Y(d) - f.Y(e)); }
  const g = (y) => (o.flat ? 0 : ground(o.x, y)), pts = []; for (let y = f.x0; y <= f.x1; y += 1) pts.push([f.X(y), f.Y(g(y))]); ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); if (!o.slice) { ctx.lineTo(f.X(f.x1), f.bottom); ctx.lineTo(f.X(f.x0), f.bottom); ctx.closePath(); ctx.fillStyle = c.line; ctx.fill(); }
  ctx.strokeStyle = o.slice ? '#7aa2ff' : c.ink3; ctx.lineWidth = 1.4; line(ctx, pts); if (!o.flat && o.x > TOWER.x0 - 0.6 && o.x < TOWER.x1 + 0.6) { const a = [f.X(TOWER.y0), f.Y(TOWER.h), f.X(TOWER.y1) - f.X(TOWER.y0), f.Y(0) - f.Y(TOWER.h)]; if (!o.slice) { ctx.fillStyle = c.ink3; ctx.globalAlpha = 0.5; ctx.fillRect(...a); ctx.globalAlpha = 1; } ctx.strokeRect(...a); } if (!o.flat && Math.abs(o.x - MAST.x) < 1.2) line(ctx, [[f.X(MAST.y), f.Y(g(MAST.y))], [f.X(MAST.y), f.Y(g(MAST.y) + MAST.h)]]);
  for (const p of o.passes) { if (p.R) { ctx.strokeStyle = p.colour; ctx.lineWidth = p.wide || 2; ctx.globalAlpha = p.fade ?? 1; ctx.beginPath(); ctx.arc(f.X(0), f.Y(p.h), p.R * f.k, -0.25, 1.35); ctx.stroke(); ctx.globalAlpha = 1; } }
  if (o.dot) { const q = o.dot; ctx.strokeStyle = c.ink2; ctx.lineWidth = 1; ctx.setLineDash([4, 4]); for (const p of o.passes) if (p.sight) line(ctx, [[f.X(0), f.Y(p.h)], [f.X(q.y), f.Y(q.z)]]); ctx.setLineDash([]); }
  for (const q of o.ghosts || []) { ctx.strokeStyle = c.warn; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(f.X(q.y), f.Y(q.z), 4, 0, TAU); ctx.stroke(); } if (o.dot) handle(ctx, f.X(o.dot.y), f.Y(o.dot.z), 6, c.warn, c.panel); ctx.restore();
  if (!near) for (const p of o.passes) { ctx.fillStyle = p.colour; ctx.beginPath(); ctx.arc(f.X(0), f.Y(p.h), p.dot || 4.5, 0, TAU); ctx.fill(); if (p.name) { ctx.font = SMALL; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; haloText(ctx, p.name, f.X(0) + 9, f.Y(p.h) - (p.dy || 0), c.ink2, c.panel); } }
  f.axes({ colors: c, xlabel: 'y, away from the flight (m)', ylabel: 'height (m)' }); title(ctx, o.title, c, o.sub); return f;
}

// ------------------------------------------------------------------ time

/** How far a place has come up, by the arrows.  o: {t: [years], rise: [m] (measured), truth: (t) => m, now, title, sub, turn (m for a whole turn)}. */
export function drawSeries(canvas, c, o) {
  const { ctx, width: w, height: h } = blank(canvas, c), f = new Frame(ctx, w, h, { left: 48, right: 12, top: 28, bottom: 36 }), T = 36; Object.assign(f, { x0: 0, x1: T, y0: o.lo, y1: o.hi });
  ctx.strokeStyle = c.line; ctx.lineWidth = 1; for (let k = Math.ceil(o.lo / (100 * o.turn)); k * 100 * o.turn < o.hi; k++) { const y = f.Y(k * 100 * o.turn); ctx.setLineDash([3, 4]); line(ctx, [[f.left, y], [f.right, y]]); ctx.setLineDash([]); if (k) { ctx.font = SMALL; ctx.fillStyle = c.ink3; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText(`${Math.abs(k)} turn${Math.abs(k) > 1 ? 's' : ''}`, f.right - 4, y - 2); } }
  ctx.strokeStyle = c.ink3; ctx.lineWidth = 1.5; line(ctx, [[f.X(0), f.Y(0)], [f.X(T), f.Y(100 * o.truth(T / 12))]]); o.rise.forEach((v, i) => { if (v === null) return; handle(ctx, f.X(12 * o.t[i]), f.Y(100 * v), i === o.now ? 6 : 4, phaseColour(o.phase[i]), i === o.now ? c.ink : c.panel); }); f.axes({ colors: c, xlabel: 'months after the first pass', ylabel: 'risen (cm)' }); title(ctx, o.title, c, o.sub); return f;
}

/** Guesses of height (across) and of rate (up): how well all arrows line up.  o: {key, v, zs, rates, guess: {z, rate}, title, sub}. */
export function drawBoth(canvas, c, o) {
  const { ctx, width: w, height: h } = blank(canvas, c), f = new Frame(ctx, w, h, { left: 48, right: 12, top: 28, bottom: 36 }), nz = o.zs.length, nr = o.rates.length, dz = o.zs[1] - o.zs[0], dv = 100 * (o.rates[1] - o.rates[0]); Object.assign(f, { x0: o.zs[0] - dz / 2, x1: o.zs[nz - 1] + dz / 2, y0: 100 * o.rates[0] - dv / 2, y1: 100 * o.rates[nr - 1] + dv / 2 });
  const cv = kept(canvas, o.key, nz, nr, (d) => { for (let j = 0; j < nr; j++) for (let i = 0; i < nz; i++) { const g = 255 * Math.min(1, o.v[(nr - 1 - j) * nz + i]) ** 1.3, q = (j * nz + i) * 4; d[q] = g; d[q + 1] = g; d[q + 2] = g; d[q + 3] = 255; } }); ctx.imageSmoothingEnabled = true; ctx.drawImage(cv, f.left, f.top, f.w, f.h);
  f.axes({ colors: c, xlabel: 'guess of the height (m)', ylabel: 'rising (cm a year)' }); const x = f.X(o.guess.z), y = f.Y(100 * o.guess.rate); ctx.strokeStyle = c.warn; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 9, 0, TAU); ctx.stroke(); line(ctx, [[x - 13, y], [x - 5, y]]); line(ctx, [[x + 5, y], [x + 13, y]]); line(ctx, [[x, y - 13], [x, y - 5]]); line(ctx, [[x, y + 5], [x, y + 13]]); title(ctx, o.title, c, o.sub); return f;
}
