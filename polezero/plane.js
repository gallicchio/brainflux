// The s-plane: poles as crosses, zeros as rings, what a pole at each place would do drawn faintly
// behind them, and, for a loop, the tracks its poles run along.

import { contour, keptPicture, niceTicks, tickLabel } from '../lib/plot.js';
import { haloText, SMALL, BOLD } from '../mri/draw.js';
import { logAbs } from './system.js';

/** The page's colours for this demo, from its stylesheet. */
export function colours() {
  const cs = getComputedStyle(document.documentElement), get = (n) => cs.getPropertyValue(n).trim();
  return {
    ink: get('--ink'), ink2: get('--ink-2'), ink3: get('--ink-3'), line: get('--line'), panel: get('--panel'), accent: get('--accent'), warn: get('--warn'),
    poles: [1, 2, 3, 4, 5, 6].map((i) => get(`--pz-${i}`)), zero: get('--pz-zero'), freq: get('--pz-freq'), left: get('--pz-left'), right: get('--pz-right'), low: get('--pz-low'), high: get('--pz-high'), loop: get('--pz-loop'), key: get('--ink') + get('--panel'),
  };
}

/** Where the plane sits on its canvas: span is how far up the imaginary axis goes. */
export class View {
  constructor(width, height, span) { this.w = width; this.h = height; this.unit = height / (2.14 * span); this.cx = Math.round(width * 0.71); this.cy = Math.round(height / 2); this.span = span; }
  X(re) { return this.cx + re * this.unit; }
  Y(im) { return this.cy - im * this.unit; }
  re(x) { return (x - this.cx) / this.unit; }
  im(y) { return (this.cy - y) / this.unit; }
  /** The part of the plane a root may be dragged over. */
  get box() { const pad = 12 / this.unit; return { left: this.re(0) + pad, right: this.re(this.w) - pad, top: this.im(0) - pad }; }
}

export function cross(ctx, x, y, r, colour, width, halo) {
  for (const [c, w] of halo ? [[halo, width + 3.5], [colour, width]] : [[colour, width]]) {
    ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); ctx.stroke();
  }
  ctx.lineCap = 'butt';
}
export function ring(ctx, x, y, r, colour, width, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); if (fill) { ctx.fillStyle = fill; ctx.fill(); } ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.stroke(); }

/** The motion e^{re t} cos(im t), as a little graph in a box centred on (x, y). */
function motion(ctx, x, y, w, h, re, im, T) {
  const n = 44; ctx.beginPath(); let up = 1;
  if (re > 0) up = Math.exp(-re * T);
  for (let i = 0; i <= n; i++) { const t = (i / n) * T, v = up * Math.exp(re * t) * Math.cos(im * t), px = x - w / 2 + (i / n) * w, py = y - (h / 2) * v; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
  ctx.stroke();
}

// Height as colour: deep water, shallows, meadow, rock, snow.
const RAMP = [[0, 40, 70, 130], [0.25, 82, 140, 190], [0.42, 150, 196, 190], [0.55, 156, 188, 128], [0.72, 196, 170, 116], [0.88, 226, 214, 200], [1, 255, 255, 255]];
export function tint(t) { let i = 1; while (i < RAMP.length - 1 && RAMP[i][0] < t) i++; const a = RAMP[i - 1], b = RAMP[i], f = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0]))); return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f]; }

const HEIGHT = { cv: null };
/** The height log10|H| over the plane as colour and contours, four to every power of ten; range: {lo, hi} of the colours. */
function heights(ctx, v, sys, c, range) {
  const Q = 5, W = Math.ceil(v.w / Q) + 1, H = Math.ceil(v.h / Q) + 1, cv = (HEIGHT.cv ||= document.createElement('canvas')); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), im = g.createImageData(W, H), d = im.data, dark = parseInt(c.panel.slice(1, 3), 16) < 128, f = new Float32Array(W * H), wash = dark ? 0.42 : 0.38, paper = dark ? 28 : 255;
  let top = -9, low = 9;
  for (let j = 0, o = 0; j < H; j++) for (let i = 0; i < W; i++, o += 4) {
    const h = logAbs(sys, v.re(i * Q), v.im(j * Q)) / Math.LN10, q = tint(((h - range.lo) / (1.42 * (range.hi - range.lo))) * 1.15); f[j * W + i] = h; top = Math.max(top, h); low = Math.min(low, h);
    for (let k = 0; k < 3; k++) d[o + k] = q[k] + (paper - q[k]) * wash; d[o + 3] = 255;
  }
  g.putImageData(im, 0, 0); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(cv, -Q / 2, -Q / 2, W * Q, H * Q);
  ctx.strokeStyle = c.ink; ctx.lineWidth = 1;
  for (let m = Math.ceil(Math.max(low, range.lo - 1) * 4); m <= Math.min(top, range.hi + 1.5) * 4; m++) { ctx.globalAlpha = m % 4 ? 0.16 : 0.4; ctx.beginPath(); contour(f, W, H, m / 4, (x0, y0, x1, y1) => { ctx.moveTo(x0 * Q, y0 * Q); ctx.lineTo(x1 * Q, y1 * Q); }); ctx.stroke(); }
  ctx.globalAlpha = 1;
}

/**
 * Draw the plane.  o: {items, sys, sel (id), back: 'motions', 'height' or 'plain', w (the marker's
 * frequency, or null), lines (join the marker to every root), ghosts (items as they were when the
 * drag began, or null), hue(item) => colour, span,
 * range ({lo, hi}, powers of ten, of the colours of 'height'),
 * loop: null or {track, poles (closed loop), hues, cross: crossings}}.  Returns the View.
 */
export function drawPlane(canvas, o) {
  const c = colours(), key = `${o.span}|${o.back}|${c.key}|${o.back === 'height' ? JSON.stringify([o.sys, o.range]) : ''}|${o.loop ? 1 : 0}`;
  const { ctx, width, height, data: v } = keptPicture(canvas, key, (g, w, h) => ground(g, w, h, o, c));
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, width, height); ctx.clip();
  if (o.loop) drawTracks(ctx, v, o.loop, c);
  if (o.ghosts) for (const it of o.ghosts) {
    const now = o.items.find((q) => q.id === it.id); ctx.globalAlpha = 0.35;
    for (const s of it.pair && it.im ? [1, -1] : [1]) {
      const x = v.X(it.re), y = v.Y(s * (it.im || 0)), col = it.kind === 'p' ? o.hue(it) : c.zero;
      if (now) { const X = v.X(now.re), Y = v.Y(s * (now.im || 0)); if (Math.hypot(X - x, Y - y) < 3) continue; ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(X, Y); ctx.stroke(); ctx.setLineDash([]); }
      if (it.kind === 'p') cross(ctx, x, y, 5, col, 2); else ring(ctx, x, y, 6, col, 1.8);
    }
    ctx.globalAlpha = 1;
  }
  if (o.w !== null && o.lines) {
    ctx.lineWidth = 1.4;
    for (const it of o.items) { ctx.strokeStyle = it.kind === 'p' ? o.hue(it) : c.zero; ctx.setLineDash(it.kind === 'p' ? [] : [5, 3]); for (const s of it.pair ? [1, -1] : [1]) { ctx.beginPath(); ctx.moveTo(v.X(0), v.Y(o.w)); ctx.lineTo(v.X(it.re), v.Y(s * (it.im || 0))); ctx.stroke(); } }
    ctx.setLineDash([]);
  }
  // (Two roots on the same spot get a "2" beside them.)
  const seen = new Map();
  for (const it of [...o.items.filter((q) => q.kind === 'z'), ...o.items.filter((q) => q.kind === 'p')]) {
    const picked = it.id === o.sel, col = it.kind === 'p' ? o.hue(it) : c.zero, quiet = o.loop && it.kind === 'p';
    for (const s of it.pair && it.im ? [1, -1] : [1]) {
      const x = v.X(it.re), y = v.Y(s * (it.im || 0));
      if (x < 4 || x > v.w - 4 || y < 4 || y > v.h - 4) { edgeMark(ctx, v, x, y, col); continue; }
      if (picked) { ctx.fillStyle = col; ctx.globalAlpha = 0.16; ctx.beginPath(); ctx.arc(x, y, 17, 0, 2 * Math.PI); ctx.fill(); ctx.globalAlpha = 1; }
      if (it.kind === 'p') cross(ctx, x, y, quiet ? 5.5 : 8, quiet ? c.ink2 : col, quiet ? 2 : 3.4, c.panel); else { ring(ctx, x, y, 8, c.panel, 6); ring(ctx, x, y, 8, col, 2.8); }
      const at = `${it.kind}${it.re.toFixed(2)},${(s * (it.im || 0)).toFixed(2)}`, count = (seen.get(at) || 0) + (it.pair && !it.im ? 2 : 1); seen.set(at, count);
      if (count > 1) { ctx.font = BOLD; ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; haloText(ctx, `×${count}`, x + 9, y - 6, col, c.panel); }
    }
  }
  if (o.loop) o.loop.poles.forEach((p, i) => { const x = v.X(p[0]), y = v.Y(p[1]); if (x < 4 || x > v.w - 4 || y < 4 || y > v.h - 4) edgeMark(ctx, v, x, y, o.loop.hues[i]); else cross(ctx, x, y, 8, o.loop.hues[i], 3.6, c.panel); });
  if (o.w !== null) { const y = v.Y(o.w); ring(ctx, v.cx, y, 6.5, c.panel, 2, c.freq); ctx.font = SMALL; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; haloText(ctx, `ω = ${o.w.toFixed(2)}`, v.cx + 12, y, c.freq, c.panel); }
  ctx.restore();
  return v;
}

function edgeMark(ctx, v, x, y, col) {
  const X = Math.max(9, Math.min(v.w - 9, x)), Y = Math.max(9, Math.min(v.h - 9, y)), a = Math.atan2(y - Y, x - X);
  ctx.save(); ctx.translate(X, Y); ctx.rotate(a); ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-5, -6); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill(); ctx.restore();
}

function ground(ctx, w, h, o, c) {
  const v = new View(w, h, o.span), im = niceTicks(-o.span, o.span, 9), step = im[1] - im[0];
  ctx.fillStyle = c.panel; ctx.fillRect(0, 0, w, h);
  if (o.back === 'height') heights(ctx, v, o.sys, c, o.range);
  else { ctx.fillStyle = c.left; ctx.fillRect(0, 0, v.cx, h); }
  ctx.globalAlpha = o.back === 'height' ? 0.3 : 1; ctx.fillStyle = c.right; ctx.fillRect(v.cx, 0, w - v.cx, h); ctx.globalAlpha = 1;
  if (o.back === 'motions') {
    // One little graph per patch of the plane: what a pole there would do.
    const nx = Math.max(4, Math.round(w / 92)), ny = 2 * Math.round(h / 172) + 1, bw = Math.min(60, (w / nx) * 0.72), bh = Math.min(38, (h / ny) * 0.55), T = 14 / o.span;
    ctx.lineWidth = 1.5;
    const xs = []; const dx = w / nx; for (let x = v.cx; x > -dx; x -= dx) xs.push(x); for (let x = v.cx + dx; x < w + dx / 2; x += dx) xs.push(x);
    for (const x of xs) for (let j = 0; j < ny; j++) {
      const y = v.cy + ((j - (ny - 1) / 2) * h) / ny, re = v.re(x), q = v.im(y); if (x < bw / 2 + 2 || x > w - bw / 2 - 2) continue; if (y < 60 && Math.abs(x - v.cx) > 40 && (x < 110 || x > w - 90)) continue;
      ctx.strokeStyle = Math.abs(re) < 1e-9 ? c.freq : re < 0 ? c.low : c.high; ctx.globalAlpha = 0.5; motion(ctx, x, y - (Math.abs(q) < 1e-9 ? bh * 0.75 : 0), bw, bh, re, q, T);
    }
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = c.ink3; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, v.cy + 0.5); ctx.lineTo(w, v.cy + 0.5); ctx.stroke();
  ctx.strokeStyle = c.freq; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(v.cx, 0); ctx.lineTo(v.cx, h); ctx.stroke();
  ctx.font = SMALL; ctx.fillStyle = c.ink2; ctx.strokeStyle = c.ink3; ctx.lineWidth = 1;
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (const y of im) if (Math.abs(y) > 1e-9 && Math.abs(v.Y(y) - v.cy) < v.h / 2 - 26) { ctx.beginPath(); ctx.moveTo(v.cx - 4, v.Y(y) + 0.5); ctx.lineTo(v.cx, v.Y(y) + 0.5); ctx.stroke(); haloText(ctx, tickLabel(y), v.cx - 7, v.Y(y), c.ink2, c.panel); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (let x = Math.ceil(v.re(24) / step) * step; v.X(x) < w - 12; x += step) if (Math.abs(x) > 1e-9) { ctx.beginPath(); ctx.moveTo(v.X(x) + 0.5, v.cy); ctx.lineTo(v.X(x) + 0.5, v.cy + 4); ctx.stroke(); haloText(ctx, tickLabel(+x.toPrecision(6)), v.X(x), v.cy + 6, c.ink2, c.panel); }
  ctx.font = BOLD; ctx.textBaseline = 'top'; ctx.textAlign = 'left'; haloText(ctx, '← dies out', 10, 8, c.low, c.panel); ctx.textAlign = 'right'; haloText(ctx, 'grows →', w - 10, 8, c.high, c.panel);
  ctx.font = SMALL; ctx.textAlign = 'right'; ctx.textBaseline = 'top'; haloText(ctx, 'σ (per second)', w - 6, v.cy + 21, c.ink2, c.panel);
  ctx.save(); ctx.translate(v.cx + 14, h - 8); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; haloText(ctx, 'iω (rad/s)', 0, 0, c.freq, c.panel); ctx.restore();
  return v;
}

function drawTracks(ctx, v, loop, c) {
  const { gains, at } = loop.track;
  ctx.lineWidth = 2.6; ctx.lineJoin = 'round';
  at[0].forEach((_, j) => {
    ctx.strokeStyle = loop.hues[j]; ctx.globalAlpha = 0.42; ctx.beginPath();
    for (let i = 0; i < gains.length; i++) { const x = v.X(at[i][j][0]), y = v.Y(at[i][j][1]); if (i) ctx.lineTo(Math.max(-1e4, Math.min(1e4, x)), Math.max(-1e4, Math.min(1e4, y))); else ctx.moveTo(x, y); }
    ctx.stroke();
  });
  ctx.globalAlpha = 1;
  ctx.font = SMALL; ctx.textBaseline = 'middle';
  for (const q of loop.cross) for (const s of q.w > 1e-6 ? [1, -1] : [1]) { const y = v.Y(s * q.w); if (y < 10 || y > v.h - 10) continue; ring(ctx, v.cx, y, 4, c.warn, 2, c.panel); if (s > 0) { ctx.textAlign = 'left'; haloText(ctx, `K = ${+q.gain.toPrecision(3)}`, v.cx + 9, y - (q.w > 1e-6 ? 0 : 12), c.warn, c.panel); } }
}
