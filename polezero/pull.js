// Pull a response and let the poles and zeros follow.  A system has only a few numbers in it, so a
// curve cannot be bent into any shape: the numbers are found that bring the curve closest to the
// pointer while the rest of it, and the poles and zeros, stay as near as they can to where they were
// (least squares, by Levenberg and Marquardt's method).  Nothing here touches the page.

import { systemOf, stateSpace, logAbs, kick, step, closeLoop } from './system.js';

/** The numbers that describe a system: each pair of roots as centre and squared half-distance, m +- i sqrt(q)
 *  (q < 0: two real ones), so that a pair can meet on the axis and part along it without a jump. */
function toNumbers(items, g, free) {
  const parts = [], rest = [];
  for (const kind of ['p', 'z']) {
    const mine = items.map((it, i) => ({ it, i })).filter(({ it }) => it.kind === kind);
    if (!free.includes(kind)) { rest.push(...mine.map(({ it }) => it)); continue; }
    const real = mine.filter(({ it }) => !it.pair).sort((a, b) => a.it.re - b.it.re);
    for (const { it } of mine) if (it.pair) parts.push({ kind, two: true, ids: [it.id], x: [it.re, it.im * it.im], size: Math.hypot(it.re, it.im) + 0.4 });
    for (let i = 0; i + 1 < real.length; i += 2) { const a = real[i].it, b = real[i + 1].it; parts.push({ kind, two: true, ids: [a.id, b.id], x: [(a.re + b.re) / 2, -(((b.re - a.re) / 2) ** 2)], size: Math.max(Math.abs(a.re), Math.abs(b.re)) + 0.4 }); }
    if (real.length % 2) { const a = real[real.length - 1].it; parts.push({ kind, two: false, ids: [a.id], x: [a.re], size: Math.abs(a.re) + 0.4 }); }
  }
  const x = [], unit = [];
  for (const p of parts) { x.push(...p.x); unit.push(p.size); if (p.two) unit.push(p.size * p.size); }
  if (free.includes('g')) { x.push(Math.log(Math.abs(g))); unit.push(1); }
  return { parts, rest, x: Float64Array.from(x), unit, sign: Math.sign(g) || 1, hasG: free.includes('g'), g };
}

function toItems(form, x) {
  const items = form.rest.slice(); let i = 0;
  for (const p of form.parts) {
    if (!p.two) { items.push({ kind: p.kind, pair: false, re: x[i], id: p.ids[0] }); i += 1; continue; }
    const m = x[i], q = x[i + 1]; i += 2;
    if (q > 0) items.push({ kind: p.kind, pair: true, re: m, im: Math.sqrt(q), id: p.ids[0] });
    else { const r = Math.sqrt(-q); items.push({ kind: p.kind, pair: false, re: m - r, id: p.ids[0] }, { kind: p.kind, pair: false, re: m + r, id: p.ids[1] ?? `${p.ids[0]}b` }); }
  }
  return { items, g: form.hasG ? form.sign * Math.exp(x[i]) : form.g };
}

/** Keep the roots on the plane that is drawn; and, if `side` says so, on the side of the axis they started. */
function inside(form, x, box, sides) {
  let i = 0;
  form.parts.forEach((p, k) => {
    const lo = sides && sides[k] > 0 ? 0.02 : box.left, hi = sides && sides[k] < 0 ? -0.02 : box.right;
    if (!p.two) { x[i] = Math.max(lo, Math.min(hi, x[i])); i += 1; return; }
    x[i] = Math.max(lo, Math.min(hi, x[i]));
    x[i + 1] = Math.max(-(Math.min(hi - x[i], x[i] - lo) ** 2), Math.min(box.top ** 2, x[i + 1])); i += 2;
  });
  if (form.hasG) x[i] = Math.max(-7, Math.min(7, x[i]));
}

/** The values of a curve at the places `at`.  what: 'size' (ln|H(i w)|), 'kick' or 'step' (at times); loop: the
 *  feedback gain round the system, or null for the system alone. */
export function curveAt(items, g, hold, what, at, loop = null) {
  const sys = systemOf(items, g, hold);
  if (what === 'size') return Float64Array.from(at, (w) => logAbs(sys, 0, w));
  let ss = stateSpace(items, sys.k); if (loop !== null) ss = closeLoop(ss, loop);
  const T = at[at.length - 1], N = 160, y = (what === 'kick' ? kick : step)(ss, T, N);
  return Float64Array.from(at, (t) => { const u = (t / T) * N, i = Math.min(N - 1, Math.floor(u)), f = u - i; return y[i] * (1 - f) + y[i + 1] * f; });
}

/**
 * One drag.  Make it when the pointer goes down, then call to(y) for every move: it returns the
 * new {items, g, loop, value (where the curve got to), miss (how far short, in units of scale)}.
 *   what, hold, loop: as for curveAt;  x: where along the plot it was taken;  span: [x0, x1] shown;
 *   map: from places along the plot to frequencies or times (when the axis is not even);
 *   scale: the height of the plot (in the curve's own units);
 *   free: what may move, of 'p', 'z', 'g' (the gain in front) and 'loop' (the feedback gain);
 *   box: {left, right, top} of the plane drawn;  keepSides: no root may cross the imaginary axis.
 */
export class Pull {
  constructor({ items, g, hold, loop = null, what, x, span, scale, map = (u) => u, free = ['p', 'z', 'g'], box, keepSides = what === 'size' }) {
    Object.assign(this, { hold, what, scale, box, loop, freeLoop: free.includes('loop') && loop !== null });
    this.form = toNumbers(items, g, free);
    this.sides = keepSides ? this.form.parts.map((p) => (p.x[0] <= 0 ? -1 : 1)) : null;
    const n = 26, [x0, x1] = span, reach = (x1 - x0) * 0.13;
    this.at = Float64Array.from({ length: n + 1 }, (_, i) => (i < n ? x0 + ((x1 - x0) * (i + 0.5)) / n : x1));
    this.hook = x; this.places = Float64Array.from([...this.at, x]).sort(); this.hookAt = this.places.indexOf(x);
    // The rest of the curve holds on more firmly the further it is from the pointer.
    this.weight = Float64Array.from(this.places, (u, i) => (i === this.hookAt ? 0 : 0.22 * (1 - Math.exp(-((u - x) ** 2) / (2 * reach * reach)))));
    this.places = this.places.map(map);
    this.x = this.freeLoop ? Float64Array.from([...this.form.x, Math.log(Math.max(1e-3, loop))]) : Float64Array.from(this.form.x);
    this.unit = this.freeLoop ? [...this.form.unit, 1] : this.form.unit;
    this.start = Float64Array.from(this.x);
    this.was = this.curve(this.x);
    if (what === 'size') this.was = this.was.map((v) => Math.max(v, this.was[this.hookAt] - 9));
    this.damp = 1e-2;
  }
  open(x) { const o = toItems(this.form, x); return { ...o, loop: this.freeLoop ? Math.exp(x[x.length - 1]) : this.loop }; }
  curve(x) { const o = this.open(x); return curveAt(o.items, o.g, this.hold, this.what, this.places, o.loop); }
  misses(x, y) {
    const c = this.curve(x), n = c.length, r = new Float64Array(n + x.length), squash = (v) => 1.5 * Math.tanh(v / 1.5);
    for (let i = 0; i < n; i++) r[i] = i === this.hookAt ? 4 * ((c[i] - y) / this.scale) : this.weight[i] * squash((c[i] - this.was[i]) / this.scale);
    for (let j = 0; j < x.length; j++) r[n + j] = 0.05 * ((x[j] - this.start[j]) / this.unit[j]);
    this.value = c[this.hookAt];
    return r;
  }
  to(y, rounds = 7) {
    const m = this.x.length, cost = (r) => r.reduce((s, v) => s + v * v, 0);
    let r = this.misses(this.x, y), e = cost(r);
    for (let round = 0; round < rounds; round++) {
      const J = [];
      for (let j = 0; j < m; j++) { const h = 1e-5 * this.unit[j], x = this.x.slice(); x[j] += h; const q = this.misses(x, y); J.push(q.map((v, i) => (v - r[i]) / h)); }
      const H = Array.from({ length: m }, (_, a) => Array.from({ length: m }, (_, b) => J[a].reduce((s, v, i) => s + v * J[b][i], 0))), G = J.map((c) => c.reduce((s, v, i) => s + v * r[i], 0));
      let better = false, gain = 0;
      for (let tries = 0; tries < 6 && !better; tries++) {
        const d = solve(H.map((row, a) => row.map((v, b) => (a === b ? v + this.damp / this.unit[a] ** 2 : v))), G), x = this.x.map((v, j) => v - d[j]);
        inside(this.form, x, this.box, this.sides); if (this.freeLoop) x[m - 1] = Math.max(-6.9, Math.min(6.9, x[m - 1]));
        const q = this.misses(x, y), f = cost(q);
        if (f < e) { better = true; gain = e - f; this.x = x; r = q; e = f; this.damp = Math.max(1e-7, this.damp / 6); } else this.damp = Math.min(1e3, this.damp * 5);
      }
      if (!better || gain < 1e-7 * (e + 1e-9)) break;
    }
    r = this.misses(this.x, y);
    return { ...this.open(this.x), value: this.value, miss: Math.abs(this.value - y) / this.scale };
  }
}

/** Solve a small symmetric set of equations by elimination. */
function solve(A, b) {
  const n = b.length, x = b.slice();
  for (let i = 0; i < n; i++) {
    let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j;
    [A[i], A[p]] = [A[p], A[i]]; [x[i], x[p]] = [x[p], x[i]];
    const d = A[i][i] || 1e-30;
    for (let j = i + 1; j < n; j++) { const f = A[j][i] / d; if (f) { for (let k = i; k < n; k++) A[j][k] -= f * A[i][k]; x[j] -= f * x[i]; } }
  }
  for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) x[i] -= A[i][k] * x[k]; x[i] /= A[i][i] || 1e-30; }
  return x;
}
