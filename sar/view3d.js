// A small 3D view: a camera, a picture with depth, and the two things drawn with them, the valley as it is and
// the valley as the radar makes it out.  Both take the same camera, so turning one turns the other.

import { fitCanvas } from '../lib/plot.js';
import { arrow, haloText, SMALL, BOLD } from '../mri/draw.js';
import { HEIGHT, REACH } from './radar.js';
import { LAND, TOWER, TREES, MAST, ground, kind } from './land.js';

export class Camera {
  /** fit: the corners [x, y, z] that must be in the picture from every side; the picture is made as large as they allow. */
  constructor(fit) { Object.assign(this, { az: 0.42, el: 0.7, dist: 420, fit, target: [0, 1, 2].map((k) => (Math.min(...fit.map((p) => p[k])) + Math.max(...fit.map((p) => p[k]))) / 2) }); this.size(100, 100); }
  size(w, h) {
    this.w = w; this.h = h; const ca = Math.cos(this.az), sa = Math.sin(this.az), ce = Math.cos(this.el), se = Math.sin(this.el); this.r = [ca, -sa, 0]; this.f = [sa * ce, ca * ce, -se]; this.u = [sa * se, ca * se, ce]; 
    this.F = 1; this.cx = this.cy = 0; const q = this.fit.map((p) => this.at(...p)), x0 = Math.min(...q.map((p) => p[0])), x1 = Math.max(...q.map((p) => p[0])), y0 = Math.min(...q.map((p) => p[1])), y1 = Math.max(...q.map((p) => p[1]));
    this.F = Math.min((w - 24) / (x1 - x0), (h - 46) / (y1 - y0)); this.cx = w / 2 - (this.F * (x0 + x1)) / 2; this.cy = (h + 18) / 2 - (this.F * (y0 + y1)) / 2; return this;
  }
  /** [x, y on the canvas, distance from the eye]. */
  at(x, y, z) { const a = x - this.target[0], b = y - this.target[1], c = z - this.target[2], d = a * this.f[0] + b * this.f[1] + c * this.f[2] + this.dist, s = this.F / Math.max(d, 1); return [this.cx + (a * this.r[0] + b * this.r[1]) * s, this.cy - (a * this.u[0] + b * this.u[1] + c * this.u[2]) * s, d]; }
  get key() { return `${this.az.toFixed(3)},${this.el.toFixed(3)},${this.w}x${this.h}`; }
}

/** A picture that knows how far off each of its points is. */
class Raster {
  size(w, h) { if (this.w === w && this.h === h) return; this.w = w; this.h = h; this.img = new ImageData(w, h); this.px = new Uint32Array(this.img.data.buffer); this.z = new Float32Array(w * h); }
  clear() { this.px.fill(0); this.z.fill(1e9); }
  tri(a, b, c, col) {
    const { w, h, px, z } = this, [ax, ay, az] = a, [bx, by, bz] = b, [cx, cy, cz] = c, area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(area) < 1e-6) return;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy))), k = 1 / area;
    // The shares u and v of the corners a and b at a pixel change by the same amounts from each pixel to the next.
    const ux = (by - cy) * k, vx = (cy - ay) * k, dx = ux * (az - cz) + vx * (bz - cz), X = x0 + 0.5;
    for (let y = y0; y <= y1; y++) {
      const Y = y + 0.5; let u = ((bx - X) * (cy - Y) - (cx - X) * (by - Y)) * k, v = ((cx - X) * (ay - Y) - (ax - X) * (cy - Y)) * k, d = cz + u * (az - cz) + v * (bz - cz);
      for (let q = y * w + x0, e = y * w + x1; q <= e; q++, u += ux, v += vx, d += dx) if (u >= -0.001 && v >= -0.001 && u + v <= 1.001 && d < z[q]) { z[q] = d; px[q] = col; }
    }
  }
  dot([x, y, d], r, col) {
    const { w, h, px, z } = this, x0 = Math.max(0, Math.round(x - r)), x1 = Math.min(w - 1, Math.round(x + r)), y0 = Math.max(0, Math.round(y - r)), y1 = Math.min(h - 1, Math.round(y + r)), r2 = (r + 0.4) ** 2;
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) { if ((i - x) ** 2 + (j - y) ** 2 > r2) continue; const q = j * w + i; if (d < z[q]) { z[q] = d; px[q] = col; } }
  }
}
export const pack = (r, g, b) => (255 << 24) | (Math.max(0, Math.min(255, b)) << 16) | (Math.max(0, Math.min(255, g)) << 8) | Math.max(0, Math.min(255, r)) | 0;
const lit = ([r, g, b], k) => pack(r * k, g * k, b * k);

// ------------------------------------------------------------------ the valley as it is

const isDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
const COLOUR = { grass: [176, 200, 140], road: [150, 146, 142], pond: [120, 170, 214], wood: [140, 172, 108], tower: [214, 196, 178], tree: [84, 132, 72], flat: [214, 210, 194] };
const NIGHT = { grass: [84, 104, 68], road: [92, 90, 90], pond: [52, 88, 124], wood: [66, 90, 54], tower: [150, 134, 120], tree: [54, 92, 50], flat: [82, 82, 76] };

function box(R, P, b, z0, h, col) {
  const { x0, x1, y0, y1 } = b, q = (p, c) => { R.tri(p[0], p[1], p[2], c); R.tri(p[0], p[2], p[3], c); };
  q([P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, h), P(x0, y0, h)], lit(col, 0.94)); q([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, h), P(x0, y1, h)], lit(col, 0.6));
  q([P(x0, y0, z0), P(x0, y1, z0), P(x0, y1, h), P(x0, y0, h)], lit(col, 0.78)); q([P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, h), P(x1, y0, h)], lit(col, 0.7)); q([P(x0, y0, h), P(x1, y0, h), P(x1, y1, h), P(x0, y1, h)], lit(col, 1.08));
}
const LAYERS = new WeakMap();
const layer = (canvas) => { let l = LAYERS.get(canvas); if (!l) LAYERS.set(canvas, (l = { cv: document.createElement('canvas'), R: new Raster(), key: '' })); return l; };

/** The ground, the tower, the trees: only when the view or the scene changes.  Returns the depths, to hide what is behind. */
function backdrop(canvas, cam, scene, dpr) {
  const l = layer(canvas), key = `${cam.key}|${scene}|${isDark()}|${dpr}`; if (l.key === key) return l; l.key = key;
  const k = Math.min(dpr, 1.5), R = l.R, C = isDark() ? NIGHT : COLOUR; R.size(Math.round(cam.w * k), Math.round(cam.h * k)); R.clear();
  const P = (x, y, z) => { const p = cam.at(x, y, z); return [p[0] * k, p[1] * k, p[2]]; };
  if (scene === 'valley') {
    const step = 1.35, nx = Math.round((LAND.x1 - LAND.x0) / step), ny = Math.round((LAND.y1 - LAND.y0) / step), v = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const x = LAND.x0 + i * step, y = LAND.y0 + j * step; v.push(P(x, y, ground(x, y))); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = LAND.x0 + (i + 0.5) * step, y = LAND.y0 + (j + 0.5) * step, a = j * (nx + 1) + i, gx = ground(x + 0.7, y) - ground(x - 0.7, y), gy = ground(x, y + 0.7) - ground(x, y - 0.7), s = (1.4 - 0.55 * -gx - 0.5 * gy) / Math.hypot(1.4, gx, gy), c = lit(C[kind(x, y)], 0.5 + 0.5 * s + 0.02 * ((i * 7 + j * 13) % 3));
      R.tri(v[a], v[a + 1], v[a + nx + 2], c); R.tri(v[a], v[a + nx + 2], v[a + nx + 1], c);
    }
    box(R, P, TOWER, 0, TOWER.h, C.tower);
    for (let z = 2.5; z < TOWER.h - 1; z += 2.5) for (let x = TOWER.x0 + 1; x < TOWER.x1 - 0.8; x += 1.7) { const c = lit(C.tower, 0.55), y = TOWER.y0 - 0.05; R.tri(P(x, y, z), P(x + 0.9, y, z), P(x + 0.9, y, z + 1.3), c); R.tri(P(x, y, z), P(x + 0.9, y, z + 1.3), P(x, y, z + 1.3), c); }
    for (const t of TREES) for (let j = 0; j < 5; j++) { const p = P(t.x, t.y, t.h * (0.42 + 0.14 * j)); p[2] -= 1; R.dot(p, ((t.r * (1.15 - 0.18 * j)) * cam.F * k) / p[2], lit(C.tree, 0.72 + 0.09 * j)); }
    const m0 = ground(MAST.x, MAST.y); for (let z = 0; z <= MAST.h; z += 0.3) R.dot(P(MAST.x, MAST.y, m0 + z), 0.7 * k, isDark() ? pack(210, 210, 215) : pack(70, 70, 76));
    for (let y = 46; y < 122; y += 8) for (let z = 0; z < 1.6; z += 0.3) R.dot(P(38.5, y, z), 0.6 * k, isDark() ? pack(200, 200, 200) : pack(90, 90, 90));
  } else { const c = lit(C.flat, 1), { x0, x1, y0, y1 } = LAND; R.tri(P(x0, y0, 0), P(x1, y0, 0), P(x1, y1, 0), c); R.tri(P(x0, y0, 0), P(x1, y1, 0), P(x0, y1, 0), c); }
  l.cv.width = R.w; l.cv.height = R.h; l.cv.getContext('2d').putImageData(R.img, 0, 0); l.k = k; return l;
}

/** The radar's carrier: a little aeroplane at (x, y, z), flying along +x, `s` metres from wing tip to wing tip. */
function aeroplane(ctx, cam, x, y, z, s, fill, ink) {
  const poly = (pts) => { ctx.beginPath(); pts.forEach(([a, b, c]) => { const p = cam.at(x + a * s, y + b * s, z + c * s); ctx.lineTo(p[0], p[1]); }); ctx.closePath(); ctx.fill(); ctx.stroke(); };
  ctx.fillStyle = fill; ctx.strokeStyle = ink; ctx.lineWidth = 1; ctx.lineJoin = 'round';
  poly([[0.08, 0.5, 0.02], [-0.06, 0.5, 0.02], [-0.1, 0, 0], [-0.06, -0.5, 0.02], [0.08, -0.5, 0.02], [0.14, 0, 0]]); poly([[-0.42, 0.17, 0], [-0.5, 0.17, 0], [-0.5, -0.17, 0], [-0.42, -0.17, 0], [-0.36, 0, 0]]);
  poly([[0.42, 0, 0], [0.34, 0.05, 0.02], [-0.45, 0.03, 0.02], [-0.5, 0, 0.02], [-0.45, -0.03, 0.02], [0.34, -0.05, 0.02]]); poly([[-0.36, 0, 0.02], [-0.47, 0, 0.18], [-0.52, 0, 0.18], [-0.5, 0, 0]]);
}

/**
 * The world.  o: {cam, scene ('flat' | 'valley'), marks: [{x, y, colour, size}] (reflectors), u, h, tracks: [{h, colour, wide, path}], edge (the beam's sine, or
 * 0), ring (how far the pulse has got, m) , back: [{x, y, z, r, colour}] (echoes on their way back), sight: {x, y, z} (what the radar is watching), used: [from, to],
 * trucks: [{x, y, colour}], pin: {x, y, z}, words}.
 */
export function drawWorld(canvas, c, o) {
  const { ctx, width: w, height: h, dpr } = fitCanvas(canvas), cam = o.cam.size(w, h), l = backdrop(canvas, cam, o.scene, dpr), P = (x, y, z) => cam.at(x, y, z);
  ctx.fillStyle = c.panel; ctx.fillRect(0, 0, w, h); ctx.imageSmoothingEnabled = true; ctx.drawImage(l.cv, 0, 0, w, h);
  const path = (pts, close = false) => { ctx.beginPath(); pts.forEach((p, i) => { const q = P(...p); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); if (close) ctx.closePath(); };
  const { x0, x1, y0, y1 } = LAND, H = o.h ?? HEIGHT, lift = o.scene === 'valley' ? ground : () => 0;
  if (o.scene === 'flat') { ctx.strokeStyle = c.line; ctx.lineWidth = 1; for (let x = -40; x <= 40; x += 20) { path([[x, y0, 0], [x, y1, 0]]); ctx.stroke(); } for (let y = 40; y <= 120; y += 20) { path([[x0, y, 0], [x1, y, 0]]); ctx.stroke(); } }
  // Straight under the flight.
  ctx.strokeStyle = c.ink3; ctx.lineWidth = 1; ctx.setLineDash([3, 4]); path([[-REACH, 0, 0], [REACH, 0, 0]]); ctx.stroke(); path([[o.u, 0, 0], [o.u, 0, H]]); ctx.stroke(); ctx.setLineDash([]);
  if (o.edge) {
    // Where the antenna looks: the beam's footprint, and its edges down to it.
    const t = o.edge / Math.sqrt(1 - o.edge ** 2), side = (s) => Array.from({ length: 15 }, (_, i) => { const y = y0 + ((y1 - y0) * i) / 14; return [Math.max(x0 - 20, Math.min(x1 + 20, o.u + s * t * Math.hypot(y, H))), y, 0]; }), a = side(-1), b = side(1);
    path([...a, ...b.reverse()], true); ctx.fillStyle = c.beam; ctx.globalAlpha = 0.24; ctx.fill(); ctx.globalAlpha = 0.9; ctx.strokeStyle = c.beam; ctx.lineWidth = 1.2; ctx.stroke(); ctx.globalAlpha = 0.5;
    for (const p of [a[0], a[14], b[0], b[14]]) { path([[o.u, 0, H], p]); ctx.stroke(); } ctx.globalAlpha = 1;
  }
  const circle = (x, y, z, r, col, wide, fade = 1) => {        // where a sphere about (x, y, z) meets the ground; and, faintly, its cut straight up and away
    const q = Math.sqrt(Math.max(0, r * r - z * z)); ctx.strokeStyle = col; ctx.lineWidth = wide;
    if (q > 0) { ctx.globalAlpha = fade; ctx.beginPath(); let on = false; for (let i = 0; i <= 120; i++) { const f = (2 * Math.PI * i) / 120, gx = x + q * Math.cos(f), gy = y + q * Math.sin(f); if (gx < x0 - 1 || gx > x1 + 1 || gy < y0 - 1 || gy > y1 + 1) { on = false; continue; } const p = P(gx, gy, 0); if (on) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); on = true; } ctx.stroke(); }
    ctx.lineWidth = 1; ctx.globalAlpha = 0.35 * fade; for (const d of [0, 0.45, -0.45]) { ctx.beginPath(); let on = false; for (let i = 0; i <= 60; i++) { const e = -Math.PI / 2 + (Math.PI * 0.75 * i) / 60, gz = z + r * Math.sin(e), gy = y + r * Math.cos(e) * Math.cos(d) * (o.away ?? 1), gx = x + r * Math.cos(e) * Math.sin(d); if (gz < 0 || gy > y1 + 25 || gz > 95) { on = false; continue; } const p = P(gx, gy, gz); if (on) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); on = true; } ctx.stroke(); }
    ctx.globalAlpha = 1;
  };
  if (o.ring) circle(o.u, 0, H, o.ring, c.wave, 3); for (const q of o.back || []) circle(q.x, q.y, 0.01, q.r, q.colour, 1.8, q.fade ?? 0.8);
  // Reflectors: three square plates that send the wave back where it came from.
  for (const q of o.marks || []) { const s = 2.6 * (q.size || 1), z = lift(q.x, q.y), a = [q.x, q.y + s / 2, z + 0.6]; ctx.lineWidth = 1.2; ctx.strokeStyle = c.panel; ctx.fillStyle = q.colour; for (const [i, tri] of [[[a[0] - s, a[1] - s, a[2]], [a[0] + s, a[1] - s, a[2]]], [[a[0] - s, a[1] - s, a[2]], [a[0], a[1], a[2] + s * 1.6]], [[a[0] + s, a[1] - s, a[2]], [a[0], a[1], a[2] + s * 1.6]]].entries()) { path([a, ...tri], true); ctx.globalAlpha = [0.55, 0.95, 0.8][i]; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke(); } }
  for (const q of o.trucks || []) { const col = q.colour, b = { x0: q.x - 1.6, x1: q.x + 1.6, y0: q.y - 3.4, y1: q.y + 3.4 }, f = [[[b.x0, b.y0, 0], [b.x1, b.y0, 0], [b.x1, b.y0, 3], [b.x0, b.y0, 3]], [[b.x0, b.y0, 0], [b.x0, b.y1, 0], [b.x0, b.y1, 3], [b.x0, b.y0, 3]], [[b.x0, b.y0, 3], [b.x1, b.y0, 3], [b.x1, b.y1, 3], [b.x0, b.y1, 3]]]; ctx.strokeStyle = c.panel; ctx.lineWidth = 0.8; f.forEach((p, i) => { path(p, true); ctx.fillStyle = col; ctx.fill(); ctx.fillStyle = 'rgba(0,0,0,0.18)'; if (i === 1) ctx.fill(); ctx.stroke(); }); if (q.v) { const a = P(q.x, q.y + Math.sign(q.v) * 4, 3), e = P(q.x, q.y + Math.sign(q.v) * (4 + 2.2 * Math.abs(q.v)), 3); ctx.strokeStyle = ctx.fillStyle = col; arrow(ctx, a[0], a[1], e[0], e[1], 8, 2.2); } }
  for (const t of o.tracks || [{ h: H }]) { ctx.strokeStyle = t.colour || c.ink2; ctx.lineWidth = t.wide || 1.3; ctx.globalAlpha = t.fade ?? 1; path(t.path ? Array.from({ length: 151 }, (_, i) => { const u = -REACH + i, [a, b] = t.path(u); return [u, a * 3, t.h + b * 3]; }) : [[-REACH, 0, t.h], [REACH, 0, t.h]]); ctx.stroke(); ctx.globalAlpha = 1; }
  if (o.used) { ctx.strokeStyle = c.accent; ctx.lineWidth = 5; ctx.globalAlpha = 0.45; path([[o.used[0], 0, H], [o.used[1], 0, H]]); ctx.stroke(); ctx.globalAlpha = 1; }
  if (o.sight) { const q = o.sight; ctx.strokeStyle = q.colour || c.accent; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); path([[o.u, 0, H], [q.x, q.y, q.z || 0]]); ctx.stroke(); ctx.setLineDash([]); }
  if (o.pin) { const q = o.pin, a = P(q.x, q.y, q.z), b = P(q.x, q.y, Math.max(q.z + 14, 14)); ctx.strokeStyle = c.warn; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.fillStyle = c.warn; ctx.beginPath(); ctx.arc(b[0], b[1], 4.5, 0, 2 * Math.PI); ctx.fill(); ctx.beginPath(); ctx.arc(a[0], a[1], 2.5, 0, 2 * Math.PI); ctx.fill(); }
  const e = o.wobble ? o.wobble(o.u) : [0, 0]; aeroplane(ctx, cam, o.u, 3 * e[0], H + 3 * e[1], 17, c.panel, c.ink);
  if (o.words) { ctx.font = SMALL; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; haloText(ctx, o.words, 10, h - 8, c.ink2, c.panel); }
  title(ctx, o.title || 'The world', c, o.sub);
}
export function title(ctx, text, c, sub = '') { ctx.font = BOLD; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; haloText(ctx, text, 10, 13, c.ink, c.panel); if (sub) { const w = ctx.measureText(text).width; ctx.font = SMALL; haloText(ctx, sub, 18 + w, 13.5, c.ink2, c.panel); } }

// ------------------------------------------------------------------ the valley as the radar makes it out

/**
 * The model: a surface {nx, nr, x, y, z, colour (packed), ok} or points [{x, y, z, colour, r}].  o: {cam, surface, points, key, pin, title, sub, bar}.
 */
export function drawModel(canvas, c, o) {
  const { ctx, width: w, height: h, dpr } = fitCanvas(canvas), cam = o.cam.size(w, h), l = layer(canvas), key = `${cam.key}|${o.key}|${isDark()}|${dpr}`;
  if (l.key !== key) {
    l.key = key; const k = Math.min(dpr, 1.5), R = l.R; R.size(Math.round(w * k), Math.round(h * k)); R.clear(); const P = (x, y, z) => { const p = cam.at(x, y, z); return [p[0] * k, p[1] * k, p[2]]; };
    if (o.surface) { const { nx, nr, x, y, z, colour, ok } = o.surface, v = new Array(nx * nr); for (let q = 0; q < v.length; q++) if (ok[q]) v[q] = P(x[q], y[q], z[q]); for (let j = 0; j < nr - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, e = a + nx, f = e + 1; if (v[a] && v[b] && v[f]) R.tri(v[a], v[b], v[f], colour[a]); if (v[a] && v[f] && v[e]) R.tri(v[a], v[f], v[e], colour[a]); } }
    if (o.points) for (const q of o.points) { const p = P(q.x, q.y, q.z); R.dot(p, Math.max(0.6, (q.r * cam.F * k) / p[2]), q.colour); }
    l.cv.width = R.w; l.cv.height = R.h; l.cv.getContext('2d').putImageData(R.img, 0, 0);
  }
  ctx.fillStyle = c.panel; ctx.fillRect(0, 0, w, h);
  const { x0, x1, y0, y1 } = LAND, P = (x, y, z) => cam.at(x, y, z); ctx.strokeStyle = c.line; ctx.lineWidth = 1; for (const s of [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]]) { const a = P(...s[0], 0), b = P(...s[1], 0); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  ctx.imageSmoothingEnabled = true; ctx.drawImage(l.cv, 0, 0, w, h);
  if (o.pin) { const q = o.pin, a = P(q.x, q.y, q.z), b = P(q.x, q.y, Math.max(q.z + 14, 14)); ctx.strokeStyle = ctx.fillStyle = c.warn; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.beginPath(); ctx.arc(b[0], b[1], 4.5, 0, 2 * Math.PI); ctx.fill(); }
  title(ctx, o.title, c, o.sub); if (o.note) { ctx.font = SMALL; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; haloText(ctx, o.note, w / 2, h / 2, c.ink2, c.panel); }
  if (o.bar) colourBar(ctx, w - 14, h - 14, o.bar, c);
}
/** A scale of colours, its right end at (x, y).  bar: {lo, hi, unit, colour: (0 to 1) => [r, g, b]}. */
export function colourBar(ctx, x, y, bar, c) {
  const L = 90, a = x - L; for (let i = 0; i < L; i++) { const [r, g, b] = bar.colour(i / (L - 1)); ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`; ctx.fillRect(a + i, y - 8, 1.5, 8); }
  ctx.font = SMALL; ctx.textBaseline = 'bottom'; ctx.textAlign = 'left'; haloText(ctx, bar.lo, a, y - 11, c.ink2, c.panel); ctx.textAlign = 'right'; haloText(ctx, bar.hi, x, y - 11, c.ink2, c.panel);
}
