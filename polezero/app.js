// Poles and zeros: the page.  The arithmetic is in system.js and pull.js, the pictures in plane.js and plots.js.

import { el, $, slider, segmented, toggle, drawer, readHash, writeHash, setGroups, toast } from '../lib/ui.js';
import * as S from './system.js';
import { Pull } from './pull.js';
import { drawPlane, colours } from './plane.js';
import { Range, FreqAxis, extent, decades, drawFreq, drawTime, drawCloud, drawBowl, drawStates, drawSpread, drawTrip, startHues } from './plots.js';

const LN10 = Math.log(10);
const s = {
  view: 1, items: [], g: 1, hold: 'low', sel: null, w: 3, T: 15, span: 5, log: false, back: 'motions', land: false, shares: true, second: 'step', lines: false,
  copies: 'starts', centre: 1, spread: 0.25, count: 100, K: 1, closed: true, show: 'step', t: 0, playing: true, speed: 1,
  ghosts: null, was: {}, grab: null, hover: {}, note: '',
};
// Views 1 and 2 look at one system; the loop of view 3 is another.
const kept = { one: null, loop: null };
const ranges = { size: new Range(), kick: new Range(), second: new Range(), loop: new Range(), loopSize: new Range(), cloud: new Range() };
let nextId = 1, dirty = true, raf = 0, last = 0, held = false, version = 0, ready = false;

// ------------------------------------------------------------------ the list of poles and zeros

const freeHue = (items) => { const used = new Set(items.filter((q) => q.kind === 'p').map((q) => q.hue)); for (let i = 0; i < 6; i++) if (!used.has(i)) return i; return items.length % 6; };
function item(kind, re, im) { const it = { kind, pair: im !== undefined, re, id: nextId++ }; if (it.pair) it.im = im; return it; }
/** Take over a list of items made elsewhere: known ones keep their colour, new ones get a free one. */
function adopt(list) {
  const old = new Map(s.items.map((q) => [q.id, q])), out = [];
  for (const q of list) { const it = { ...q }; if (typeof it.id !== 'number') it.id = nextId++; const was = old.get(it.id); if (it.kind === 'p') { it.hue = was?.hue ?? it.hue ?? freeHue([...list.filter((r) => old.has(r.id)).map((r) => old.get(r.id)), ...out]); } out.push(it); }
  s.items = out; if (!out.some((q) => q.id === s.sel)) s.sel = null;
}
const count = (kind) => s.items.reduce((n, q) => n + (q.kind === kind ? (q.pair ? 2 : 1) : 0), 0);
const hue = (it) => colours().poles[it.hue ?? 0];
const picked = () => s.items.find((q) => q.id === s.sel) || null;

const past = [];
function remember() { past.push(JSON.stringify({ items: s.items, g: s.g, K: s.K, view: s.view })); if (past.length > 60) past.shift(); undoB.disabled = false; }
function undo() { while (past.length) { const o = JSON.parse(past.pop()); if ((o.view === 3) !== (s.view === 3)) continue; s.items = o.items; s.g = o.g; s.K = o.K; break; } undoB.disabled = !past.length; changed(); showControls(); }

/** Something about the system changed. */
function changed() { version += 1; dirty = true; showPicked(); kickLoop(); scheduleHash(); }
function redraw() { dirty = true; kickLoop(); }

const spots = { p: [-1, -2, -3, -0.5, -4, -1.5, -2.5, -3.5], z: [-2.5, -1.5, -3.5, -0.75, -4.5, 1, -3, -2] };
function add(kind, pair) {
  const more = pair ? 2 : 1;
  if (kind === 'p' && count('p') + more > S.MOST) { toast(`${S.MOST} poles is the most this page takes.`); return; }
  if (kind === 'z' && count('z') + more > count('p')) { toast('A real system never has more zeros than poles: it would answer ever faster inputs with ever larger outputs.  Add a pole first.', 4500); return; }
  remember();
  const u = s.span / 5, clear = (re, im) => s.items.every((q) => Math.hypot(q.re - re, (q.im || 0) - im) > 0.4 * u);
  let it;
  if (pair) { const tries = kind === 'p' ? [[-0.8, 1.5], [-0.8, 4], [-1.6, 2.5], [-0.5, 0.8], [-2, 3.5]] : [[0, 2], [0, 4], [0, 3], [0, 1], [-1, 3]]; const [a, b] = tries.find(([x, y]) => clear(x * u, y * u)) || tries[0]; it = item(kind, a * u, b * u); }
  else it = item(kind, (spots[kind].find((x) => clear(x * u, 0)) ?? -1) * u);
  if (kind === 'p') it.hue = freeHue(s.items);
  s.items = [...s.items, it]; s.sel = it.id; changed(); showControls();
}
function removePicked() {
  const it = picked(); if (!it) return;
  if (it.kind === 'p' && count('p') - (it.pair ? 2 : 1) < Math.max(1, count('z'))) { toast(count('z') ? 'Then there would be more zeros than poles.  Take away a zero first.' : 'Leave one pole: without any there is nothing to see.', 3500); return; }
  remember(); s.items = s.items.filter((q) => q !== it); s.sel = null; changed(); showControls();
}

/** Move an item to (re, im), as far as the rules let it. */
function move(it, re, im, box, px) {
  const near = 5 / px;
  re = Math.max(box.left, Math.min(box.right, re)); if (Math.abs(re) < near) re = 0;
  im = Math.min(box.top, Math.abs(im)); s.note = '';
  if (!it.pair) {
    if (im > 20 / px) {
      const other = s.items.filter((q) => q.kind === it.kind && !q.pair && q !== it).sort((a, b) => Math.abs(a.re - it.re) - Math.abs(b.re - it.re))[0];
      if (other) { s.items = s.items.filter((q) => q !== other); it.pair = true; it.re = re; it.im = im; return; }
      s.note = it.kind === 'p' ? 'A single × stays on the level axis: off it they come in mirror pairs.  Add another real × for it to pair up with.' : 'A single ○ stays on the level axis: off it they come in mirror pairs.  Add another real ○ for it to pair up with.';
    }
    it.re = re; return;
  }
  it.re = re; it.im = im < 8 / px ? 0 : im;
}
/** After a drag: a pair left on the axis is two real roots. */
function settle() { for (const it of s.items.slice()) if (it.pair && it.im === 0) { it.pair = false; delete it.im; const b = item(it.kind, it.re); if (it.kind === 'p') b.hue = freeHue(s.items); s.items.push(b); } }

// ------------------------------------------------------------------ what follows from it

let D = { key: -1 };
/** Work out everything the view in front needs; again only when something it depends on has changed. */
function derive() {
  const key = `${version}|${s.view}`; if (D.key === key) return D;
  const d = { key, sys: S.systemOf(s.items, s.g, s.hold) }, { sys } = d;
  const fastest = Math.max(1, ...sys.poles.map((p) => Math.abs(p[1])), s.second === 'tone' ? s.w : 0), N = (d.N = Math.round(Math.max(300, Math.min(1500, s.T * fastest * 4))));
  d.right = S.rightmost(sys.poles);
  if (s.view === 1) {
    d.ss = S.stateSpace(s.items, sys.k); d.kick = S.kick(d.ss, s.T, N); d.second = s.second === 'tone' ? S.tone(d.ss, s.w, s.T, N) : S.step(d.ss, s.T, N);
    d.parts = s.shares ? S.shares(s.items, sys).map((q) => ({ y: Float64Array.from({ length: 401 }, (_, i) => S.shareAt(q, (i / 400) * s.T)), item: s.items[q.items[0]] })) : [];
    d.input = s.second === 'tone' ? Float64Array.from({ length: N + 1 }, (_, i) => Math.sin((s.w * i * s.T) / N)) : null;
  }
  if (s.view === 2) cloudOf(d, s.items, d.sys, S.stateSpace(s.items, sys.k), s.copies);
  if (s.view === 3) {
    const K = (d.K = s.closed ? s.K : 0), bare = JSON.stringify(sys);
    if (D.bare === bare) { d.track = D.track; d.cross = D.cross; } else { d.track = S.tracks(sys); d.cross = S.crossings(sys, d.track); }
    d.bare = bare;
    // The closed loop's poles, each on its own track.
    let i = 0; while (i + 1 < d.track.gains.length && d.track.gains[i + 1] <= K) i++;
    const from = d.track.at[i], free = K > 0 ? S.closedPoles(sys, K, from) : sys.poles.map((p) => p.slice());
    d.poles = from.map((a) => { let b = 0, e = Infinity; free.forEach((r, j) => { const q = Math.hypot(r[0] - a[0], r[1] - a[1]); if (q < e) { e = q; b = j; } }); return free.splice(b, 1)[0]; });
    d.right = S.rightmost(d.poles); d.ss = S.stateSpace(s.items, sys.k); d.cl = S.closeLoop(d.ss, K);
    d.margins = S.margins(sys, s.K);
    if (s.show === 'step') { const quick = Math.max(1, ...d.poles.map((p) => Math.min(30, Math.abs(p[1])))); d.step = S.step(d.cl, s.T, Math.round(Math.max(300, Math.min(1500, s.T * quick * 4)))); }
    else cloudOf(d, S.itemsOf(d.poles, 'p', 1e-6), null, d.cl, s.show, d.cl.push);
  }
  return (D = d);
}
let huesFor = '';
function cloudOf(d, items, sys, ss, kind, push) {
  const N = s.T > 20 ? 600 : 300, o = { count: s.count, T: s.T, N };
  if (kind === 'starts') { d.cloud = S.manyStarts(items, { ...o, centre: s.centre, spread: s.spread }); const k = `${s.count}|${colours().key}`; if (huesFor !== k) { cloudOf.hues = startHues(S.gaussians(s.count * S.MOST, 3).filter((_, i) => i % S.MOST === 0), s.count); huesFor = k; } }
  else d.cloud = S.manyNoises(ss, { ...o, ...(push ? { B: push } : {}) });
  d.seen = S.measuredSpread(d.cloud); d.kind = kind; d.free = items; if (kind === 'noise' && s.view === 2) { d.kick = S.kick(ss, s.T, N); d.jump = ss.D; }
  if (kind === 'starts') {
    // (Of a runaway: as much as shows the copies start together and part about half way.)
    const law = d.cloud.spread, to = Math.round(0.55 * N), R = 1.6 * (Math.abs(s.centre) + 2.2 * s.spread), far = d.right > 1e-6 ? Math.min(60 * R, Math.max(2.4 * law[to], 1.3 * Math.max(...d.cloud.mean.subarray(0, to).map(Math.abs)))) : 0; d.R = ranges.cloud.fit(0, Math.max(R, far)).hi;
  }
  else { const law = d.cloud.spread, n = law.length - 1; d.R = ranges.cloud.fit(0, 3.1 * Math.min(law[n], 6 * law[Math.round(n / 5)]) + 1e-6).hi; }
}

// ------------------------------------------------------------------ the pictures

const cv = Object.fromEntries(['plane', 'size', 'kick', 'second', 'cloud', 'bowl', 'spread', 'loop', 'lsize', 'trip'].map((n) => [n, $(`#${n}`)]));
let view = null, F = {};
const freqAxis = () => new FreqAxis(s.span, s.log);
const freqPlaces = (a) => Array.from({ length: 9 }, (_, i) => a.x0 + ((a.x1 - a.x0) * (i + 0.6)) / 9);
const timePlaces = () => Array.from({ length: 10 }, (_, i) => (s.T * (i + 0.5)) / 10);
const grabbed = (n) => (s.grab?.on === n ? s.grab : null);

/** Draw everything; or, if only the clock has moved, what moves with it. */
function draw(clock = false) {
  const d = derive(), c = colours();
  if (s.view === 2 || (s.view === 3 && s.show !== 'step')) drawCopies(d, c, clock);
  if (!clock) drawRest(d, c);
}
function drawRest(d, c) {
  const a = freqAxis();
  if (s.view === 1 && s.grab?.on !== 'size') decades(d.sys, a, 1, ranges.size);
  view = drawPlane(cv.plane, {
    items: s.items, sys: d.sys, sel: s.sel, back: s.back, range: { lo: ranges.size.lo, hi: ranges.size.hi }, span: s.span, w: s.view === 2 ? null : s.w, lines: s.view === 1 && s.lines, ghosts: s.ghosts, hue,
    loop: s.view === 3 ? { track: d.track, poles: d.poles, cross: d.cross, hues: trackHues(d, c) } : null,
  });
  if (s.view === 1) {
    F.size = drawFreq(cv.size, { sys: d.sys, scale: 1, axis: a, range: ranges.size, title: 'How large each frequency comes out', sub: d.right > 1e-6 ? (cv.size.clientWidth > 440 ? 'on paper only: it never settles' : '') : cv.size.clientWidth > 470 ? 'size out / size in' : '', faint: d.right > 1e-6, colour: c.freq, w: s.w, was: s.was.size, places: freqPlaces(a), grab: grabbed('size'), hover: s.hover.size, land: s.land, left: -s.span * 1.15 });
    const [k0, k1] = extent([d.kick]), wide = cv.kick.clientWidth > 420; F.kick = drawTime(cv.kick, { T: s.T, y: d.kick, range: s.grab?.on === 'kick' ? ranges.kick : ranges.kick.fit(k0, k1), title: 'After a kick', sub: !wide ? '' : Math.abs(d.ss.D) > 1e-9 ? `the arrow: the part of the kick that goes straight through, × ${+d.ss.D.toPrecision(2)}`.replace('-', '−') : s.shares && d.parts.length > 1 ? 'the colours: each ×’s own share' : 'an impulse at t = 0', parts: d.parts.map((p) => ({ y: p.y, colour: hue(p.item) })), was: s.was.kick, colour: c.ink, jump: Math.abs(d.ss.D) > 1e-9 ? d.ss.D : 0, places: timePlaces(), grab: grabbed('kick'), hover: s.hover.kick });
    const tone = s.second === 'tone', level = !tone && d.right < 0 ? S.valueAt(d.sys, 0, 0)[0] : null, [q0, q1] = extent([d.second], tone ? [-1, 1] : [0, 1]);
    F.second = drawTime(cv.second, { T: s.T, y: d.second, range: s.grab?.on === 'second' ? ranges.second : ranges.second.fit(q0, q1), title: tone ? 'Fed a tone' : 'After a step', sub: !wide ? '' : tone ? `dashed: the input, sin ωt at ω = ${s.w.toFixed(2)}, switched on at t = 0` : 'dashed: the input, 0 before and 1 from t = 0 on', input: tone ? d.input : new Float64Array(2).fill(1), was: s.was.second, colour: c.ink, level, places: tone ? [] : timePlaces(), grab: grabbed('second'), hover: s.hover.second });
  }
  if (s.view === 3) {
    if (s.show === 'step') { const [q0, q1] = extent([d.step], [0, 1.2]); F.loop = drawTime(cv.loop, { T: s.T, y: d.step, range: s.grab?.on === 'loop' ? ranges.loop : ranges.loop.fit(q0, q1), title: s.closed ? 'What comes out' : 'The loop is open', sub: cv.loop.clientWidth < 420 ? '' : s.closed ? 'dashed: what was asked for, from t = 0 on' : 'nothing is done about what was asked for (dashed)', input: new Float64Array(2).fill(1), was: s.was.loop, colour: c.ink, level: null, places: s.closed ? timePlaces() : [], grab: grabbed('loop'), hover: s.hover.loop }); }
    F.lsize = drawFreq(cv.lsize, { sys: d.sys, scale: s.K, axis: a, range: s.grab?.on === 'lsize' ? ranges.loopSize : decades(d.sys, a, s.K, ranges.loopSize), title: 'Once round the loop', sub: cv.lsize.clientWidth > 330 ? 'K·H, by frequency' : '', colour: c.loop, w: s.w, one: true, marks: [d.margins.size, d.margins.turn].filter(Boolean), places: freqPlaces(a), grab: grabbed('lsize'), hover: s.hover.lsize });
    drawTrip(cv.trip, { sys: d.sys, gain: s.K, w: s.w });
  }
  readout(d);
}
function drawCopies(d, c, clock) {
  const starts = d.kind === 'starts', target = s.view === 2 ? cv.cloud : cv.loop, blue = parseInt(c.panel.slice(1, 3), 16) < 128 ? 'rgb(110,176,255)' : 'rgb(26,104,196)';
  const hues = starts ? cloudOf.hues : Array.from({ length: s.count }, () => blue), roomy = target.clientWidth > 430;
  drawCloud(target, { ...d.cloud, T: s.T, R: d.R, hues, now: Math.min(s.t, s.T), key: `${d.key}`, title: `${s.count} copies${s.view === 3 ? (s.closed ? ', with the loop closed' : ', with the loop open') : ''}`, sub: !roomy ? '' : starts ? 'let go from almost the same place' : 'each shaken by its own noise; one of them in black', rails: d.cloud.spread, mean: d.cloud.mean, one: !starts });
  if (s.view === 2) {
    drawSpread(cv.spread, { T: s.T, seen: d.seen, law: d.cloud.spread, rate: starts ? d.right : null, key: `${d.key}|${colours().key}`, now: Math.min(s.t, s.T), sub: starts ? 'dashed: the rightmost ×' : '' });
    const i = Math.round((Math.min(s.t, s.T) / s.T) * (d.cloud.M - 1)), n = count('p');
    if (!starts) { if (clock) return; const [k0, k1] = extent([d.kick]); drawTime(cv.bowl, { T: s.T, y: d.kick, range: ranges.kick.fit(k0, k1), title: 'What one knock leaves behind', sub: '', colour: c.ink, jump: 0 }); }
    else if (n <= 2) drawBowl(cv.bowl, { ...bowl(d.sys.poles), x: Float64Array.from({ length: s.count }, (_, q) => d.cloud.y[q * d.cloud.M + i]), hues, R: d.R });
    else drawStates(cv.bowl, { ...d.cloud, T: s.T, now: Math.min(s.t, s.T), R: d.R, rate: Math.max(0.5, ...d.sys.poles.map((p) => Math.hypot(...p))), hues });
  }
}
function trackHues(d, c) {
  // Each track in the colour of the pole it starts from.
  const roots = []; for (const it of s.items) if (it.kind === 'p') { roots.push(it); if (it.pair) roots.push(it); }
  return d.poles.map((_, j) => c.poles[roots[j]?.hue ?? 0]);
}
/** The bowl or hill whose marble has these poles. */
function bowl(poles) {
  if (poles.length === 1) { const p = poles[0][0]; return { honey: true, b: 1, c: Math.abs(p) < 1e-6 ? 0 : -p, words: p < -1e-6 ? 'a bowl: they creep to the bottom' : p > 1e-6 ? 'a hill: they creep away from the top' : 'flat: they stay where they are put' }; }
  const b = -(poles[0][0] + poles[1][0]), c = poles[0][0] * poles[1][0] - poles[0][1] * poles[1][1];
  const words = c < -1e-3 ? 'a hill: a hair to either side and they are off' : c < 1e-3 ? 'flat: nothing brings them back' : b > 1e-3 ? 'a bowl with friction: they settle' : b < -1e-3 ? 'a bowl that pushes instead of rubbing' : 'a bowl without friction: they never settle';
  return { b, c, words };
}

// (Large numbers give up decimals, so that the words after them stay where they are.)
const num = (v, dec = 2, signed = false) => ({ v, dec: Math.max(0, dec - (Math.abs(v) >= 99.95 ? 2 : Math.abs(v) >= 9.995 ? 1 : 0)), w: dec + 2 + (signed ? 1 : 0) });
function readout(d) {
  const e = $('#readout');
  if (s.view === 1) {
    const it = picked(), [re, im] = S.valueAt(d.sys, 0, s.w), size = Math.hypot(re, im), late = S.phaseOf(d.sys, s.w), g = [];
    if (it) {
      const inf = Math.abs(it.re) < 1e-9;
      if (it.kind === 'p') { g.push([it.pair ? '× pair at ' : '× at ', num(it.re, 2, true), ...(it.pair ? [' ± ', num(it.im), 'i'] : []), ':']); const swing = it.pair && it.im > 0; if (inf) g.push(`neither dies out nor grows${swing ? ',' : '.'}`); else g.push([it.re < 0 ? 'fades by e every ' : 'grows by e every ', num(1 / Math.abs(it.re)), swing ? ' s,' : ' s.']); if (swing) g.push(['swings once every ', num((2 * Math.PI) / it.im), ' s.']); }
      else { g.push([it.pair ? '○ pair at ' : '○ at ', num(it.re, 2, true), ...(it.pair ? [' ± ', num(it.im), 'i'] : []), ':']); if (inf) g.push([it.pair ? 'a steady tone at ω = ' : 'a constant input, ω = ', num(it.pair ? it.im : 0), ' is blocked.']); else g.push([`an input that ${it.re < 0 ? 'fades' : 'grows'} by e every `, num(1 / Math.abs(it.re)), ' s', ...(it.pair ? [' as it swings'] : []), ' is blocked.']); }
    } else g.push('Click a × or ○ to read it.');
    g.push(['At ω = ', num(s.w), ':'], ['size × ', { v: Math.min(size, 9999), dec: 3, w: 6, tiny: size < 0.0005 && size > 1e-9 }, ',']); g.push([{ v: Math.abs(late), dec: 0, w: 3 }, `° ${late <= 0 ? 'late' : 'ahead'}.`]);
    setGroups(e, g);
  } else if (s.view === 2) {
    const r = d.right, n = d.seen.length - 1;
    setGroups(e, [['Rightmost × at ', num(r, 2, true), ' per second:'], r < -1e-6 ? 'stable: whatever they started with is forgotten.' : r > 1e-6 ? 'unstable: the smallest difference grows without end.' : 'on the line: nothing is forgotten, nothing dies out.', ['Spread at the end: ', { v: d.seen[n], dec: 3, w: 6, tiny: true }], ...(d.kind === 'starts' ? [['(it began at ', { v: d.seen[0], dec: 3, w: 5 }, ').']] : [])]);
  } else {
    const up = d.cross.find((q) => q.out && q.gain > s.K), least = d.cross.filter((q) => !q.out && q.gain < s.K).pop(), stable = d.right < -1e-6, g = [[s.closed ? 'K = ' : 'open loop, K = ', { v: s.K, dec: 2, w: 5 }, ':'], [stable ? 'stable; slowest motion fades by e in ' : d.right > 1e-6 ? 'unstable; grows by e every ' : 'on the line', ...(Math.abs(d.right) > 1e-6 ? [num(1 / Math.abs(d.right)), ' s.'] : ['.'])]];
    if (s.closed && stable) g.push(up ? ['It takes ', { v: up.gain / s.K, dec: 2, w: 5 }, ' times this K to set it ringing by itself.'] : 'No larger K makes it unstable.'); if (s.closed && stable && least) g.push(['Below K = ', { v: least.gain, dec: 2, w: 4 }, ' it is unstable.']);
    if (s.closed && stable && d.margins.size) g.push(['Where the trip has size 1 it is ', { v: d.margins.size.phase, dec: 0, w: 3 }, '° short of a half turn.']);
    setGroups(e, g);
  }
  const h = $('#hint'), text = s.note || (s.grab && s.grab.miss > 0.04 ? (s.view === 3 ? 'Only K and the ○ move here: this is as far as they can go.  Add a ○ for more freedom.' : 'This is as far as these × and ○ can go.  Add a × for more freedom.') : HINTS[s.view]); if (h.textContent !== text) h.textContent = text;
}
const HINTS = {
  1: 'Drag a × or ○; or take a curve by one of its dots and pull; drag the violet dot to choose a frequency',
  2: 'Drag the × slowly from the left half to the right half and watch the cloud',
  3: 'Turn K, or drag a coloured × along its track; drag the grey × and the ○ to change the tracks',
};

// ------------------------------------------------------------------ the clock

function kickLoop() { if (!raf) raf = requestAnimationFrame(loop); }
const moving = () => s.playing && !held && (s.view === 2 || (s.view === 3 && s.show !== 'step')) && !document.hidden;
function loop(now) {
  raf = 0; const dt = last ? Math.min(0.08, (now - last) / 1000) : 0; last = now;
  const tick = moving(); if (tick) advance(dt);
  if (dirty) { dirty = false; draw(); } else if (tick) draw(true);
  if (moving()) { if (!raf) raf = requestAnimationFrame(loop); } else last = 0;
}
// The whole of the time shown in 7 seconds, then a rest at the end, then again.
function advance(dt) { s.t += (dt * s.speed * s.T) / 7; if (s.t > s.T * 1.22) s.t = 0; }

// ------------------------------------------------------------------ the controls

const VIEWS = [['Drag the poles', 'What each pole and zero does to the answers'], ['Stable or not?', 'A hundred copies let go together'], ['Feedback', 'Close a loop and watch the poles move']];
const NOISY = ['Stable means: it forgets', '<p>The same system, many times over, all starting alike, each shaken by its <b>own</b> noise: a rain of small kicks.</p><p>With every × on the left, each kick is soon forgotten, and the cloud stops widening.  Near the violet line the memory is long.  On the right, the first kicks count for <b>more and more</b>.</p>'];
const GUIDE = {
  1: ['Every × is a motion', '<p>A <span class="mark">×</span> (pole) is a motion the system makes <b>by itself</b>: the further left, the sooner it dies out; the further up, the faster it swings.  A <span class="mark">○</span> (zero) is an input it <b>does not answer</b>.</p><p>Go up the violet axis: near a × the answer is large, near a ○ it is small.  That climb <b>is</b> the frequency response.</p>'],
  2: ['Stable means: it forgets', '<p>The same system, many times over, each copy let go from <b>almost</b> the same place.</p><p>With every × on the left, each motion dies out, so the differences do too, and the copies end up together.  With one × on the right, even a hair’s difference <b>grows</b>.</p>'],
  3: ['Feedback moves the ×', '<p>Compare what comes out with what was asked for, multiply the difference by <b>K</b>, and push with that.  The loop has its <b>own</b> ×: as K grows they run along the tracks, from the grey × towards the ○, or away.</p><p>Where a track crosses the violet line, the loop starts to ring by itself.</p>'],
};
const rail = VIEWS.map(([name, tip], i) => { const b = el('button', { type: 'button', 'aria-pressed': 'false', title: tip }, el('b', {}, String(i + 1)), ` ${name}`); b.addEventListener('click', () => goView(i + 1)); $('#rail').append(b); return b; });

const addRow = el('div', { class: 'row add' }, ...[['×', 'p', false, 'Add a real pole'], ['× pair', 'p', true, 'Add a mirror pair of poles'], ['○', 'z', false, 'Add a real zero'], ['○ pair', 'z', true, 'Add a mirror pair of zeros']].map(([t, k, pair, tip]) => el('button', { type: 'button', title: tip, onclick: () => add(k, pair) }, `+ ${t}`)));
const undoB = el('button', { type: 'button', title: 'Take back the last change (Ctrl Z)', disabled: true, onclick: undo }, 'Undo');
const removeB = el('button', { type: 'button', title: 'Take the chosen one away (Delete, or double-click it)', onclick: removePicked }, 'Remove');
$('#edit').append(addRow);
const reS = slider({ label: 'left–right σ', min: -5, max: 2, step: 0.01, value: -1, limits: [-40, 40], onInput: (v) => { const it = picked(); if (it) { it.re = v; changed(); } } });
const imS = slider({ label: 'up–down ω', min: 0, max: 5, step: 0.01, value: 1, limits: [0, 40], onInput: (v) => { const it = picked(); if (it?.pair) { it.im = v; changed(); } }, onRelease: () => { settle(); changed(); } });
const pickName = el('div', { class: 'small muted' });
$('#picked').append(pickName, reS, imS); $('#edit-row').append(removeB, undoB);
function showPicked() {
  const it = picked(); removeB.disabled = !it; reS.style.visibility = it ? '' : 'hidden'; imS.style.visibility = it?.pair ? '' : 'hidden';
  pickName.textContent = !it ? 'None chosen: click one in the plane.' : `Chosen: ${it.kind === 'p' ? '×' : '○'}${it.pair ? ' pair' : ''}${s.view === 3 ? ' of the system without the loop' : ''}`;
  if (it) { if (Math.abs(reS.value - it.re) > 1e-9) reS.value = +it.re.toFixed(4); if (it.pair && Math.abs(imS.value - it.im) > 1e-9) imS.value = +it.im.toFixed(4); }
}

const option = (key, make) => { const o = make((v) => { s[key] = v; version += 1; showControls(); redraw(); scheduleHash(); }); return o; };
const seg = (key, items, label) => option(key, (f) => segmented(items.map(([value, text, title]) => ({ value, label: text, title })), s[key], f, { label }));
const tog = (key, text, tip) => option(key, (f) => toggle(text, s[key], f, tip));
const sld = (key, o) => option(key, (f) => slider({ ...o, value: s[key], onInput: f }));
const labelled = (text, e) => el('div', { class: 'stack', style: { gap: '3px' } }, el('span', { class: 'small muted' }, text), e);

const C = {
  back: seg('back', [['motions', 'Motions', 'What a pole at each place would do'], ['height', 'Height', 'How large the answer is at every point of the plane'], ['plain', 'Plain']], 'Behind the plane'),
  shares: tog('shares', 'Shares', 'Draw each pole’s own share of the answer to a kick'), land: tog('land', 'Landscape', 'The frequency response is the edge of a landscape over the left half of the plane: show the land behind it'), lines: tog('lines', 'Distances', 'Join the violet dot to every pole and zero'),
  log: seg('log', [[false, 'even'], [true, 'powers of ten']], 'Frequency axis'), second: seg('second', [['step', 'a step'], ['tone', 'a tone at ω', 'The sine wave at the violet dot’s frequency']], 'Second input'),
  w: sld('w', { label: 'ω (violet)', min: 0, max: 5, step: 0.01, limits: [0, 1000], title: 'The frequency of the violet dot' }),
  T: sld('T', { label: 'time shown', min: 2, max: 60, log: true, limits: [0.5, 300], title: 'Seconds shown in every graph against time' }), span: sld('span', { label: 'plane up to', min: 1, max: 20, log: true, limits: [0.5, 100], title: 'How far up the imaginary axis the plane goes (rad/s)' }),
  hold: seg('hold', [['low', 'level at ω = 0'], ['high', 'first push']], 'What stays the same as poles move'), g: sld('g', { label: 'gain', min: -3, max: 3, step: 0.01, limits: [-100, 100], title: 'The factor in front' }),
  copies: seg('copies', [['starts', 'where they start'], ['noise', 'the noise shaking them']], 'What differs between the copies'),
  centre: sld('centre', { label: 'start near', min: -2, max: 2, step: 0.05, limits: [-10, 10] }), spread: sld('spread', { label: 'differences', min: 0.001, max: 1, log: true, limits: [1e-6, 5], title: 'How different the starts are (standard deviation)' }), count: sld('count', { label: 'copies', min: 2, max: 200, step: 1, limits: [1, 400] }),
  K: sld('K', { label: 'gain K', min: 0.01, max: 100, log: true, limits: [1e-4, 1e4], title: 'How hard the loop pushes for a given difference' }), closed: seg('closed', [[true, 'closed'], [false, 'open']], 'The loop'),
  show: seg('show', [['step', 'a step'], ['starts', '100 starts'], ['noise', 'noise']], 'What to show'),
};
const playB = el('button', { type: 'button', class: 'primary', style: { minWidth: '5em' } }, 'Pause'), againB = el('button', { type: 'button' }, 'Again');
playB.addEventListener('click', () => { s.playing = !s.playing; if (s.playing && s.t >= s.T) s.t = 0; showControls(); redraw(); }); againB.addEventListener('click', () => { s.t = 0; s.playing = true; showControls(); redraw(); });
const playRow = el('div', { class: 'row' }, playB, againB);
$('#c1').append(labelled('Behind the plane', C.back), el('div', { class: 'row' }, C.shares, C.lines, C.land), labelled('Also feed it', C.second), C.w);
$('#c2').append(labelled('The copies differ in', C.copies), C.centre, C.spread, C.count);
$('#c3').append(C.K, labelled('The loop is', C.closed), labelled('Show the closed loop’s answer to', C.show));
$('#c-play').append(playRow);
$('#c-more').append(C.T, C.span, labelled('Frequency axis', C.log), labelled('When a × moves, keep the', C.hold), C.g);

function showControls() {
  const g = s.view === 2 && s.copies === 'noise' ? NOISY : GUIDE[s.view]; if ($('#guide-text').dataset.of !== g[1]) { $('#guide-title').textContent = g[0]; $('#guide-text').innerHTML = g[1]; $('#guide-text').dataset.of = g[1]; }
  for (const [k, e] of Object.entries(C)) { if (e.tagName === 'BUTTON') e.on = s[k]; else if (e.value !== s[k]) e.value = typeof s[k] === 'number' ? +s[k].toPrecision(6) : s[k]; }
  C.w.input.max && C.w.setRange(0, s.span); C.w.value = s.w; reS.setRange(-s.span * 1.1, s.span * 0.5); imS.setRange(0, s.span);
  C.centre.style.display = C.spread.style.display = s.copies === 'starts' ? '' : 'none';
  $('#c-play').style.display = s.view === 2 || (s.view === 3 && s.show !== 'step') ? '' : 'none';
  playB.textContent = s.playing ? 'Pause' : 'Play'; $('#diagram').classList.toggle('is-open', !s.closed); C.back.querySelectorAll('button')[1].disabled = s.view === 3; showPicked();
}

function goView(v) {
  if (v === s.view && ready) return;
  const now = { items: s.items, g: s.g, hold: s.hold, T: s.T, span: s.span, w: s.w }; if (s.items.length) kept[s.view === 3 ? 'loop' : 'one'] = now;
  const from = s.view; s.view = v; s.grab = null; s.note = ''; s.ghosts = null; s.was = {};
  if (v === 3 && from !== 3) { if (kept.loop) Object.assign(s, kept.loop); else { setups.servo(); return; } }
  if (v !== 3 && from === 3) { if (kept.one) Object.assign(s, kept.one); else { setups[v === 1 ? 'start' : 'cloud'](); return; } }
  if (v === 2) { s.t = 0; s.playing = true; } s.sel = null;
  showView(); changed();
}
function showView() {
  $('#main').dataset.view = s.view; rail.forEach((b, i) => b.setAttribute('aria-pressed', String(i + 1 === s.view)));
  if (s.view === 3 && s.back === 'height') s.back = 'plain';
  $('#preset').value = ''; showControls();
}

// ------------------------------------------------------------------ the pointer

/** Dragging on a canvas.  start(p, event) says what to do: null (nothing here; the page may scroll) or {move(p), end()}. */
function drag(canvas, start) {
  let going = false;
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button || going) return; const h = start(at(e), e); if (!h) return;
    going = true; try { canvas.setPointerCapture(e.pointerId); } catch { /* (a made-up pointer in a test) */ }
    const go = (q) => h.move(at(q), q), end = () => { going = false; canvas.removeEventListener('pointermove', go); canvas.removeEventListener('pointerup', end); canvas.removeEventListener('pointercancel', end); h.end?.(); };
    canvas.addEventListener('pointermove', go); canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  });
  // (On a touch screen: hold the page still only when something was taken hold of.)
  canvas.addEventListener('touchstart', (e) => { const r = canvas.getBoundingClientRect(), t = e.touches[0]; if (canvas.wants?.([t.clientX - r.left, t.clientY - r.top])) e.preventDefault(); }, { passive: false });
}

function rootAt([x, y], reach = 18) {
  let best = null, near = reach;
  for (const it of s.items) for (const q of it.pair ? [1, -1] : [1]) { const e = Math.hypot(view.X(it.re) - x, view.Y(q * (it.im || 0)) - y); if (e < near) { near = e; best = { it, q }; } }
  if (s.view === 3 && s.closed) D.poles.forEach((p, j) => { const e = Math.hypot(view.X(p[0]) - x, view.Y(p[1]) - y); if (e <= near) { near = e; best = { track: j }; } });
  if (s.view !== 2 && Math.hypot(view.cx - x, view.Y(s.w) - y) < Math.min(near, 13)) best = { dot: true };
  return best;
}
cv.plane.wants = (p) => !!rootAt(p, 26);
drag(cv.plane, (p, e) => {
  const h = rootAt(p, e.pointerType === 'touch' ? 26 : 18);
  if (!h) { if (s.sel !== null) { s.sel = null; showPicked(); redraw(); } return null; }
  if (h.dot) return { move: ([, y]) => { s.w = Math.max(0, Math.min(s.span, view.im(y))); if (s.second === 'tone') version += 1; C.w.value = s.w; redraw(); scheduleHash(); } };
  if (h.track !== undefined) { remember(); return { move: ([x, y]) => { s.K = gainNear(h.track, view.re(x), view.im(y)); C.K.value = +s.K.toPrecision(4); changed(); } }; }
  const { it, q } = h, off = [view.X(it.re) - p[0], view.Y(q * (it.im || 0)) - p[1]]; let begun = false; s.sel = it.id; showPicked(); redraw();
  return {
    move: ([x, y]) => {
      if (!begun) { if (Math.hypot(x - p[0], y - p[1]) < 2) return; begun = true; remember(); s.ghosts = s.items.map((r) => ({ ...r })); keepCurves(); }
      move(it, view.re(x + off[0]), q * view.im(y + off[1]) * (it.pair ? 1 : q), view.box, view.unit); changed();
    },
    end: () => { s.ghosts = null; s.was = {}; s.note = ''; settle(); changed(); showControls(); },
  };
});
cv.plane.addEventListener('dblclick', (e) => { const r = cv.plane.getBoundingClientRect(), h = rootAt([e.clientX - r.left, e.clientY - r.top]); if (h?.it) { s.sel = h.it.id; removePicked(); } });
cv.plane.addEventListener('pointermove', (e) => { if (e.buttons) return; const r = cv.plane.getBoundingClientRect(); cv.plane.style.cursor = view && rootAt([e.clientX - r.left, e.clientY - r.top]) ? 'grab' : ''; });

/** The gain that puts the closed loop's pole on track j as near as it gets to (x, y). */
function gainNear(j, x, y) {
  const { gains, at } = D.track; let best = s.K, near = Infinity;
  for (let i = 1; i < gains.length; i++) {
    const a = at[i - 1][j], b = at[i][j], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, f = L > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)) : 0, e = Math.hypot(a[0] + f * dx - x, a[1] + f * dy - y);
    if (e < near - 1e-12) { near = e; best = gains[i - 1] > 0 ? gains[i - 1] * (gains[i] / gains[i - 1]) ** f : gains[i] * f; }
  }
  return Math.max(1e-3, best);
}

/** Keep the curves as they are now, to draw them faintly while something is dragged. */
function keepCurves() {
  const d = derive(); s.was = {};
  if (s.view === 1) { const a = freqAxis(); s.was.size = Float64Array.from({ length: 161 }, (_, i) => S.logAbs(d.sys, 0, a.w(a.x0 + ((a.x1 - a.x0) * i) / 160)) / LN10); s.was.kick = d.kick; s.was.second = d.second; }
  if (s.view === 3 && d.step) s.was.loop = d.step;
}

const reachOf = (f, place, value, p) => Math.hypot((f.X(place) - p[0]) * 0.9, f.Y(value(place)) - p[1]);
/** Where a curve is taken hold of: at the nearest dot if one is near, else at the pointer if the curve is. */
function holdAt(n, p) {
  const o = F[n]; if (!o || p[0] < o.f.left - 8 || p[0] > o.f.right + 8 || p[1] < o.f.top - 10 || p[1] > o.f.bottom + 10) return null;
  const places = n === 'size' || n === 'lsize' ? freqPlaces(freqAxis()) : timePlaces(); let best = null, near = 16;
  for (const q of places) { const e = reachOf(o.f, q, o.value, p); if (e < near) { near = e; best = q; } }
  if (best !== null) return best;
  const x = Math.max(o.f.x0 + 1e-3 * (o.f.x1 - o.f.x0), Math.min(o.f.x1, o.f.invX(p[0]))); return Math.abs(o.f.Y(o.value(x)) - p[1]) < 11 ? x : null;
}
const WHAT = { size: 'size', kick: 'kick', second: 'step', loop: 'step' };
for (const n of ['size', 'kick', 'second', 'loop', 'lsize']) {
  const canvas = cv[n], off = () => (n === 'second' && s.second === 'tone') || (n === 'loop' && (s.show !== 'step' || !s.closed));
  canvas.wants = (p) => !off() && holdAt(n, p) !== null;
  canvas.addEventListener('pointermove', (e) => { if (e.buttons) return; const r = canvas.getBoundingClientRect(), h = off() ? null : holdAt(n, [e.clientX - r.left, e.clientY - r.top]); canvas.style.cursor = h !== null ? 'ns-resize' : ''; if (s.hover[n] !== h) { s.hover[n] = h; redraw(); } });
  canvas.addEventListener('pointerleave', () => { if (s.hover[n] !== null) { s.hover[n] = null; redraw(); } });
  drag(canvas, (p) => {
    const x = off() ? null : holdAt(n, p), f = F[n]?.f, a = freqAxis();
    if (x === null) {
      // Not on the curve: in the frequency graphs, choose the frequency.
      if (!f || (n !== 'size' && n !== 'lsize') || p[0] < f.left - 6 || p[0] > f.right + 6) return null;
      const set = ([px]) => { s.w = Math.max(0, a.w(Math.max(f.x0, Math.min(f.x1, f.invX(px))))); if (s.second === 'tone') version += 1; C.w.value = s.w; redraw(); scheduleHash(); }; set(p); return { move: set };
    }
    const slip = f.Y(F[n].value(x)) - p[1], h = take(n, x); return { move: (q) => h.to(q[1] + slip), end: drop };
  });
}
/** Take curve n by its place x: {to(py)} pulls it to the height py on its canvas. */
function take(n, x) {
  const { f, value } = F[n], a = freqAxis(), start = value(x), unit = f.y1 - f.y0; remember(); keepCurves(); s.grab = { on: n, x, py: f.Y(start), miss: 0 };
  if (n === 'lsize') { const K0 = s.K; return { to: (py) => { s.K = Math.max(1e-3, Math.min(1e3, K0 * 10 ** (f.invY(py) - start))); s.grab.py = py; C.K.value = +s.K.toPrecision(4); changed(); } }; }
  const size = n === 'size', pull = new Pull({ items: s.items, g: s.g, hold: s.hold, what: WHAT[n], x, span: [f.x0, f.x1], scale: size ? unit * LN10 : unit, map: size ? (u) => a.w(u) : undefined, loop: n === 'loop' ? s.K : null, free: n === 'loop' ? ['z', 'loop'] : ['p', 'z', 'g'], box: view.box });
  s.ghosts = s.items.map((q) => ({ ...q }));
  return { to: (py) => {
    const y = f.invY(Math.max(f.top - 0.35 * f.h, Math.min(f.bottom + 0.35 * f.h, py))), o = pull.to(size ? y * LN10 : y);
    adopt(o.items); s.g = o.g; if (n === 'loop') { s.K = o.loop; C.K.value = +s.K.toPrecision(4); } s.grab = { on: n, x, py, miss: o.miss }; changed();
  } };
}
function drop() { s.grab = null; s.ghosts = null; s.was = {}; changed(); showControls(); }
cv.trip.wants = () => false;

window.addEventListener('resize', redraw);
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { version += 1; redraw(); });
document.addEventListener('visibilitychange', () => { last = 0; kickLoop(); });
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input[type=number], input[type=text], select, textarea')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, button, a')) return;
  if (e.key === ' ' && $('#c-play').style.display !== 'none') { e.preventDefault(); playB.click(); return; }
  const it = picked(); if (e.key === 'Enter' && s.items.length) { const i = s.items.indexOf(it); s.sel = s.items[(i + 1) % s.items.length].id; showPicked(); redraw(); return; }
  if (!it) return;
  const d = (e.shiftKey ? 0.25 : 0.05) * (s.span / 5), go = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }[e.key];
  if (go) { e.preventDefault(); if (!e.repeat) remember(); it.re = Math.max(view.box.left, Math.min(view.box.right, +(it.re + go[0]).toFixed(4))); if (it.pair) it.im = Math.max(0, Math.min(view.box.top, +(it.im + go[1]).toFixed(4))); settle(); changed(); }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removePicked(); }
});

// ------------------------------------------------------------------ the set-ups and the address

const P = (re, im) => ['p', re, im], Z = (re, im) => ['z', re, im];
const PLAIN = { g: 1, hold: 'low', w: 3, T: 15, span: 5, log: false, back: 'motions', land: false, shares: true, second: 'step', lines: false, copies: 'starts', centre: 1, spread: 0.25, count: 100, K: 1, closed: true, show: 'step', speed: 1 };
function setUp(v, roots, more = {}) {
  if (s.items.length && ready) kept[s.view === 3 ? 'loop' : 'one'] = { items: s.items, g: s.g, hold: s.hold, T: s.T, span: s.span, w: s.w };
  Object.assign(s, PLAIN, v === 3 ? { hold: 'high', back: 'plain', w: 1 } : {}, more, { view: v, t: more.t ?? 0, playing: more.playing ?? true, sel: null, grab: null, ghosts: null, was: {}, hover: {}, note: '' });
  s.items = []; for (const [k, re, im] of roots) { const it = item(k, re, im); if (k === 'p') it.hue = freeHue(s.items); s.items.push(it); }
  if (more.pick !== undefined) s.sel = s.items[more.pick].id; else if (v === 1) s.sel = s.items[0].id; delete s.pick;
  for (const r of Object.values(ranges)) { r.lo = 0; r.hi = 0; }
  past.length = 0; undoB.disabled = true;
  showView(); changed();
}
const R3 = Math.sqrt(3) / 2;
const setups = {
  start: () => setUp(1, [P(-0.4, 3)]),
  one: () => setUp(1, [P(-1)], { T: 8, w: 1 }),
  shares: () => setUp(1, [P(-0.25, 4.2), P(-0.6, 1.2)], { hold: 'high', g: 12 }),
  resonance: () => setUp(1, [P(-0.12, 3)], { second: 'tone', T: 40, back: 'plain', lines: true }),
  notch: () => setUp(1, [P(-1.2, 2.75), Z(0, 3)], { second: 'tone', back: 'plain', lines: true, pick: 1, hold: 'high' }),
  cancel: () => setUp(1, [P(-0.25, 3), P(-1.5), Z(-0.9, 2.2)], { pick: 2, T: 12 }),
  wrongway: () => setUp(1, [P(-1.3, 1.1), Z(1)], { g: 1, T: 8, pick: 1, hold: 'low', ...{ g: -1 } }),
  land: () => setUp(1, [P(-0.45, 1.6), P(-0.9, 3.4), Z(-0.05, 2.6)], { land: true, back: 'height' }),
  pull: () => setUp(1, [P(-1.148, 2.772), P(-2.772, 1.148)], { T: 8, back: 'plain' }),
  allpass: () => setUp(1, [P(-0.7, 2.5), Z(0.7, 2.5)], { hold: 'high', second: 'tone', w: 2.5, back: 'plain' }),
  cloud: () => setUp(2, [P(-0.25, 2.5)]),
  line: () => setUp(2, [P(0, 2.5)]),
  hill: () => setUp(2, [P(-1.4), P(0.7)], { centre: 0, spread: 0.02, T: 10 }),
  pushed: () => setUp(2, [P(0.16, 2.5)], { centre: 0.3, spread: 0.05 }),
  noise: () => setUp(2, [P(-0.35, 2.5)], { copies: 'noise', T: 30 }),
  drift: () => setUp(2, [P(0)], { copies: 'noise', T: 30, g: 0.5, hold: 'high' }),
  servo: () => setUp(3, [P(0), P(-1)], { K: 1, span: 3, T: 15 }),
  toomuch: () => setUp(3, [P(0), P(-1), P(-3)], { K: 4, span: 4, T: 20 }),
  broom: () => setUp(3, [P(1.2), P(-1.2)], { K: 3, span: 4, T: 12, show: 'starts', centre: 0, spread: 0.1 }),
  broomzero: () => setUp(3, [P(1.2), P(-1.2), Z(-2)], { K: 3, span: 4, T: 8, show: 'starts', centre: 0, spread: 0.1 }),
  shower: () => setUp(3, [P(0), P(-1.5, R3), Z(1.5, R3)], { K: 0.35, span: 2.5, T: 40 }),
};
const NAMES = [['1 Drag the poles', { start: 'A bell: one pair', one: 'One pole: a leaky bucket', shares: 'Two pairs, two motions', resonance: 'Close to the line: resonance', notch: 'A zero on the line: a notch', cancel: 'A zero on a pole', wrongway: 'Off the wrong way first', land: 'The edge of a landscape', pull: 'Pull a flat filter about', allpass: 'All sizes one, all late' }], ['2 Stable or not?', { cloud: 'On the left', line: 'On the line', hill: 'A hill', pushed: 'Friction turned round', noise: 'Shaken by noise', drift: 'A drunkard’s walk' }], ['3 Feedback', { servo: 'Turn the knob to where I say', toomuch: 'Too much gain', broom: 'A broom on your hand', broomzero: 'Look where it is going', shower: 'The slow shower' }]];
const preset = $('#preset'); preset.append(el('option', { value: '' }, 'choose…'), ...NAMES.map(([label, o]) => { const g = el('optgroup', { label }); for (const [k, t] of Object.entries(o)) g.append(el('option', { value: k }, t)); return g; }));
preset.addEventListener('change', () => { const v = preset.value; if (setups[v]) { setups[v](); preset.value = v; } });
drawer($('#help'), $('#help-button'), setups);

const write = (kind) => s.items.filter((q) => q.kind === kind).map((q) => (q.pair ? `${+q.re.toFixed(3)}~${+q.im.toFixed(3)}` : `${+q.re.toFixed(3)}`)).join('_');
const read = (kind, text) => (text || '').split('_').filter(Boolean).map((t) => t.split('~').map(Number)).filter((a) => a.length < 3 && a.every((v) => Number.isFinite(v) && Math.abs(v) <= 40)).map(([re, im]) => [kind, re, im === undefined ? undefined : Math.abs(im)]);
const SAVED = { 1: ['w', 'T', 'span', 'g', 'hold', 'log', 'back', 'land', 'shares', 'second', 'lines'], 2: ['T', 'span', 'g', 'hold', 'copies', 'centre', 'spread', 'count'], 3: ['K', 'w', 'T', 'span', 'g', 'hold', 'closed', 'show', 'spread', 'centre'] };
let hashTimer = 0;
function scheduleHash() {
  if (!ready) return; clearTimeout(hashTimer);
  hashTimer = setTimeout(() => { const o = { view: s.view, p: write('p'), z: write('z') }, base = { ...PLAIN, ...(s.view === 3 ? { hold: 'high' } : {}) }; for (const k of SAVED[s.view]) if (s[k] !== base[k]) o[k] = typeof s[k] === 'number' ? +s[k].toPrecision(5) : s[k]; writeHash(o); }, 300);
}
function fromAddress() {
  const h = readHash(); if (setups[h.setup]) { setups[h.setup](); return; }
  const v = [1, 2, 3].includes(+h.view) ? +h.view : 1, p = read('p', h.p); let z = read('z', h.z); const n = (l) => l.reduce((m, q) => m + (q[2] === undefined ? 1 : 2), 0);
  if (!p.length || n(p) > S.MOST) { setups[{ 1: 'start', 2: 'cloud', 3: 'servo' }[v]](); return; }
  while (n(z) > n(p)) z = z.slice(0, -1);
  const more = {}; for (const k of SAVED[v]) if (h[k] !== undefined) {
    const was = PLAIN[k]; if (typeof was === 'number') { const q = Number(h[k]); if (Number.isFinite(q)) more[k] = C[k].clamp ? C[k].clamp(q) : q; } else if (typeof was === 'boolean') more[k] = h[k] === 'true'; else if ([...C[k].querySelectorAll('button')].length && { hold: ['low', 'high'], back: ['motions', 'height', 'plain'], second: ['step', 'tone'], copies: ['starts', 'noise'], show: ['step', 'starts', 'noise'] }[k]?.includes(h[k])) more[k] = h[k];
  }
  if (more.count) more.count = Math.round(more.count); if (more.g === 0) more.g = 1;
  setUp(v, p, more); if (z.length) { for (const [k, re, im] of z) s.items.push(item(k, re, im)); changed(); }
}
fromAddress(); ready = true;
window.addEventListener('hashchange', () => { ready = false; fromAddress(); ready = true; });

window.__app = {
  state: s, setups, derive, goView, add, get ready() { return ready; }, get view() { return view; }, get frames() { return F; }, get D() { return derive(); },
  /** Pull curve n at x up by dy pixels, in steps, and stay there (as in the middle of a drag); drop() lets go. */
  pull(n, x, dy, steps = 12) { draw(); const y = F[n].f.Y(F[n].value(x)), h = take(n, x); for (let i = 1; i <= steps; i++) h.to(y - (dy * i) / steps); draw(); return s.grab.miss; }, drop,
  touch() { version += 1; draw(); },
  hold(on = true) { held = on; if (!on) kickLoop(); }, at(t) { s.t = t; draw(); }, draw() { draw(); }, step(dt, n = 1) { for (let i = 0; i < n; i++) advance(dt); draw(); },
};
draw();
