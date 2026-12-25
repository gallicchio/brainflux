// Synthetic aperture radar: the page.  Nine steps, from one echo to a valley in three dimensions that moves.
// The physics is in radar.js (echoes and the adding of arrows) and stack.js (many passes), the valley in land.js; view3d.js and
// panels.js draw; jobs.js does the slow work, in a worker.

import { $, el, slider, segmented, toggle, drawer, setGroups, readHash, writeHash } from '../lib/ui.js';
import { Record, Focus, together, things, arrows, aloneRow, beam, beamEdge, beamWidth, finest, fineness, bumpy, C, SPEED, HEIGHT, REACH } from './radar.js';
import { valley, drawing, rising, FACE, LAND, ground } from './land.js';
import { across, arrowOf, compare, unwrap, heightFrom, onceRound, riseFrom, heights, heightsAndRates } from './stack.js';
import { Camera, drawWorld, drawModel, pack } from './view3d.js';
import { run } from './jobs.js';
import * as P from './panels.js';
import { phaseColour } from '../mri/draw.js';

const TAU = 2 * Math.PI, DEG = 180 / Math.PI, H0 = HEIGHT;
const LANDP = { lambda: 1, B: 150e6, D: 3, noise: 0.012 };                               // the radar of the steps over the valley
const MAP = { x0: LAND.x0, dx: 0.4, nx: 276, r0: 69, dr: 0.4, nr: 172 };                 // the grid of the pictures of one pass
const CELLS = { x0: -52.5, dx: 0.75, nx: 141, r0: 71.5, dr: 0.45, nr: 142 };             // the cells two passes are compared in
const PAINT = [276, 216];
const ZS = Array.from({ length: 53 }, (_, i) => -4 + 0.5 * i), RATES = Array.from({ length: 21 }, (_, i) => +(-0.4 + 0.04 * i).toFixed(2));
const LIFTS = Array.from({ length: 17 }, (_, i) => 0.5 * i), MONTHS = Array.from({ length: 13 }, (_, i) => 3 * i);
const MANY = 14, BOTH = Array.from({ length: 16 }, (_, k) => ({ t: (3 * k) / 15, h: H0 + [0, 13, 5, 18, 9, 1.5, 15.5, 7, 20, 3, 11, 17, 6, 14, 2, 10][k] }));

const s = {
  step: 1, u: -REACH, play: false, clock: 0, goal: Infinity, moving: false,
  lambda: 1, B: 150, D: 1.5, marks: [{ x: 0, y: 80 }], scene: 'three', gx: 0, gy: 80, part: 1, bump: 0, known: false, mode: 'size', added: true,
  px: 12, pr: 82.8, z: 10, rate: 0, b: 4, n: MANY, gap: 1.5, k: 12, hill: 0.3, m: 16, v: 5, vg: 0, look: 'height',
};
const corners = (x0, x1, y0, y1, z0, z1) => [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => [x, y, z])));
const cam = new Camera([...corners(LAND.x0, LAND.x1, LAND.y0, LAND.y1, 0, 0), ...corners(-REACH - 4, REACH + 6, 0, 0, H0, H0 + 22), [0, 0, 0]]), cam2 = new Camera(corners(LAND.x0, LAND.x1, LAND.y0, LAND.y1, -2, 14));
const MARKC = ['one', 'two', 'three'];
let c = P.colours(), F = {};

// ------------------------------------------------------------------ what is worked out, once for each set of settings

const memos = new Map();
const memo = (name, key, make) => { const m = memos.get(name); if (m && m.key === key) return m.v; const v = make(); memos.set(name, { key, v }); return v; };
const band = () => s.B * 1e6, flatP = () => ({ lambda: s.lambda, B: band(), D: s.D });
const markKey = () => s.marks.map((m) => `${m.x.toFixed(2)},${m.y.toFixed(2)}`).join(';');
const theValley = () => memo('valley', `${s.hill}`, () => valley({ hill: s.hill, tower: -s.hill / 2 }));

/** The record of the pass now flown, for the steps with one pass. */
function record() {
  const over = s.step === 4 || s.step === 9;
  if (over) {
    const land = memo('landrec', 'v', () => new Record(valley(), LANDP)); if (s.step === 4) return land;
    return memo('truckrec', `${s.v}`, () => together(land, new Record(things(truck()), { ...LANDP, noise: 0 })));
  }
  const face = s.step === 3 && s.scene === 'face', key = `${face ? 'face' : markKey()}|${s.lambda}|${s.B}|${s.D}|${s.step === 3 ? s.bump : 0}|${s.step}`;
  return memo('rec', key, () => new Record(face ? drawing(FACE) : things(s.marks.map((m) => ({ ...m, a: 1 }))), flatP(), { bump: s.step === 3 ? bumpy(s.bump) : null }));
}
const ROAD = 34.5, TRUCKY = 80;
/** The truck: at y = 80 when the radar is abeam of it. */
const truck = () => [{ x: ROAD, y: TRUCKY - (s.v * ROAD) / SPEED, a: 7, vy: s.v }];
/** Where a still thing would have to stand to keep the same distances (very nearly) as something at (ROAD, TRUCKY) that drives away at v. */
const shownAt = (v) => { const w = v / SPEED, d = (TRUCKY * w) / (1 + w * w); return { x: ROAD - d, y: Math.sqrt(TRUCKY ** 2 - TRUCKY * w * d) }; };

/** The adding for every place of the map, up to where the radar is now. */
function focus() {
  const rec = record(), part = s.step === 3 ? s.part : 1, vy = s.step === 9 ? s.vg : 0, path = s.step === 3 && s.bump && s.known ? bumpy(s.bump) : null;
  const edge = part * beamEdge(rec.p.D, rec.p.lambda), f = memo('focus', `${memoKey(rec)}|${vy}|${path ? 1 : 0}`, () => new Focus(rec, MAP, { edge, vy, path }));
  f.widen(edge).only((i) => rec.u[i] <= s.u + 1e-6); return f;
}
let recordCount = 0; const recordIds = new WeakMap(); const memoKey = (rec) => { if (!recordIds.has(rec)) recordIds.set(rec, ++recordCount); return recordIds.get(rec); };
function picture() { const f = focus(), key = `${memoKey(f)}|${f.version}`; const m = memos.get('pic'); if (m && m.key === key) return m.v; const v = f.done(m ? m.v : null); v.id = key; memos.set('pic', { key, v }); return v; }
/** The same echoes put down straight ahead at their distances: the antenna alone. */
function alone() {
  const rec = record(), pic = memo('alone', `${memoKey(rec)}`, () => { const n = rec.u.length; return { re: new Float32Array(n * MAP.nr), im: new Float32Array(n * MAP.nr), grid: { x0: rec.u[0], dx: rec.u[1] - rec.u[0], nx: n, r0: MAP.r0, dr: MAP.dr, nr: MAP.nr }, lambda: rec.p.lambda, h: H0, upto: 0 }; });
  const n = rec.u.length, col = new Float32Array(MAP.nr); while (pic.upto < n && rec.u[pic.upto] <= s.u + 1e-6) { aloneRow(rec, pic.upto, MAP, col); for (let j = 0; j < MAP.nr; j++) pic.re[j * n + pic.upto] = col[j]; pic.upto += 1; }
  if (pic.upto && rec.u[pic.upto - 1] > s.u + 1e-6) { while (pic.upto && rec.u[pic.upto - 1] > s.u + 1e-6) { pic.upto -= 1; for (let j = 0; j < MAP.nr; j++) pic.re[j * n + pic.upto] = 0; } } pic.id = `alone${memoKey(rec)}|${pic.upto}`; return pic;
}

// ------------------------------------------------------------------ the slow work, in a worker

const jobs = new Map(); let worker = null, ids = 0;
function got(m) {
  const j = jobs.get(m.name); if (!j || j.id !== m.id) return; if (m.pic) { j.pics[m.i] = m.pic; j.have = j.pics.length; } if (m.part !== undefined) j.part = m.part; if (m.points) { j.points = m.points; j.shown = m.id; } if (m.done) j.done = true; kick();
}
function here(job) { run(job, got, () => jobs.get(job.name).id !== job.id); }
try { worker = new Worker(new URL('./work.js', import.meta.url), { type: 'module' }); worker.onmessage = (e) => got(e.data); worker.onerror = (e) => { e.preventDefault(); if (!worker) return; worker = null; for (const j of jobs.values()) if (!j.done) here(j.job); }; } catch { worker = null; }
/** Have the job done, unless it is being done already; while a new one runs, the last one's points stay.  Returns {pics, points, done}. */
function ask(name, key, job) {
  const old = jobs.get(name); if (old && old.key === key) return old; const j = { id: ++ids, key, pics: [], have: 0, points: old ? old.points : null, shown: old ? old.shown : 0, done: false, part: 0 }; j.job = { ...job, name, id: j.id }; jobs.set(name, j); if (worker) worker.postMessage(j.job); else here(j.job); return j;
}
const land = () => ({ hill: s.hill, tower: -s.hill / 2 }), still = { hill: 0.3, tower: -0.15 };
const twoPasses = () => ask('two', 'v', { land: still, p: LANDP, passes: LIFTS.map((b) => ({ h: H0 + b, t: 0 })) });
const manyPasses = () => ask('many', `${s.gap}`, { land: still, p: LANDP, passes: Array.from({ length: MANY }, (_, i) => ({ h: H0 + i * s.gap, t: 0 })) });
const ROWS = { r0: 71, dr: 0.5, nr: 136 };
const manyCloud = () => ask('cloud', `${s.gap}|${s.n}`, { land: still, p: LANDP, passes: Array.from({ length: s.n }, (_, i) => ({ h: H0 + i * s.gap, t: 0 })), pics: false, cloud: { rows: ROWS, zs: ZS, from: -53, to: 53, share: s.n < 4 ? 0.85 : 0.6 } });
const laterPasses = () => ask('later', `${s.hill}`, { land: land(), p: LANDP, passes: MONTHS.map((m) => ({ h: H0, t: m / 12 })) });
const bothPasses = () => ask('both', 'v', { land: still, p: LANDP, passes: BOTH });
const bothCloud = () => ask('cloud4', 'v', { land: still, p: LANDP, passes: BOTH, pics: false, tell: true, cloud: { rows: ROWS, zs: ZS, rates: RATES, from: -53, to: 53, share: 0.8 } });

// ------------------------------------------------------------------ two passes compared

/** The angle between two pictures in every cell, and the ground's shape from it. */
const compared = (name, A, B) => memo(name, `${idOf(A)}|${idOf(B)}`, () => compare(A, B, CELLS, 2));
const idOf = (p) => { if (!recordIds.has(p)) recordIds.set(p, ++recordCount); return recordIds.get(p); };
function surfaceOf(name, cmp, b) {
  return memo(name, `${idOf(cmp)}|${b}`, () => {
    const un = unwrap(cmp), { nx, nr, x0, dx, r0, dr } = CELLS, n = nx * nr, o = { nx, nr, x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), ok: new Uint8Array(n), colour: new Int32Array(n) };
    for (let q = 0; q < n; q++) { const r = r0 + dr * Math.floor(q / nx), z = heightFrom(un[q], r, H0, H0 + b, 1); o.x[q] = x0 + dx * (q % nx); o.z[q] = z; o.y[q] = across(r, z, H0); o.ok[q] = cmp.same[q] > 0.55 && cmp.size[q] > 0.025 && z > -8 && z < 34 ? 1 : 0; } return o;
  });
}
/** The wheel's colour for an angle, a little darker where the echo is weak.  (From a table: it is asked for every pixel.) */
const fringeColour = (phase, size, top = 0.16) => { const f = Math.min(1, 0.6 + 0.4 * Math.sqrt(size / top)), h = Math.floor((phase / TAU) * 256) & 255; return SHADES[h][Math.round((f - 0.6) * 100)]; };
const WHEEL = Array.from({ length: 256 }, (_, i) => { const m = /(\d+)\D+(\d+)\D+(\d+)/.exec(phaseColour((TAU * i) / 256)); return [+m[1], +m[2], +m[3]]; });
const SHADES = WHEEL.map((g) => Array.from({ length: 41 }, (_, i) => g.map((v) => v * (0.6 + i / 100))));
const colouredBy = (surface, key, colour) => { if (surface.key !== key) { for (let q = 0; q < surface.colour.length; q++) if (surface.ok[q]) { const [r, g, b] = colour(q); surface.colour[q] = pack(r | 0, g | 0, b | 0); } surface.key = key; } return surface; };
const heightShade = (f, a) => { const g = P.heightColour(f), k = 0.55 + 0.5 * Math.min(1, Math.sqrt(a / 0.5)); return g.map((v) => Math.min(255, v * k)); };

const toHeight = (z) => (z + 2) / 24, toRate = (v) => (v + 0.36) / 0.72;
function cloudPoints(j, how) {
  if (!j.points) return null; return memo(`points-${how}`, `${j.shown}|${how}`, () => ({ key: `${j.shown}|${how}`, list: j.points.map((p) => { const g = how === 'rate' ? P.rateColour(toRate(p.rate)) : how === 'echo' ? [255, 255, 255].map((v) => v * Math.min(1, 0.25 + Math.sqrt(p.a / 0.8))) : heightShade(toHeight(p.z), p.a), k = how === 'rate' ? 0.6 + 0.45 * Math.min(1, Math.sqrt(p.a / 0.5)) : 1; return { x: p.x, y: p.y, z: p.z, r: 0.34 + 0.5 * Math.min(1, p.a), colour: pack(...g.map((v) => Math.min(255, v * k) | 0)) }; }) }));
}

/** The pin: a cell (x, r), and a guess of the height in it. */
const pinAt = (z = s.z) => ({ x: s.px, y: across(s.pr, z, H0), z });
/** The height of whatever sends the strongest echo in the pin's cell, by the passes at hand. */
function bestHeight(pics) { const h = heights(pics, s.px, s.pr, ZS, H0); let b = 0; h.y.forEach((v, i) => { if (v > h.y[b]) b = i; }); return ZS[b]; }

// ------------------------------------------------------------------ drawing

const cv = { world: $('#world'), pic: $('#picture'), left: $('#left'), right: $('#right') };
const angle = (R) => -(2 * TAU * R) / s.lambda, turns = (x) => ((x % 1) + 1) % 1;
const passC = (i, n) => { const [r, g, b] = P.heightColour(n > 1 ? 0.95 * (i / (n - 1)) : 0); return `rgb(${r | 0},${g | 0},${b | 0})`; };

function draw() {
  $('#busy').hidden = true; F = {}; STEPS[s.step - 1].draw();
}
function busy(text) { $('#busy').hidden = false; if ($('#busy').textContent !== text) $('#busy').textContent = text; }
const marksDrawn = (drag = true) => s.marks.map((m, i) => ({ ...m, drag, colour: c[MARKC[i]] }));
function mapImage(pic, bright, z = 0) { const mode = s.added && s.mode === 'arrow' ? 'arrow' : 'size', [w, h] = PAINT; return { key: `${pic.id}|${mode}|${bright}|${z}`, w, h, paint: P.paintFocus(pic, w, h, { bright, mode, z }), box: [LAND.x0, LAND.x1, LAND.y0, LAND.y1] }; }

function draw1() {
  const m = s.marks[0], R = Math.hypot(m.x - s.u, m.y, H0), all = s.marks.map((q) => Math.hypot(q.x - s.u, q.y, H0)), path = s.clock, rec = record(), i = Math.max(0, Math.min(rec.u.length - 1, Math.round((s.u - rec.u[0]) / (rec.u[1] - rec.u[0])))), heard = path >= 2 * Math.min(...all) || !s.play;
  drawWorld(cv.world, c, { cam, scene: 'flat', marks: marksDrawn(), u: s.u, ring: path < 175 ? path : 0, back: s.marks.flatMap((q, k) => { const r = path - all[k]; return r > 0 && r < all[k] + 5 ? [{ x: q.x, y: q.y, r, colour: c[MARKC[k]] }] : []; }), title: 'One pulse', sub: 'out, and back from what it meets' });
  F.map = P.drawMap(cv.pic, c, { title: 'Where is it?', sub: 'anywhere on a line is as far away', arcs: s.marks.map((q, k) => ({ x: s.u, r: all[k], colour: c[MARKC[k]], wide: 2.5 })), marks: marksDrawn(), u: s.u });
  P.drawDial(cv.left, c, { title: 'The echo’s arrow', sub: 'where in its swing the wave is', phase: heard ? angle(R) : 0, lines: [`there and back: ${(2 * R).toFixed(2)} m`, `= ${((2 * R) / s.lambda).toFixed(2)} waves of ${s.lambda.toFixed(2)} m`, `the ${turns((2 * R) / s.lambda).toFixed(2)} left over sets the angle`, `${(100 * s.lambda / 2).toFixed(0)} cm farther: once round`] });
  P.drawEcho(cv.right, c, { rec: soloRecord(), i: 0, lo: R - 14, hi: R + 14, top: 1, marks: s.marks.map((q, k) => ({ R: all[k], colour: c[MARKC[k]] })), fine: fineness(band()), title: 'The echo against distance', sub: 'colour: the arrow’s angle' });
  setGroups($('#readout'), [['distance ', { v: R, dec: 2, w: 6 }, ' m'], ['back after ', { v: (2 * R) / C * 1e9, dec: 1, w: 5 }, ' ns'], ['arrow at ', { v: Math.round(360 * (1 - turns((2 * R) / s.lambda))) % 360, dec: 0, w: 3 }, '°'], ['the timing is good to ', { v: fineness(band()), dec: 2, w: 4 }, ' m'], ['the arrow to a small part of ', { v: 50 * s.lambda, dec: 0, w: 3 }, ' cm']]);
}
/** One pulse from exactly where the radar is, seen as if every reflector were in the middle of the beam. */
const soloRecord = () => memo('solo', `${markKey()}|${s.lambda}|${s.B}|${s.u}`, () => new Record(things(s.marks.map((m) => ({ ...m, a: 1 }))), { ...flatP(), D: 0.05 }, {}, Float64Array.of(s.u)));

const gainAt = (m, u, D, l) => { const R = Math.hypot(m.x - u, m.y, H0); return beam((m.x - u) / R, D, l); };
const turnsPerSecond = (m, u, l, v = 0) => { const y = m.y + (v * (u - m.x)) / SPEED, R = Math.hypot(m.x - u, y, H0); return (2 / l) * ((SPEED * (m.x - u)) / R - (v * y) / R); };
const seenFrom = (m, D, l) => { const w = beamWidth(Math.hypot(m.y, H0), D, l) / 2; return { from: m.x - w, to: m.x + w }; };

function draw2() {
  const m = s.marks[0], R = Math.hypot(m.x - s.u, m.y, H0), g = gainAt(m, s.u, s.D, s.lambda), rec = record(), edge = beamEdge(s.D, s.lambda), sees = Math.abs(m.x - s.u) < edge * R, fd = turnsPerSecond(m, s.u, s.lambda);
  drawWorld(cv.world, c, { cam, scene: 'flat', marks: marksDrawn(), u: s.u, edge, sight: sees ? { ...m, colour: c.one } : null, title: 'Flying past', sub: `${SPEED} m/s, a pulse every ${(100 * (rec.u[1] - rec.u[0])).toFixed(0)} cm` });
  F.rec = P.drawRecord(cv.pic, c, { rec, key: `${memoKey(rec)}`, u: s.u, lo: 92, hi: 140, bright: 0.6, marks: s.marks.map((q, i) => ({ ...q, colour: c[MARKC[i]] })).filter((q) => Math.abs(q.x - s.u) < edge * Math.hypot(q.x - s.u, q.y, H0)), title: 'What is recorded', sub: 'one column for each pulse' });
  P.drawFlight(cv.left, c, { turns: (u) => (-2 * (Math.hypot(m.x - u, m.y, H0) - Math.hypot(m.y, H0))) / s.lambda, phase: (u) => angle(Math.hypot(m.x - u, m.y, H0)), ...seenFrom(m, s.D, s.lambda), colour: c.one, now: { phase: angle(R), size: sees ? 0.35 + 0.65 * g : 0 }, u: s.u, title: 'The blue one’s arrow', sub: 'the steeper the curve, the faster it turns' });
  const top = (2 * SPEED * edge * 1.25) / s.lambda; F.turns = P.drawTurns(cv.right, c, { u: s.u, top, lines: s.marks.map((q, i) => ({ f: (u) => turnsPerSecond(q, u, s.lambda), colour: c[MARKC[i]], ...seenFrom(q, s.D, s.lambda), cross: q.x })), title: 'How fast each arrow turns', sub: 'the Doppler shift' });
  setGroups($('#readout'), [['radar at ', { v: s.u, dec: 1, w: 5 }, ' m'], ['distance ', { v: R, dec: 2, w: 6 }, ' m'], sees ? ['the arrow turns ', { v: fd, dec: 1, w: 5 }, ' times a second'] : 'the first reflector is outside the beam', ['of a wave that swings ', { v: C / s.lambda / 1e6, dec: 0, w: 4 }, ' million times a second']]);
}

function draw3() {
  const rec = record(), edge = s.part * beamEdge(s.D, s.lambda), g = { x: s.gx, y: s.gy }, path = s.bump && s.known ? bumpy(s.bump) : null, list = arrows(rec, g, { edge, path, to: s.u }), R0 = Math.hypot(g.y, H0), wide = (2 * R0 * edge) / Math.sqrt(1 - edge * edge), pic = s.added ? picture() : alone();
  drawWorld(cv.world, c, { cam, scene: 'flat', marks: s.scene === 'face' ? [] : marksDrawn(), u: s.u, edge: beamEdge(s.D, s.lambda), sight: { ...g, colour: c.warn }, used: [Math.max(-REACH, g.x - wide / 2), Math.min(REACH, g.x + wide / 2)], pin: { ...g, z: 0 }, tracks: [{ h: H0, path: bumpy(s.bump) }], wobble: bumpy(s.bump), title: 'One flight', sub: s.bump ? 'bumps drawn three times too big' : 'thick: where the guess is in the beam' });
  F.map = P.drawMap(cv.pic, c, { title: s.added ? 'The sum, for every guess' : 'Without adding: the antenna alone', sub: s.added ? (s.mode === 'arrow' ? 'colour: its angle' : 'bright: the arrows line up') : '', image: mapImage(pic, 0.75), guess: { ...g, name: 'guess' }, used: [g.x - wide / 2, g.x + wide / 2], u: s.u });
  P.drawChain(cv.left, c, { list, title: 'The arrows, turned back and added', sub: '' });
  F.rows = P.drawRows(cv.right, c, { list: list.map((q) => { const f = Math.atan2(q.im, q.re) - (2 * TAU * q.R) / s.lambda; return { u: q.u, got: f, want: -(2 * TAU * q.R) / s.lambda, size: Math.min(0.95, 0.12 + Math.hypot(q.re, q.im)) }; }), x: g.x, half: Math.max(12, wide / 2 + 2), u: s.u, title: 'Arrow by arrow', sub: '' });
  const sum = list.reduce((a, q) => [a[0] + q.re, a[1] + q.im, a[2] + Math.hypot(q.re, q.im)], [0, 0, 0]);
  setGroups($('#readout'), [['guess at x = ', { v: g.x, dec: 1, w: 5 }, ' m, y = ', { v: g.y, dec: 1, w: 5 }, ' m'], [{ v: list.length, dec: 0, w: 3 }, ' arrows, ', { v: 100 * (sum[2] ? Math.hypot(sum[0], sum[1]) / sum[2] : 0), dec: 0, w: 3 }, '% lined up'], ['stretch used ', { v: Math.min(wide, 2 * REACH), dec: 0, w: 3 }, ' m: sharp to ', { v: finest(edge, s.lambda), dec: 2, w: 4 }, ' m along the flight']]);
}

function draw4() {
  const pic = s.added ? picture() : alone(), pin = pinAt(0), rec = record(), list = arrows(rec, pin, { to: s.u });
  drawWorld(cv.world, c, { cam, scene: 'valley', u: s.u, edge: beamEdge(3, 1), title: 'A valley', sub: 'hill, tower, wood, pond, mast, roads' });
  F.map = P.drawMap(cv.pic, c, { title: s.added ? 'Every place tried as a guess' : 'The antenna alone', sub: s.added ? 'from one flight' : '', image: mapImage(pic, s.added ? 1.1 : 4.5), outline: true, pin: null, guess: { ...pin }, u: s.u });
  P.drawChain(cv.left, c, { list, title: 'The arrows for the red mark', sub: '' });
  F.side = P.drawSide(cv.right, c, { x: s.px, passes: [{ h: H0, colour: c.first, R: s.pr, name: 'radar' }], dot: { y: pin.y, z: 0 }, ghosts: hits().filter((q) => q.z > 1), title: 'Seen along the flight', sub: 'all on the line are equally far' });
  setGroups($('#readout'), [['mark at x = ', { v: s.px, dec: 1, w: 5 }, ' m, y = ', { v: pin.y, dec: 1, w: 5 }, ' m if on flat ground'], ['distance ', { v: s.pr, dec: 1, w: 5 }, ' m'], ['places in the cut at just that distance: ', { v: hits().length, dec: 0, w: 1 }]]);
}
/** Where the arc of the pin's distance meets the valley, at the pin's x. */
function hits() {
  return memo('hits', `${s.px.toFixed(2)}|${s.pr.toFixed(2)}`, () => {
    const out = [], x = s.px, box = x > 6 && x < 18; let was = null; for (let z = -0.6; z < 40; z += 0.1) { const y = across(s.pr, z, H0), g = box && y > 66 && y < 76 ? 18 : ground(x, y), side = z > g; if (was !== null && side !== was.side) { const jump = Math.abs(g - was.g) > 4; out.push({ y: jump ? 66 : y, z, what: g === 18 || jump ? 'tower' : 'ground' }); } was = { side, g }; } return out;
  });
}

function draw5() {
  const j = twoPasses(), k = Math.round(s.b / 0.5), A = j.pics[0], B = j.pics[k]; let q = 0, phase = 0, z = 0, cmp = null, surf = null;
  if (A && B) { cmp = compared(`cmp5-${k}`, A, B); q = cellAt(s.px, s.pr); phase = cmp.phase[q]; if (k) { surf = surfaceOf(`surf5-${k}`, cmp, s.b); z = surf.z[q]; } } else busy('flying the passes…');
  const turn = k ? onceRound(s.pr, s.b, 1) : Infinity, pin = { x: s.px, y: across(s.pr, z, H0), z };
  drawWorld(cv.world, c, { cam, scene: 'valley', u: s.u, h: H0 + (s.second ? s.b : 0), tracks: [{ h: H0, colour: c.first, wide: 2.4 }, { h: H0 + s.b, colour: c.second, wide: 2.4 }], title: 'Two flights', sub: `the second ${s.b.toFixed(1)} m higher` });
  const col = s.look === 'height' ? (i) => heightShade(toHeight(surf.z[i]), 3 * cmp.size[i]) : (i) => fringeColour(cmp.phase[i], cmp.size[i]);
  drawModel(cv.pic, c, { cam: cam2, key: surf ? `${idOf(cmp)}|${s.look}` : 'none', surface: surf ? colouredBy(surf, `${idOf(cmp)}|${s.look}`, col) : null, pin: surf ? pin : null, note: surf ? '' : A && B ? 'both flights on the same line: no heights' : '', title: 'The ground’s shape, from the angles', sub: 'drag to turn', bar: s.look === 'height' ? { lo: '−2 m', hi: '22 m', colour: P.heightColour } : null }); F.model = surf ? 'surface' : null;
  F.map = P.drawMap(cv.left, c, { title: 'The angle between the two arrows', sub: '', image: cmp ? { key: `${idOf(cmp)}`, w: 220, h: 172, paint: P.paintCells(CELLS, 220, 172, H0, (i) => (cmp.size[i] > 0.014 ? fringeColour(cmp.phase[i], cmp.size[i]) : [24, 24, 26])), box: [LAND.x0, LAND.x1, LAND.y0, LAND.y1] } : null, guess: { x: s.px, y: across(s.pr, 0, H0) }, inset: A && B ? twoArrows(A, B) : null });
  F.side = P.drawSide(cv.right, c, { x: s.px, passes: [{ h: H0, colour: c.first, R: s.pr, name: 'first', dy: -5 }, { h: H0 + s.b, colour: c.second, R: Math.hypot(pin.y, H0 + s.b - z), name: k ? 'second' : '', dy: 6 }], dot: k ? pin : null, ghosts: k ? [-2, -1, 1, 2].map((m) => z + m * turn).filter((v) => v > -4 && v < 60).map((v) => ({ y: across(s.pr, v, H0), z: v })) : [], title: 'Where the two distances cross', sub: '' });
  setGroups($('#readout'), [['angle between them ', { v: phase * DEG, dec: 0, w: 4, plus: '+' }, '°'], ['height ', k ? { v: z, dec: 1, w: 5 } : { text: '?', w: 5 }, ' m'], ['once round for every ', k ? { v: turn, dec: 1, w: 5 } : { text: '∞', w: 5 }, ' m of height here']]);
}
const cellAt = (x, r) => { const i = Math.max(1, Math.min(CELLS.nx - 2, Math.round((x - CELLS.x0) / CELLS.dx))), j = Math.max(1, Math.min(CELLS.nr - 2, Math.round((r - CELLS.r0) / CELLS.dr))); return j * CELLS.nx + i; };
const twoArrows = (A, B, names = ['first', 'second']) => [A, B].map((p, i) => { const v = arrowOf(p, s.px, s.pr, 0, H0); return { phase: Math.atan2(v[1], v[0]), name: names[i] }; });

function draw6() {
  const j = manyPasses(), pics = j.pics.slice(0, s.n), cloud = manyCloud(), pin = pinAt(), r = s.pr, tall = (s.n - 1) * s.gap; if (!cloud.done) busy(j.done ? 'adding for every cell…' : `flying pass ${Math.min(MANY, j.have + 1)} of ${MANY}…`);
  drawWorld(cv.world, c, { cam, scene: 'valley', u: s.u, h: H0 + (s.n - 1) * s.gap, tracks: Array.from({ length: MANY }, (_, i) => ({ h: H0 + i * s.gap, colour: i < s.n ? passC(i, MANY) : c.line, wide: i < s.n ? 2 : 1 })), pin, title: `${s.n} flight${s.n > 1 ? 's' : ''}, one above another`, sub: '' });
  const pts = s.n > 1 ? cloudPoints(cloud, s.look === 'echo' ? 'echo' : 'height') : null; drawModel(cv.pic, c, { cam: cam2, key: pts ? pts.key : 'none', points: pts ? pts.list : null, pin: s.n > 1 ? pin : null, note: s.n > 1 ? '' : 'one flight: every height fits as well', title: 'The valley in three dimensions', sub: 'drag to turn, click to pick a place', bar: s.look === 'echo' ? null : { lo: '−2 m', hi: '22 m', colour: P.heightColour } }); F.model = pts ? 'cloud' : null; F.points = pts && pts.list;
  const list = pics.map((p) => { const v = arrowOf(p, s.px, r, s.z, H0); return { re: v[0], im: v[1] }; }), prof = pics.length ? heights(pics, s.px, r, ZS, H0) : { y: ZS.map(() => 0), top: 1 };
  F.prof = P.drawChain(cv.left, c, { list, profile: { zs: ZS, y: prof.y, top: Math.max(0.02, prof.top), z: s.z }, title: 'An arrow from each flight, for this height', sub: '' });
  F.side = P.drawSide(cv.right, c, { x: s.px, near: true, passes: [{ h: H0, colour: '#8fb0ff', R: r, wide: 1.4 }], dot: pin, slice: pics.length ? sliceImage(pics) : null, title: 'A cut at the pin, seen along the flight', sub: 'blue: what is really there' });
  setGroups($('#readout'), [['guess of the height ', { v: s.z, dec: 1, w: 4 }, ' m'], [{ v: 100 * lined(list), dec: 0, w: 3 }, '% lined up'], ['sharp to ', tall ? { v: onceRound(r, s.n * s.gap, 1), dec: 1, w: 4 } : { text: '–', w: 4 }, ' m in height'], ['repeats every ', { v: onceRound(r, s.gap, 1), dec: 0, w: 3 }, ' m']]);
}
const lined = (list) => { let a = 0, b = 0, n = 0; for (const q of list) { a += q.re; b += q.im; n += Math.hypot(q.re, q.im); } return n ? Math.hypot(a, b) / n : 0; };
/** The adding done for every place of the upright cut at the pin's x. */
function sliceImage(pics) {
  const w = 130, h = 50, box = [44, 122, -4, 26];
  return { key: `${pics.map(idOf).join()}|${s.px.toFixed(2)}`, w, h, box, paint: (d) => {
    const v = new Float32Array(w * h); let top = 0.05; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const y = box[0] + ((box[1] - box[0]) * (i + 0.5)) / w, z = box[3] - ((box[3] - box[2]) * (j + 0.5)) / h, r = Math.hypot(y, H0 - z); let a = 0, b = 0; for (const p of pics) { const q = arrowOf(p, s.px, r, z, H0); a += q[0]; b += q[1]; } v[j * w + i] = Math.hypot(a, b) / pics.length; if (v[j * w + i] > top) top = v[j * w + i]; }
    for (let q = 0; q < v.length; q++) { const g = 255 * Math.min(1, v[q] / Math.min(top, 0.8)) ** 0.7; d[4 * q] = d[4 * q + 1] = d[4 * q + 2] = g; d[4 * q + 3] = 255; }
  } };
}

function draw7() {
  const j = laterPasses(), base = twoPasses(), k = s.k, A = j.pics[0], B = j.pics[k], ref = base.pics[0] && base.pics[8] ? surfaceOf('surf7', compared('cmp7', base.pics[0], base.pics[8]), 4) : null; let cmp = null, z = 0, q = cellAt(s.px, s.pr);
  if (A && B) cmp = compared('cmp7b', A, B); if (!cmp || !ref) busy('flying the passes…'); if (ref) z = ref.ok[q] ? ref.z[q] : 0; const pin = { x: s.px, y: across(s.pr, z, H0), z }, turn = riseFrom(TAU, s.pr, z, H0, 1);
  drawWorld(cv.world, c, { cam, scene: 'valley', u: s.u, tracks: [{ h: H0, colour: c.first, wide: 2.4 }], title: `The same flight, ${MONTHS[k]} months later`, sub: '' });
  const col = s.look === 'height' ? (i) => heightShade(toHeight(ref.z[i]), 0.4) : (i) => fringeColour(cmp.phase[i], cmp.size[i]), key = ref && cmp ? `${idOf(cmp)}|${idOf(ref)}|${s.look}` : 'none';
  drawModel(cv.pic, c, { cam: cam2, key, surface: ref && cmp ? colouredBy(ref, key, col) : null, pin: ref ? pin : null, title: 'What has moved', sub: 'colour: how far the arrow has turned since' }); F.model = ref && cmp ? 'surface' : null;
  F.map = P.drawMap(cv.left, c, { title: 'The angle since the first flight', sub: '', image: cmp ? { key: `${idOf(cmp)}`, w: 220, h: 172, paint: P.paintCells(CELLS, 220, 172, H0, (i) => (cmp.size[i] > 0.014 ? fringeColour(cmp.phase[i], cmp.size[i]) : [24, 24, 26])), box: [LAND.x0, LAND.x1, LAND.y0, LAND.y1] } : null, guess: { x: s.px, y: across(s.pr, 0, H0) }, inset: A && B ? twoArrows(A, B, ['first', 'now']) : null });
  const got = []; let was = 0; const ph = []; for (let i = 0; i < MONTHS.length; i++) { const p = j.pics[i]; if (!p || !A || i > k) { got.push(null); ph.push(0); continue; } const f = angleBetween(A, p), g = f + TAU * Math.round((was - f) / TAU); was = g; got.push(riseFrom(g, s.pr, z, H0, 1)); ph.push(f); }
  const rate = rising(pin.x, pin.y, s.hill, -s.hill / 2), top = Math.max(40, 330 * Math.abs(s.hill)); F.series = P.drawSeries(cv.right, c, { t: MONTHS.map((m) => m / 12), rise: got, phase: ph, now: k, truth: (t) => rate * t, turn, lo: -0.55 * top, hi: top, title: 'This place, flight after flight', sub: 'line: what it really does' });
  const v = got[k] ?? 0; setGroups($('#readout'), [['after ', { v: MONTHS[k], dec: 0, w: 2 }, ' months'], ['risen ', { v: 100 * v, dec: 1, w: 6 }, ' cm'], ['really ', { v: 100 * rate * MONTHS[k] / 12, dec: 1, w: 6 }, ' cm'], ['once round for ', { v: 100 * turn, dec: 0, w: 3 }, ' cm up, ', { v: 50, dec: 0, w: 2 }, ' cm nearer']]);
}
/** The angle between two passes at the pin, over the nine cells about it. */
function angleBetween(A, B) { let a = 0, b = 0; for (const i of [-0.75, 0, 0.75]) for (const k of [-0.5, 0, 0.5]) { const p = arrowOf(A, s.px + i, s.pr + k, 0, H0), q = arrowOf(B, s.px + i, s.pr + k, 0, H0); a += q[0] * p[0] + q[1] * p[1]; b += q[1] * p[0] - q[0] * p[1]; } return Math.atan2(b, a); }

function draw8() {
  const j = bothPasses(), pics = j.pics.slice(0, s.m), cloud = bothCloud(), pin = pinAt(); if (!j.done) busy(`flying pass ${Math.min(16, j.have + 1)} of 16…`); else if (!cloud.done) busy(`trying every height and rate… ${Math.round(100 * cloud.part)}%`);
  drawWorld(cv.world, c, { cam, scene: 'valley', u: s.u, h: BOTH[s.m - 1].h, tracks: BOTH.map((p, i) => ({ h: p.h, colour: i < s.m ? passC(i, 16) : c.line, wide: i < s.m ? 2 : 1 })), pin, title: '16 flights over three years', sub: 'blue early, red late' });
  const pts = cloudPoints(cloud, s.look === 'height' ? 'height' : 'rate'); drawModel(cv.pic, c, { cam: cam2, key: pts ? pts.key : 'none', points: pts ? pts.list : null, pin, title: 'Shape and movement together', sub: 'from all 16', bar: s.look === 'height' ? { lo: '−2 m', hi: '22 m', colour: P.heightColour } : { lo: '−36', hi: '+36 cm/yr', colour: P.rateColour } }); F.model = pts ? 'cloud' : null; F.points = pts && pts.list;
  const list = pics.map((p) => { const v = arrowOf(p, s.px, s.pr, s.z, H0, s.rate, p.t); return { re: v[0], im: v[1] }; });
  P.drawChain(cv.left, c, { list, title: 'An arrow from each flight, for this guess', sub: '' });
  const map = pics.length > 1 ? memo('hr', `${pics.map(idOf).join()}|${s.px.toFixed(2)}|${s.pr.toFixed(2)}`, () => ({ ...heightsAndRates(pics, s.px, s.pr, ZS, RATES, H0) })) : { v: new Float32Array(ZS.length * RATES.length).fill(1), top: 1, z: 0, rate: 0 };
  F.both = P.drawBoth(cv.right, c, { key: `${pics.map(idOf).join()}|${s.px.toFixed(2)}|${s.pr.toFixed(2)}`, v: map.v, zs: ZS, rates: RATES, guess: { z: s.z, rate: s.rate }, title: 'How well they line up, for every guess', sub: '' }); F.best = map;
  setGroups($('#readout'), [['guess: ', { v: s.z, dec: 1, w: 4 }, ' m high, rising ', { v: 100 * s.rate, dec: 0, w: 3 }, ' cm a year'], [{ v: 100 * lined(list), dec: 0, w: 3 }, '% lined up'], ['best: ', { v: map.z, dec: 1, w: 4 }, ' m and ', { v: 100 * map.rate, dec: 0, w: 3 }, ' cm a year, ', { v: 100 * map.top, dec: 0, w: 3 }, '%']]);
}

function draw9() {
  const pic = picture(), rec = record(), when = (s.u - ROAD) / SPEED, now = { x: ROAD, y: TRUCKY + s.v * when }, real = { x: ROAD, y: TRUCKY }, seen = shownAt(s.v - s.vg), off0 = seen.x - ROAD;
  drawWorld(cv.world, c, { cam, scene: 'valley', u: s.u, edge: beamEdge(3, 1), trucks: now.y > 34 && now.y < 126 ? [{ ...now, colour: c.truck, v: s.v }] : [], title: 'A truck on the road', sub: s.v ? `driving ${s.v > 0 ? 'away' : 'closer'} at ${Math.abs(s.v).toFixed(1)} m/s` : 'parked' });
  F.map = P.drawMap(cv.pic, c, { title: s.vg ? `Arrows turned back for things going ${s.vg.toFixed(1)} m/s` : 'Arrows turned back for things that stand still', sub: '', image: mapImage(pic, 1.3), roads: true, marks: [{ ...real, colour: c.truck, name: '' }], shift: s.u > seen.x + 5 ? { from: real, to: seen } : null, u: s.u });
  const m = { x: ROAD, y: TRUCKY }, w = 17, R = Math.hypot(TRUCKY, H0), ghost = { x: ROAD - (s.v * TRUCKY) / SPEED, y: TRUCKY };
  F.turns = P.drawTurns(cv.right, c, { u: s.u, top: 60 / 6 + (2 * Math.max(4, Math.abs(s.v)) * TRUCKY) / R + 3, lines: [{ f: (u) => turnsPerSecond(m, u, 1, 0), colour: c.one, from: ROAD - w, to: ROAD + w, name: 'parked', where: 0.6 }, ...(s.v ? [{ f: (u) => turnsPerSecond(m, u, 1, s.v), colour: c.truck, from: ROAD - w, to: ROAD + w, name: 'the truck', side: 'right', where: 0.7 }, { f: (u) => turnsPerSecond(ghost, u, 1, 0), colour: c.ink2, dash: true, from: ghost.x - 46, to: ghost.x + 46, cross: ghost.x, name: 'something still, there', side: 'right', where: 0.3 }] : [])], title: 'How fast the arrow turns', sub: '' });
  const at = s.vg === 0 ? seen : real, list = arrows(rec, { x: at.x, y: at.y, vy: s.vg }, { to: s.u }); P.drawChain(cv.left, c, { list, title: s.vg ? 'The truck’s arrows on the road, turned back for that speed' : 'The truck’s arrows, where it shows up', sub: '' });
  setGroups($('#readout'), [['the truck gets ', { v: (s.v * TRUCKY) / R, dec: 1, w: 4 }, ' m farther each second'], ['its arrow turns ', { v: (-2 * s.v * TRUCKY) / R, dec: 1, w: 5 }, ' extra times a second'], ['it shows up ', { v: Math.abs(off0), dec: 0, w: 2 }, off0 > 0 ? ' m ahead of' : ' m behind', off0 > 0 ? ' the road' : ' the road']]);
}

// ------------------------------------------------------------------ the steps

const STEPS = [
  { name: 'One echo', draw: draw1, title: 'An echo tells how far, and leaves an arrow', set: { u: 0, marks: [{ x: 14, y: 82 }], clock: 0, lambda: 1, B: 150, D: 1.5 }, play: 'Pulse',
    text: '<p>The aeroplane sends a short radio pulse and listens. The time until the echo comes says how far away the thing is. It does not say in which direction.</p><p>The echo says one thing more. The radio wave swings to and fro, and the radar notes <b>where in its swing</b> it comes back. Draw that as an <b>arrow</b>. Move the thing half a wave farther, and the arrow goes once round.</p><p>So the arrow is a very fine ruler for distance, with no numbers on it.</p>', hint: 'Drag the reflector on the map.  Drag the 3D view to turn it.' },
  { name: 'Fly past', draw: draw2, title: 'As you fly past, the arrow turns: Doppler', set: { u: -REACH, marks: [{ x: 12, y: 82 }, { x: -22, y: 92 }], lambda: 1, B: 150, D: 1.5 }, play: 'Fly',
    text: '<p>Now pulse after pulse, all along the flight. The distance to the reflector shrinks, then grows, and its arrow turns with it: fast one way, slower, <b>stopping when the reflector is straight across</b>, then fast the other way.</p><p>An arrow that keeps turning is a wave of slightly different frequency. This is the <b>Doppler shift</b>: higher while you come closer, lower as you leave.</p><p>Each reflector’s arrow stops at its own place. That is how a radar can tell things apart along its flight.</p>', hint: 'Drag along the record to move the aeroplane.  Stripes: the arrow turning.' },
  { name: 'Add arrows', draw: draw3, title: 'Guess a place, turn the arrows back, add', set: { u: -REACH, scene: 'three', marks: [{ x: 0, y: 80 }, { x: 20, y: 98 }, { x: -24, y: 62 }], gx: 0, gy: 80, part: 1, bump: 0, known: false, mode: 'size', added: true, lambda: 1, B: 150, D: 1.5 }, play: 'Fly',
    text: '<p><b>Here is the trick.</b> Guess where a thing is. Then you know its distance from every place on the flight, and so how each arrow should stand. <b>Turn each arrow back by that much, and add them all.</b></p><p>If the guess is right, all the arrows line up and the sum is long. If it is wrong, they curl round and the sum is almost nothing.</p><p>The map shows the length of the sum for every guess. The long flight works like one antenna as long as the flight.</p>', hint: 'Drag the red guess over the map, off a reflector and back on.' },
  { name: 'A valley', draw: draw4, title: 'A picture from one flight. It has no heights', set: { u: -REACH, added: true, mode: 'size', px: 12, pr: Math.hypot(52, 60), z: 0 }, play: 'Fly',
    text: '<p>The same adding, for 47 000 places of a whole valley. The map is as sharp far away as near.</p><p>But look at the tower (outlined). It lies on its back, <b>towards the aeroplane</b>, across the ground in front. Its top is nearer to the radar than its foot, so it is drawn nearer.</p><p>The side view shows why. Everything on the line is equally far away at every moment of the flight. The top of the tower and the ground in front give exactly the same arrows. One flight cannot tell them apart.</p>', hint: 'Drag the red mark, on the map or in the side view.' },
  { name: 'Two heights', draw: draw5, title: 'Fly again a little higher: the angle is a height', set: { u: 20, b: 4, look: 'arrow', px: -16, pr: Math.hypot(96, 46), z: 14 }, play: 'Raise it',
    text: '<p>In each place of the picture the sum is itself an arrow. Alone, its angle looks random: it depends on how the stones lie.</p><p>Fly again a few metres higher. The stones are the same, so the angle changes only because <b>the distance has changed</b>, and by how much depends on how high the place is. So the angle between the two arrows is a map of <b>height</b>.</p><p>Once round means one step of height. Count the turns from the flat ground up, and the hill stands up.</p>', hint: 'Drag the mark on the map of angles.  Look what becomes of the tower.' },
  { name: 'Many heights', draw: draw6, title: 'Many heights: add the arrows again, upwards', set: { u: 20, n: MANY, gap: 1.5, look: 'height', px: 12, pr: Math.hypot(66, 50), z: 10 }, play: 'Fly them all',
    text: '<p>Two flights give one height for each place. But on the tower’s line lie three things: ground, wall and roof.</p><p>So do the trick again, upwards. Fly many times, one above another. <b>Guess a height, turn each flight’s arrow back by what that height predicts, and add.</b> The arrows line up once for the ground, once for the wall, once for the roof.</p><p>Do it in every cell: a <b>picture in three dimensions</b>, made of nothing but arrows added up.</p>', hint: 'Drag the height up and down.  Click a point of the model.  Drag the model to turn it.' },
  { name: 'Later', draw: draw7, title: 'The same flight later: what has moved', set: { u: 20, k: 12, hill: 0.3, look: 'arrow', px: -16, pr: Math.hypot(96, 46), z: 14 }, play: 'Let time pass',
    text: '<p>Fly the <b>same line</b> again, months later. Now height makes no difference: every distance is what it was, unless <b>something has moved</b>.</p><p>The hill is swelling, as volcanoes often do before they erupt. Each colour ring is half a wave (here 50 cm) nearer to the radar. The ground under the tower is sinking.</p><p>Satellites do this with a wave of 5.5 cm. A ring is then 2.8 cm, and a tenth of a ring can be read.</p>', hint: 'Drag the mark, or drag the time on the graph.' },
  { name: 'Both at once', draw: draw8, title: 'Height and movement from the same arrows', set: { u: 20, m: 16, look: 'rate', px: 12, pr: Math.hypot(66, 42), z: 18, rate: -0.16 }, play: 'Fly them all',
    text: '<p>In real life every flight is at a different height <b>and</b> a different time. An arrow may have turned for either reason.</p><p>So guess both. <b>A height and a rate together predict every arrow.</b> Only the right pair lines all of them up: one bright spot in the graph.</p><p>Done in every cell, this gives the shape of the valley and how each part of it moves. Cities are watched like this from orbit, building by building.</p>', hint: 'Drag the guess to the bright spot.  Click a point of the model.' },
  { name: 'Movers', draw: draw9, title: 'Something that moves during the flight', set: { u: -REACH, v: 5, vg: 0, mode: 'size', added: true }, play: 'Fly',
    text: '<p>A truck drives along the road while we fly. Its arrow turns for two reasons: we pass it, and it drives. The extra turning is an extra Doppler shift.</p><p>The adding knows nothing of that. It looks for the place where a <b>still</b> thing’s arrow would stop turning, and finds one <b>beside the road</b>. (In real pictures trains run beside their tracks.)</p><p>Now guess the speed too. With the right one the truck is back on the road, and it is the valley that is shifted and smeared.</p>', hint: 'Change the truck’s speed, then the guess of it.' },
];

// ------------------------------------------------------------------ controls

const rail = $('#rail'), knobs = $('#knobs');
STEPS.forEach((t, i) => { const b = el('button', { type: 'button' }); b.innerHTML = `<b>${i + 1}</b> ${t.name}`; b.addEventListener('click', () => goTo(i + 1)); rail.append(b); });
const playB = el('button', { type: 'button', class: 'primary play' }); playB.addEventListener('click', () => setPlay(!s.play)); $('#play-row').append(playB);
const change = (k, then) => (v) => { s[k] = v; then?.(v); stopIf(k); after(); };
const stopIf = (k) => { if (['b', 'n', 'k', 'm', 'u'].includes(k)) s.play = false; };
const S = {
  u: slider({ label: 'radar at (m)', min: -REACH, max: REACH, step: 0.5, value: s.u, limits: [-REACH, REACH], onInput: change('u') }),
  lambda: slider({ label: 'wavelength (m)', min: 0.3, max: 2, step: 0.01, value: 1, log: true, limits: [0.25, 3], onInput: change('lambda') }),
  B: slider({ label: 'bandwidth (MHz)', min: 30, max: 300, step: 1, value: 150, log: true, limits: [20, 300], onInput: change('B') }),
  D: slider({ label: 'antenna’s length (m)', min: 0.8, max: 6, step: 0.1, value: 1.5, log: true, limits: [0.8, 8], onInput: change('D') }),
  part: slider({ label: 'share of the arrows', min: 0.05, max: 1, step: 0.01, value: 1, limits: [0.03, 1], onInput: change('part') }),
  bump: slider({ label: 'bumps (m)', min: 0, max: 0.6, step: 0.01, value: 0, limits: [0, 1.5], onInput: change('bump') }),
  b: slider({ label: 'higher by (m)', min: 0, max: 8, step: 0.5, value: 4, limits: [0, 8], onInput: (v) => { s.b = Math.round(v * 2) / 2; s.play = false; after(); } }),
  n: slider({ label: 'flights', min: 1, max: MANY, step: 1, value: MANY, limits: [1, MANY], onInput: (v) => { s.n = Math.round(v); s.play = false; after(); } }),
  gap: slider({ label: 'apart by (m)', min: 0.5, max: 2.5, step: 0.1, value: 1.5, limits: [0.3, 2.5], onInput: () => {}, onRelease: change('gap') }),
  z: slider({ label: 'guess: height (m)', min: -4, max: 22, step: 0.1, value: 10, limits: [-4, 22], onInput: change('z') }),
  rate: slider({ label: 'rising (cm a year)', min: -40, max: 40, step: 1, value: 0, limits: [-40, 40], onInput: (v) => { s.rate = v / 100; after(); } }),
  k: slider({ label: 'months later', min: 0, max: 36, step: 3, value: 36, limits: [0, 36], onInput: (v) => { s.k = Math.round(v / 3); s.play = false; after(); } }),
  hill: slider({ label: 'hill rises (cm a year)', min: -60, max: 60, step: 1, value: 30, limits: [-90, 90], onInput: () => {}, onRelease: (v) => { s.hill = v / 100; after(); } }),
  m: slider({ label: 'flights', min: 2, max: 16, step: 1, value: 16, limits: [2, 16], onInput: (v) => { s.m = Math.round(v); s.play = false; after(); } }),
  v: slider({ label: 'truck’s speed (m/s)', min: -9, max: 9, step: 0.1, value: 5, limits: [-9, 9], onInput: change('v') }),
  vg: slider({ label: 'guess of it (m/s)', min: -9, max: 9, step: 0.1, value: 0, limits: [-9, 9], onInput: change('vg') }),
};
const G = {
  count: segmented([{ value: 1, label: 'one' }, { value: 2, label: 'two, 3 m apart' }], 1, (v) => { s.marks = v === 1 ? s.marks.slice(0, 1) : [s.marks[0], { x: s.marks[0].x, y: Math.min(120, s.marks[0].y + 3.8) }]; after(); }, { label: 'How many reflectors' }),
  scene: segmented([{ value: 'three', label: 'three reflectors' }, { value: 'face', label: 'a drawing' }], 'three', (v) => { s.scene = v; if (v === 'face') { s.gx = 26; s.gy = 80; } else { s.gx = s.marks[0].x; s.gy = s.marks[0].y; } after(); }, { label: 'What is on the ground' }),
  added: segmented([{ value: true, label: 'arrows added' }, { value: false, label: 'antenna alone' }], true, change('added'), { label: 'How the picture is made' }),
  mode: segmented([{ value: 'size', label: 'length' }, { value: 'arrow', label: 'length and angle' }], 'size', change('mode'), { label: 'What the map shows of the sum' }),
  look5: segmented([{ value: 'arrow', label: 'angles' }, { value: 'height', label: 'heights' }], 'arrow', change('look'), { label: 'Colours of the model' }),
  look6: segmented([{ value: 'height', label: 'heights' }, { value: 'echo', label: 'strength' }], 'height', change('look'), { label: 'Colours of the model' }),
  look7: segmented([{ value: 'arrow', label: 'movement' }, { value: 'height', label: 'heights' }], 'arrow', change('look'), { label: 'Colours of the model' }),
  look8: segmented([{ value: 'rate', label: 'movement' }, { value: 'height', label: 'heights' }], 'rate', change('look'), { label: 'Colours of the model' }),
};
const knownB = toggle('path known', false, (on) => { s.known = on; after(); }, 'Use the distances along the real, bumpy path');
const bestB = el('button', { type: 'button', title: 'Go to the best guess in this cell' }, 'Best guess'); bestB.addEventListener('click', () => { best(); after(); });
const setB = el('button', { type: 'button', title: 'Guess the truck’s own speed' }, 'Guess right'); setB.addEventListener('click', () => { s.vg = s.v; after(); });
const lab = (t, ...k) => el('div', { class: 'pick' }, el('span', { class: 'small what' }, t), ...k);
const PICK = { added: lab('Picture', G.added), mode: lab('Show', G.mode) };
const KNOBS = {
  1: [S.u, S.lambda, S.B, lab('Reflectors', G.count)], 2: [S.u, S.lambda, S.D],
  3: [S.u, S.part, lab('Ground', G.scene), PICK.added, PICK.mode, el('div', { class: 'label' }, 'A flight that is not straight'), S.bump, el('div', { class: 'row' }, knownB)],
  4: [S.u, PICK.added, PICK.mode], 5: [S.b, lab('Colours', G.look5)], 6: [S.n, S.gap, S.z, el('div', { class: 'row' }, bestB), lab('Colours', G.look6)],
  7: [S.k, S.hill, lab('Colours', G.look7)], 8: [S.m, S.z, S.rate, lab('Colours', G.look8)], 9: [S.u, S.v, S.vg, el('div', { class: 'row' }, setB)],
};
/** The best guess for the pin's cell. */
function best() {
  if (s.step === 6) { const p = manyPasses().pics.slice(0, s.n); if (p.length > 1) s.z = bestHeight(p); }
  if (s.step === 8) { const p = bothPasses().pics.slice(0, s.m); if (p.length > 1) { const b = heightsAndRates(p, s.px, s.pr, ZS, RATES, H0); s.z = b.z; s.rate = b.rate; } }
}

function show() {
  const t = STEPS[s.step - 1]; S.u.value = +s.u.toFixed(1); S.lambda.value = s.lambda; S.B.value = s.B; S.D.value = s.D; S.part.value = s.part; S.bump.value = s.bump; S.b.value = s.b; S.n.value = s.n; S.gap.value = s.gap; S.z.value = +s.z.toFixed(1); S.rate.value = Math.round(100 * s.rate); S.k.value = MONTHS[s.k]; S.hill.value = Math.round(100 * s.hill); S.m.value = s.m; S.v.value = s.v; S.vg.value = s.vg;
  G.count.value = s.marks.length > 1 ? 2 : 1; G.scene.value = s.scene; G.added.value = s.added; G.mode.value = s.mode; G.look5.value = G.look6.value = G.look7.value = G.look8.value = s.look; knownB.on = s.known; knownB.disabled = !s.bump; for (const b of G.mode.children) b.disabled = !s.added;
  playB.textContent = s.play ? 'Pause' : `▶ ${t.play}`;
}

// ------------------------------------------------------------------ going from step to step, and time

function goTo(step, more = {}) {
  const t = STEPS[step - 1]; Object.assign(s, { step, play: false, moving: false, second: true }, structuredClone(t.set), more); $('#main').dataset.step = step;
  $('#step-of').textContent = `Step ${step} of ${STEPS.length}`; $('#step-title').textContent = t.title; $('#step-text').innerHTML = t.text; $('#hint').textContent = t.hint; [...rail.children].forEach((b, i) => { b.setAttribute('aria-pressed', String(i + 1 === step)); if (i + 1 === step) b.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); });
  $('#back').disabled = step === 1; $('#next').disabled = step === STEPS.length; knobs.replaceChildren(...KNOBS[step]); after();
}
const PLAYS = { 5: ['b', 0, 8, 1.3], 6: ['n', 1, MANY, 1.4], 7: ['k', 0, 12, 2], 8: ['m', 2, 16, 1.8] };       // what plays, from, to, how many a second
function setPlay(on) {
  if (on) { const p = PLAYS[s.step]; if (p) { if (s[p[0]] >= p[2]) s[p[0]] = p[1]; s.at = s[p[0]]; s.goal = p[2]; } else if (s.step === 1) { if (s.clock > 230) s.clock = 0; } else if (s.u >= REACH - 0.01) s.u = -REACH; }
  s.play = on; after();
}
/** The start of a step as it is met by going there: it plays from the beginning. */
function begin() { const p = PLAYS[s.step]; if (p) { s.goal = s[p[0]]; s.at = p[1]; s[p[0]] = p[1]; } else { s.clock = 0; if (s.step !== 1) s.u = -REACH; } s.play = true; show(); kick(); }
function advance(dt) {
  if (!s.play) return; const p = PLAYS[s.step];
  if (s.step === 1) { s.clock += 95 * dt; const far = 2 * Math.max(...s.marks.map((m) => Math.hypot(m.x - s.u, m.y, H0))); if (s.clock > far + 70) s.clock = 0; return; }
  if (!p) { s.u = Math.min(REACH, s.u + SPEED * dt); if (s.u >= REACH - 1e-9) s.play = false; return; }
  // (Not faster than the passes come in.)
  const j = s.step === 5 ? twoPasses() : s.step === 6 ? manyPasses() : s.step === 7 ? laterPasses() : bothPasses(), have = s.step === 5 ? (j.have - 1) / 2 : s.step === 7 ? j.have - 1 : j.have; if (!j.have) return;
  s.at = Math.min(s.goal, have, s.at + p[3] * dt); s[p[0]] = s.step === 5 ? Math.max(0, Math.round(s.at * 2) / 2) : Math.max(p[1], Math.floor(s.at + 1e-6)); s.u = -REACH + 2 * REACH * (((s.at + (s.step === 5 ? 0 : 0.999)) * 1) % 1); if (s.at >= s.goal - 1e-6) { s.play = false; s.u = 20; }
}
let raf = 0, last = 0, held = false, dirty = true;
function loop(ts) { raf = 0; const dt = Math.min(0.05, last ? (ts - last) / 1000 : 0.016); last = ts; if (!held) { const was = s.play; advance(dt); if (s.play || dirty || was) { dirty = false; show(); draw(); if (was && !s.play) save(); } } if (s.play && !held && !raf) raf = requestAnimationFrame(loop); if (!s.play) last = 0; }
function kick() { dirty = true; if (!raf) raf = requestAnimationFrame(loop); }
const KEEP = { 1: ['u', 'lambda', 'B'], 2: ['u', 'lambda', 'D'], 3: ['u', 'gx', 'gy', 'part', 'bump', 'scene', 'added', 'mode', 'known'], 4: ['u', 'px', 'pr', 'added', 'mode'], 5: ['b', 'px', 'pr', 'look'], 6: ['n', 'gap', 'px', 'pr', 'z', 'look'], 7: ['k', 'px', 'pr', 'hill', 'look'], 8: ['m', 'px', 'pr', 'z', 'rate', 'look'], 9: ['u', 'v', 'vg'] };
let saver = 0; const save = () => { clearTimeout(saver); saver = setTimeout(() => { const o = { step: s.step }; for (const k of KEEP[s.step]) { const v = s[k], d = STEPS[s.step - 1].set[k]; if (v !== d && !(k === 'u' && (s.play || v === REACH))) o[k] = typeof v === 'number' ? +v.toFixed(2) : v; } writeHash(o); }, 250); };
function after() { show(); kick(); save(); }
$('#back').addEventListener('click', () => { goTo(s.step - 1); begin(); }); $('#next').addEventListener('click', () => { goTo(s.step + 1); begin(); });
for (const [i, b] of [...rail.children].entries()) b.addEventListener('click', () => { void i; begin(); });

// ------------------------------------------------------------------ the pointer

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), pt = (e, k) => { const r = cv[k].getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
/** What a press at (x, y) on the canvas k takes hold of: a function of the pointer's place, or null. */
function grab(k, x, y) {
  const inside = (f) => f && x > f.left - 6 && x < f.right + 6 && y > f.top - 6 && y < f.bottom + 6, view = k === 'world' || (k === 'pic' && s.step >= 5 && s.step <= 8);
  if (view) { const a0 = cam.az, e0 = cam.el; return Object.assign((px, py) => { cam.az = cam2.az = a0 + (px - x) * 0.008; cam.el = cam2.el = clamp(e0 + (py - y) * 0.008, 0.06, 1.5); }, { turn: true }); }
  const f = F.map, onMap = (k === 'pic' && s.step !== 2) || (k === 'left' && (s.step === 5 || s.step === 7));
  if (onMap && inside(f)) {
    const X = (px) => clamp(f.invX(px), LAND.x0 + 2.5, LAND.x1 - 2.5), Y = (py) => clamp(f.invY(py), LAND.y0 + 1.5, LAND.y1 - 1.5);
    if (s.step === 1) { let i = 0, d = 1e9; s.marks.forEach((m, n) => { const e = Math.hypot(f.X(m.x) - x, f.Y(m.y) - y); if (e < d) { d = e; i = n; } }); return (px, py) => { s.marks[i] = { x: X(px), y: Y(py) }; }; }
    if (s.step === 3) return (px, py) => { s.gx = X(px); s.gy = Y(py); };
    if (s.step === 9) return null; return (px, py) => { s.px = X(px); s.pr = Math.hypot(Y(py), H0); };
  }
  if (k === 'pic' && s.step === 2 && inside(F.rec)) return (px) => { s.u = clamp(F.rec.invX(px), -REACH, REACH); s.play = false; };
  if (k === 'right' && inside(F.side)) return (px, py) => { const g = F.side, yy = clamp(g.invX(px), 40, 121); if (s.step === 6) { s.z = clamp(g.invY(py), -4, 22); s.pr = Math.hypot(yy, H0 - s.z); } else if (s.step === 4) s.pr = Math.hypot(clamp(g.invX(px), 38, 122), H0 - clamp(g.invY(py), 0, 30)); else s.pr = Math.hypot(yy, H0 - clamp(g.invY(py), 0, 30)); };
  if (k === 'right' && inside(F.turns)) return (px) => { s.u = clamp(F.turns.invX(px), -REACH, REACH); s.play = false; };
  if (k === 'right' && inside(F.series)) return (px) => { s.k = clamp(Math.round(F.series.invX(px) / 3), 0, 12); s.play = false; };
  if (k === 'right' && inside(F.both)) return (px, py) => { s.z = clamp(F.both.invX(px), ZS[0], 22); s.rate = clamp(F.both.invY(py) / 100, -0.4, 0.4); };
  if (k === 'left' && F.prof && x > F.prof.left - 40) return (px, py) => { s.z = clamp(F.prof.invY(py), ZS[0], 22); };
  return null;
}
/** A click on the model: the pin goes to the nearest point there. */
function pick(x, y) {
  const r = cv.pic.getBoundingClientRect(); cam2.size(r.width, r.height); let bestD = 260, hit = null;
  const test = (px, py, pz, more) => { const p = cam2.at(px, py, pz), d = (p[0] - x) ** 2 + (p[1] - y) ** 2 + 0.02 * p[2]; if (d < bestD) { bestD = d; hit = { x: px, y: py, z: pz, ...more }; } };
  if (F.model === 'cloud') for (const p of F.points) test(p.x, p.y, p.z, {}); else if (F.model === 'surface') { const m = memos.get(s.step === 5 ? `surf5-${Math.round(s.b / 0.5)}` : 'surf7')?.v; if (m) for (let q = 0; q < m.x.length; q++) if (m.ok[q]) test(m.x[q], m.y[q], m.z[q], {}); }
  if (!hit) return; s.px = hit.x; s.pr = Math.hypot(hit.y, H0 - hit.z); s.z = clamp(hit.z, -4, 22); if (s.step === 8) best(); after();
}
for (const k of Object.keys(cv)) {
  let act = null, start = null; const canvas = cv[k];
  canvas.addEventListener('touchstart', (e) => { const t = e.touches[0]; if (e.touches.length === 1 && grab(k, ...pt(t, k))) e.preventDefault(); }, { passive: false });
  canvas.addEventListener('pointerdown', (e) => { if (e.button) return; const [x, y] = pt(e, k); act = grab(k, x, y); start = [x, y]; if (!act) return; canvas.setPointerCapture(e.pointerId); if (!act.turn) { act(x, y); after(); } });
  canvas.addEventListener('pointermove', (e) => { const [x, y] = pt(e, k); if (!act) { canvas.style.cursor = grab(k, x, y) ? (k === 'world' || (k === 'pic' && s.step >= 5 && s.step <= 8) ? 'grab' : 'pointer') : ''; return; } act(x, y); after(); });
  const end = (e) => { if (!act) return; const [x, y] = pt(e, k), t = act.turn; act = null; if (t && k === 'pic' && Math.hypot(x - start[0], y - start[1]) < 4) pick(x, y); }; canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', () => { act = null; });
  canvas.addEventListener('keydown', (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d) return; e.preventDefault(); keyMove(k, ...d, e.shiftKey ? 4 : 1); });
}
function keyMove(k, dx, dy, f) {
  if (k === 'world' || (k === 'pic' && s.step >= 5 && s.step <= 8)) { cam.az = cam2.az = cam.az + 0.06 * dx * f; cam.el = cam2.el = clamp(cam.el + 0.06 * dy * f, 0.06, 1.5); }
  else if (s.step === 1) s.marks[0] = { x: clamp(s.marks[0].x + 0.5 * dx * f, -52, 52), y: clamp(s.marks[0].y + 0.5 * dy * f, 39, 121) }; else if (s.step === 3) { s.gx = clamp(s.gx + 0.25 * dx * f, -52, 52); s.gy = clamp(s.gy + 0.25 * dy * f, 39, 121); }
  else if (s.step === 2 || s.step === 9) { s.u = clamp(s.u + dx * f, -REACH, REACH); s.play = false; } else if (k === 'right' && s.step === 8) { s.z = clamp(s.z + 0.5 * dx * f, -4, 22); s.rate = clamp(s.rate + 0.02 * dy * f, -0.4, 0.4); } else if (s.step === 6) { s.z = clamp(s.z + 0.5 * dy * f, -4, 22); }
  else { s.px = clamp(s.px + 0.5 * dx * f, -52, 52); s.pr = clamp(s.pr + 0.5 * dy * f, 71, 136); } after();
}

// ------------------------------------------------------------------ the experiments

const setups = {
  ruler: () => { goTo(1); begin(); }, split: () => goTo(1, { marks: [{ x: 14, y: 82 }, { x: 14, y: 85.8 }], B: 60, clock: 118 }), stops: () => { goTo(2); begin(); }, lineup: () => { goTo(3); begin(); },
  wrong: () => goTo(3, { u: REACH, gx: 2, gy: 80 }), share: () => goTo(3, { u: REACH, part: 0.2 }), bumps: () => goTo(3, { u: REACH, bump: 0.4 }), alone: () => goTo(4, { u: REACH, added: false }), tower: () => goTo(4, { u: REACH }),
  second: () => { goTo(5); begin(); }, toofar: () => goTo(5, { b: 8, look: 'height' }), cube: () => { goTo(6); begin(); }, few: () => goTo(6, { n: 4 }), swell: () => { goTo(7); begin(); }, both: () => { goTo(8); begin(); }, truck: () => { goTo(9); begin(); }, speed: () => goTo(9, { u: REACH, vg: 5 }),
};
drawer($('#help'), $('#help-button'), setups);

function fromAddress() {
  const h = readHash(), step = +h.step; if (setups[h.setup]) { setups[h.setup](); return; } if (!(step >= 1 && step <= STEPS.length)) { goTo(1); begin(); return; }
  const more = {}, words = { scene: ['three', 'face'], mode: ['size', 'arrow'], look: ['arrow', 'height', 'echo', 'rate'] }, lim = { u: [-REACH, REACH], lambda: [0.25, 3], B: [20, 300], D: [0.8, 8], part: [0.03, 1], bump: [0, 1.5], gx: [-52, 52], gy: [39, 121], px: [-52, 52], pr: [71, 136], z: [-4, 22], b: [0, 8], n: [1, MANY], gap: [0.3, 2.5], k: [0, 12], hill: [-0.9, 0.9], m: [2, 16], rate: [-0.4, 0.4], v: [-9, 9], vg: [-9, 9] };
  for (const k of KEEP[step]) { if (h[k] === undefined) continue; if (words[k]) { if (words[k].includes(h[k])) more[k] = h[k]; } else if (k === 'added' || k === 'known') more[k] = h[k] === 'true'; else if (Number.isFinite(+h[k])) more[k] = clamp(+h[k], ...lim[k]); }
  for (const k of ['n', 'k', 'm']) if (more[k] !== undefined) more[k] = Math.round(more[k]); if (more.b !== undefined) more.b = Math.round(more.b * 2) / 2;
  goTo(step, more); if (!Object.keys(more).length) begin(); else if ('u' in s && [2, 3, 4, 9].includes(step) && more.u === undefined) { s.u = REACH; after(); }
}
fromAddress(); window.addEventListener('hashchange', fromAddress);
new ResizeObserver(() => kick()).observe($('#main')); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { c = P.colours(); kick(); });

window.__app = {
  state: s, setups, goTo, jobs, cam, cam2, memos, best, ready: true, get frames() { return F; },
  /** Nothing is still being worked out for this step. */
  get idle() { const want = { 5: ['two'], 6: ['many', 'cloud'], 7: ['later', 'two'], 8: ['both', 'cloud4'] }[s.step] || []; return want.every((n) => jobs.get(n)?.done); },
  hold(on = true) { held = on; last = 0; if (!on) kick(); },
  step(dt = 1 / 60, n = 1) { for (let i = 0; i < n; i++) advance(dt); show(); draw(); return s; },
  /** Go to a moment, stopped, and draw it. */
  at(more = {}) { Object.assign(s, more, { play: false }); show(); draw(); return s; },
  draw() { show(); draw(); return s; }, turnsPerSecond, truck, record, picture,
};
