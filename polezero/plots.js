// The graphs: the size and phase of the frequency response (with, if wanted, the landscape it is
// the edge of), the answers against time, a cloud of copies, and the trip round a loop.

import { fitCanvas, keptPicture, Frame, tickLabel } from '../lib/plot.js';
import { arrow, haloText, handle, SMALL, BOLD } from '../mri/draw.js';
import { logAbs, phaseOf, valueAt } from './system.js';
import { colours, tint } from './plane.js';

const LN10 = Math.log(10), clampPx = (y) => Math.max(-4000, Math.min(4000, y));

/** A vertical range that follows the curve, but not at every little change: only when the curve no longer
 *  fits or fills less than half of it, and then to round numbers. */
export class Range {
  constructor() { this.lo = 0; this.hi = 0; }
  fit(lo, hi) {
    const need = hi - lo; if (this.hi > this.lo && lo >= this.lo && hi <= this.hi && need > 0.42 * (this.hi - this.lo)) return this;
    const round = (v) => { if (!(v > 0)) return 0; const p = 10 ** Math.floor(Math.log10(v)); return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((m) => m * p >= v * 0.999) * p; };
    this.hi = hi > 0 ? round(hi * 1.1) : 0; this.lo = lo < 0 ? -round(-lo * 1.1) : 0; if (this.hi - this.lo < 1e-9) this.hi = this.lo + 1;
    return this;
  }
}

/** The range of values to show of answers against time: all of it, unless it runs away. */
export function extent(ys, always = []) {
  let lo = Math.min(0, ...always), hi = Math.max(0, ...always), early = 0;
  for (const y of ys) { const n = y.length, a = Math.ceil(n / 5); for (let i = 0; i < a; i++) early = Math.max(early, Math.abs(y[i])); }
  const cap = 7 * Math.max(early, hi, -lo, 1e-6);
  for (const y of ys) for (const v of y) { if (v > hi) hi = v; if (v < lo) lo = v; }
  return [Math.max(lo, -cap), Math.min(hi, cap)];
}

const title = (ctx, text, x, y, c, sub = '') => { ctx.font = BOLD; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = c.ink; ctx.fillText(text, x, y); if (sub) { const w = ctx.measureText(text).width; ctx.font = SMALL; ctx.fillStyle = c.ink2; ctx.fillText(sub, x + w + 8, y + 0.5); } };
const seconds = (ctx, f, c) => { ctx.font = SMALL; ctx.fillStyle = c.ink2; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText('t (s)', f.right + 11, f.bottom + 6); };
const line = (ctx, n, X, Y) => { ctx.beginPath(); for (let i = 0; i < n; i++) { const x = X(i), y = clampPx(Y(i)); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); } ctx.stroke(); };

/** The dots along a curve to take hold of, and the string from the pointer to where the curve got to. */
function hooks(ctx, f, places, value, c, colour, o) {
  for (const p of places) { const x = f.X(p), y = f.Y(value(p)); if (y < f.top - 1 || y > f.bottom + 1) continue; const on = o.hover !== null && o.hover !== undefined && Math.abs(o.hover - p) < 1e-9; handle(ctx, x, y, on ? 6 : 3.6, on ? colour : c.panel, colour); }
  if (o.grab) { const x = f.X(o.grab.x), y = Math.max(f.top, Math.min(f.bottom, f.Y(value(o.grab.x)))), py = Math.max(f.top, Math.min(f.bottom, o.grab.py)); if (Math.abs(py - y) > 5) { ctx.strokeStyle = c.warn; ctx.lineWidth = 1.5; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, py); ctx.stroke(); ctx.setLineDash([]); ring(ctx, x, py, 4, c.warn); } handle(ctx, x, y, 7, colour, c.panel); }
}
const ring = (ctx, x, y, r, col) => { ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.stroke(); };

// ------------------------------------------------------------------ against frequency

/** The frequency axis: from 0 to max evenly, or by powers of ten. */
export class FreqAxis {
  constructor(max, log) { this.log = log; this.x0 = log ? Math.log10(max / 100) : 0; this.x1 = log ? Math.log10(max * 5) : max; }
  w(x) { return this.log ? 10 ** x : x; }
  x(w) { return this.log ? Math.log10(Math.max(w, 1e-9)) : w; }
}

/** The vertical range, in powers of ten. */
export function decades(sys, axis, scale, range) {
  const v = []; for (let i = 0; i <= 160; i++) v.push((logAbs(sys, 0, axis.w(axis.x0 + ((axis.x1 - axis.x0) * i) / 160)) + Math.log(Math.max(scale, 1e-9))) / LN10);
  const s = v.slice().sort((a, b) => a - b), hi = Math.min(s[160], s[150] + 1), lo = Math.max(s[0], hi - 3);
  if (range.hi > range.lo && hi <= range.hi && lo >= range.lo - 0.3 && hi - Math.max(lo, hi - 2) > 0.4 * (range.hi - range.lo) && range.hi - hi < 1) return range;
  range.hi = Math.ceil(hi * 2 + 0.3) / 2; range.lo = Math.min(range.hi - 2, Math.floor(lo * 2) / 2); return range;
}

const LAND = { cv: null };
function land(ctx, f, axis, sys, scale, left, raise, dark) {
  const W = Math.round(f.w), H = Math.round(f.h), cv = (LAND.cv ||= document.createElement('canvas')); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), im = g.createImageData(W, H), d = im.data, n = 130, add = Math.log(Math.max(scale, 1e-9)), Y = (h) => ((f.y1 - h) / (f.y1 - f.y0)) * H, lift = raise * H;
  let before = null;
  for (let i = 0; i < W; i++) {
    const w = axis.w(axis.x0 + ((axis.x1 - axis.x0) * (i + 0.5)) / W), col = new Float32Array(n + 1);
    for (let j = 0; j <= n; j++) col[j] = (logAbs(sys, left * (j / n) ** 1.3, w) + add) / LN10;
    let edge = Math.min(H, Math.max(0, Math.round(Y(col[0]))));
    for (let j = 1; j <= n; j++) {
      const z = (j / n) ** 1.3, y = Math.max(0, Math.round(Y(col[j]) - lift * z)); if (y >= edge) continue;
      // Lit from the upper left: brighter where the land rises to the right or away.
      const h = col[j], sx = before ? (h - before[j]) * 60 : 0, sz = (h - col[j - 1]) * 18, shade = Math.max(0.45, Math.min(1.25, 0.86 + (0.5 * sx + 0.35 * sz) / Math.hypot(1.6, sx, sz)));
      const t = Math.max(0, Math.min(1, (h - f.y0) / (f.y1 - f.y0) * 1.15)), q4 = Math.floor(h * 4), band = q4 !== Math.floor(col[j - 1] * 4) || (before && q4 !== Math.floor(before[j] * 4)) ? 0.8 : 1, [r, gg, b] = tint(t), k = shade * band * (dark ? 0.82 : 1) * (1 - 0.12 * z);
      for (let q = y; q < edge; q++) { const o = 4 * (q * W + i); d[o] = r * k; d[o + 1] = gg * k; d[o + 2] = b * k; d[o + 3] = 255; }
      edge = y; if (!edge) break;
    }
    before = col;
  }
  g.putImageData(im, 0, 0); ctx.drawImage(cv, f.left, f.top, f.w, f.h);
}
/**
 * |H(i w)| on a scale of powers of ten and its phase below.  o: {sys, scale (a gain on top), axis, range, title,
 * sub, colour, w (marker or null), was (values at 161 even places before the drag, or null), grab, hover, places, land
 * (draw the landscape), left (its far edge), one (rule at size 1, half turn marked), marks: [{w, label, colour}]}.
 * Returns {f, phase, value(x)} for the pointer.
 */
export function drawFreq(canvas, o) {
  const c = colours(), { axis, sys } = o, add = Math.log(Math.max(o.scale, 1e-9)) / LN10, value = (x) => logAbs(sys, 0, axis.w(x)) / LN10 + add;
  const key = JSON.stringify([sys, o.scale, axis, o.range, o.land, o.left, o.was ? Array.from(o.was, (v) => +v.toFixed(3)) : 0, o.title, o.sub, o.marks || 0]) + c.key;
  const r = keptPicture(canvas, key, (ctx, w, h) => {
    const strip = Math.min(64, h * 0.26), m = { left: 46, right: 38, top: 26 }, f = new Frame(ctx, w, h, { ...m, bottom: strip + 40 }), p = new Frame(ctx, w, h, { ...m, top: h - strip - 28, bottom: 28 });
    f.x0 = p.x0 = axis.x0; f.x1 = p.x1 = axis.x1; f.y0 = o.range.lo; f.y1 = o.land ? o.range.hi + 0.42 * (o.range.hi - o.range.lo) : o.range.hi;
    ctx.fillStyle = c.panel; ctx.fillRect(0, 0, w, h); title(ctx, o.title, 10, 13, c, o.sub);
    if (o.land) {
      f.clip(); land(ctx, f, axis, sys, o.scale, o.left, 0.3, parseInt(c.panel.slice(1, 3), 16) < 128);
      ctx.beginPath(); for (let i = 0; i <= 300; i++) ctx.lineTo(f.left + (i / 300) * f.w, clampPx(f.Y(value(axis.x0 + ((axis.x1 - axis.x0) * i) / 300)))); ctx.lineTo(f.right, f.bottom); ctx.lineTo(f.left, f.bottom); ctx.closePath(); ctx.fillStyle = c.panel; ctx.fill(); ctx.globalAlpha = 0.16; ctx.fillStyle = o.colour; ctx.fill(); ctx.restore();
    }
    axes(ctx, f, p, axis, o, c);
    if (o.one) { f.clip(); ctx.strokeStyle = c.warn; ctx.lineWidth = 1.3; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(f.left, f.Y(0)); ctx.lineTo(f.right, f.Y(0)); ctx.stroke(); ctx.setLineDash([]); ctx.restore(); }
    f.clip();
    if (o.was) { ctx.strokeStyle = o.colour; ctx.globalAlpha = 0.32; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); line(ctx, 161, (i) => f.left + (i / 160) * f.w, (i) => f.Y(o.was[i])); ctx.setLineDash([]); ctx.globalAlpha = 1; }
    ctx.globalAlpha = o.faint ? 0.45 : 1; ctx.strokeStyle = o.colour; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; const n = Math.round(f.w); line(ctx, n + 1, (i) => f.left + (i / n) * f.w, (i) => f.Y(value(axis.x0 + ((axis.x1 - axis.x0) * i) / n))); ctx.restore();
    // The phase, in half turns, over whatever range it needs.
    const ph = []; for (let i = 0; i <= n; i++) ph.push(phaseOf(sys, axis.w(axis.x0 + ((axis.x1 - axis.x0) * i) / n)));
    p.y0 = Math.floor((Math.min(...ph) + 4) / 90) * 90 - 8; p.y1 = Math.ceil((Math.max(...ph) - 4) / 90) * 90 + 8; if (p.y1 - p.y0 < 150) { p.y1 = Math.max(p.y1, 98 + p.y0 + 90); }
    if (o.one) { p.y0 = Math.min(p.y0, -188); }
    ctx.font = SMALL; ctx.fillStyle = c.ink2; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; const every = p.y1 - p.y0 > 300 ? 180 : 90;
    for (let q = Math.ceil(p.y0 / every) * every; q <= p.y1; q += every) { ctx.strokeStyle = o.one && q === -180 ? c.warn : c.line; ctx.beginPath(); ctx.moveTo(p.left, p.Y(q)); ctx.lineTo(p.right, p.Y(q)); ctx.stroke(); ctx.fillText(`${tickLabel(q)}°`, p.left - 5, p.Y(q)); }
    p.clip(); ctx.globalAlpha = o.faint ? 0.45 : 1; ctx.strokeStyle = o.colour; ctx.lineWidth = 1.8; line(ctx, n + 1, (i) => p.left + (i / n) * p.w, (i) => p.Y(ph[i])); ctx.restore();
    const low = p.Y(ph[n]) > p.top + p.h / 2; ctx.textAlign = 'right'; ctx.textBaseline = low ? 'top' : 'bottom'; haloText(ctx, p.w > 280 ? 'phase: ahead (+) or late (−)' : 'phase', p.right - 5, low ? p.top + 3 : p.bottom - 3, c.ink2, c.panel);
    for (const q of o.marks || []) { const x = f.X(axis.x(q.w)); if (x < f.left || x > f.right) continue; ctx.strokeStyle = c.warn; ctx.lineWidth = 1; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x, f.top); ctx.lineTo(x, p.bottom); ctx.stroke(); ctx.setLineDash([]); }
    return { f, p };
  });
  const { ctx } = r, { f, p } = r.data;
  ctx.save();
  if (o.w !== null && o.w !== undefined) {
    const x = f.X(axis.x(o.w)); if (x >= f.left && x <= f.right) { ctx.strokeStyle = c.freq; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x, f.top); ctx.lineTo(x, p.bottom); ctx.stroke(); handle(ctx, x, Math.max(f.top, Math.min(f.bottom, f.Y(value(axis.x(o.w))))), 5, c.freq, c.panel); handle(ctx, x, p.Y(phaseOf(sys, o.w)), 3.5, c.freq, c.panel); ctx.fillStyle = c.freq; ctx.beginPath(); ctx.moveTo(x - 6, p.bottom + 8); ctx.lineTo(x + 6, p.bottom + 8); ctx.lineTo(x, p.bottom); ctx.closePath(); ctx.fill(); }
  }
  hooks(ctx, f, o.places || [], value, c, o.colour, o);
  ctx.restore();
  return { f, p, value };
}

function axes(ctx, f, p, axis, o, c) {
  ctx.font = SMALL; ctx.lineWidth = 1;
  for (const q of [f, p]) { ctx.strokeStyle = c.line; ctx.strokeRect(q.left + 0.5, q.top + 0.5, q.w - 1, q.h - 1); }
  ctx.textBaseline = 'middle';
  const every = f.y1 - f.y0 > 7 ? 2 : 1;
  for (let v = Math.ceil(f.y0); v <= f.y1; v++) { if (v % every) continue; const y = f.Y(v); ctx.strokeStyle = c.line; ctx.globalAlpha = 0.8; ctx.beginPath(); ctx.moveTo(f.left, y); ctx.lineTo(f.right, y); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillStyle = c.ink2; ctx.textAlign = 'right'; ctx.fillText(Math.abs(v) > 3 ? `1e${v}`.replace('-', '−') : String(10 ** v), f.left - 5, y); ctx.textAlign = 'left'; ctx.fillStyle = c.ink3; ctx.fillText(tickLabel(20 * v), f.right + 4, y); }
  ctx.fillStyle = c.ink3; ctx.textAlign = 'right'; ctx.fillText('dB', f.right + 34, 13);
  ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = c.ink2;
  const put = (w, text) => { const x = Math.round(p.X(axis.x(w))) + 0.5; ctx.strokeStyle = c.ink3; ctx.beginPath(); ctx.moveTo(x, p.bottom); ctx.lineTo(x, p.bottom + 4); ctx.stroke(); if (text) ctx.fillText(text, x, p.bottom + 7); };
  if (axis.log) for (let d = Math.floor(axis.x0); d <= axis.x1; d++) for (let m = 1; m < 10; m++) { const w = m * 10 ** d, x = axis.x(w); if (x >= axis.x0 - 1e-9 && x <= axis.x1) put(w, m === 1 ? tickLabel(+w.toPrecision(3)) : ''); }
  else { const step = axis.x1 > 12 ? 5 : axis.x1 > 5.5 ? 2 : 1; for (let w = 0; w <= axis.x1 + 1e-9; w += step) put(w, tickLabel(w)); }
  ctx.textAlign = 'right'; ctx.fillText('rad/s', p.right + 35, p.bottom + 7);
}

// ------------------------------------------------------------------ against time

/**
 * An answer against time.  o: {T, y (values at even times), range, title, sub, input (y, or null), jump (size of the
 * impulse that goes straight through), parts: [{y, colour}], was, places, grab, hover, level (a rule), colour, now (a time or null)}.
 */
export function drawTime(canvas, o) {
  const { ctx, width: w, height: h } = fitCanvas(canvas), c = colours(), f = new Frame(ctx, w, h, { left: 46, right: 38, top: 26, bottom: 24 }), n = o.y.length;
  f.x0 = 0; f.x1 = o.T; f.y0 = o.range.lo; f.y1 = o.range.hi; const at = (t) => { const u = Math.max(0, Math.min(n - 1, (t / o.T) * (n - 1))), i = Math.min(n - 2, Math.floor(u)); return o.y[i] + (o.y[i + 1] - o.y[i]) * (u - i); };
  ctx.fillStyle = c.panel; ctx.fillRect(0, 0, w, h); title(ctx, o.title, 10, 13, c, o.sub);
  f.axes({ colors: c }); seconds(ctx, f, c);
  ctx.strokeStyle = c.ink3; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(f.left, Math.round(f.Y(0)) + 0.5); ctx.lineTo(f.right, Math.round(f.Y(0)) + 0.5); ctx.stroke();
  const trace = (y, colour, width, alpha = 1, dash = []) => { ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.globalAlpha = alpha; ctx.setLineDash(dash); ctx.lineJoin = 'round'; line(ctx, y.length, (i) => f.left + (i / (y.length - 1)) * f.w, (i) => f.Y(y[i])); ctx.setLineDash([]); ctx.globalAlpha = 1; };
  f.clip();
  if (o.level !== null && o.level !== undefined) { ctx.strokeStyle = c.ink3; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(f.left, f.Y(o.level)); ctx.lineTo(f.right, f.Y(o.level)); ctx.stroke(); ctx.setLineDash([]); }
  if (o.input) trace(o.input, c.ink3, 1.6, 0.9, [6, 4]);
  for (const p of o.parts || []) trace(p.y, p.colour, 1.8, 0.85);
  if (o.was) trace(o.was, o.colour, 2, 0.3, [5, 4]);
  trace(o.y, o.colour, 2.6);
  ctx.restore();
  if (o.jump) { ctx.strokeStyle = ctx.fillStyle = o.colour; arrow(ctx, f.left, f.Y(0), f.left, f.Y((o.jump > 0 ? o.range.hi : o.range.lo) * 0.9 || 1), 9, 3); }
  hooks(ctx, f, o.places || [], at, c, o.colour, o);
  return { f, value: at };
}

// ------------------------------------------------------------------ many copies

/** A colour for each copy by where it started: blue below, through grey, to orange above. */
export function startHues(first, count) {
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => first[a] - first[b]), out = new Array(count), dark = parseInt(colours().panel.slice(1, 3), 16) < 128;
  const A = dark ? [96, 168, 255] : [20, 104, 200], B = dark ? [150, 152, 165] : [128, 130, 145], C = dark ? [255, 172, 64] : [222, 106, 0];
  order.forEach((q, r) => { const t = count > 1 ? r / (count - 1) : 0.5, [a, b, f] = t < 0.5 ? [A, B, 2 * t] : [B, C, 2 * t - 1]; out[q] = `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * f)).join(',')})`; });
  return out;
}

/**
 * Many see-through curves y(t), added one over the other into a picture w x h (device pixels; `lw` wide), column by
 * column: each is a function of t, so all a column needs of it is how far it goes up and down there.  The canvas's own
 * strokes give the same picture some forty times more slowly.  Y0, Y1: y = v is at the height Y0 + Y1 v.
 */
export function heap({ y, count, M, hues, w, h, lw, alpha, Y0, Y1 }) {
  const n = w * h, same = hues.every((v) => v === hues[0]), N = same ? 0 : n, R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N), A = new Float32Array(n), step = (M - 1) / w, half = lw / 2;
  for (let q = 0; q < count; q++) {
    const o = q * M, [r, g, b] = hues[q].match(/\d+/g).map(Number); let from = Y0 + Y1 * y[o], i = 1;
    for (let x = 0; x < w; x++) {
      const u = (x + 1) * step, k = Math.min(M - 2, Math.floor(u)), to = Y0 + Y1 * (y[o + k] + (y[o + k + 1] - y[o + k]) * (u - k)); let lo = from < to ? from : to, hi = from < to ? to : from;
      for (; i < u; i++) { const v = Y0 + Y1 * y[o + i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      from = to; if (!(hi > -lw && lo < h + lw)) continue;
      const d = hi - lo, full = alpha * Math.min(1, (lw * Math.sqrt(1 + d * d)) / (d + lw)); lo -= half; hi += half;     // (as much paint as a slanting line of this width puts there)
      const r1 = Math.min(h - 1, Math.floor(hi));
      for (let j = Math.max(0, Math.floor(lo)); j <= r1; j++) {
        const c = full * ((hi < j + 1 ? hi : j + 1) - (lo > j ? lo : j)), e = 1 - c, at = j * w + x;
        A[at] = A[at] * e + c; if (!same) { R[at] = R[at] * e + c * r; G[at] = G[at] * e + c * g; B[at] = B[at] * e + c * b; }
      }
    }
  }
  const out = new Uint8ClampedArray(4 * n), [r, g, b] = hues[0].match(/\d+/g).map(Number);
  if (same) for (let i = 0, k = 0; i < n; i++, k += 4) { out[k] = r; out[k + 1] = g; out[k + 2] = b; out[k + 3] = 255 * A[i]; }
  else for (let i = 0; i < n; i++) { const a = A[i]; if (a > 0) { out[4 * i] = R[i] / a; out[4 * i + 1] = G[i] / a; out[4 * i + 2] = B[i] / a; out[4 * i + 3] = 255 * a; } }
  return new ImageData(out, w, h);
}

const CLOUD = new WeakMap();
/**
 * Every copy against time, see-through, so that where many run together it is dark.  o: {y, count, M, T, R (half the
 * height), hues, now, title, sub, key (names the data), rails (the law's mean +- 2 spreads), mean, one (draw the first copy dark)}.
 * Two finished pictures are kept, what has been and (faint) what is to come: a frame copies a part of each.
 */
export function drawCloud(canvas, o) {
  const { ctx, width: w, height: h, dpr } = fitCanvas(canvas), c = colours(), f = new Frame(ctx, w, h, { left: 46, right: 38, top: 26, bottom: 24 });
  f.x0 = 0; f.x1 = o.T; f.y0 = -o.R; f.y1 = o.R;
  const page = () => document.createElement('canvas'); let k = CLOUD.get(canvas); if (!k) CLOUD.set(canvas, (k = { cv: page(), been: page(), ahead: page() }));
  const key = `${o.key}|${canvas.width}x${canvas.height}|${o.R}|${o.title}|${o.sub}|${c.key}`;
  if (k.key !== key) {
    k.key = key; const x0 = Math.round(f.left * dpr), y0 = Math.round(f.top * dpr), pw = Math.round(f.w * dpr), ph = Math.round(f.h * dpr);
    const sized = (cv, a, b) => { if (cv.width !== a || cv.height !== b) { cv.width = a; cv.height = b; } }; sized(k.cv, pw, ph); k.cv.getContext('2d').putImageData(heap({ ...o, w: pw, h: ph, lw: 1.3 * dpr, alpha: Math.max(0.2, Math.min(0.9, 30 / o.count)), Y0: f.Y(0) * dpr - y0, Y1: (f.Y(1) - f.Y(0)) * dpr }), 0, 0);
    for (const [cv, faint] of [[k.been, false], [k.ahead, true]]) {
      sized(cv, canvas.width, canvas.height); const g = cv.getContext('2d', { alpha: false }), fr = new Frame(g, w, h, { left: 46, right: 38, top: 26, bottom: 24 }); Object.assign(fr, { x0: f.x0, x1: f.x1, y0: f.y0, y1: f.y1 });
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = c.panel; g.fillRect(0, 0, w, h); title(g, o.title, 10, 13, c, o.sub); fr.axes({ colors: c }); seconds(g, fr, c);
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = faint ? 0.28 : 1; g.drawImage(k.cv, x0, y0); g.restore(); fr.clip();
      if (o.one && !faint) { g.strokeStyle = c.ink; g.lineWidth = 1.8; line(g, o.M, (i) => f.left + (i / (o.M - 1)) * f.w, (i) => f.Y(o.y[i])); }
      if (o.rails) for (const s of [2, -2]) { g.strokeStyle = c.ink; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.globalAlpha = 0.75; const e = o.mean ? 1 : 5; line(g, Math.floor((o.M - 1) / e) + 1, (i) => f.left + ((i * e) / (o.M - 1)) * f.w, (i) => f.Y((o.mean ? o.mean[i] : 0) + s * o.rails[i * e])); g.setLineDash([]); g.globalAlpha = 1; }
      g.restore();
    }
  }
  const x = f.X(o.now), X = Math.round(x * dpr), W = canvas.width, H = canvas.height;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); if (X > 0) ctx.drawImage(k.been, 0, 0, X, H, 0, 0, X, H); if (X < W) ctx.drawImage(k.ahead, X, 0, W - X, H, X, 0, W - X, H); ctx.restore();
  f.clip();
  ctx.strokeStyle = c.ink3; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, f.top); ctx.lineTo(x, f.bottom); ctx.stroke();
  const i = Math.round((o.now / o.T) * (o.M - 1)); for (let q = 0; q < o.count; q++) { const y = f.Y(o.y[q * o.M + i]); if (y < f.top - 4 || y > f.bottom + 4) continue; ctx.fillStyle = o.hues[q]; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 2 * Math.PI); ctx.fill(); }
  ctx.restore();
  return { f };
}

/**
 * The copies at one moment, as marbles in the bowl (or on the hill) that has these poles.  With two poles the motion is
 * x'' + b x' + c x = 0, a marble in the bowl c x^2 / 2 with friction b; with one, x' = p x, a marble in honey.
 * o: {x (positions), hues, R, b, c, honey, words}.
 */
export function drawBowl(canvas, o) {
  const { ctx, width: w, height: h } = fitCanvas(canvas), c = colours(), mx = w / 2, half = w / 2 - 18, bend = (0.42 * h * o.c) / (1.2 + Math.abs(o.c)), base = o.c > 0.02 ? h - 48 : o.c < -0.02 ? h * 0.36 : h * 0.62, Y = (u) => base - bend * u * u;
  ctx.fillStyle = c.panel; ctx.fillRect(0, 0, w, h); title(ctx, o.honey ? 'As marbles in honey' : 'As marbles', 10, 13, c, '');
  ctx.beginPath(); for (let i = 0; i <= 60; i++) { const u = -1.05 + (2.1 * i) / 60; if (i) ctx.lineTo(mx + u * half, Y(u)); else ctx.moveTo(mx + u * half, Y(u)); } ctx.strokeStyle = c.ink2; ctx.lineWidth = 3; ctx.stroke();
  ctx.lineTo(mx + 1.05 * half, h - 26); ctx.lineTo(mx - 1.05 * half, h - 26); ctx.closePath(); ctx.fillStyle = c.line; ctx.globalAlpha = 0.45; ctx.fill(); ctx.globalAlpha = 1;
  let gone = 0;
  for (let q = 0; q < o.x.length; q++) { const u = o.x[q] / o.R; if (Math.abs(u) > 1.04) { gone += 1; continue; } const slope = -2 * bend * u / half, n = Math.hypot(1, slope); ctx.fillStyle = o.hues[q]; ctx.globalAlpha = 0.62; ctx.beginPath(); ctx.arc(mx + u * half + (slope / n) * 6, Y(u) - 7.5 / n, 5.5, 0, 2 * Math.PI); ctx.fill(); }
  ctx.globalAlpha = 1; ctx.font = SMALL; ctx.fillStyle = c.ink2; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(o.words, mx, h - 13);
  if (gone) { ctx.textAlign = 'right'; ctx.fillStyle = c.warn; ctx.fillText(`${gone} gone`, w - 10, 13); }
}

/** The copies at one moment by position (across) and speed (up), for systems with more than two poles. */
export function drawStates(canvas, o) {
  const { ctx, width: w, height: h } = fitCanvas(canvas), c = colours(), f = new Frame(ctx, w, h, { left: 24, right: 14, top: 26, bottom: 22 }), S = o.R * o.rate;
  f.x0 = -o.R; f.x1 = o.R; f.y0 = -S; f.y1 = S; ctx.fillStyle = c.panel; ctx.fillRect(0, 0, w, h); title(ctx, 'Where they are, how fast they go', 10, 13, c);
  ctx.strokeStyle = c.line; ctx.lineWidth = 1; ctx.strokeRect(f.left, f.top, f.w, f.h); ctx.beginPath(); ctx.moveTo(f.X(0), f.top); ctx.lineTo(f.X(0), f.bottom); ctx.moveTo(f.left, f.Y(0)); ctx.lineTo(f.right, f.Y(0)); ctx.stroke();
  f.clip(); const i1 = Math.round((o.now / o.T) * (o.M - 1)), i0 = Math.max(0, i1 - Math.round(o.M / 24));
  for (let q = 0; q < o.count; q++) { ctx.strokeStyle = ctx.fillStyle = o.hues[q]; ctx.globalAlpha = 0.4; ctx.lineWidth = 1.2; ctx.beginPath(); for (let i = i0; i <= i1; i++) ctx.lineTo(clampPx(f.X(o.y[q * o.M + i])), clampPx(f.Y(o.v[q * o.M + i]))); ctx.stroke(); ctx.globalAlpha = 0.8; ctx.beginPath(); ctx.arc(clampPx(f.X(o.y[q * o.M + i1])), clampPx(f.Y(o.v[q * o.M + i1])), 3, 0, 2 * Math.PI); ctx.fill(); }
  ctx.restore(); ctx.globalAlpha = 1; ctx.font = SMALL; ctx.fillStyle = c.ink2; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText('position', f.right, h - 11); ctx.save(); ctx.translate(12, f.top); ctx.rotate(-Math.PI / 2); ctx.fillText('speed', 0, 0); ctx.restore();
}

/** How wide the cloud is, on a scale of powers of ten: a motion e^{st} is a straight line on it.
 *  o: {T, seen (measured), law, rate (the rightmost pole's sigma, for the dashed line, or null), now, sub}. */
export function drawSpread(canvas, o) {
  const c = colours(), n = o.seen.length, L = (v) => Math.log10(Math.max(v, 1e-9));
  const { ctx, data: at } = keptPicture(canvas, `${o.key}|${c.key}`, (ctx, w, h) => {
    const f = new Frame(ctx, w, h, { left: 46, right: 32, top: 26, bottom: 24 });
    let hi = -9, lo = 9; for (let i = Math.ceil(n / 60); i < n; i++) { hi = Math.max(hi, L(o.law[i])); lo = Math.min(lo, L(o.law[i])); }
    f.y1 = Math.min(Math.ceil(hi + 0.15), Math.floor(L(o.law[Math.ceil(n / 60)])) + 4); f.y0 = Math.max(Math.floor(lo - 0.1), f.y1 - 5); if (f.y1 - f.y0 < 2) f.y0 = f.y1 - 2; f.x0 = 0; f.x1 = o.T;
    ctx.fillStyle = c.panel; ctx.fillRect(0, 0, w, h); title(ctx, 'How wide the cloud is', 10, 13, c, w > 270 ? '(powers of ten)' : ''); f.axes({ colors: c, yTicks: false }); seconds(ctx, f, c);
    ctx.font = SMALL; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; for (let v = f.y0; v <= f.y1; v++) { ctx.strokeStyle = c.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(f.left, f.Y(v)); ctx.lineTo(f.right, f.Y(v)); ctx.stroke(); ctx.fillStyle = c.ink2; ctx.fillText(v < -3 || v > 4 ? `1e${v}`.replace('-', '−') : String(+(10 ** v).toPrecision(1)), f.left - 5, f.Y(v)); }
    f.clip();
    if (o.rate !== null) { const col = o.rate < -1e-6 ? c.low : o.rate > 1e-6 ? c.high : c.freq, y0 = L(o.law[0]) || 0; ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.setLineDash([7, 4]); ctx.beginPath(); ctx.moveTo(f.X(0), f.Y(y0)); ctx.lineTo(f.X(o.T), clampPx(f.Y(y0 + (o.rate * o.T) / LN10))); ctx.stroke(); ctx.setLineDash([]); }
    ctx.strokeStyle = c.ink; ctx.lineWidth = 2.2; line(ctx, n, (i) => f.left + (i / (n - 1)) * f.w, (i) => f.Y(L(o.seen[i]))); ctx.restore();
    ctx.font = SMALL; ctx.textAlign = 'right'; ctx.textBaseline = 'top'; haloText(ctx, o.sub, f.right - 6, f.top + 5, c.ink2, c.panel);
    return { top: f.top, bottom: f.bottom, x: (t) => f.X(t), y: (v) => f.Y(L(v)) };
  });
  const y = at.y(o.seen[Math.round((o.now / o.T) * (n - 1))]); if (y > at.top && y < at.bottom) handle(ctx, at.x(o.now), y, 4.5, c.ink, c.panel);
}

// ------------------------------------------------------------------ the trip round a loop

/** What comes back from one trip round the loop, K H(i w), as a point in the plane for every frequency.
 *  o: {sys, gain, w, stable, margins}. */
export function drawTrip(canvas, o) {
  const { ctx, width: w, height: h } = fitCanvas(canvas), c = colours(), R = 2.3, u = Math.min(w - 12, h - 40) / (2 * R), cx = w * 0.5 + 0.35 * u, cy = (h + 14) / 2;
  const X = (x) => cx + u * x, Y = (y) => cy - u * y; ctx.fillStyle = c.panel; ctx.fillRect(0, 0, w, h);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 24, w, h - 24); ctx.clip();
  ctx.strokeStyle = c.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(w, cy); ctx.moveTo(cx, 24); ctx.lineTo(cx, h); ctx.stroke();
  ctx.strokeStyle = c.ink3; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.arc(cx, cy, u, 0, 2 * Math.PI); ctx.stroke(); ctx.setLineDash([]);
  const at = (q) => valueAt(o.sys, 0, q).map((v) => v * o.gain), pt = (q) => { let [a, b] = at(q); const m = Math.hypot(a, b); if (m > 40) { a *= 40 / m; b *= 40 / m; } return [X(a), Y(b)]; };
  ctx.strokeStyle = c.loop; ctx.lineWidth = 2.4; ctx.lineJoin = 'round'; ctx.beginPath(); for (let i = 0; i <= 500; i++) { const [x, y] = pt(1e-3 * 1e6 ** (i / 500)); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); } ctx.stroke();
  // Which way the frequency goes.
  for (const q of [0.25, 0.7, 1.6, 4]) { const [x, y] = pt(q), [x1, y1] = pt(q * 1.04), d = Math.hypot(x1 - x, y1 - y); if (d < 0.2 || x < 4 || x > w - 4 || y < 28 || y > h - 4) continue; const e = 6 / d; ctx.fillStyle = c.loop; ctx.strokeStyle = c.loop; arrow(ctx, x, y, x + (x1 - x) * e, y + (y1 - y) * e, 9, 2.4); }
  ctx.fillStyle = c.warn; ctx.beginPath(); ctx.arc(X(-1), Y(0), 6, 0, 2 * Math.PI); ctx.fill(); ctx.font = BOLD; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; haloText(ctx, '−1', X(-1) - 7, Y(0) - 4, c.warn, c.panel);
  if (o.w !== null) { const [x, y] = pt(o.w); ctx.strokeStyle = ctx.fillStyle = c.freq; arrow(ctx, cx, cy, x, y, 9, 2); }
  ctx.restore(); title(ctx, 'One trip round the loop', 10, 13, c, w > 300 ? 'K·H, size and angle' : '');
  ctx.font = SMALL; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; haloText(ctx, 'size 1', X(0.72), Y(-0.74) + 12, c.ink3, c.panel);
}
