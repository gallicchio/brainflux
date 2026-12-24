// The right-hand pictures, one for each step: what the radio coil measures, and what the computer
// makes of it.  Each is drawn into the same canvas and takes the page's state s (app.js) and the
// colours c.  Below them, the timeline of one repeat: which coil carries a current when.

import { Frame, fitCanvas, keptPicture, fillSlots } from '../lib/plot.js';
import { colorOf } from '../lib/complexcolor.js';
import { arrow, wheel, haloText, FONT, SMALL, BOLD } from '../mri/draw.js';
import { bz, MAIN_AMPS } from './coils.js';
import { TISSUES, FAT, WHITE as WM, GREY, WATER } from './head.js';
import { upright, project } from './render.js';
import { N, DX, FOV, NZ, DZ, GB, GZ, GX, BW, T, TR, F0, B1_PEAK, zOf, pulseShape, tipAt, gyOf, rowOf, gradients, alive } from './scan.js';

const TAU = 2 * Math.PI;

// ---------------------------------------------------------------- pictures from numbers

const PHASES = 256, HUE = (() => { const t = new Uint8Array(PHASES * 3); for (let i = 0; i < PHASES; i++) t.set(colorOf(Math.cos((i * TAU) / PHASES), Math.sin((i * TAU) / PHASES), 1), 3 * i); return t; })();
const sheet = () => { const cv = document.createElement('canvas'); cv.width = cv.height = N; const x = cv.getContext('2d'); return { cv, x, img: x.createImageData(N, N) }; };

/** The slice's protons as colour: hue is the way they point (wound by kx, ky cycles per mm), and
 *  brightness how many there are.  Returns a canvas, transparent where there is nothing. */
const spins = sheet();
export function spinPicture(img, kx, ky, amount, white) {
  const d = spins.img.data, a = new Float64Array(N), s = 255 / white;
  for (let i = 0; i < N; i++) a[i] = -kx * (i - N / 2) * DX;
  for (let j = 0, q = 0; j < N; j++) {
    const b = -ky * (N / 2 - j) * DX + 4096;
    for (let i = 0; i < N; i++, q++) {
      const v = Math.min(255, img[q] * s), o = 4 * q;
      if (v < 8) { d[o + 3] = 0; continue; }
      const h = 3 * (((a[i] + b) * PHASES) & (PHASES - 1)), g = 0.25 + 0.75 * (v / 255), u = amount * g, w = (1 - amount) * v * 0.55;
      d[o] = HUE[h] * u + w; d[o + 1] = HUE[h + 1] * u + w; d[o + 2] = HUE[h + 2] * u + w; d[o + 3] = Math.min(255, 6 * v);
    }
  }
  spins.x.putImageData(spins.img, 0, 0);
  return spins.cv;
}

const greys = new Map();
/** A picture in grey, white at `white`; kept by name until `key` changes. */
export function greyPicture(name, key, img, white, low = 0.32, high = 0.8) {
  let g = greys.get(name);
  if (!g) greys.set(name, (g = { ...sheet(), key: null }));
  if (g.key !== key) {
    const d = g.img.data, lo = low * white, s = 255 / ((high - low) * white);
    for (let i = 0, o = 0; i < N * N; i++, o += 4) { const v = (img[i] - lo) * s; d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = 255; }
    g.x.putImageData(g.img, 0, 0); g.key = key;
  }
  return g.cv;
}

const kSheet = sheet();
/** The table of numbers: hue is each one's phase, brightness its size (compressed); empty rows dark. */
export function tablePicture(tab, done, key) {
  if (kSheet.key !== key) {
    kSheet.key = key;
    const d = kSheet.img.data; let top = 0;
    for (let i = 0; i < N * N; i++) top = Math.max(top, tab.re[i] ** 2 + tab.im[i] ** 2);
    top = Math.sqrt(top) || 1;
    for (let q = 0; q < N; q++) for (let p = 0; p < N; p++) {
      const i = q * N + p, o = 4 * i;
      if (!done[q]) { d[o] = d[o + 1] = d[o + 2] = 28; d[o + 3] = 255; continue; }
      const r = Math.hypot(tab.re[i], tab.im[i]) / top, b = Math.min(1, 2.1 * r ** 0.27), h = 3 * (Math.round((Math.atan2(tab.im[i], tab.re[i]) / TAU + 1) * PHASES) & (PHASES - 1));
      d[o] = HUE[h] * b; d[o + 1] = HUE[h + 1] * b; d[o + 2] = HUE[h + 2] * b; d[o + 3] = 255;
    }
    kSheet.x.putImageData(kSheet.img, 0, 0);
  }
  return kSheet.cv;
}

// ------------------------------------------------------------------------------ parts

const text = (ctx, words, x, y, colour, font = SMALL, align = 'left', base = 'top') => { ctx.font = font; ctx.fillStyle = colour; ctx.textAlign = align; ctx.textBaseline = base; ctx.fillText(words, x, y); };
/** A title in bold: the longest of these wordings that fits in `wide`. */
function title(ctx, wordings, x, y, wide, c) { ctx.font = BOLD; text(ctx, wordings.find((t) => ctx.measureText(t).width <= wide) || wordings[wordings.length - 1], x, y, c.ink, BOLD); }
function square(ctx, cv, x, y, s, c, smooth = true) {
  ctx.fillStyle = '#000'; ctx.fillRect(x, y, s, s);
  if (cv) { ctx.save(); ctx.imageSmoothingEnabled = smooth; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(cv, x, y, s, s); ctx.restore(); }
  ctx.strokeStyle = c.line; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
}
/** The slice face on, with compass needles on it: colour is direction. */
function face(ctx, s, x, y, size, c, needles = true) {
  square(ctx, s.slicePic, x, y, size, c);
  if (needles && s.tip > 0.05 && s.heard) {
    const g = 9, r = size / g / 2 - 1.5, amp = Math.sin(s.tip);
    for (let a = 0; a < g; a++) for (let b = 0; b < g; b++) {
      const px = x + ((a + 0.5) * size) / g, py = y + ((b + 0.5) * size) / g, i = Math.round(((a + 0.5) * N) / g), j = Math.round(((b + 0.5) * N) / g), v = s.heard[j * N + i] / s.white;
      if (v < 0.12) continue;
      const ph = -TAU * (s.wind.kx * (i - N / 2) * DX + s.wind.ky * (N / 2 - j) * DX);
      ctx.strokeStyle = ctx.fillStyle = 'rgba(0,0,0,0.75)'; arrow(ctx, px - 0.5 * r * Math.cos(ph) * amp, py + 0.5 * r * Math.sin(ph) * amp, px + 0.8 * r * Math.cos(ph) * amp, py - 0.8 * r * Math.sin(ph) * amp, 7, 3.6);
      ctx.strokeStyle = ctx.fillStyle = '#fff'; arrow(ctx, px - 0.5 * r * Math.cos(ph) * amp, py + 0.5 * r * Math.sin(ph) * amp, px + 0.8 * r * Math.cos(ph) * amp, py - 0.8 * r * Math.sin(ph) * amp, 5.5, 1.7);
    }
  }
}
/** The signal against time while the coil listens: recorded so far, and the rest faint. */
function trace(ctx, s, box, c, label = true) {
  const f = new Frame(ctx, box.x + box.w, box.y + box.h, { left: box.x + 8, right: 8, top: box.y + 18, bottom: 20 });
  f.x0 = T.read0; f.x1 = T.read1; f.y0 = -1.08; f.y1 = 1.08;
  ctx.strokeStyle = c.line; ctx.strokeRect(f.left + 0.5, f.top + 0.5, f.w - 1, f.h - 1);
  ctx.beginPath(); ctx.moveTo(f.left, f.Y(0)); ctx.lineTo(f.right, f.Y(0)); ctx.stroke();
  const tr = s.trace, big = tr.peak || 1;
  f.clip();
  for (const [v, colour, w] of [[tr.im, c.sigIm, 1.2], [tr.re, c.sigRe, 2]]) for (const past of [false, true]) {
    ctx.globalAlpha = past ? 1 : 0.18; ctx.strokeStyle = colour; ctx.lineWidth = w; ctx.beginPath(); let on = false;
    for (let i = 0; i < tr.t.length; i++) { if (past && tr.t[i] > s.t) break; const x = f.X(tr.t[i]), y = f.Y(v[i] / big); if (on) ctx.lineTo(x, y); else { ctx.moveTo(x, y); on = true; } }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (s.t > T.read0 && s.t < T.read1) { ctx.strokeStyle = c.ink; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(f.X(s.t), f.top); ctx.lineTo(f.X(s.t), f.bottom); ctx.stroke(); }
  ctx.restore();
  if (label) title(ctx, ['What the radio coil measures: one voltage against time', 'What the radio coil measures: one voltage', 'What the radio coil measures'], box.x + 8, box.y + 1, box.w - 16, c);
  text(ctx, f.w > 330 ? `${(T.read1 - T.read0).toFixed(2)} ms, after the receiver has taken 63.87 MHz away` : `${(T.read1 - T.read0).toFixed(2)} ms, less the 63.87 MHz they share`, f.left + f.w / 2, f.bottom + 5, c.ink2, SMALL, 'center');
  return f;
}

// ------------------------------------------------------------------------------ steps

function magnet(ctx, w, h, s, c) {
  const top = Math.round(0.47 * h);
  const f = new Frame(ctx, w, top, { left: 46, right: 14, top: 26, bottom: 34 });
  f.x0 = -600; f.x1 = 600; f.y0 = 0; f.y1 = 1.75;
  title(ctx, ['The field along the middle of the bore (tesla)', 'The field along the bore (tesla)'], 10, 6, w - 16, c);
  ctx.fillStyle = c.zone; ctx.fillRect(f.X(-120), f.top, f.X(108) - f.X(-120), f.h);
  text(ctx, 'head', f.X(-6), f.bottom - 5, c.ink2, SMALL, 'center', 'bottom');
  f.axes({ colors: c, xlabel: 'z, along the bore (mm)' });
  const B = magnet.B || (magnet.B = Float64Array.from({ length: 121 }, (_, i) => bz('main', 0, 0, -600 + 10 * i, MAIN_AMPS)));
  ctx.strokeStyle = c.main; ctx.lineWidth = 2.6; ctx.beginPath(); B.forEach((v, i) => { const x = f.X(-600 + 10 * i), y = f.Y(v * s.fieldT); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.stroke();
  if (s.fieldT > 0) text(ctx, f.w > 260 ? '1.5 T, even to 12 parts in a million' : '1.5 T, and even', f.X(-6), f.Y(1.5) - 6, c.main, BOLD, 'center', 'bottom');
  // The head's magnetism growing.
  const g = new Frame(ctx, w, h, { left: 46, right: 14, top: top + 26, bottom: 34 });
  g.x0 = 0; g.x1 = 4; g.y0 = 0; g.y1 = 1.05;
  text(ctx, 'How far the protons have lined up', 10, top + 6, c.ink, BOLD);
  g.axes({ colors: c, xlabel: 'seconds in the magnet', yTicks: false });
  ctx.save(); ctx.translate(14, g.top + g.h / 2); ctx.rotate(-Math.PI / 2); text(ctx, 'share of the final value', 0, 0, c.ink2, SMALL, 'center', 'middle'); ctx.restore();
  g.clip();
  for (const [i, name, colour, at] of [[FAT, 'fat', c.fat, 0], [WM, 'white matter', c.white, 1], [GREY, 'grey matter', c.grey2, 2], [WATER, 'fluid', c.water, 3]]) {
    const y = (t) => (s.fieldT > 0 ? 1 - Math.exp((-1000 * t) / TISSUES[i].T1) : Math.exp((-1000 * t) / TISSUES[i].T1));
    ctx.strokeStyle = colour; ctx.lineWidth = 2;
    for (const past of [false, true]) { ctx.globalAlpha = past ? 1 : 0.22; ctx.beginPath(); for (let t = 0; t <= (past ? Math.min(4, s.u) : 4) + 1e-9; t += 0.04) { if (t) ctx.lineTo(g.X(t), g.Y(y(t))); else ctx.moveTo(g.X(t), g.Y(y(t))); } ctx.stroke(); }
    ctx.globalAlpha = 1; ctx.beginPath(); ctx.moveTo(g.right - 98, g.bottom - 58 + 14 * at); ctx.lineTo(g.right - 82, g.bottom - 58 + 14 * at); ctx.stroke(); text(ctx, name, g.right - 77, g.bottom - 58 + 14 * at, colour, SMALL, 'left', 'middle');
  }
  ctx.restore();
}

function pulse(ctx, w, h, s, c) {
  const top = Math.round(0.5 * h), f = new Frame(ctx, w, top, { left: 46, right: 14, top: 26, bottom: 34 });
  f.x0 = T.pulse0; f.x1 = T.pulse1; f.y0 = -11; f.y1 = 11;
  text(ctx, 'The pulse: the radio coil’s field (µT)', 10, 6, c.ink, BOLD); f.axes({ colors: c, xlabel: 'time (ms)' });
  const B = (t) => pulseShape(t) * B1_PEAK * (s.on.radio ? 1 : 0), env = (sign, past) => { for (let i = 0; i <= 160; i++) { const t = f.x0 + ((f.x1 - f.x0) * i) / 160; if (past && t > s.t) break; const y = f.Y(sign * B(t)); if (i) ctx.lineTo(f.X(t), y); else ctx.moveTo(f.X(t), y); } };
  f.clip();
  // (150 000 turns of the carrier fit in here: they fill the envelope.)
  ctx.fillStyle = c.radio; ctx.globalAlpha = 0.22; ctx.beginPath(); for (let i = 0; i <= 160; i++) { const t = f.x0 + ((f.x1 - f.x0) * i) / 160; if (t > s.t) break; const x = f.X(t); ctx.rect(x, f.Y(Math.abs(B(t))), f.w / 160 + 0.5, f.Y(-Math.abs(B(t))) - f.Y(Math.abs(B(t)))); } ctx.fill();
  ctx.strokeStyle = c.radio; ctx.lineWidth = 2; for (const sign of [1, -1]) { ctx.globalAlpha = 0.25; ctx.beginPath(); env(sign, false); ctx.stroke(); ctx.globalAlpha = 1; ctx.beginPath(); env(sign, true); ctx.stroke(); }
  ctx.restore();
  text(ctx, 'inside: 150 000 turns', f.left + 8, f.top + 6, c.ink2, SMALL); text(ctx, 'at 63.87 MHz', f.left + 8, f.top + 20, c.ink2, SMALL);
  const g = new Frame(ctx, w, h, { left: 46, right: 14, top: top + 26, bottom: 34 });
  g.x0 = f.x0; g.x1 = f.x1; g.y0 = 0; g.y1 = 100;
  title(ctx, ['How far the protons are tipped (degrees)', 'How far they are tipped (degrees)'], 10, top + 6, w - 16, c); g.axes({ colors: c, xlabel: 'time (ms)' });
  ctx.strokeStyle = c.line; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(g.left, g.Y(90)); ctx.lineTo(g.right, g.Y(90)); ctx.stroke(); ctx.setLineDash([]);
  const on = alive(s.on) ? 180 / Math.PI : 0;
  for (const past of [false, true]) { ctx.strokeStyle = c.spin; ctx.lineWidth = 2.4; ctx.globalAlpha = past ? 1 : 0.22; ctx.beginPath(); for (let i = 0; i <= 160; i++) { const t = g.x0 + ((g.x1 - g.x0) * i) / 160; if (past && t > s.t) break; const y = g.Y(tipAt(t) * on); if (i) ctx.lineTo(g.X(t), y); else ctx.moveTo(g.X(t), y); } ctx.stroke(); }
  ctx.globalAlpha = 1; ctx.fillStyle = c.spin; ctx.beginPath(); ctx.arc(g.X(Math.min(T.pulse1, Math.max(T.pulse0, s.t))), g.Y(tipAt(s.t) * on), 4.5, 0, TAU); ctx.fill();
}

function listen(ctx, w, h, s, c) {
  const top = Math.round(0.48 * h), f = new Frame(ctx, w, top, { left: 14, right: 14, top: 26, bottom: 34 }), amp = alive(s.on) ? 1 : 0;
  title(ctx, ['The voltage in the radio coil: 100 billionths of a second', 'The voltage: 100 billionths of a second'], 10, 6, w - 16, c);
  f.x0 = -100; f.x1 = 0; f.y0 = -1.15; f.y1 = 1.65; f.axes({ colors: c, xlabel: 'nanoseconds before now', yTicks: false });
  f.clip(); ctx.strokeStyle = c.sigRe; ctx.lineWidth = 2.4; ctx.beginPath();
  // (What it was dt ago: the arrow in the scanner was then at another angle.)
  for (let i = 0; i <= 300; i++) { const dt = -100 + i / 3, v = amp * Math.sin(-s.turn + TAU * F0 * 1e-3 * dt); if (i) ctx.lineTo(f.X(dt), f.Y(v)); else ctx.moveTo(f.X(dt), f.Y(v)); }
  ctx.stroke(); ctx.restore();
  ctx.fillStyle = c.sigRe; ctx.beginPath(); ctx.arc(f.X(0) - 1, f.Y(amp * Math.sin(-s.turn)), 5, 0, TAU); ctx.fill();
  text(ctx, 'one swing for each turn of the arrow, every 15.7 ns', f.left + 6, f.top + 5, c.ink2, SMALL);
  const g = new Frame(ctx, w, h, { left: 14, right: 14, top: top + 26, bottom: 34 });
  text(ctx, 'The same voltage over a tenth of a second', 10, top + 6, c.ink, BOLD);
  g.x0 = 0; g.x1 = 100; g.y0 = -1.15; g.y1 = 1.15; g.axes({ colors: c, xlabel: 'milliseconds since the pulse', yTicks: false });
  const E = (t) => amp * s.fade(t);
  g.clip(); ctx.fillStyle = c.sigRe; ctx.globalAlpha = 0.3; ctx.beginPath();
  for (let i = 0; i <= 100; i++) ctx.lineTo(g.X(i), g.Y(E(i))); for (let i = 100; i >= 0; i--) ctx.lineTo(g.X(i), g.Y(-E(i))); ctx.closePath(); ctx.fill(); ctx.restore();
  text(ctx, !amp ? 'nothing at all' : g.w > 330 ? '6 million swings, fading, and not a word about where' : '6 million swings, fading', g.left + g.w / 2, g.Y(0), c.ink, BOLD, 'center', 'middle');
}

function slicing(ctx, w, h, s, c) {
  // Along z as the scanner lies: the frequency of the protons at each place, over the head.
  const H = Math.round(0.6 * h), f = new Frame(ctx, w, H, { left: 46, right: 14, top: 26, bottom: 34 }), z0 = -120, z1 = 120;
  f.x0 = z0; f.x1 = z1; f.y0 = -45; f.y1 = 45;
  title(ctx, ['The frequency at which protons turn, by place', 'The protons’ frequency, by place'], 10, 6, w - 16, c);
  if (s.side) { ctx.save(); ctx.globalAlpha = c.dark ? 0.4 : 0.28; { ctx.imageSmoothingQuality = 'high'; const v = s.side, mm = (f.h * 240) / f.w, u = v.height / 256; ctx.drawImage(v, 0, (128 + 14 - mm / 2) * u, v.width, mm * u, f.left, f.top, f.w, f.h); } ctx.restore(); }
  f.axes({ colors: c, xlabel: 'z, along the bore (mm)' });
  ctx.save(); ctx.translate(13, f.top + f.h / 2); ctx.rotate(-Math.PI / 2); text(ctx, 'kHz from 63.87 MHz', 0, 0, c.ink2, SMALL, 'center', 'middle'); ctx.restore();
  const zk = zOf(s.k), slope = GB * GZ, fk = slope * zk, on = s.on.z ? 1 : 0, now = s.now.z / GZ, y = (k) => Math.max(f.top, Math.min(f.bottom, f.Y(k)));
  f.clip();
  ctx.fillStyle = c.radio; ctx.globalAlpha = 0.3 + 0.4 * Math.max(0, s.now.b1); ctx.fillRect(f.left, y(fk + BW / 2) - 1, f.w, y(fk - BW / 2) - y(fk + BW / 2) + 2);
  ctx.globalAlpha = 0.35 + 0.3 * Math.sin(s.tip); ctx.fillStyle = c.z;
  if (on) ctx.fillRect(f.X(zk - DZ / 2) - 1, f.top, f.X(zk + DZ / 2) - f.X(zk - DZ / 2) + 2, f.h);
  ctx.strokeStyle = c.z; ctx.lineWidth = 2; ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.moveTo(f.X(z0), f.Y(on * slope * z0)); ctx.lineTo(f.X(z1), f.Y(on * slope * z1)); ctx.stroke();
  ctx.globalAlpha = 1; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(f.X(z0), f.Y(now * slope * z0)); ctx.lineTo(f.X(z1), f.Y(now * slope * z1)); ctx.stroke();
  ctx.fillStyle = c.panel; ctx.strokeStyle = c.radio; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(f.X(zk), f.Y(fk), 6, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.font = SMALL; ctx.textBaseline = 'middle'; ctx.textAlign = zk > 0 ? 'left' : 'right';
  haloText(ctx, 'the pulse’s band', zk > 0 ? f.left + 6 : f.right - 6, Math.max(f.top + 8, Math.min(f.bottom - 8, f.Y(fk) - 11)), c.radio, c.panel);
  // What rings.
  const size = Math.min(h - H - 30, 0.42 * w), x = 10, yy = H + 24;
  text(ctx, on ? 'What now rings: this slice alone' : 'What now rings: the whole head', 10, H + 5, c.ink, BOLD);
  face(ctx, s, x, yy, size, c, false);
  const px = x + size + 14, wide = w - px - 8;
  wrap(ctx, on ? `A pulse at 63.87 MHz ${fk >= 0 ? '+' : '−'} ${Math.abs(fk).toFixed(1)} kHz, ${BW.toFixed(1)} kHz wide, tips the protons whose own frequency is in that band: a slab ${DZ} mm thick.` : 'With no current in the z coil every proton has the same frequency, so the pulse tips them all.', px, yy + 2, wide, c.ink2);
  return { slicing: f };
}
function wrap(ctx, words, x, y, wide, colour, lead = 16) {
  ctx.font = FONT; ctx.fillStyle = colour; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; let line = '';
  for (const word of words.split(' ')) { const t = line ? `${line} ${word}` : word; if (ctx.measureText(t).width > wide && line) { ctx.fillText(line, x, y); y += lead; line = word; } else line = t; }
  ctx.fillText(line, x, y); return y + lead;
}

function columns(ctx, w, h, s, c) {
  const size = Math.min(Math.round(0.47 * h), w - 90), x = Math.round((w - size) / 2), y = 24, ph = Math.round(0.17 * h);
  title(ctx, ['The slice, seen from the crown: which way its protons point', 'The slice, seen from the crown'], 10, 5, w - 16, c);
  face(ctx, s, x, y, size, c);
  wheel(ctx, x + size + 24, y + 22, 15); text(ctx, 'colour:', x + size + 8, y + 42, c.ink2); text(ctx, 'direction', x + size + 5, y + 55, c.ink2);
  // The signal so far, sorted into notes: under the slice, note by note, column by column.
  const y0 = y + size + 22, base = y0 + ph;
  title(ctx, s.on.x ? ['The signal sorted by pitch: a shadow of the slice', 'The signal, sorted by pitch'] : ['The signal has only one pitch: nothing to sort', 'Only one pitch: nothing to sort'], 10, y + size + 6, w - 16, c);
  ctx.strokeStyle = c.line; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y0 + 0.5, size - 1, ph - 1);
  const sp = s.spectrum, top = s.shadowPeak || 1; ctx.save(); ctx.beginPath(); ctx.rect(x, y0, size, ph); ctx.clip();
  for (let i = 0; i < N; i++) { const v = Math.min(1.05, sp[i] / top) * (ph - 6); ctx.fillStyle = c.x; ctx.globalAlpha = 0.85; ctx.fillRect(x + (i * size) / N, base - v, size / N + 0.4, v); }
  ctx.restore(); ctx.globalAlpha = 1;
  if (s.t > T.read0 && s.t < T.read1 && s.on.x) { ctx.strokeStyle = c.line; ctx.setLineDash([3, 3]); for (const u of [0.25, 0.5, 0.75]) { ctx.beginPath(); ctx.moveTo(x + u * size, y); ctx.lineTo(x + u * size, base); ctx.stroke(); } ctx.setLineDash([]); }
  const kHz = Math.round(GB * GX * 0.5 * FOV);
  text(ctx, `−${kHz}`, x, base + 3, c.ink2, SMALL, 'center'); text(ctx, `+${kHz} kHz`, x + size, base + 3, c.ink2, SMALL, 'center'); text(ctx, 'pitch, and so place along x', x + size / 2, base + 3, c.ink2, SMALL, 'center');
  trace(ctx, s, { x: 2, y: base + 22, w: w - 4, h: h - base - 24 }, c);
}

/** Two squares side by side, their titles above; where they are. */
function pair(w, h) { const size = Math.floor(Math.min((w - 34) / 2, 0.62 * h)), x0 = Math.round((w - 2 * size - 14) / 2); return { size, x: [x0, x0 + size + 14], y: 42 }; }
function row(ctx, s, x, y, size, c) {
  const q = rowOf(s.m), py = y + ((q + 0.5) * size) / N;
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.strokeRect(x - 1.5, py - 3, size + 3, 6);
  if (s.t > T.read0 && s.t < T.read1) { ctx.fillStyle = '#fff'; ctx.fillRect(x + ((s.t - T.read0) / (T.read1 - T.read0)) * size - 1.5, py - 6, 3, 12); }
}
function titles(ctx, p, y, a, b, c) { for (const [i, t] of [a, b].entries()) { text(ctx, t[0], p.x[i], y, c.ink, BOLD); text(ctx, t[1], p.x[i], y + 16, c.ink2, SMALL); } }

function stripes(ctx, w, h, s, c) {
  const p = pair(w, h), waves = Math.abs(s.m);
  titles(ctx, p, 5, ['The protons', `y coil at step ${s.m > 0 ? '+' : s.m < 0 ? '−' : ''}${waves}`], ['The table', 'one row for each step'], c);
  face(ctx, s, p.x[0], p.y, p.size, c, waves <= 6);
  square(ctx, tablePicture(s.table, s.rows, s.tableKey), p.x[1], p.y, p.size, c, false); row(ctx, s, p.x[1], p.y, p.size, c);
  const y = p.y + p.size + 8, now = Math.round(Math.abs(s.wind.ky * FOV));
  const roomy = p.size > 165;
  text(ctx, s.on.y ? `${roomy ? 'stripes up the slice now' : 'stripes now'}: ${now} of ${waves}` : 'the y coil is off', p.x[0], y, c.ink2);
  text(ctx, roomy ? 'click a row to measure it' : 'click a row', p.x[1], y, c.ink2);
  trace(ctx, s, { x: 2, y: y + 22, w: w - 4, h: h - y - 26 }, c);
  return { table: { x: p.x[1], y: p.y, size: p.size } };
}

function making(ctx, w, h, s, c) {
  const p = pair(w, h);
  titles(ctx, p, 5, ['The table', 'every row is one repeat'], ['Its inverse FFT', s.on.z ? 'the slice’s picture' : 'the head, seen through'], c);
  square(ctx, tablePicture(s.table, s.rows, s.tableKey), p.x[0], p.y, p.size, c, false); if (s.count < N) row(ctx, s, p.x[0], p.y, p.size, c);
  square(ctx, greyPicture('picture', s.pictureKey, s.picture, s.picWhite, ...s.window), p.x[1], p.y, p.size, c);
  const y = p.y + p.size + 8;
  fillSlots(textStyle(ctx, c.ink2), [{ v: s.count, dec: 0, w: 3 }, ' of 128 rows, ', { v: (s.count * TR) / 1000, dec: 1, w: 4 }, ' s'], p.x[0], y);
  trace(ctx, s, { x: 2, y: y + 22, w: w - 4, h: h - y - 26 }, c);
  return { table: { x: p.x[0], y: p.y, size: p.size } };
}
const textStyle = (ctx, colour) => { ctx.font = SMALL; ctx.fillStyle = colour; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; return ctx; };

/** The three ways of cutting, and the corner: which side is taken away. */
export const CUTS = { whole: null, corner: { on: [true, true, true] }, x: { on: [true, false, false] }, y: { on: [false, true, false] }, z: { on: [false, false, true] }, brain: null };
export function modelCut(s) {
  if (s.stack < NZ) return { z: zOf(s.stack - 1) + DZ / 2, sz: 1, on: [false, false, true] };
  const k = CUTS[s.cut]; if (!k) return null;
  return { x: s.cut === 'corner' ? 5 : s.cutAt.x, y: s.cut === 'corner' ? 0 : s.cutAt.y, z: s.cut === 'corner' ? 22 : s.cutAt.z, sx: s.cut === 'corner' ? (Math.sin(s.model.az) > 0 ? 1 : -1) : Math.sin(s.model.az) >= 0 ? 1 : -1, sy: Math.cos(s.model.az) >= 0 ? 1 : -1, sz: 1, on: k.on };
}
function model(ctx, w, h, s, c, vols, pic) {
  const strip = 62, H = h - strip - 4, cam = upright(s.model.az, s.model.el), cx = w / 2, cy = 26 + (H - 26) / 2, scale = Math.min((H - 34) / 262, (w - 20) / 262);
  text(ctx, s.stack < NZ ? 'Stacking the pictures' : 'The head, as numbers: turn it, cut it', 10, 6, c.ink, BOLD);
  const vol = s.cut === 'brain' && s.stack >= NZ ? vols.brain : vols.solid, half = Math.min(w / 2, Math.ceil(140 * scale)), r = Math.floor(half);
  const cut = modelCut(s);
  if (vol && s.stack > 0) pic.draw(ctx, vol, cam, Math.round(cx) - r, Math.round(cy) - r, 2 * r, 2 * r, scale, { cut, tint: s.cut === 'brain' ? c.brain : c.skin, grey: c.grey, at: [0, 0, -4] }, `${s.solidKey}|${s.cut}|${cut ? [cut.x, cut.y, cut.z, cut.sx, cut.sy] : ''}|${s.stack}|${c.key}`, s.moving);
  const at = (x, y, z) => { const p = project(cam, x, y, z + 4); return [cx + p[0] * scale, cy - p[1] * scale]; };
  if (s.stack < NZ) {
    const z = zOf(s.stack) + (1 - s.drop) * 60; ctx.strokeStyle = c.z; ctx.lineWidth = 2; ctx.beginPath(); [[-110, -118], [110, -118], [110, 118], [-110, 118]].forEach((p, i) => { const q = at(p[0], p[1], z); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath(); ctx.stroke();
  }
  // The strip of pictures, neck to crown.
  const n = Math.max(6, Math.floor((w - 16) / 50)), y = h - strip + 14, sz = Math.min(46, (w - 16) / n - 4), k0 = s.stack < NZ ? s.stack : s.k;
  text(ctx, 'the pictures, neck to crown', 10, h - strip - 2, c.ink2);
  const kOf = (i) => Math.round(6 + (i * (NZ - 9)) / (n - 1)), here = Array.from({ length: n }, (_, i) => i).reduce((a, i) => (Math.abs(kOf(i) - k0) < Math.abs(kOf(a) - k0) ? i : a), 0);
  for (let i = 0; i < n; i++) {
    const k = kOf(i), x = 8 + i * ((w - 16) / n) + 2; if (!s.slices) continue;
    const seen = k < s.stack; ctx.globalAlpha = seen ? 1 : 0.18;
    ctx.drawImage(greyPicture(`strip${k}`, s.solidKey, s.pictureOf(k), s.stripWhite, ...s.window), x, y, sz, sz);
    ctx.globalAlpha = 1; if (i === here) { ctx.strokeStyle = c.z; ctx.lineWidth = 2; ctx.strokeRect(x, y, sz, sz); }
  }
  if (!alive(s.on)) text(ctx, 'no signal, so no picture', cx, cy, c.ink2, BOLD, 'center', 'middle');
}

const STEPS = { 1: magnet, 2: pulse, 3: listen, 4: slicing, 5: columns, 6: stripes, 7: making, 8: model };
/** Draw the picture of step s.step; returns where its parts are (for the pointer). */
export function drawPanel(canvas, s, c, vols, pic) {
  const { ctx, width, height } = fitCanvas(canvas);
  ctx.clearRect(0, 0, width, height); ctx.save();
  const out = STEPS[s.step](ctx, width, height, s, c, vols, pic) || {};
  ctx.restore();
  return out;
}

// --------------------------------------------------------------------------- timeline

const ROWS = [['main', 'main magnet'], ['radio', 'radio coil sends'], ['z', 'z coil'], ['y', 'y coil'], ['x', 'x coil'], ['hear', 'radio coil hears']];
export function drawTimeline(canvas, s, c) {
  const small = canvas.getBoundingClientRect().width < 560, left = small ? 92 : 128, names = small ? ['magnet', 'radio sends', 'z coil', 'y coil', 'x coil', 'radio hears'] : ROWS.map((r) => r[1]);
  const key = [Object.values(s.on), Object.values(s.lit), s.m, s.traceKey, c.key, small].join();
  const { ctx, height, data } = keptPicture(canvas, key, (q, w, h) => {
    const foot = 19, rh = (h - foot - 4) / ROWS.length, X = (t) => left + ((t - T.start) / (T.end - T.start)) * (w - left - 10);
    // Bands behind: what the repeat's three parts are for.
    [['tip', T.pulse0, T.pulse1, 'pick a slice'], ['wind', T.enc0, T.enc1, small ? 'stripes' : 'wind stripes'], ['read', T.read0, T.read1, 'listen']].forEach(([, a, b, name]) => { q.fillStyle = c.zone; q.fillRect(X(a), 2, X(b) - X(a), h - foot - 2); text(q, name, (X(a) + X(b)) / 2, h - 4, c.ink2, SMALL, 'center', 'bottom'); });
    text(q, 'ms', w - 10, h - 4, c.ink3, SMALL, 'right', 'bottom');
    ROWS.forEach(([id], r) => {
      const y = 4 + (r + 0.5) * rh, used = id === 'hear' ? s.lit.radio : s.lit[id], live = id === 'hear' ? alive(s.on) : s.on[id], colour = id === 'hear' ? c.sigRe : c[id], a = 0.4 * rh;
      q.globalAlpha = used ? 1 : 0.4; text(q, names[r], left - 10, y, used ? colour : c.ink3, used ? BOLD : FONT, 'right', 'middle'); q.globalAlpha = 1;
      q.strokeStyle = c.line; q.lineWidth = 1; q.beginPath(); q.moveTo(left, y); q.lineTo(w - 10, y); q.stroke();
      if (!used || !live) { if (used) text(q, 'off', left + 6, y - 2, c.warn, BOLD, 'left', 'bottom'); return; }
      q.strokeStyle = q.fillStyle = colour; q.lineWidth = 1.8;
      const curve = (f, fill = true, n = 500, alpha = 1) => { q.beginPath(); for (let i = 0; i <= n; i++) { const t = T.start + ((T.end - T.start) * i) / n, yy = y - a * f(t); if (i) q.lineTo(X(t), yy); else q.moveTo(X(t), yy); } q.globalAlpha = alpha; q.stroke(); if (fill) { q.lineTo(X(T.end), y); q.lineTo(X(T.start), y); q.closePath(); q.globalAlpha = 0.18 * alpha; q.fill(); } q.globalAlpha = 1; };
      if (id === 'main') { q.globalAlpha = 0.35; q.fillRect(left, y - a, w - 10 - left, 2 * a); q.globalAlpha = 1; text(q, 'always on', left + 6, y, c.ink, SMALL, 'left', 'middle'); }
      if (id === 'radio') curve(pulseShape);
      if (id === 'z') curve((t) => gradients(t, 0, s.on).z / GZ);
      if (id === 'x') curve((t) => gradients(t, 0, s.on).x / GX);
      if (id === 'y') { for (const m of [-64, -48, -32, -16, 16, 32, 48, 64]) curve((t) => gradients(t, m, s.on).y / gyOf(64), false, 500, 0.22); curve((t) => gradients(t, s.m, s.on).y / gyOf(64)); }
      if (id === 'hear') { const tr = s.trace, big = tr.peak || 1; q.beginPath(); tr.t.forEach((t, i) => { const yy = y - (a * tr.re[i]) / big; if (i) q.lineTo(X(t), yy); else q.moveTo(X(t), yy); }); q.stroke(); }
    });
    return { X, foot, left };
  });
  if (s.step > 1) { const x = data.X(s.t); ctx.strokeStyle = c.ink; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, 2); ctx.lineTo(x, height - data.foot); ctx.stroke(); ctx.fillStyle = c.ink; ctx.beginPath(); ctx.moveTo(x - 5, 0); ctx.lineTo(x + 5, 0); ctx.lineTo(x, 7); ctx.fill(); }
  return data;
}
