import { test, assert, close } from './harness.js';
import * as S from '../polezero/system.js';
import { Pull, curveAt } from '../polezero/pull.js';
import { Range, extent, heap } from '../polezero/plots.js';

let id = 0;
const P = (re, im) => (im === undefined ? { kind: 'p', pair: false, re, id: ++id } : { kind: 'p', pair: true, re, im, id: ++id }), Z = (re, im) => ({ ...P(re, im), kind: 'z' });
const space = (items, k = 1) => S.stateSpace(items, k), worst = (a, f) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - f(i))); return m; };
const T = 10, N = 200, t = (i) => (i * T) / N;
const MIXED = [P(-0.5, 3), P(-1), P(-2.2), P(-0.3, 5), Z(0, 2), Z(-3), Z(1)];

test('a kick and a step on one pair of poles, one pole, and poles on one spot, against closed forms', () => {
  const pair = space([P(-0.5, 3)]);
  close(worst(S.kick(pair, T, N), (i) => (Math.exp(-0.5 * t(i)) * Math.sin(3 * t(i))) / 3), 0, 1e-13);
  close(worst(S.step(pair, T, N), (i) => (1 - Math.exp(-0.5 * t(i)) * (Math.cos(3 * t(i)) + (0.5 / 3) * Math.sin(3 * t(i)))) / 9.25), 0, 1e-13);
  close(worst(S.kick(space([P(0.3)], 2), T, N), (i) => 2 * Math.exp(0.3 * t(i))), 0, 1e-11, 'a growing one');
  let refused = false; try { space([P(-1), Z(-2), Z(-3)]); } catch { refused = true; } assert(refused, 'more zeros than poles: refused');
  close(worst(S.kick(space([P(-1), P(-1)]), T, N), (i) => t(i) * Math.exp(-t(i))), 0, 1e-13, 'two on one spot: t e^-t');
  close(worst(S.kick(space([P(-1), P(-1), P(-1)]), T, N), (i) => (t(i) ** 2 / 2) * Math.exp(-t(i))), 0, 1e-13, 'three');
  close(worst(S.kick(space([P(0), P(0)]), T, N), (i) => t(i)), 0, 1e-12, 'two at zero: a free body drifts off');
  // s / (s + 1): the step's jump leaks away.
  close(worst(S.step(space([P(-1), Z(0)]), T, N), (i) => Math.exp(-t(i))), 0, 1e-13);
});

test('the kick’s answer is the frequency response turned into time: the Fourier integral, done by brute force', () => {
  const items = [P(-0.5, 3), P(-1), P(-2.2), Z(0.5, 2)], sys = S.systemOf(items, 1, 'high'), h = S.kick(space(items), T, N);
  // (H falls off as 1/w^2 here: what is beyond W is of size 1/W.)
  const W = 4000, dw = 0.02; let m = 0;
  for (const i of [20, 57, 121]) { let s = 0; for (let w = dw / 2; w < W; w += dw) { const [a, b] = S.valueAt(sys, 0, w); s += (a * Math.cos(w * t(i)) - b * Math.sin(w * t(i))) * dw; } m = Math.max(m, Math.abs(s / Math.PI - h[i])); }
  close(m, 0, 2e-4); return `differs by ${m.toExponential(1)}`;
});

test('the step’s answer is the running sum of the kick’s, and settles at H(0)', () => {
  for (const items of [MIXED, [...MIXED.slice(0, 6), Z(-1, 1), Z(-0.6)]]) {
    const sys = S.systemOf(items, 1.7, 'low'), ss = space(items, sys.k), n = 8000, h = S.kick(ss, T, n), y = S.step(ss, T, n); let sum = ss.D, m = 0;
    for (let i = 1; i <= n; i++) { sum += ((h[i] + h[i - 1]) / 2) * (T / n); m = Math.max(m, Math.abs(sum - y[i])); }
    close(m / Math.max(...y.map(Math.abs)), 0, 2e-5, 'running sum'); close(S.step(ss, 90, 90)[90], S.valueAt(sys, 0, 0)[0], 1e-9, 'H(0)'); close(Math.abs(S.valueAt(sys, 0, 0)[0]), 1.7, 1e-12, 'which is the level asked for');
  }
});

test('a tone comes out with the size and phase read off the plane; at a zero nothing comes out', () => {
  const sys = S.systemOf(MIXED, 1, 'low'), ss = space(MIXED, sys.k);
  for (const w of [0.7, 2.6, 5]) { const y = S.tone(ss, w, 60, 6000), [a, b] = S.valueAt(sys, 0, w); for (const i of [5500, 5777, 6000]) { const u = w * i * 0.01; close(y[i], a * Math.sin(u) + b * Math.cos(u), 1e-6, `w = ${w}`); } close(Math.log(Math.hypot(a, b)), S.logAbs(sys, 0, w), 1e-12); const d = S.phaseAt(sys, w) - Math.atan2(b, a); close(d / (2 * Math.PI), Math.round(d / (2 * Math.PI)), 1e-9, 'phase'); }
  close(S.tone(ss, 2, 60, 600)[600], 0, 1e-6, 'the zero at 2i');
});

test('each pole’s share: they add up to the whole, also when poles sit on one spot; a zero on a pole silences it', () => {
  for (const items of [MIXED, [P(-1), P(-1), P(-0.5, 2)], [P(-0.4, 3), P(-0.4, 3), Z(-1)], [P(-0.7, 0), P(-2)]]) {
    const sys = S.systemOf(items, 1, 'low'), h = S.kick(space(items, sys.k), T, N), all = S.shares(items, sys), top = Math.max(...h.map(Math.abs));
    close(worst(h, (i) => all.reduce((s, q) => s + S.shareAt(q, t(i)), 0)) / top, 0, 2e-3);
    assert(all.flatMap((q) => q.items).length === items.filter((q) => q.kind === 'p').length, 'every pole is in one share');
  }
  const items = [P(-0.25, 3), P(-1.5), Z(-0.25, 3)], q = S.shares(items, S.systemOf(items)); close(q.find((a) => a.items[0] === 0).terms[0].amp, 0, 1e-9);
});

test('mirror images: an all-pass filter has size 1 everywhere, and a phase that runs once round', () => {
  const sys = S.systemOf([P(-0.7, 2.5), Z(0.7, 2.5)], 1, 'high');
  for (const w of [0, 1, 2.5, 7, 40]) close(S.logAbs(sys, 0, w), 0, 1e-12);
  close(S.phaseOf(sys, 0), 0, 1e-3); close(S.phaseOf(sys, 1e6), -360, 1e-3); close(S.phaseOf(sys, 2.5), -2 * (90 + 90 - (Math.atan2(0.7, 5) * 180) / Math.PI) + 2 * 90 + 0, 1e-6, 'at the pole’s own frequency');
  close(S.phaseOf(S.systemOf([P(0), P(-1)], 1, 'high'), 1), -135, 1e-6, 'a motor'); close(S.phaseOf(S.systemOf([P(-1.3, 1.1), Z(1)], -1), 1e-5), 0, 1e-2, 'the wrong way first: pushes the right way in the end');
});

test('the factor in front never jumps as a zero is dragged through s = 0', () => {
  let last = null; for (let x = -1; x <= 1; x += 0.01) { const k = S.gainOf([P(-1), P(-2), Z(x)], 1, 'low'); if (last !== null) assert(Math.abs(k / last - 1) < 0.05, `at ${x}`); last = k; }
  close(S.gainOf([P(-1), P(-2), Z(-4)], 3, 'low'), 1.5, 1e-12); close(S.gainOf([P(-1), Z(-4)], 3, 'high'), 3, 0);
});

test('roots of a polynomial: found again from its coefficients, double ones too', () => {
  const g = S.gaussians(60, 5); let m = 0;
  for (let q = 0; q < 10; q++) {
    const roots = S.rootsOf([P(-1 + g[6 * q], 0.3 + Math.abs(3 * g[6 * q + 1])), P(-2 + g[6 * q + 2], 0.3 + Math.abs(3 * g[6 * q + 3])), P(2 * g[6 * q + 4]), P(3 * g[6 * q + 5])], 'p'), found = S.polyRoots(S.polyOf(roots));
    for (const r of roots) m = Math.max(m, Math.min(...found.map((f) => Math.hypot(f[0] - r[0], f[1] - r[1]))));
  }
  close(m, 0, 1e-8); for (const r of S.polyRoots([1, 4, 5, 2])) close((r[0] + 1) ** 2 * (r[0] + 2), 0, 1e-9, '(s + 1)^2 (s + 2)');
  return `at most ${m.toExponential(1)} off`;
});

test('feedback: the closed loop’s poles solve 1 + K H = 0; its tracks run from the poles to the zeros', () => {
  const items = [P(1.2), P(-1.2), P(-3), Z(-2)], sys = S.systemOf(items, 1, 'high');
  for (const K of [0.5, 7]) for (const p of S.closedPoles(sys, K)) { const [a, b] = S.valueAt(sys, p[0], p[1]); close(Math.hypot(1 + K * a, K * b), 0, 1e-8); }
  const tr = S.tracks(sys); tr.at[0].forEach((p, i) => close(Math.hypot(p[0] - sys.poles[i][0], p[1] - sys.poles[i][1]), 0, 0));
  assert(tr.at[tr.at.length - 1].some((p) => Math.hypot(p[0] + 2, p[1]) < 0.01), 'one ends on the zero');
  for (const at of tr.at) close(at.reduce((s, p) => s + p[0], 0), -3, 1e-6 * (1 + Math.max(...at.map((p) => Math.abs(p[1])))), 'two more poles than zeros: their sum stays');
  for (let i = 1; i < tr.at.length; i++) tr.at[i].forEach((p, j) => assert(Math.hypot(p[0] - tr.at[i - 1][j][0], p[1] - tr.at[i - 1][j][1]) < 0.25 * (1 + Math.hypot(...p)), 'no jumps'));
});

test('feedback: where the tracks cross the line, and the margins, against closed forms', () => {
  for (const [a, b] of [[1, 3], [0.5, 2]]) { const sys = S.systemOf([P(0), P(-a), P(-b)], 1, 'high'), c = S.crossings(sys, S.tracks(sys)); assert(c.length === 1 && c[0].out); close(c[0].gain, a * b * (a + b), 1e-6); close(c[0].w, Math.sqrt(a * b), 1e-6); close(S.margins(sys, 1).turn.size, 1 / (a * b * (a + b)), 1e-6, 'gain margin'); }
  const w = Math.sqrt((Math.sqrt(5) - 1) / 2), m = S.margins(S.systemOf([P(0), P(-1)], 1, 'high'), 1); close(m.size.w, w, 1e-6); close(m.size.phase, 90 - (Math.atan(w) * 180) / Math.PI, 1e-5, 'phase margin'); assert(!m.turn, 'never half a turn late');
  const broom = S.systemOf([P(1.2), P(-1.2), Z(-2)], 1, 'high'), c = S.crossings(broom, S.tracks(broom)); assert(c.length === 1 && !c[0].out); close(c[0].gain, 0.72, 1e-6, 'a broom needs K > 0.72');
  // By gain alone its poles meet at 0 and then run along the line: one mark, not one for every rounding error.
  const alone = S.systemOf([P(1.2), P(-1.2)], 1, 'high'), d = S.crossings(alone, S.tracks(alone)); assert(d.length === 1 && !d[0].out, `${d.length} marks`); close(d[0].gain, 1.44, 1e-6); close(d[0].w, 0, 1e-3);
  for (const items of [[P(0), P(0)], [P(0, 2)], [P(0), P(-1)]]) { const q = S.systemOf(items, 1, 'high'); assert(S.crossings(q, S.tracks(q)).length === 0, 'starting on the line is not a crossing'); }
  // The shower: a delay of 2 s by its stand-in, against the exact K = pi / 4.
  const R3 = Math.sqrt(3) / 2, shower = S.systemOf([P(0), P(-1.5, R3), Z(1.5, R3)], 1, 'high'), k = S.crossings(shower, S.tracks(shower)).find((q) => q.out).gain; close(k, Math.PI / 4, 0.01);
  for (const u of [0.3, 0.8, 1.5]) close(S.phaseAt(shower, u) - S.phaseAt(shower, 1e-9), -2 * u, 0.02 + 0.03 * u ** 5, `late by 2 s at w = ${u}`);
  return `the shower goes at K = ${k.toFixed(3)}`;
});

test('the closed loop’s answers, stepped with its own matrix, are those of the system with the closed loop’s poles', () => {
  for (const [items, K] of [[[P(0), P(-1)], 2.5], [[P(1.2), P(-1.2), Z(-2)], 3], [[P(-1), P(-2), Z(-0.5, 1)], 1.4]]) {
    const sys = S.systemOf(items, 1, 'high'), cl = S.closeLoop(S.stateSpace(items, 1), K), lead = items.filter((q) => q.kind === 'z' && q.pair).length ? K / (1 + K) : K;
    const direct = S.stateSpace([...S.itemsOf(S.closedPoles(sys, K)), ...items.filter((q) => q.kind === 'z')], lead), a = S.step(cl, T, N), b = S.step(direct, T, N); close(worst(a, (i) => b[i]), 0, 1e-7);
  }
  close(S.step(S.closeLoop(S.stateSpace([P(-1)], 1), 4), 20, 20)[20], 0.8, 1e-12, 'no pole at zero: it stops short, at K/(1 + K)');
});

test('a hundred starts: each copy obeys the equation; the cloud’s width follows the law, and the rightmost pole', () => {
  const o = { count: 400, centre: 1, spread: 0.2, T, N }, c = S.manyStarts([P(-0.25, 2.5)], o), f = S.manyStarts([P(-0.25, 2.5)], { ...o, N: 4000 });
  let m = 0; for (const q of [0, 77]) for (let i = 5; i < 3995; i += 90) { const c = f, M = f.M, dt = T / 4000; const y = c.y[q * M + i], v = c.v[q * M + i], a = (c.v[q * M + i + 1] - c.v[q * M + i - 1]) / (2 * dt); m = Math.max(m, Math.abs(a + 0.5 * v + 6.3125 * y)); } close(m, 0, 2e-4, 'y" + b y\' + c y = 0');
  const seen = S.measuredSpread(c); for (const i of [0, 60, 200]) close(seen[i] / c.spread[i], 1, 0.12, 'as wide as the law says');
  const hill = S.manyStarts([P(-1.4), P(0.7)], { ...o, centre: 0, spread: 0.02 }); close(Math.log(hill.spread[N] / hill.spread[N / 2]) / (T / 2), 0.7, 1e-3, 'grows at the rate of the pole on the right');
  assert(S.manyStarts([P(-0.25, 2.5), Z(1)], o).y.every((v, i) => v === c.y[i]), 'zeros make no difference');
  const line = S.manyStarts([P(0, 2.5)], o).spread; close(Math.min(...line) / Math.max(...line), 1, 0.01, 'on the line it keeps its width');
});

test('noise: the cloud’s width squared is the running sum of the kick’s answer squared', () => {
  const o = { count: 400, T, N }, one = S.manyNoises(space([P(-0.4)]), o); for (const i of [20, 100, 200]) close(one.spread[i] ** 2 / ((1 - Math.exp(-0.8 * t(i))) / 0.8), 1, 2e-3, 'one pole');
  const walk = S.manyNoises(space([P(0)]), o); for (const i of [50, 200]) close(walk.spread[i], Math.sqrt(t(i)), 1e-9, 'a walk: the square root of the time');
  const pair = S.manyNoises(space([P(-0.35, 2.5)]), { ...o, T: 40, N: 1600 }), b = 0.7, c = 0.35 ** 2 + 6.25; close(pair.spread[1600] ** 2 / (1 / (2 * b * c)), 1, 2e-3, '1/(2 b c)');
  const seen = S.measuredSpread(pair); close(seen[1600] / pair.spread[1600], 1, 0.12);
  const g = S.gaussians(20000, 9), mean = g.reduce((a, v) => a + v, 0) / 20000, v = g.reduce((a, x) => a + x * x, 0) / 20000; close(mean, 0, 0.02); close(v, 1, 0.03); assert(S.gaussians(10, 9).every((x, i) => x === g[i]), 'the same every time');
});

const BOX = { left: -5.5, right: 2, top: 5 }, SPAN = [0, 5], SCALE = 7;
const pull = (o) => new Pull({ g: 1, hold: 'low', span: SPAN, scale: SCALE, box: BOX, ...o });
test('pulling a curve: it comes to the pointer, the rest stays near, and the poles say why', () => {
  const bell = [P(-0.4, 3)], a = pull({ items: bell, what: 'size', x: 3 }), y0 = a.was[a.hookAt]; let r; for (let i = 1; i <= 10; i++) r = a.to(y0 + (Math.LN2 * i) / 10);
  assert(r.miss < 1e-3); close(r.items[0].re, -0.2, 0.02, 'twice as high: half as far from the line'); close(r.items[0].im, 3, 0.05); assert(r.items[0].id === bell[0].id);
  const flat = [P(-1.148, 2.772), P(-2.772, 1.148)], b = pull({ items: flat, what: 'size', x: 2.9 }); r = b.to(b.was[b.hookAt] + 0.8); const was = curveAt(flat, 1, 'low', 'size', [0.2, 0.8]), now = curveAt(r.items, r.g, 'low', 'size', [0.2, 0.8]); assert(r.miss < 1e-3); close(now[0], was[0], 0.1, 'far off, little changes'); close(now[1], was[1], 0.12);
  const late = pull({ items: bell, what: 'kick', x: 9.4, span: [0, 15], scale: 5 }); r = late.to(3); assert(r.items[0].re > -0.1, `a late dot pulled up: the pole goes to the line (${r.items[0].re.toFixed(3)})`);
});

test('pulling a curve: pairs meet and part on the axis; nothing leaves the plane or, by size alone, crosses the line', () => {
  const two = [P(-1), P(-2)], a = pull({ items: two, what: 'step', x: 2, span: [0, 8], scale: 1.5 }), y0 = a.was[a.hookAt]; let r; for (const f of [0.3, 0.6, 1, 1]) r = a.to(y0 + 0.4 * f); assert(r.miss < 1e-3 && r.items.length === 1 && r.items[0].pair, 'two real poles became a pair');
  const b = pull({ items: [P(-1, 0.3)], what: 'step', x: 3, span: [0, 8], scale: 1.5 }), y1 = b.was[b.hookAt]; let q; for (const f of [0.3, 0.6, 1, 1]) q = b.to(y1 - 0.15 * f); assert(q.miss < 1e-2 && q.items.length === 2 && !q.items[0].pair, 'and a pair became two real ones'); assert(new Set(q.items.map((v) => v.id)).size === 2);
  for (const dy of [6, -6]) for (const x of [0.5, 3, 4.5]) { const items = [P(-0.4, 3), P(-1), Z(0.5, 2)], o = pull({ items, what: 'size', x }).to(dy); for (const it of o.items) { assert(it.re >= BOX.left - 1e-9 && it.re <= BOX.right + 1e-9 && (it.im || 0) <= BOX.top + 1e-9, 'on the plane'); assert(it.kind === 'p' ? it.re < 0 : it.re > 0, 'on its own side'); } }
});

test('pulling the closed loop’s answer moves only the gain and the zeros', () => {
  const items = [P(0), P(-1), Z(-2)], a = new Pull({ items, g: 1, hold: 'high', what: 'step', loop: 1, x: 1, span: [0, 12], scale: 1.5, free: ['z', 'loop'], box: BOX }), r = a.to(a.was[a.hookAt] + 0.15);
  assert(r.miss < 1e-2 && r.loop > 1, `K went to ${r.loop.toFixed(2)}`); assert(r.items.filter((q) => q.kind === 'p').every((q, i) => q.re === items[i].re), 'the poles are the system’s own'); assert(r.g === 1);
});

test('the graphs’ ranges: round numbers, still while the curve fits, and a runaway does not flatten the rest', () => {
  const r = new Range(); r.fit(-0.4, 1.3); assert(r.hi === 1.5 && r.lo === -0.5, `${r.lo} to ${r.hi}`); r.fit(-0.3, 1.45); assert(r.hi === 1.5); r.fit(0, 0.2); assert(r.hi <= 0.25 && r.lo === 0);
  const y = Float64Array.from({ length: 101 }, (_, i) => Math.exp(0.3 * i)); const [lo, hi] = extent([y]); assert(lo === 0 && hi < 0.01 * y[100] && hi > y[20]);
});

test('the heap of see-through curves looks as the canvas would stroke it', () => {
  const w = 300, h = 160, M = 301, count = 12, hues = Array.from({ length: count }, (_, q) => (q % 2 ? 'rgb(222,106,0)' : 'rgb(20,104,200)')), y = new Float32Array(count * M); const g = S.gaussians(2 * count, 21);
  for (let q = 0; q < count; q++) for (let i = 0; i < M; i++) y[q * M + i] = (1 + 0.3 * g[2 * q]) * Math.exp(-i / 200) * Math.cos(i / 9 + 0.4 * g[2 * q + 1]);
  const a = heap({ y, count, M, hues, w, h, lw: 1.3, alpha: 0.4, Y0: 80, Y1: -40 }).data, cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), ctx = cv.getContext('2d'); ctx.globalAlpha = 0.4; ctx.lineWidth = 1.3; ctx.lineJoin = 'round';
  for (let q = 0; q < count; q++) { ctx.strokeStyle = hues[q]; ctx.beginPath(); for (let i = 0; i < M; i++) ctx.lineTo((i * w) / (M - 1), 80 - 40 * y[q * M + i]); ctx.stroke(); }
  const b = ctx.getImageData(0, 0, w, h).data; let paint = 0, ref = 0, off = 0;
  // Blocks of 5 x 5: what the eye sees of it.
  for (let v = 0; v < h; v += 5) for (let u = 0; u < w; u += 5) { let p = 0, r = 0; for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) { const k = 4 * ((v + j) * w + u + i); p += a[k + 3]; r += b[k + 3]; } paint += p; ref += r; off += (p - r) ** 2; }
  close(paint / ref, 1, 0.05, 'as much paint'); const rms = Math.sqrt(off / ((w * h) / 25)) / (25 * 255); close(rms, 0, 0.02, 'in the same places');
  const one = heap({ y: new Float32Array(2), count: 1, M: 2, hues: ['rgb(10,20,30)'], w: 4, h: 9, lw: 1, alpha: 1, Y0: 4.5, Y1: 1 }).data; assert(one[4 * (4 * 4 + 1)] === 10 && one[4 * (4 * 4 + 1) + 3] === 255 && one[4 * (3 * 4 + 1) + 3] === 0, 'a level line on a row fills that row');
  return `paint ${(paint / ref).toFixed(3)}, rms ${rms.toFixed(4)}`;
});
