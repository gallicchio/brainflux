import { test, assert, close } from './harness.js';
import { SPEED, HEIGHT, REACH, echoShape, fineness, beamEdge, beamWidth, finest, places, things, Record, together, arrows, Focus, look, bumpy } from '../sar/radar.js';
import { valley, ground, kind, rising, TOWER, MAST } from '../sar/land.js';
import { across, distanceFrom, arrowOf, compare, unwrap, heightFrom, onceRound, riseFrom, heights, heightsAndRates, Cloud } from '../sar/stack.js';
import { GRID, passPicture } from '../sar/jobs.js';

const P = { lambda: 1, B: 150e6, D: 1.5 }, LP = { lambda: 1, B: 150e6, D: 3, noise: 0.012 }, STILL = { hill: 0.3, tower: -0.15 }, TAU = 2 * Math.PI;
const size = ([a, b]) => Math.hypot(a, b), wrap = (f) => f - TAU * Math.round(f / TAU), one = (more = {}) => things([{ x: 0, y: 80, a: 1, ...more }]);
/** The width of the hump y(x) at 1/sqrt 2 of its top. */
function width(x, y) { let t = 0; y.forEach((v, i) => { if (v > y[t]) t = i; }); const h = y[t] * Math.SQRT1_2; let a = t, b = t; while (y[a] > h) a--; while (y[b] > h) b++; const at = (i, j) => x[i] + ((x[j] - x[i]) * (h - y[i])) / (y[j] - y[i]); return at(b - 1, b) - at(a, a + 1); }
const row = (n, d) => Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * d);
/** The focused picture of a few metres about (x, y). */
const spot = (rec, x, y, o = {}) => { const r = Math.hypot(y, HEIGHT); return new Focus(rec, { x0: x - 6, dx: 0.05, nx: 241, r0: r - 4, dr: 0.1, nr: 81 }, o).all().done(); };
const along = (pic, x, y, o = 5.5, d = 0.05) => { const xs = row(Math.round((2 * o) / d) + 1, d); return [xs, xs.map((q) => size(look(pic, x + q, Math.hypot(y, HEIGHT))))]; };

test('an echo is the arrow exp(-4 pi i R / lambda): once round for half a wave', () => {
  for (const lambda of [1, 0.4]) for (const y of [70, 80, 80 + 0.125 * lambda]) {
    const R = Math.hypot(y, HEIGHT), rec = new Record(one({ y }), { ...P, lambda, D: 0.05 }, {}, Float64Array.of(0)), v = rec.at(0, R); close(wrap(Math.atan2(v[1], v[0]) + (2 * TAU * R) / lambda), 0, 0.01, `lambda ${lambda}, y ${y}`); close(size(v), 1, 0.02);
  }
});

test('the pulse: distances told apart to about c / 2B, and its shape is 1 at the middle', () => {
  close(fineness(150e6), 0.99931, 1e-5); for (const B of [60e6, 150e6]) { const x = row(2001, 0.01), y = x.map((d) => Math.abs(echoShape(d, B))); close(width(x, y) / fineness(B), 1.3, 0.02, 'a Hamming taper widens it 1.3 times'); close(echoShape(0, B), 1, 1e-12); }
});

test('sharpness along the flight is D / 2, whatever the distance and the wavelength', () => {
  const got = []; for (const [D, lambda, y] of [[1.5, 1, 80], [1.5, 1, 110], [1.5, 0.5, 80], [3, 1, 80]]) { const rec = new Record(one({ y }), { ...P, D, lambda }), w = width(...along(spot(rec, 0, y), 0, y)); close(w / (D / 2), 1, 0.05, `D ${D}, lambda ${lambda}, y ${y}`); close(finest(beamEdge(D, lambda), lambda), D / 2, 1e-12); got.push(w.toFixed(2)); }
  return `${got.join(', ')} m for D / 2 = 0.75, 0.75, 0.75, 1.5`;
});

test('a share of the arrows: that much blurrier, along the flight only', () => {
  const rec = new Record(one(), P), full = spot(rec, 0, 80), part = spot(rec, 0, 80, { edge: 0.25 * beamEdge(P.D, 1) }); close(width(...along(part, 0, 80)) / width(...along(full, 0, 80)), 0.886 * 4, 0.15, 'an even quarter of the beam');
  const across1 = (p) => { const q = row(61, 0.1); return width(q, q.map((d) => size(look(p, 0, 100 + d)))); }; close(across1(part) / across1(full), 1, 0.08);
});

test('the chain of arrows and the map give the same sum; the chain closes when the guess is off by the sharpness', () => {
  const rec = new Record(one(), P), pic = spot(rec, 0, 80), sum = (g) => { const l = arrows(rec, g); let a = 0, b = 0, n = 0; for (const q of l) { a += q.re; b += q.im; n += Math.hypot(q.re, q.im); } return { a, b, n, count: l.length }; };
  const right = sum({ x: 0, y: 80 }); assert(size([right.a, right.b]) / right.n > 0.995, 'all lined up'); const n = beamWidth(100, P.D, 1) / 0.5;
  for (const x of [0, 0.3, 0.6]) { const s = sum({ x, y: 80 }), v = look(pic, x, 100); close(size([s.a, s.b]) / n, size(v), 0.02, `x = ${x}`); }
  let first = 0; for (let x = 0; x < 3 && !first; x += 0.05) if (size([sum({ x, y: 80 }).a, sum({ x, y: 80 }).b]) < 0.03 * right.n) first = x; close(first, 0.75 * 1.4, 0.25, 'first closed ring (a tapered beam: a little past D / 2)');
});

test('Doppler: the recorded arrow turns at 2 V (x - u) / (lambda R) and stands still straight across', () => {
  const rec = new Record(one({ x: 10 }), P), u = rec.u, f = (i) => { const R = Math.hypot(10 - u[i], 100), v = rec.at(i, R); return Math.atan2(v[1], v[0]); };
  let worst = 0; for (let i = 0; i < u.length - 1; i++) { const m = (u[i] + u[i + 1]) / 2, R = Math.hypot(10 - m, 100); if (Math.abs(10 - m) > 0.3 * R) continue; const rate = (wrap(f(i + 1) - f(i)) / TAU) * (SPEED / (u[i + 1] - u[i])), want = (2 * SPEED * (10 - m)) / R; worst = Math.max(worst, Math.abs(rate - want)); }
  assert(worst < 0.15, `worst ${worst}`); return `within ${worst.toFixed(2)} turns a second of at most 18`;
});

test('pulses: at least two for every antenna length, the same places both ways', () => { for (const D of [0.8, 1.5, 3, 6]) { const u = places(D); assert(u[1] - u[0] <= D / 2 + 1e-9); close(u[0], -u[u.length - 1], 1e-9); assert(u[u.length - 1] <= REACH + 1e-9); } });

test('a bumpy flight spoils the sum; the known path mends it', () => {
  const path = bumpy(0.4), rec = new Record(one(), P, { bump: path }), top = (o) => Math.max(...along(spot(rec, 0, 80, o), 0, 80)[1]), whole = Math.max(...along(spot(new Record(one(), P), 0, 80), 0, 80)[1]); const bad = top({}) / whole, good = top({ path }) / whole; assert(bad < 0.75, `spoilt ${bad}`); assert(good > 0.98, `mended ${good}`); return `${bad.toFixed(2)} of the peak, then ${good.toFixed(2)}`;
});

test('something that drives away at v is drawn v y / V behind; guessing v puts it back, and sharp', () => {
  const g = { x0: -40, dx: 0.2, nx: 401, r0: 92, dr: 0.2, nr: 71 }, top = (pic) => { let b = 0; for (let q = 0; q < pic.re.length; q++) if (Math.hypot(pic.re[q], pic.im[q]) > Math.hypot(pic.re[b], pic.im[b])) b = q; return { x: g.x0 + g.dx * (b % g.nx), r: g.r0 + g.dr * Math.floor(b / g.nx), a: Math.hypot(pic.re[b], pic.im[b]) }; };
  const still = top(new Focus(new Record(one(), { ...P, D: 3 }), g).all().done()).a; for (const v of [3, -5]) { const rec = new Record(one({ vy: v }), { ...P, D: 3 }), w = v / SPEED, seen = top(new Focus(rec, g).all().done()); close(seen.x, (-w * 80) / (1 + w * w), 0.45, `seen for v = ${v}`); const right = top(new Focus(rec, g, { vy: v }).all().done()); close(right.x, 0, 0.25); close(right.r, 100, 0.25); assert(right.a > 0.97 * still && right.a > 1.05 * seen.a, 'sharper with the right speed'); }
});

test('pulses, and shares of the beam, can be put in and taken out in any order; two records add', () => {
  const g = { x0: -10, dx: 0.4, nx: 51, r0: 92, dr: 0.4, nr: 41 }, a = new Record(one(), P), b = new Record(one({ x: 4, y: 84, a: 0.6 }), P), f = new Focus(a, g).all(), h = new Focus(a, g); h.only((i) => i % 3 === 0); h.only((i) => i % 2 === 0); h.all(); let worst = 0; for (let q = 0; q < f.re.length; q++) worst = Math.max(worst, Math.abs(f.re[q] - h.re[q]), Math.abs(f.im[q] - h.im[q])); assert(worst < 1e-3, `${worst}`); assert(h.count === a.u.length);
  const e = beamEdge(P.D, 1), slim = new Focus(a, g, { edge: 0.4 * e }).all(); h.widen(0.4 * e); for (let q = 0; q < f.re.length; q += 3) close(h.re[q], slim.re[q], 1e-3, 'a narrower share, taken away'); h.widen(e); for (let q = 0; q < f.re.length; q += 3) close(h.re[q], f.re[q], 1e-3, 'and put back');
  const both = new Focus(together(a, b), g).all(), c = new Focus(b, g).all(); for (let q = 0; q < f.re.length; q += 7) close(both.re[q], f.re[q] + c.re[q], 2e-3);
});

test('two heights: the distance to a second flight gives the height back exactly; one turn is lambda R / 2b', () => {
  for (const z of [-2, 0, 7, 18]) for (const b of [1, 4]) { const r = 95, flat = distanceFrom(r, 0, HEIGHT, HEIGHT + b), there = distanceFrom(r, z, HEIGHT, HEIGHT + b), phase = (2 * TAU * (flat - there)) / 0.7; close(heightFrom(phase, r, HEIGHT, HEIGHT + b, 0.7), z, 1e-9); close(across(r, z, HEIGHT) ** 2 + (HEIGHT - z) ** 2, r * r, 1e-9); }
  const phase = (2 * TAU * (distanceFrom(95, 0, 60, 61) - distanceFrom(95, 1, 60, 61))); close(TAU / phase / onceRound(95, 1, 1), 1, 0.02);
});

test('whole turns are put back on a smooth hill of angles', () => {
  const nx = 60, nr = 50, n = nx * nr, true_ = Float32Array.from({ length: n }, (_, q) => 17 * Math.exp(-(((q % nx) - 30) ** 2 + (Math.floor(q / nx) - 24) ** 2) / 120)), un = unwrap({ cells: { nx, nr }, phase: true_.map(wrap), same: new Float32Array(n).fill(1), size: new Float32Array(n).fill(1) }); let worst = 0; un.forEach((v, q) => { worst = Math.max(worst, Math.abs(v - true_[q])); }); assert(worst < 1e-3, `${worst}`);
});

const pass = (h, t = 0) => passPicture(STILL, LP, { h, t });
const open = (x, y) => kind(x, y) === 'grass' && !(x > 0 && x < 24 && y > 44 && y < 112) && !(x < -22 && y < 68) && Math.abs(x - MAST.x) > 4 && Math.abs(x - 38.5) > 3;
const middle = (v, f = 0.5) => [...v].sort((a, b) => a - b)[Math.floor(f * (v.length - 1))];

test('the valley’s ground from two flights: heights within half a metre', () => {
  const cells = { x0: -52.5, dx: 0.75, nx: 141, r0: 71.5, dr: 0.45, nr: 142 }, cmp = compare(pass(60), pass(64), cells, 2), un = unwrap(cmp), off = []; for (let q = 0; q < un.length; q++) { const x = cells.x0 + cells.dx * (q % cells.nx), r = cells.r0 + cells.dr * Math.floor(q / cells.nx), z = heightFrom(un[q], r, 60, 64, 1), y = across(r, z, 60); if (cmp.same[q] > 0.55 && cmp.size[q] > 0.025 && open(x, y)) off.push(Math.abs(z - ground(x, y))); }
  assert(off.length > 5000); assert(middle(off) < 0.3, `middle ${middle(off)}`); assert(middle(off, 0.9) < 1, `nine in ten ${middle(off, 0.9)}`); return `half within ${middle(off).toFixed(2)} m, nine in ten within ${middle(off, 0.9).toFixed(2)} m`;
});

test('many heights: sharp to lambda R / 2 N b, repeating after lambda R / 2 b', () => {
  // Arrows from one thing at z = 5, for N flights b apart.
  const r = 90, N = 14, b = 1.5, R = (i, z) => distanceFrom(r, z, 60, 60 + i * b), S = (z) => { let p = 0, q = 0; for (let i = 0; i < N; i++) { const f = 2 * TAU * (R(i, z) - R(i, 5)); p += Math.cos(f); q += Math.sin(f); } return Math.hypot(p, q) / N; }; const z = row(401, 0.02).map((v) => v + 5); close(width(z, z.map(S)) / onceRound(r, N * b, 1), 0.95, 0.12);
  let best = 0, at = 0; for (let v = 20; v < 50; v += 0.1) if (S(v) > best) { best = S(v); at = v; } close((at - 5) / onceRound(r, b, 1), 1, 0.15); assert(best > 0.6);
});

test('ground, wall and roof of the tower in one cell; the model in three dimensions', () => {
  const pics = Array.from({ length: 14 }, (_, i) => pass(60 + 1.5 * i)), zs = Array.from({ length: 53 }, (_, i) => -4 + 0.5 * i), h = heights(pics, 12, Math.hypot(TOWER.y0, 50), zs, 60).y, top = Math.max(...h), peaks = zs.filter((_, i) => i && i < 52 && h[i] > h[i - 1] && h[i] >= h[i + 1] && h[i] > 0.35 * top); assert(peaks.length === 3, `${peaks}`); close(peaks[0], 0, 1); close(peaks[1], 10, 1); close(peaks[2], TOWER.h, 1);
  const pts = new Cloud(pics, { rows: { r0: 71, dr: 0.5, nr: 136 }, zs, from: -53, to: 53 }).all(), off = pts.filter((p) => open(p.x, p.y)).map((p) => Math.abs(p.z - ground(p.x, p.y))), wall = pts.filter((p) => p.x > 5 && p.x < 19 && Math.abs(p.y - TOWER.y0) < 1.5 && p.z > 2 && p.z < 17), roof = pts.filter((p) => p.x > 5 && p.x < 19 && p.y > 67 && p.y < 77 && Math.abs(p.z - TOWER.h) < 1.5);
  assert(pts.length > 8000 && wall.length > 150 && roof.length > 15, `${pts.length}, ${wall.length}, ${roof.length}`); assert(middle(off) < 0.3); return `${pts.length} points, ${wall.length} on the wall; the ground within ${middle(off).toFixed(2)} m`;
});

test('later: a rise is read from the angle; the hill’s rate comes out right', () => {
  const A = pass(60), B = pass(60, 1), at = (x, y) => { const z = ground(x, y), r = Math.hypot(y, 60 - z); let a = 0, b = 0; for (const i of [-1.5, -0.75, 0, 0.75, 1.5]) for (const k of [-0.9, -0.45, 0, 0.45, 0.9]) { const p = arrowOf(A, x + i, r + k, 0, 60), q = arrowOf(B, x + i, r + k, 0, 60); a += q[0] * p[0] + q[1] * p[1]; b += q[1] * p[0] - q[0] * p[1]; } return riseFrom(Math.atan2(b, a), r, z, 60, 1); };
  for (const [x, y] of [[-16, 94], [-8, 88], [46, 80], [-30, 100]]) close(at(x, y), rising(x, y), 0.03, `(${x}, ${y})`); const r = 100, z = 5, up = 0.01; close(riseFrom(2 * TAU * (distanceFrom(r, z, 60, 60) - distanceFrom(r, z, 60, 60, up)), r, z, 60, 1), up, 1e-5);
});

test('height and rate together: the pair that lines all arrows up is the true one', () => {
  const tall = [0, 13, 5, 18, 9, 1.5, 15.5, 7, 20, 3, 11, 17, 6, 14, 2, 10], pics = tall.map((h, k) => pass(60 + h, (3 * k) / 15)), zs = Array.from({ length: 53 }, (_, i) => -4 + 0.5 * i), rates = Array.from({ length: 21 }, (_, i) => -0.4 + 0.04 * i);
  for (const [x, y, z, v] of [[12, 66, 18, -0.15], [46, 80, 0, 0], [-16, 96, 14, 0.3]]) { const m = heightsAndRates(pics, x, Math.hypot(y, 60 - z), zs, rates, 60); close(m.z, z, 1, 'height'); close(m.rate, v, 0.061, 'rate'); assert(m.top > 0.85); }
  const pts = new Cloud(pics, { rows: { r0: 71, dr: 1, nr: 68 }, skip: 2, zs, rates, from: -53, to: 53, share: 0.8 }).all(), off = pts.filter((p) => open(p.x, p.y)).map((p) => Math.abs(p.rate - rising(p.x, p.y))); assert(off.length > 1200); assert(middle(off, 0.95) < 0.08, `${middle(off, 0.95)}`); return `${off.length} points of open ground, 95 in 100 within ${(100 * middle(off, 0.95)).toFixed(0)} cm a year`;
});

test('the valley: the tower’s shadow is empty, and everything is within reach', () => {
  const v = valley(); let shadow = 0; for (let i = 0; i < v.n; i++) { if (v.x[i] > 7 && v.x[i] < 17 && v.y[i] > 77 && v.y[i] < 100 && v.z[i] < 5) shadow++; const r = Math.hypot(v.y[i], 60 - v.z[i]); assert(r > 66 && r < GRID.r0 + GRID.dr * GRID.nr, `${r}`); } assert(shadow === 0, `${shadow} in the shadow`); return `${v.n} points`;
});
