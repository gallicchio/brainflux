// Inside an MRI scanner: the page.  Eight steps, each switching on one more coil of the same
// scanner and showing what the radio coil then measures and what a computer can make of it, up to
// a solid head.  The fields are in coils.js, the head in head.js, the scan in scan.js; scene.js draws
// the scanner, panels.js the measurements; build.js (in a worker) makes the solids.

import { Scene, SHOTS, SolidPicture } from './scene.js';
import { drawPanel, drawTimeline, spinPicture, modelCut } from './panels.js';
import { TISSUES, FAT, WHITE as WM, GREY, MUSCLE, WATER, LESION_AT } from './head.js';
import * as B from './build.js';
import { Volume } from './render.js';
import { N, NZ, DZ, GB, GX, GZ, FOV, T, TR, F0, ALL_ON, alive, ORDER, rowOf, readTime, zOf, sliceAt, gradients, windings, pulseShape, tipAt, slabFactor, heard, signal, table, picture, whiteOf, WHITE } from './scan.js';
import { fftCentered } from '../lib/fft.js';
import { $, el, slider, segmented, toggle, drawer, readHash, writeHash, setSlots } from '../lib/ui.js';
import { themeColors } from '../lib/plot.js';

const OFF = { main: false, radio: false, z: false, y: false, x: false };
/** The coils each step uses. */
export const USES = { 1: ['main'], 2: ['main', 'radio'], 3: ['main', 'radio'], 4: ['main', 'radio', 'z'], 5: ['main', 'radio', 'z', 'x'], 6: ['main', 'radio', 'z', 'x', 'y'], 7: ['main', 'radio', 'z', 'x', 'y'], 8: ['main', 'radio', 'z', 'x', 'y'] };
const COILS = [
  ['main', 'Main magnet', 'lines the protons up', 'Without the main field the protons point every way at once.  There is nothing to tip, and nothing to hear.'],
  ['radio', 'Radio coil', 'tips them, then listens', 'Without the radio coil nothing is tipped and nothing listens: the protons stay along the bore, silent.'],
  ['z', 'z coil', 'picks the slice', 'Without the z coil the pulse tips the whole head, so every “slice” is the same picture: the head seen straight through from end to end.'],
  ['y', 'y coil', 'winds the stripes', 'Without the y coil all 128 repeats measure the same thing.  The scan can tell left from right but not up from down: each slice falls onto one flat line.'],
  ['x', 'x coil', 'spreads the pitch', 'Without the x coil every column sings the same note.  The scan can tell up from down but not left from right: each slice falls onto one upright line.'],
];
const STEPS = [null,
  ['The magnet', 'The big magnet lines the protons up',
    `<p>Six superconducting windings make one strong, even field: <b>1.5 tesla, straight along the bore</b>.  Call that direction z.</p>
     <p>The head is full of hydrogen nuclei, <b>protons</b>, and each one is a tiny magnet.  Over a second or so, slightly more of them settle along the field than against it, and every piece of the head becomes a faint magnet (the small arrows).</p>
     <p>This field is never switched off.  By itself it shows nothing.</p>`],
  ['Radio pulse', 'The radio coil tips them over',
    `<p>The coil nearest the head sends a pulse: a weak field that points <b>across</b> the bore and turns at <b>63.87 MHz</b>, exactly the rate at which protons turn in 1.5 tesla.</p>
     <p>Because it keeps in step with them, its tiny pushes add up.  In 2 thousandths of a second they tip the head’s magnetism from along the bore to across it.  A pulse at any other frequency would do nothing.</p>`],
  ['Listen', 'The same coil listens',
    `<p>The pulse ends.  The tipped magnetism keeps turning, 63.87 million times a second, and a magnet that turns inside a coil makes a <b>voltage</b> in it.</p>
     <p><b>That voltage is the only thing an MRI scanner ever measures.</b>  At each moment it is one number, the sum of the whole head.  Every proton sings the same note, so nothing in it says <i>where</i>.</p>
     <p>The other three coils are there to put the “where” into the note.</p>`],
  ['z coil', 'The z coil picks a slice',
    `<p>Two rings carry opposite currents.  They make the field a little stronger towards the crown and a little weaker towards the neck.  Now a proton’s frequency says how far along the bore it is.</p>
     <p>Send the pulse while this current flows, and it tips <b>only the slab whose protons match its frequency</b>.  The rest of the head stays silent.</p>
     <p>To move the slice, change the pulse’s frequency.  Nothing in the scanner moves.</p>`],
  ['x coil', 'The x coil gives every column its own note',
    `<p>While the radio coil listens, four saddle-shaped loops make the field stronger on one side of the head than on the other.  The field still points along the bore; only its strength changes with x.</p>
     <p>So each column of the slice turns at its own rate, and the voltage is now a <b>chord</b>.  The computer sorts it into notes (a Fourier transform).  How loud a note is says how much there is in that column: a <b>shadow of the slice</b>.</p>`],
  ['y coil', 'The y coil winds stripes',
    `<p>That leaves up and down.  The y coil is the x coil turned by a quarter turn, and it is on for only 2 thousandths of a second <b>before</b> the listening.</p>
     <p>When it stops, the protons are left pointing different ways, in <b>stripes</b>.  The voltage now says how much of that striped pattern there is in the slice.</p>
     <p>One pattern is not enough.  So do it all again with a stronger current and tighter stripes, and again: 128 times, one row of numbers each.</p>`],
  ['A picture', '128 rows make one picture',
    `<p>Each number in the table says <b>how much of one striped pattern</b> there is in the slice: patterns with more stripes left to right are further along a row, those with more stripes up and down are in rows further from the middle.</p>
     <p>Add up all those patterns, each in its measured amount, and you have the slice back.  That sum is the <b>inverse Fourier transform</b>, and it is all the computer does.  The middle rows give the broad shapes; the outer rows give the edges.</p>`],
  ['The 3D head', '48 pictures make a solid head',
    `<p>Change the pulse’s frequency, and the same scan gives the next slice.  Stack 48 of them, 5 mm apart, and there is a number for every 2 × 2 × 5 mm block of the head.</p>
     <p><b>That block of numbers is the 3D model.</b>  Turn it by dragging.  Cut it any way you like, even along planes that were never scanned.</p>
     <p>Then switch a coil off below, and see what the scan can no longer tell.</p>`],
];

// ------------------------------------------------------------------------------ state

const s = {
  step: 1, k: sliceAt(27), m: 0, t: -1.35, u: 0, wait: 0, playing: true, speed: 1,
  on: { ...ALL_ON }, lit: { ...OFF }, turn: 0, tip: 0, trail: [], run: { main: 0, x: 0, y: 0, z: 0 },
  order: 0, rows: new Uint8Array(N), count: 0, fill: 0,
  stack: NZ, drop: 0, cut: 'corner', cutAt: { x: 4, y: 0, z: 30 }, model: { az: -0.7, el: 0.32 }, spin: false,
  moving: false, now: { x: 0, y: 0, z: 0, b1: 0, hear: 0, listening: false }, wind: { kx: 0, ky: 0, kz: 0 }, fieldT: 1,
  slices: null,
};
const vols = { patient: null, head: null, headKey: 0, solid: null, brain: null, all: null };
let testHold = false, raf = 0, last = 0, dirty = true, settle = 0, ready = false;
const scene = new Scene($('#scene')), modelPic = new SolidPicture();
let hit = {}, line = null, colours = null;

function readColours() {
  const cs = getComputedStyle(document.documentElement), get = (n) => cs.getPropertyValue(n).trim(), t = themeColors(), dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  colours = { ...t, dark, key: dark ? 'd' : 'l', halo: t.panel, haloDark: 'rgba(10, 12, 20, 0.85)', onCoil: get('--on-coil') };
  for (const n of ['main', 'radio', 'z', 'y', 'x', 'idle', 'shell', 'shell-edge', 'bore', 'bed', 'spin', 'spin-rest', 'more', 'less', 'main-mid', 'zone', 'sig-re', 'sig-im', 'fat', 'white', 'grey2', 'water']) colours[n.replace(/-(.)/g, (_, a) => a.toUpperCase())] = get(`--m-${n}`);
  colours.skin = [226, 206, 190]; colours.gown = dark ? [104, 132, 152] : [150, 184, 206]; colours.brain = [222, 192, 186];
  colours.grey = Uint8Array.from({ length: 256 }, (_, i) => Math.max(0, Math.min(255, ((i - 0.32 * 255) * 255) / (0.48 * 255))));
}
readColours();

// -------------------------------------------------------------------- what is measured

const memo = new Map();
/** f() kept under a name until its key changes. */
function kept(name, key, f) { const o = memo.get(name); if (o && o.key === key) return o.v; const v = f(); memo.set(name, { key, v }); return v; }
const onKey = () => Object.values(s.on).map(Number).join('');
const sliceNow = (k) => (s.slices ? s.slices[k] : kept('one', k, () => B.slice(k)));
const TRACE_T = (() => { const t = []; for (let i = 0; i < 44; i++) t.push(T.pulse1 + 1e-6 + ((T.read0 - T.pulse1) * i) / 44); for (let i = 0; i <= 320; i++) t.push(T.read0 + ((T.read1 - T.read0) * i) / 320); return Float64Array.from(t); })();

const FLAT = { t: TRACE_T, re: Float64Array.from(TRACE_T, () => 0.9), im: new Float64Array(TRACE_T.length), peak: 1 };

/** Everything the pictures need that follows from the state: the slice, its signal, its table. */
function derive() {
  const { on } = s, late = s.slices ? 1 : 0, zKey = `${on.z ? s.k : 'all'}|${on.z ? 0 : late}`, live = alive(on);
  s.heard = kept('heard', zKey, () => (on.z || !s.slices ? sliceNow(s.k) : heard(s.slices, s.k, on)));
  s.white = on.z || !s.slices ? WHITE : kept('white', zKey, () => whiteOf(s.heard, { ...ALL_ON, z: false }));
  s.wind = live ? windings(s.t, s.m, on) : { kx: 0, ky: 0, kz: 0 };
  s.tip = live ? tipAt(s.t) : 0;
  const g = gradients(s.t, s.m, on), listening = live && (s.step === 3 || (s.t >= T.read0 && s.t < T.read1));
  s.now = { ...g, b1: on.radio ? Math.max(0, pulseShape(s.t)) : 0, hear: listening ? 0.7 : live && s.step < 4 && s.t > T.pulse1 ? 0.5 : 0, listening };
  s.fieldT = on.main ? 1 : 0;
  for (const c of ['x', 'y', 'z']) if (!s.lit[c]) s.now[c] = 0;
  // (With no gradient the voltage, 63.87 MHz taken away, just stays where it is.)
  if (s.step < 4) { s.trace = FLAT; s.traceKey = 'flat'; return; }
  s.traceKey = `${zKey}|${s.m}|${onKey()}`;
  if (s.step <= 7) s.trace = kept('trace', s.step === 7 && s.count > 6 && s.count < N ? `${zKey}|${onKey()}|${s.count >> 3}` : s.traceKey, () => {
    const v = signal(s.heard, s.m, TRACE_T, on), mid = kept('mid', `${zKey}|${onKey()}`, () => { const a = signal(s.heard, 0, Float64Array.of(T.echo), on); return Math.hypot(a.re[0], a.im[0]); });
    let peak = 0.02 * mid; for (let i = 44; i < v.re.length; i++) peak = Math.max(peak, Math.hypot(v.re[i], v.im[i]));
    return { t: TRACE_T, ...v, peak, gain: mid / (peak || 1) };
  }); else s.trace = { t: TRACE_T, re: new Float64Array(TRACE_T.length), im: new Float64Array(TRACE_T.length), peak: 1 };
  if (s.step === 5) spectrum();
  if (s.step === 6 || s.step === 7) {
    const tk = `${zKey}|${onKey()}`; s.table = kept('table', tk, () => table(s.heard, on));
    s.tableKey = `${tk}|${s.rowsKey}`;
    if (s.step === 7) {
      s.pictureKey = s.tableKey; s.picture = kept('picture', s.pictureKey, () => picture(s.table, s.rows));
      s.white7 = kept('white7', tk, () => (on.x && on.y && on.z ? WHITE : whiteOf(picture(s.table), on)));
    }
  }
  const amount = Math.sin(s.tip) * (s.t > T.pulse1 ? Math.max(0.25, Math.abs(slabFactor(s.wind.kz))) : 1);
  s.sliceAlpha = s.step === 4 || (s.step === 8 && s.stack >= NZ) ? 0 : Math.min(1, 1.2 * Math.sin(s.tip));
  s.slicePic = (on.z || s.step < 8) && s.heard ? spinPicture(s.heard, s.wind.kx, s.wind.ky, amount, s.white) : null;
  // (Without the z coil the whole head rings, not a slice of it.)
  s.uncut = s.step >= 5 && !on.z; s.inHead = !s.uncut;
}
/** The signal recorded so far in this repeat, sorted by pitch. */
function spectrum() {
  const full = kept('row', s.traceKey, () => { const v = signal(s.heard, s.m, Float64Array.from({ length: N }, (_, p) => readTime(p)), s.on); return v; });
  const make = (until) => { const re = Float64Array.from(full.re, (v, p) => (readTime(p) <= until ? v : 0)), im = Float64Array.from(full.im, (v, p) => (readTime(p) <= until ? v : 0)); fftCentered(re, im, true); return re.map((v, i) => Math.hypot(v, im[i])); };
  s.shadowPeak = kept('shadow', s.traceKey, () => Math.max(...make(99)));
  s.spectrum = make(s.t);
}

const T1of = (v) => TISSUES[v > 220 ? FAT : v > 157 ? WM : v > 90 ? GREY : WATER].T1;
s.grow = (v) => { if (s.step > 1) return s.on.main ? 1 : 0; const e = Math.exp((-1000 * s.u) / T1of(v)); return s.on.main ? 1 - e : e; };
/** How the whole head's signal fades after the pulse: each tissue's share of it (measured from
 *  the head), with its T2 and the field's own unevenness (T2' = 60 ms). */
export const SHARES = { [FAT]: 0.28, [MUSCLE]: 0.22, [GREY]: 0.17, [WM]: 0.17, [WATER]: 0.16 };
s.fade = (t) => Object.entries(SHARES).reduce((a, [i, f]) => a + f * Math.exp(-t / TISSUES[i].T2 - t / 60), 0);

// -------------------------------------------------------------------------- the clock

const SPAN = T.end - 0.25 - (-1.35);
function restart() {
  s.t = s.step === 3 ? T.pulse1 + 0.1 : -1.35; s.u = 0; s.wait = 0; s.trail = [];
  if (s.step === 6) { s.order = 0; s.rows.fill(0); s.count = 0; s.m = ORDER[0]; }
  if (s.step === 7) { s.fill = 0; s.count = 0; s.rows.fill(0); s.m = ORDER[0]; }
  if (s.step === 8) { s.stack = 0; s.drop = 0; s.fill = 0; }
  touchRows();
}
const touchRows = () => { s.rowsKey = (s.rowsKey || 0) + 1; };
/** Mark the first n rows of the scan's order as measured. */
function measured(n) { s.count = Math.max(0, Math.min(N, Math.round(n))); s.rows.fill(0); for (let i = 0; i < s.count; i++) s.rows[rowOf(ORDER[i])] = 1; touchRows(); }

function advance(dt) {
  dt *= s.speed;
  const { step } = s;
  s.run.main += 45 * dt;
  s.turn -= 2 * Math.PI * 0.75 * dt; if (s.turn < -Math.PI * 2000) s.turn += Math.PI * 2000;
  for (const c of ['x', 'y', 'z']) s.run[c] += (150 * dt * Math.abs(s.now[c])) / (c === 'z' ? GZ : GX);
  if (step === 1) { s.u += dt; return; }
  if (step === 2) {
    if (s.t < T.pulse1) { s.t += (dt * (T.pulse1 + 1.35)) / 5; s.trail.push([s.tip, s.turn]); if (s.trail.length > 700) s.trail.shift(); if (s.t >= T.pulse1) { s.t = T.pulse1; s.wait = 0; } }
    else if ((s.wait += dt) > 3.5) { s.t = -1.35; s.trail = []; s.wait = 0; }
    return;
  }
  if (step === 3) { s.t += 0.35 * dt; if (s.t > T.end - 0.3) s.t = T.pulse1 + 0.1; return; }
  if (step <= 6) {
    if (s.t < T.end - 0.25) { s.t = Math.min(T.end - 0.25, s.t + dt * 0.95); if (step === 6 && s.t >= T.read1 && !s.rows[rowOf(s.m)]) { s.rows[rowOf(s.m)] = 1; s.count++; touchRows(); } }
    else if ((s.wait += dt) > 1.1) {
      s.wait = 0; s.t = -1.35;
      if (step === 6) { for (let i = 0; i < N && s.rows[rowOf(ORDER[s.order])]; i++) s.order = (s.order + 1) % N; s.m = ORDER[s.order]; showSliders(); }
    }
    return;
  }
  if (step === 7) {
    if (s.count >= N) return;
    s.fill += dt / Math.max(1 / 36, 2.4 * 0.6 ** s.count);
    const done = Math.floor(s.fill); if (done > s.count) measured(done);
    if (s.count < N) { s.m = ORDER[s.count]; s.t = -1.35 + SPAN * (s.fill - Math.floor(s.fill)); } else { s.t = T.end - 0.25; s.m = 0; showSliders(); }
    return;
  }
  // The stack: a slice at a time, faster and faster; then the model turns by itself until it is touched.
  if (s.stack < NZ) {
    s.fill += dt / Math.max(1 / 9, 0.9 * 0.7 ** s.stack);
    s.drop = s.fill - Math.floor(s.fill); s.stack = Math.min(NZ, Math.floor(s.fill)); s.k = Math.min(NZ - 1, s.stack); s.t = -1.35 + SPAN * s.drop; s.m = ORDER[(s.stack * 7) % N];
    if (s.stack === NZ) { s.k = sliceAt(27); s.t = T.end - 0.25; showCut(); }
  } else if (s.spin) s.model.az += 0.35 * dt;
}

function kick() { if (!raf) raf = requestAnimationFrame(loop); }
function redraw() { dirty = true; kick(); }
function loop(now) {
  raf = 0;
  const dt = last ? Math.min(0.08, (now - last) / 1000) : 0; last = now;
  const go = s.playing && !testHold && !document.hidden && !finished();
  if (go) advance(dt);
  const flying = fly(dt);
  if (go || dirty || flying) { dirty = false; draw(); }
  if (go || flying) { if (!raf) raf = requestAnimationFrame(loop); } else last = 0;
}
const finished = () => (s.step === 7 && s.count >= N) || (s.step === 8 && s.stack >= NZ && !s.spin);

/** The camera on its way to the step's view. */
let target = null;
function fly(dt) {
  if (!target) return false;
  const v = scene.view, f = testHold ? 1 : 1 - Math.exp(-dt / 0.16); let far = 0;
  for (const q of ['az', 'el', 'r', 'h', 'z0']) { v[q] += (target[q] - v[q]) * f; far = Math.max(far, Math.abs(target[q] - v[q]) / (q === 'az' || q === 'el' ? 1 : 300)); }
  if (far < 0.002) { Object.assign(v, target); target = null; settleSoon(); return false; }
  s.moving = true; return true;
}
/** Things are moving: draw the solids small, and sharply once they have stopped. */
function settleSoon() { clearTimeout(settle); settle = setTimeout(() => { s.moving = false; redraw(); }, 160); }

function draw() {
  derive();
  const auto = (s.step === 8 && !finished() && s.playing && !testHold);
  const keep = s.moving; s.moving = keep || auto;
  s.solidKey = `${vols.solidKey || 0}`;
  // (With a coil off the picture is a line or a pile of slices: show its whole range.)
  s.window = s.on.x && s.on.y && s.on.z ? [0.32, 0.8] : [0, 1];
  s.stripWhite = s.on.x && s.on.y && s.on.z ? WHITE : s.solidWhite || WHITE;
  scene.draw(s, vols, colours);
  hit = drawPanel($('#panel'), { ...s, white: s.white, picWhite: s.white7 }, colours, vols, modelPic);
  line = drawTimeline($('#timeline'), s, colours);
  s.moving = keep; readout();
}
const strip = new Map();
s.pictureOf = (k) => { const key = `${k}|${s.solidKey}`; let p = strip.get(k); if (!p || p.key !== key) { p = { key, v: vols.solid ? fromVolume(vols.solid, k) : s.slices[k] }; strip.set(k, p); } return p.v; };
function fromVolume(vol, k) { const out = new Float32Array(N * N), o = k * vol.n; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) out[j * N + i] = (vol.value[o + (N - 1 - j) * N + i] * WHITE) / 255; return out; }

// --------------------------------------------------------------------------- the worker

let worker = null;
const revive = (o) => Object.assign(Object.create(Volume.prototype), o);
function got({ data }) {
  if (data.what === 'patient') vols.patient = revive(data.vol);
  if (data.what === 'rough' && !vols.all) { vols.head = revive(data.vol); vols.headKey = 'rough'; sideView(); }
  if (data.what === 'slices') s.slices = data.slices;
  if (data.what === 'head') { vols.all = vols.head = revive(data.vol); vols.headKey = 'all'; ready = true; sideView(); setSolid(vols.all, '11111'); if (onKey() !== '11111' && s.step === 8) askSolid(); }
  if (data.what === 'brain') vols.brain = revive(data.vol);
  if (data.what === 'solid' && data.key === onKey()) setSolid(revive(data.vol), data.key);
  if (ready) $('#main').dataset.ready = 'yes';
  redraw();
}
function setSolid(v, key) { vols.solid = v; vols.solidKey = key; busy(false); }
function askSolid() {
  if (!vols.all) return;
  const key = onKey(); if (vols.solidKey === key) return;
  if (key === '11111') { setSolid(vols.all, key); return; }
  busy(true);
  if (worker) worker.postMessage({ what: 'solid', on: { ...s.on }, key }); else setTimeout(() => got({ data: { what: 'solid', key, vol: B.solidOf(s.slices, s.on) } }), 20);
}
const busy = (on) => { $('#busy').hidden = !on; };
function withoutWorker() {
  worker = null; const jobs = [() => got({ data: { what: 'patient', vol: B.patient() } }), () => got({ data: { what: 'rough', vol: B.roughHead() } })], all = [];
  for (let k = 0; k < NZ; k++) jobs.push(() => { all.push(B.slice(k)); });
  jobs.push(() => got({ data: { what: 'slices', slices: all } }), () => got({ data: { what: 'head', vol: B.solidOf(all, ALL_ON) } }), () => got({ data: { what: 'brain', vol: B.brainOf(vols.all) } }));
  const next = () => { const j = jobs.shift(); if (j) { j(); setTimeout(next, 5); } }; next();
}
try { worker = new Worker(new URL('./work.js', import.meta.url), { type: 'module' }); worker.onmessage = got; worker.onerror = (e) => { e.preventDefault(); if (!vols.all) withoutWorker(); }; worker.postMessage({ what: 'start' }); } catch { withoutWorker(); }

/** The head from the side, for the graph of step 4: z across, y up. */
function sideView() {
  const v = vols.head, cv = document.createElement('canvas'), i = Math.round(4 / v.d[0] + v.nx / 2); cv.width = v.nz; cv.height = v.ny;
  const x = cv.getContext('2d'), im = x.createImageData(v.nz, v.ny);
  for (let j = 0; j < v.ny; j++) for (let k = 0; k < v.nz; k++) { const q = k * v.n + (v.ny - 1 - j) * v.nx + i, o = 4 * (j * v.nz + k), g = colours.grey[v.value[q]]; im.data[o] = im.data[o + 1] = im.data[o + 2] = g; im.data[o + 3] = v.inside[q]; }
  x.putImageData(im, 0, 0); s.side = cv;
}

// -------------------------------------------------------------------------- the controls

const rail = $('#rail'), railButtons = STEPS.slice(1).map((d, i) => { const b = el('button', { type: 'button', 'aria-pressed': 'false', title: d[1] }, el('b', {}, String(i + 1)), ` ${d[0]}`); b.addEventListener('click', () => goTo(i + 1)); rail.append(b); return b; });
$('#back').addEventListener('click', () => goTo(s.step - 1));
$('#next').addEventListener('click', () => goTo(s.step + 1));

const playB = el('button', { type: 'button', class: 'primary play' }, 'Pause'); playB.addEventListener('click', () => setPlaying(!s.playing || finished()));
const againB = el('button', { type: 'button' }, 'Again'); againB.addEventListener('click', () => { restart(); setPlaying(true); });
$('#play-row').append(playB, againB);
const speedS = slider({ label: 'speed', min: 0.25, max: 4, value: 1, log: true, limits: [0.05, 20], onInput: (v) => { s.speed = v; scheduleHash(); } });
$('#speed-box').append(speedS);
function setPlaying(on) {
  if (on && finished()) { if (s.step === 8) s.spin = true; else restart(); }
  s.playing = on; if (!on) settleSoon(); showPlay(); kick();
}
function showPlay() { const go = s.playing && !finished(); playB.textContent = go ? 'Pause' : s.step === 8 && s.stack >= NZ ? 'Turn it' : 'Play'; }

const sliceS = slider({ label: 'slice at z', title: 'Where the slice is, in mm: the pulse’s frequency follows', min: zOf(0), max: zOf(NZ - 1) - 10, value: zOf(s.k), step: 2.5, limits: [zOf(0), zOf(NZ - 1)], onInput: (z) => setSlice(sliceAt(z)) });
const stepS = slider({ label: 'y step', title: 'Which of the 128 currents the y coil carries', min: -63, max: 64, value: 0, step: 1, limits: [-63, 64], onInput: (m) => { s.m = Math.round(m); s.t = Math.max(s.t, T.enc0); redraw(); } });
const rowsS = slider({ label: 'rows', title: 'How many of the 128 rows have been measured, from the middle out', min: 0, max: N, value: 0, step: 1, limits: [0, N], onInput: (n) => { measured(n); s.fill = s.count; s.t = T.end - 0.25; s.m = s.count < N ? ORDER[Math.max(0, s.count - 1)] : 0; s.playing = false; showPlay(); redraw(); } });
const cutSeg = segmented([['whole', 'Whole'], ['corner', 'Corner'], ['x', 'Side'], ['y', 'Front'], ['z', 'Top'], ['brain', 'Brain only']].map(([value, label]) => ({ value, label })), s.cut, (v) => setCut(v), { label: 'Cut the model' });
const cutS = slider({ label: 'cut at', min: -80, max: 80, value: 4, step: 1, limits: [-120, 120], onInput: (v) => { s.cutAt[s.cut] = v; s.moving = true; settleSoon(); redraw(); scheduleHash(); } });
$('#slice-box').append(sliceS); $('#ystep-box').append(stepS); $('#rows-box').append(rowsS); $('#cut-box').append(cutSeg, cutS);
function setSlice(k) { if (k === s.k) return; s.k = k; s.moving = true; settleSoon(); showSliders(); redraw(); scheduleHash(); }
function setCut(v) { s.cut = v; cutSeg.value = v; showCut(); redraw(); scheduleHash(); }
function showCut() { cutSeg.value = s.cut; const on = 'xyz'.includes(s.cut); cutS.style.visibility = on ? '' : 'hidden'; if (on) { const [a, b] = { x: [-80, 80], y: [-100, 90], z: [-110, 100] }[s.cut]; cutS.setRange(a, b); cutS.value = s.cutAt[s.cut]; } showPlay(); }
function showSliders() { sliceS.value = zOf(s.k); stepS.value = s.m; if (Math.abs(rowsS.value - s.count) > 0) rowsS.value = s.count; showPlay(); }

const coilRows = COILS.map(([id, name, job]) => {
  const b = toggle('on', true, (on) => { s.on[id] = on; coilsChanged(); }, `Switch the ${name.toLowerCase()} on or off`);
  const r = el('div', { class: 'coil', 'data-coil': id }, el('span', { class: 'dot', style: `background: var(--m-${id})` }), el('span', { class: 'who' }, el('b', {}, name), el('span', { class: 'muted small' }, job)), b);
  $('#coils').append(r); return { id, b, r };
});
function coilsChanged() {
  if (s.step === 1) s.u = 0;
  if (s.step === 8) askSolid();
  showCoils(); redraw(); scheduleHash();
}
function showCoils() {
  for (const { id, b, r } of coilRows) { const used = s.lit[id]; b.disabled = !used; b.on = used && s.on[id]; b.textContent = !used ? '–' : s.on[id] ? 'on' : 'off'; r.classList.toggle('unused', !used); }
  const off = COILS.filter(([id]) => s.lit[id] && !s.on[id]);
  $('#lost').textContent = off.length ? off[0][3] : s.step < 4 ? 'The coils in colour are the ones this step uses.' : 'Switch one off and see what the scan can no longer tell.';
  $('#lost').classList.toggle('is-off', off.length > 0);
}

/** Go to a step, set up as it begins. */
function goTo(step, more = {}) {
  step = Math.max(1, Math.min(8, step)); s.step = step;
  for (const c of Object.keys(OFF)) { s.lit[c] = USES[step].includes(c); s.on[c] = more.off !== c; if (step < 5 && c === 'x') s.on[c] = false; if (step < 6 && c === 'y') s.on[c] = false; if (step < 4 && c === 'z') s.on[c] = false; }
  if (step !== 6) s.m = 0;
  if (step < 4 || step === 8) s.k = sliceAt(27);
  s.spin = step === 8; restart();
  if (more.k !== undefined) s.k = more.k;
  if (more.m !== undefined) { s.m = more.m; s.order = ORDER.indexOf(more.m); }
  if (more.count !== undefined) { measured(more.count); s.fill = s.count; s.t = T.end - 0.25; s.m = s.count < N ? ORDER[Math.max(0, s.count - 1)] : 0; }
  if (more.stack !== undefined) { s.stack = more.stack; s.fill = more.stack; s.t = T.end - 0.25; s.spin = !!more.spin; }
  if (step === 8) { s.cut = more.cut || 'corner'; s.cutAt = { x: 4, y: 0, z: 30, ...more.at }; s.model = { az: -0.7, el: 0.32, ...more.look }; askSolid(); if (onKey() === '11111' && vols.all) setSolid(vols.all, '11111'); }
  s.playing = more.playing ?? true;
  target = { ...SHOTS[step] }; scene.view.cut = SHOTS[step].cut;
  $('#main').dataset.step = step;
  railButtons.forEach((b, i) => { b.setAttribute('aria-pressed', String(i + 1 === step)); if (i + 1 === step && rail.scrollWidth > rail.clientWidth) rail.scrollLeft = b.offsetLeft - rail.clientWidth / 2 + b.offsetWidth / 2; });
  $('#step-of').textContent = `Step ${step} of 8`; $('#step-title').textContent = STEPS[step][1]; $('#step-text').innerHTML = STEPS[step][2];
  $('#back').disabled = step === 1; $('#next').disabled = step === 8; $('#next').textContent = step === 8 ? 'Done' : `Next: ${STEPS[step + 1][0]} →`;
  $('#panel').setAttribute('aria-label', `What step ${step} measures and makes: ${STEPS[step][1]}`);
  $('#hint').textContent = HINTS[step];
  showSliders(); showCut(); showCoils(); redraw(); scheduleHash();
}
const HINTS = { 1: 'Drag the scanner to turn it; then press Next', 2: 'Watch the big arrow spiral down as the pulse keeps in step with it', 3: 'The dot is the voltage now: follow it as the arrow turns', 4: 'Drag the round handle on the graph to change the pulse’s frequency, and the slice moves', 5: 'Watch the colours slide past each other as every column turns at its own rate', 6: 'Click a row of the table to measure it, and watch its stripes being wound', 7: 'Drag “rows” to see the picture from fewer of them', 8: 'Drag the head to turn it; choose a cut; click a picture in the strip to go to that slice' };

function readout() {
  const f = $('#readout'), z = zOf(s.k), fk = GB * GZ * z;
  if (s.step <= 3) { const t = { 1: '1.5 T is 30 000 times the Earth’s field.  Even so, only 5 more protons in a million point along it than against it.', 2: 'The pulse’s field is a hundred-thousandth of a tesla: 150 000 times weaker than the main one.', 3: 'Many scanners listen with a second coil, closer to the head.  It does the same job.' }[s.step]; if (f.textContent !== t) f.textContent = t; return; }
  if (s.step === 4) setSlots(f, ['z = ', { v: z, dec: 1, w: 5 }, ' mm; pulse at ', { v: F0 + (s.on.z ? fk / 1000 : 0), dec: 4, w: 7 }, ' MHz; the field changes by 8 mT in every metre']);
  if (s.step === 5) setSlots(f, [`5 mT/m: each 2 mm column is ${(GB * GX * 2 * 1000).toFixed(0)} Hz above the one before it, in 63.87 million`]);
  if (s.step === 6) setSlots(f, ['step ', { v: s.m, dec: 0, w: 2 }, ': ', { v: Math.abs(s.m), dec: 0, w: 2 }, ' stripes, one every ', { text: s.m ? (FOV / Math.abs(s.m)).toFixed(0) : '–', w: 3 }, ' mm; ', { v: s.count, dec: 0, w: 3 }, ' rows measured']);
  if (s.step === 7) setSlots(f, [{ v: s.count, dec: 0, w: 3 }, ` of 128 rows.  One every ${TR} ms; between them the scanner measures the other 47 slices, so all 48 take 64 s`]);
  if (s.step === 8) setSlots(f, [{ v: s.stack, dec: 0, w: 2 }, ' of 48 slices: ', { v: (s.stack * N * N) / 1000, dec: 0, w: 3 }, ' thousand numbers']);
}

// --------------------------------------------------------------------------- the pointer

function drag(canvas, start) {
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const r = canvas.getBoundingClientRect(), p = [e.clientX - r.left, e.clientY - r.top], move = start(p, e); if (!move) return;
    canvas.setPointerCapture(e.pointerId); let was = p;
    const go = (q) => { const n = [q.clientX - r.left, q.clientY - r.top]; move(n, [n[0] - was[0], n[1] - was[1]]); was = n; };
    const end = () => { canvas.removeEventListener('pointermove', go); canvas.removeEventListener('pointerup', end); canvas.removeEventListener('pointercancel', end); settleSoon(); };
    canvas.addEventListener('pointermove', go); canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  });
}
drag(scene.canvas, () => { target = null; return (_, [dx, dy]) => { const v = scene.view; v.az = Math.max(-1.3, Math.min(1.45, v.az + dx * 0.008)); v.el = Math.max(-0.2, Math.min(1.35, v.el + dy * 0.008)); s.moving = true; settleSoon(); redraw(); }; });
drag($('#panel'), (p) => {
  if (s.step === 4 && hit.slicing) {
    const f = hit.slicing, z = zOf(s.k), fk = GB * GZ * z; if (p[1] > f.bottom + 8) return null;
    const byPitch = Math.abs(p[1] - f.Y(fk)) < 12 && Math.abs(p[0] - f.X(z)) > 22, set = (q) => setSlice(sliceAt(byPitch ? f.invY(q[1]) / (GB * GZ) : f.invX(q[0]))); set(p); return set;
  }
  if (s.step === 6 && hit.table) { const { x, y, size } = hit.table; if (p[0] < x - 6 || p[0] > x + size + 6 || p[1] < y || p[1] > y + size) return null; const set = (q) => { s.m = Math.max(-63, Math.min(64, N / 2 - Math.floor(((q[1] - y) / size) * N))); s.order = ORDER.indexOf(s.m); s.t = T.enc0 - 0.2; s.wait = 0; s.playing = true; showSliders(); redraw(); }; set(p); return set; }
  if (s.step === 8 && s.stack >= NZ) {
    const h = $('#panel').getBoundingClientRect().height, w = $('#panel').getBoundingClientRect().width;
    if (p[1] > h - 62) { const n = Math.max(6, Math.floor((w - 16) / 50)), i = Math.max(0, Math.min(n - 1, Math.floor((p[0] - 8) / ((w - 16) / n)))); s.cut = 'z'; s.cutAt.z = zOf(Math.round(6 + (i * (NZ - 9)) / (n - 1))); s.k = sliceAt(s.cutAt.z); s.spin = false; s.model.el = Math.max(s.model.el, 0.6); showCut(); redraw(); return null; }
    s.spin = false; showPlay();
    return (_, [dx, dy]) => { s.model.az += dx * 0.01; s.model.el = Math.max(-1.2, Math.min(1.5, s.model.el + dy * 0.01)); s.moving = true; settleSoon(); redraw(); };
  }
  return null;
});
drag($('#timeline'), (p) => {
  if (!line || s.step < 2 || s.step === 3 || s.step > 6 || p[0] < line.left - 4) return null;
  const w = $('#timeline').getBoundingClientRect().width - 10, set = (q) => { s.t = Math.max(-1.35, Math.min(s.step === 2 ? T.pulse1 : T.end - 0.25, T.start + ((q[0] - line.left) / (w - line.left)) * (T.end - T.start))); s.playing = false; s.trail = []; showPlay(); redraw(); }; set(p); return set;
});

window.addEventListener('resize', redraw);
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { readColours(); if (vols.head) sideView(); redraw(); });
document.addEventListener('visibilitychange', () => { last = 0; kick(); });
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); setPlaying(!s.playing || finished()); }
  if (e.key === 'ArrowRight' && s.step < 8) { e.preventDefault(); goTo(s.step + 1); }
  if (e.key === 'ArrowLeft' && s.step > 1) { e.preventDefault(); goTo(s.step - 1); }
});

// -------------------------------------------------------------- the address and the set-ups

let hashTimer = 0;
function scheduleHash() { clearTimeout(hashTimer); hashTimer = setTimeout(() => {
  const off = USES[s.step].filter((c) => !s.on[c])[0];
  writeHash({ step: s.step, z: s.step >= 4 && s.step < 8 && s.k !== sliceAt(27) ? zOf(s.k) : '', off, cut: s.step === 8 ? s.cut : '', at: s.step === 8 && 'xyz'.includes(s.cut) ? s.cutAt[s.cut] : '', speed: s.speed !== 1 ? +s.speed.toPrecision(3) : '' });
}, 300); }

const lesionK = sliceAt(LESION_AT.z);
const setups = {
  start: () => goTo(1), pulse: () => goTo(2), listen: () => goTo(3),
  slice: () => goTo(4), moveslice: () => goTo(4, { k: sliceAt(-40) }),
  column: () => goTo(5), stripes: () => goTo(6, { m: 5 }), picture: () => goTo(7),
  fewrows: () => goTo(7, { count: 16, playing: false }), stack: () => goTo(8),
  lesion: () => goTo(8, { stack: NZ, cut: 'z', at: { z: LESION_AT.z }, look: { az: -0.35, el: 0.95 } }),
  brain: () => goTo(8, { stack: NZ, cut: 'brain', spin: true, look: { az: -1, el: 0.3 } }),
  noz: () => goTo(7, { count: N, off: 'z' }), noy: () => goTo(7, { count: N, off: 'y' }), nox: () => goTo(7, { count: N, off: 'x' }),
  noz3d: () => goTo(8, { stack: NZ, off: 'z', cut: 'whole' }),
};
drawer($('#help'), $('#help-button'), setups);

function fromAddress() {
  const h = readHash(), step = +h.step;
  if (setups[h.setup]) setups[h.setup]();
  else if (step >= 1 && step <= 8) {
    goTo(step, { off: h.off, k: step >= 4 && step < 8 && h.z !== undefined && Number.isFinite(+h.z) ? sliceAt(+h.z) : undefined, cut: ['whole', 'corner', 'x', 'y', 'z', 'brain'].includes(h.cut) ? h.cut : undefined, at: 'xyz'.includes(h.cut) && Number.isFinite(+h.at) ? { [h.cut]: +h.at } : {}, stack: step === 8 && h.cut ? NZ : undefined });
    if (+h.speed > 0) { s.speed = speedS.clamp(+h.speed); speedS.value = s.speed; }
  } else goTo(1);
}
fromAddress();
window.addEventListener('hashchange', fromAddress);
kick();

window.__app = {
  state: s, vols, scene, setups, goTo, modelCut, lesionK, ready: true,
  /** The head, its slices and the solids have been made. */
  get loaded() { return ready && !!vols.brain; },
  get solidKey() { return vols.solidKey; },
  hold(on = true) { testHold = on; last = 0; if (on && target) { Object.assign(scene.view, target); target = null; s.moving = false; } kick(); },
  step(dt = 1 / 60, n = 1) { for (let i = 0; i < n; i++) { derive(); advance(dt); } if (target) fly(1); draw(); return s; },
  /** Put the repeat at t (ms) and draw. */
  at(t, more = {}) { Object.assign(s, more, { t }); if (target) fly(1); s.moving = false; showSliders(); draw(); return s; },
  draw() { s.moving = false; draw(); return s; },
};
