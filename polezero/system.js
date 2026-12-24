// A linear system told by its poles and zeros, H(s) = k (s - z1)(s - z2)... / (s - p1)(s - p2)...,
// and everything the page draws of it.  Nothing here touches the page, so the tests can run it.
//
// Time is in seconds, s = sigma + i omega in 1/s and rad/s.  A real system's complex poles and
// zeros come in mirror pairs, so a system is a list of items:
//   {kind: 'p' or 'z', pair: true, re, im}   the two roots re +- i im   (im >= 0)
//   {kind: 'p' or 'z', pair: false, re}      one real root
// The responses are exact: the system is a chain of first- and second-order sections, stepped by
// the exponential of its matrix, so poles that coincide need no special care.

export const MOST = 8;                 // the most poles a system may have
const NEAR = 0.25;                     // roots nearer to s = 0 than this don't count in the level at omega = 0

/** The roots of one kind, as [re, im]. */
export function rootsOf(items, kind) {
  const out = [];
  for (const it of items) if (it.kind === kind) { if (it.pair) out.push([it.re, it.im], [it.re, -it.im]); else out.push([it.re, 0]); }
  return out;
}

/** Items from a list of roots that is closed under conjugation (near-real ones made real). */
export function itemsOf(roots, kind = 'p', tol = 1e-7) {
  const out = [];
  for (const [re, im] of roots) {
    if (Math.abs(im) <= tol * (1 + Math.abs(re))) out.push({ kind, pair: false, re });
    else if (im > 0) out.push({ kind, pair: true, re, im });
  }
  return out;
}

/**
 * The factor k in front.  hold = 'low': g is the height of the response at omega = 0 (roots close
 * to s = 0, where that height is zero or infinite, count as if they were NEAR away, so that k never
 * jumps); hold = 'high': g is k itself, which sets the first moments after a kick.
 */
export function gainOf(items, g = 1, hold = 'low') {
  if (hold === 'high') return g;
  let k = g;
  for (const [re, im] of rootsOf(items, 'p')) k *= Math.max(Math.hypot(re, im), NEAR);
  for (const [re, im] of rootsOf(items, 'z')) k /= Math.max(Math.hypot(re, im), NEAR);
  return k;
}

/** The system {poles, zeros, k} of a list of items. */
export function systemOf(items, g = 1, hold = 'low') {
  return { poles: rootsOf(items, 'p'), zeros: rootsOf(items, 'z'), k: gainOf(items, g, hold) };
}

/** ln|H| at s = x + iy: what the zeros' distances multiply and the poles' distances divide. */
export function logAbs(sys, x, y) {
  let num = sys.k * sys.k, den = 1;
  for (const z of sys.zeros) num *= (x - z[0]) ** 2 + (y - z[1]) ** 2;
  for (const p of sys.poles) den *= (x - p[0]) ** 2 + (y - p[1]) ** 2;
  return 0.5 * Math.log((num + 1e-300) / (den + 1e-300));
}

/** H at s = x + iy, as [re, im]. */
export function valueAt(sys, x, y) {
  let re = sys.k, im = 0;
  for (const z of sys.zeros) { const a = x - z[0], b = y - z[1], r = re * a - im * b; im = re * b + im * a; re = r; }
  for (const p of sys.poles) { const a = x - p[0], b = y - p[1], d = a * a + b * b + 1e-300, r = (re * a + im * b) / d; im = (im * a - re * b) / d; re = r; }
  return [re, im];
}

/** The phase of H(i omega) in radians, not wrapped: the zeros' angles less the poles'. */
export function phaseAt(sys, w) {
  let a = sys.k < 0 ? Math.PI : 0;
  for (const z of sys.zeros) a += angle(z, w);
  for (const p of sys.poles) a -= angle(p, w);
  return a;
}
/** The same in degrees, by whole turns so that at omega = 0 it is between -180 and 180: 0 for a system that
 *  answers a constant push the way it is pushed, and then running on without jumps. */
export function phaseOf(sys, w) { const a = (phaseAt(sys, 1e-7) * 180) / Math.PI; return (phaseAt(sys, Math.max(w, 1e-7)) * 180) / Math.PI - 360 * Math.round((a + 1) / 360); }
// The angle of the line from the root to i omega.  For a root on the right it is measured the other
// way round (from 180 degrees), so that pairs of real or conjugate roots add up to 0 or 360 at omega = 0.
function angle([re, im], w) { return re > 0 ? Math.PI - Math.atan2(w - im, re) : Math.atan2(w - im, -re); }

/** The furthest right any pole is: every motion dies out only if this is negative. */
export const rightmost = (poles) => poles.reduce((m, p) => Math.max(m, p[0]), -Infinity);

// ------------------------------------------------------------------ the matrix of the system

/** Roots of one kind in twos (a mirror pair, or two real ones), then a single real one if any: [b, c]
 *  for s^2 + b s + c, or [a] for s + a. */
export function factors(items, kind) {
  const out = [], real = [];
  for (const it of items) if (it.kind === kind) { if (it.pair) out.push([-2 * it.re, it.re * it.re + it.im * it.im]); else real.push(it.re); }
  real.sort((a, b) => a - b);
  for (let i = 0; i + 1 < real.length; i += 2) out.push([-(real[i] + real[i + 1]), real[i] * real[i + 1]]);
  if (real.length % 2) out.push([-real[real.length - 1]]);
  return out;
}

/** {n, A (row by row), B, C, D} with x' = A x + B u, y = C x + D u: the sections in a chain. */
export function stateSpace(items, k) {
  const P = factors(items, 'p'), Z = factors(items, 'z'), n = P.reduce((m, f) => m + f.length, 0);
  const A = new Float64Array(n * n), B = new Float64Array(n);
  if (Z.reduce((m, f) => m + f.length, 0) > n) throw new Error('more zeros than poles: no such system can be built');
  let c = new Float64Array(n), d = 1, at = 0;      // the chain's output so far: c x + d u
  P.forEach((p, i) => {
    const z = Z[i], first = p.length === 1;
    for (let j = 0; j < at; j++) A[(at + (first ? 0 : 1)) * n + j] = c[j];     // what comes in from the sections before
    B[at + (first ? 0 : 1)] = d;
    const next = new Float64Array(n);
    if (first) {
      A[at * n + at] = -p[0];
      if (z) { for (let j = 0; j < at; j++) next[j] = c[j]; next[at] = z[0] - p[0]; } else { next[at] = 1; d = 0; }
    } else {
      const [b, q] = p; A[at * n + at + 1] = 1; A[(at + 1) * n + at] = -q; A[(at + 1) * n + at + 1] = -b;
      if (!z) { next[at] = 1; d = 0; }
      else if (z.length === 1) { next[at] = z[0]; next[at + 1] = 1; d = 0; }
      else { for (let j = 0; j < at; j++) next[j] = c[j]; next[at] = z[1] - q; next[at + 1] = z[0] - b; }
    }
    c = next; at += p.length;
  });
  return { n, A, B, C: c.map((v) => k * v), D: k * d };
}

/** Close the loop round a system: what goes in is gain x (command - what comes out). */
export function closeLoop(ss, gain) {
  const { n, A, B, C, D } = ss, f = gain / (1 + gain * D), Acl = Float64Array.from(A);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) Acl[i * n + j] -= B[i] * f * C[j];
  const out = 1 / (1 + gain * D);
  return { n, A: Acl, B: B.map((v) => v * f), C: C.map((v) => v * out), D: D * f, push: B };   // (push: where a disturbance enters)
}

function mul(A, B, n, out = new Float64Array(n * n)) {
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { let s = 0; for (let l = 0; l < n; l++) s += A[i * n + l] * B[l * n + j]; out[i * n + j] = s; }
  return out;
}

/** exp(A t), by its series for a small enough step, squared up again. */
export function expm(A, n, t = 1) {
  let norm = 0;
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) s += Math.abs(A[i * n + j] * t); norm = Math.max(norm, s); }
  const q = norm > 0.25 ? Math.ceil(Math.log2(norm / 0.25)) : 0, f = t / 2 ** q;
  const M = A.map((v) => v * f); let E = new Float64Array(n * n), T = new Float64Array(n * n);
  for (let i = 0; i < n; i++) E[i * n + i] = T[i * n + i] = 1;
  for (let m = 1; m <= 10; m++) { T = mul(T, M, n); for (let i = 0; i < n * n; i++) { T[i] /= m; E[i] += T[i]; } }
  for (let i = 0; i < q; i++) E = mul(E, E, n);
  return E;
}

const HUGE = 1e12;                     // (a runaway is kept finite)
/** The row vectors C exp(A t_i), i = 0..N, one after another: the output at t_i is row i times the start. */
export function outputRows(A, C, n, T, N) {
  const E = expm(A, n, T / N), R = new Float64Array((N + 1) * n);
  R.set(C);
  for (let i = 0; i < N; i++) for (let j = 0; j < n; j++) { let s = 0; for (let l = 0; l < n; l++) s += R[i * n + l] * E[l * n + j]; R[(i + 1) * n + j] = Math.max(-HUGE, Math.min(HUGE, s)); }
  return R;
}

const along = (R, x, n, N, D = 0) => { const y = new Float64Array(N + 1); for (let i = 0; i <= N; i++) { let s = D; for (let j = 0; j < n; j++) s += R[i * n + j] * x[j]; y[i] = s; } return y; };

/** The answer to a kick (a unit impulse at t = 0) at N + 1 times from 0 to T, without the impulse
 *  D delta(t) itself, which a system with as many zeros as poles passes straight through. */
export const kick = (ss, T, N) => along(outputRows(ss.A, ss.C, ss.n, T, N), ss.B, ss.n, N);

/** The answer to an input that steps from 0 to 1 at t = 0. */
export function step(ss, T, N) {
  const { n, A, B, C, D } = ss, m = n + 1, M = new Float64Array(m * m), c = new Float64Array(m), x = new Float64Array(m);
  for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) M[i * m + j] = A[i * n + j]; M[i * m + n] = B[i]; c[i] = C[i]; }
  c[n] = D; x[n] = 1;
  return along(outputRows(M, c, m, T, N), x, m, N);
}

/** The answer to sin(w t) switched on at t = 0. */
export function tone(ss, w, T, N) {
  const { n, A, B, C, D } = ss, m = n + 2, M = new Float64Array(m * m), c = new Float64Array(m), x = new Float64Array(m);
  for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) M[i * m + j] = A[i * n + j]; M[i * m + n] = B[i]; c[i] = C[i]; }
  M[n * m + n + 1] = w; M[(n + 1) * m + n] = -w; c[n] = D; x[n + 1] = 1;       // (sin' = w cos, cos' = -w sin)
  return along(outputRows(M, c, m, T, N), x, m, N);
}

/**
 * Each pole item's own share of the answer to a kick: r e^{pt} (for a mirror pair, the two together:
 * 2 Re r e^{pt}).  The shares add up to the whole.  Poles that coincide are told apart by a hair;
 * items closer than that share one entry.  Returns [{items: [indices], amp, phase, re, im}] with
 * y(t) = amp e^{re t} cos(im t + phase), summed over the entry's terms.
 */
export function shares(items, sys) {
  const list = [], hair = 1e-4;
  items.forEach((it, index) => {
    if (it.kind !== 'p') return;
    const mine = it.pair ? (it.im > 1e-9 ? [[it.re, it.im]] : [[it.re, 0], [it.re, 0]]) : [[it.re, 0]];
    for (const p of mine) list.push({ p: [p[0], p[1]], index, twin: it.pair && it.im > 1e-9 });
  });
  const groups = [];
  list.forEach((a) => {
    const g = groups.find((q) => q.some((b) => Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]) < 5 * hair));
    if (g) { a.p[0] += hair * g.length * (g.length % 2 ? 1 : -1); g.push(a); } else groups.push([a]);
  });
  const all = list.flatMap((a) => (a.twin ? [a.p, [a.p[0], -a.p[1]]] : [a.p]));
  return groups.map((g) => ({
    items: [...new Set(g.map((a) => a.index))],
    terms: g.map((a) => {
      let re = sys.k, im = 0;
      for (const z of sys.zeros) { const x = a.p[0] - z[0], y = a.p[1] - z[1], r = re * x - im * y; im = re * y + im * x; re = r; }
      for (const q of all) if (q !== a.p) { const x = a.p[0] - q[0], y = a.p[1] - q[1], d = x * x + y * y, r = (re * x + im * y) / d; im = (im * x - re * y) / d; re = r; }
      return { amp: (a.twin ? 2 : 1) * Math.hypot(re, im), phase: Math.atan2(im, re), re: a.p[0], im: a.p[1] };
    }),
  }));
}
export function shareAt(share, t) { let y = 0; for (const m of share.terms) y += m.amp * Math.exp(Math.min(700, m.re * t)) * Math.cos(m.im * t + m.phase); return y; }

// ------------------------------------------------------------------ many copies at once

const drawn = new Map();
/** Random numbers that are the same every time (Gaussian, mean 0, spread 1); kept, so don't write into them. */
export function gaussians(count, seed = 1) {
  const had = drawn.get(seed); if (had && had.length >= count) return had.subarray(0, count);
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const n = Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, count)))), out = new Float64Array(n);      // (more than asked for: a slider often asks for a few more next)
  for (let i = 0; i < n; i += 2) { const r = Math.sqrt(-2 * Math.log(1 - u())), f = 2 * Math.PI * u(); out[i] = r * Math.cos(f); out[i + 1] = r * Math.sin(f); }
  drawn.set(seed, out); return out.subarray(0, count);
}

/**
 * The system left to itself: a chain with the same poles and no zeros, each section pulled by the one
 * before; one section is a mass on a spring (y'' + b y' + c y = 0) or, for a single pole, y' = p y.
 * W: each state's natural size (1 for a position, the section's rate for a velocity).
 */
export function freeSystem(items) {
  const P = factors(items, 'p'), n = P.reduce((m, f) => m + f.length, 0), A = new Float64Array(n * n), W = new Float64Array(n), C = new Float64Array(n);
  let at = 0, before = -1;
  for (const p of P) {
    if (p.length === 1) { A[at * n + at] = -p[0]; W[at] = 1; if (before >= 0) A[at * n + before] = Math.max(0.3, Math.abs(p[0])); }
    else {
      const rate = Math.max(0.5, Math.sqrt(Math.abs(p[1])));
      A[at * n + at + 1] = 1; A[(at + 1) * n + at] = -p[1]; A[(at + 1) * n + at + 1] = -p[0]; W[at] = 1; W[at + 1] = rate;
      if (before >= 0) A[(at + 1) * n + before] = rate * rate;
    }
    before = at; at += p.length;
  }
  if (n) C[before] = 1;
  return { n, A, C, W, out: before };
}

/**
 * count copies let go from almost the same place: positions `centre` + spread x a random number,
 * velocities spread x a random number x the natural rate.  Returns {y (count x (N + 1)), v (their
 * rates of change), mean, spread (the standard deviation the law of the random numbers gives)}.
 */
export function manyStarts(items, { count, centre, spread, T, N, seed = 3 }) {
  const { n, A, C, W, out } = freeSystem(items), R = outputRows(A, C, n, T, N), g = gaussians(count * MOST, seed);
  const Cv = new Float64Array(n); if (n) for (let j = 0; j < n; j++) Cv[j] = A[out * n + j];
  const Rv = outputRows(A, Cv, n, T, N), M = N + 1, y = new Float32Array(count * M), v = new Float32Array(count * M), mean = new Float64Array(M), sd = new Float64Array(M);
  const x = new Float64Array(n);
  for (let q = 0; q < count; q++) {
    for (let j = 0; j < n; j++) x[j] = (j === out ? centre : 0) + spread * W[j] * g[q * MOST + ((j - out + n) % n)];     // (the last section keeps its own random numbers when another is added)
    for (let i = 0; i < M; i++) { let a = 0, b = 0; for (let j = 0; j < n; j++) { a += R[i * n + j] * x[j]; b += Rv[i * n + j] * x[j]; } y[q * M + i] = a; v[q * M + i] = b; }
  }
  for (let i = 0; i < M; i++) { let s = 0; for (let j = 0; j < n; j++) s += (R[i * n + j] * W[j]) ** 2; sd[i] = spread * Math.sqrt(s); mean[i] = n ? R[i * n + out] * centre : 0; }
  return { y, v, mean, spread: sd, M, count };
}

/**
 * count copies at rest, each shaken by its own noise (white: unit power per rad/s, two-sided, as
 * N steps of constant push).  B: where the noise goes in.  The spread is exact for the stepped noise:
 * its square is the running sum of (the answer to a kick)^2.
 */
export function manyNoises(ss, { count, size = 1, T, N, seed = 11, B = ss.B }) {
  const { n, A, C, D } = ss, M = N + 1, dt = T / N, m = n + 1, G = new Float64Array(m * m), y = new Float32Array(count * M), sd = new Float64Array(M);
  for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) G[i * m + j] = A[i * n + j]; G[i * m + n] = B[i]; }
  const E = expm(G, m, dt), noise = gaussians(count * M, seed), s = size / Math.sqrt(dt);
  let x = new Float64Array(n), x2 = new Float64Array(n);
  for (let q = 0; q < count; q++) {
    x.fill(0);
    for (let i = 0; i < M; i++) {
      const w = s * noise[q * M + i]; let o = D * (i ? w : 0); for (let j = 0; j < n; j++) o += C[j] * x[j]; y[q * M + i] = o;
      for (let a = 0; a < n; a++) { let r = E[a * m + n] * w; for (let j = 0; j < n; j++) r += E[a * m + j] * x[j]; x2[a] = Math.max(-HUGE, Math.min(HUGE, r)); }
      [x, x2] = [x2, x];
    }
  }
  let v = new Float64Array(n), v2 = new Float64Array(n), sum = 0; for (let a = 0; a < n; a++) v[a] = E[a * m + n];
  for (let i = 1; i < M; i++) {
    let o = 0; for (let j = 0; j < n; j++) o += C[j] * v[j]; sum += (s * o) ** 2; sd[i] = Math.sqrt(sum + (D * s) ** 2);
    for (let a = 0; a < n; a++) { let r = 0; for (let j = 0; j < n; j++) r += E[a * m + j] * v[j]; v2[a] = Math.max(-HUGE, Math.min(HUGE, r)); } [v, v2] = [v2, v];
  }
  return { y, spread: sd, M, count, one: noise.subarray(0, M) };
}

/** The standard deviation over the copies at each time, as measured. */
export function measuredSpread({ y, M, count }) {
  const out = new Float64Array(M);
  for (let i = 0; i < M; i++) { let a = 0, b = 0; for (let q = 0; q < count; q++) { const v = y[q * M + i]; a += v; b += v * v; } out[i] = Math.sqrt(Math.max(0, b / count - (a / count) ** 2)); }
  return out;
}

// ------------------------------------------------------------------ feedback

/** The coefficients of the product of (s - r), highest power first (real: the roots come in mirror pairs). */
export function polyOf(roots) {
  let c = [[1, 0]];
  for (const [x, y] of roots) { const d = [...c, [0, 0]]; for (let i = 0; i < c.length; i++) { d[i + 1] = [d[i + 1][0] - (c[i][0] * x - c[i][1] * y), d[i + 1][1] - (c[i][0] * y + c[i][1] * x)]; } c = d; }
  return Float64Array.from(c, (v) => v[0]);
}

/** All the roots of a real polynomial (highest power first), from a guess or from scratch: Aberth's
 *  method, every root pushed off by the others.  Returned as mirror pairs and real roots. */
export function polyRoots(coef, guess = null) {
  const n = coef.length - 1, c = Float64Array.from(coef, (v) => v / coef[0]); let size = 0;
  for (let i = 1; i <= n; i++) size = Math.max(size, 2 * Math.abs(c[i]) ** (1 / i));
  const z = guess && guess.length === n ? guess.map((r, i) => [r[0] + 1e-9 * (i + 1), r[1] + 1e-9 * (i % 3)]) : Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n + 0.4; return [0.6 * size * Math.cos(a), 0.6 * size * Math.sin(a)]; });
  for (let it = 0; it < 80; it++) {
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const [x, y] = z[i]; let pr = 1, pi = 0, dr = 0, di = 0;
      for (let j = 1; j <= n; j++) { const ar = dr * x - di * y + pr; di = dr * y + di * x + pi; dr = ar; const br = pr * x - pi * y + c[j]; pi = pr * y + pi * x; pr = br; }
      if (pr === 0 && pi === 0) continue;
      // Newton's step w = P / P', then w / (1 - w sum 1/(z - others)): written with P'/P so that P' = 0 does no harm.
      const m = pr * pr + pi * pi; let qr = (dr * pr + di * pi) / m, qi = (di * pr - dr * pi) / m;
      for (let j = 0; j < n; j++) if (j !== i) { const a = x - z[j][0], b = y - z[j][1], d = a * a + b * b + 1e-60; qr -= a / d; qi += b / d; }
      const d = qr * qr + qi * qi; if (!(d > 0)) continue;
      const sx = qr / d, sy = -qi / d; z[i] = [x - sx, y - sy]; worst = Math.max(worst, Math.hypot(sx, sy) / (1 + Math.hypot(x, y)));
    }
    if (worst < 1e-13) break;
  }
  return mirrored(z);
}

// Make a set of computed roots exactly mirror-symmetric: each root with the one nearest to its mirror image.
function mirrored(z) {
  const left = z.map((r) => [r[0], r[1]]), out = [];
  left.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  while (left.length) {
    const a = left.shift(); let best = -1, near = Infinity;
    left.forEach((b, i) => { const d = Math.hypot(a[0] - b[0], a[1] + b[1]); if (d < near) { near = d; best = i; } });
    if (best >= 0 && near < 2 * Math.abs(a[1])) { const b = left.splice(best, 1)[0], x = (a[0] + b[0]) / 2, y = Math.abs(a[1] - b[1]) / 2; if (y < 1e-7 * (1 + Math.abs(x))) out.push([a[0], 0], [b[0], 0]); else out.push([x, y], [x, -y]); } else out.push([a[0], 0]);
  }
  return out;
}

/** The poles of gain H / (1 + gain H): where (s - p1)... + gain k (s - z1)... = 0. */
export function closedPoles(sys, gain, guess = null) {
  const d = polyOf(sys.poles), num = polyOf(sys.zeros), off = d.length - num.length;
  for (let i = 0; i < num.length; i++) d[i + off] += gain * sys.k * num[i];
  return polyRoots(d, guess);
}

/**
 * The tracks the closed loop's poles run along as the gain goes from 0 to `most`: {gains, at (one
 * list of poles per gain, each pole in the same place in the list all the way)}.  Steps are cut
 * finer where a pole moves far in one.
 */
export function tracks(sys, { least = 1e-3, most = 1e4, first = 90, far = 0.07 } = {}) {
  const start = sys.poles.map((p) => [p[0], p[1]]), gains = [0], at = [start];
  const match = (from, to) => { const rest = to.slice(); return from.map((a) => { let b = 0, d = Infinity; rest.forEach((r, i) => { const e = Math.hypot(r[0] - a[0], r[1] - a[1]); if (e < d) { d = e; b = i; } }); return rest.splice(b, 1)[0]; }); };
  const go = (from, g0, g1, depth) => {
    const to = match(from, closedPoles(sys, g1, from)), size = Math.max(...to.map((r, i) => Math.hypot(r[0] - from[i][0], r[1] - from[i][1]) / (1 + 0.25 * Math.hypot(r[0], r[1]))));
    if (size > far && depth < 16) { const mid = g0 > 0 ? Math.sqrt(g0 * g1) : g1 / 2; return go(go(from, g0, mid, depth + 1), mid, g1, depth + 1); }
    gains.push(g1); at.push(to); return to;
  };
  let now = start, g = 0;
  for (let i = 0; i <= first; i++) { const next = least * (most / least) ** (i / first); now = go(now, g, next, 0); g = next; if (Math.min(...now.map((r) => Math.hypot(r[0], r[1]))) > 1e4) break; }
  return { gains, at };
}

/**
 * The gains at which a closed-loop pole crosses the imaginary axis, or comes to it to stay (as when 1/(s^2 - a^2)
 * is held by gain alone): [{gain, w, out: true if it leaves the left half}].  "On the axis" is a narrow band, for
 * a pole that runs along it is to one side or the other only by rounding.
 */
export function crossings(sys, track) {
  const found = [], side = (p) => (Math.abs(p[0]) < 1e-6 * (1 + Math.hypot(p[0], p[1])) ? 0 : Math.sign(p[0])), n = track.gains.length;
  for (let j = 0; j < track.at[0].length; j++) {
    let from = side(track.at[0][j]), mark = null;               // the side it was last on, and where it came to the axis
    for (let i = 1; i < n; i++) {
      const a = track.at[i - 1][j], b = track.at[i][j], sa = side(a), sb = side(b); if (sb === sa) continue;
      if (sa === 0) { if (sb === from && mark) found.splice(found.indexOf(mark), 1); mark = null; from = sb; continue; }   // only touched it; or left it
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], off = (z) => Math.hypot(z[0] - mid[0], z[1] - mid[1]), past = sb === 0 ? (p) => side(p) !== sa : (p) => p[0] < 0 !== sa < 0;
      let g0 = track.gains[i - 1], g1 = track.gains[i], p = b;
      for (let it = 0; it < 40; it++) { const m = (g0 + g1) / 2, z = closedPoles(sys, m, track.at[i - 1]).reduce((q, r) => (off(r) < off(q) ? r : q)); if (past(z)) { g1 = m; p = z; } else g0 = m; }
      mark = { gain: g1, w: Math.abs(p[1]), out: sa < 0 }; found.push(mark); from = sb === 0 ? sa : sb; if (sb !== 0) mark = null;
    }
  }
  // Mirror images cross together; where two meet on the axis from both sides, it was unstable until then.
  const once = []; for (const f of found.sort((a, b) => a.gain - b.gain)) { const o = once.find((q) => Math.abs(q.gain / f.gain - 1) < 1e-6 && Math.abs(q.w - f.w) < 1e-3); if (o) o.out = o.out && f.out; else once.push(f); }
  return once;
}

/**
 * How far the loop is from ringing for ever: where the trip round it, gain H(i w), is of size 1
 * ({w, phase: degrees short of a half turn late}) and where it is a half turn late ({w, size}).
 */
export function margins(sys, gain, wmax = 200, n = 1500) {
  let size = null, turn = null, last = null;
  for (let i = 0; i <= n; i++) {
    const w = 1e-3 * (wmax / 1e-3) ** (i / n), [re, im] = valueAt(sys, 0, w), a = { w, re: re * gain, im: im * gain };
    if (last) {
      const f = (h) => { let lo = last.w, hi = w; const s0 = h(last) < 0; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2, [x, y] = valueAt(sys, 0, m); if ((h({ re: x * gain, im: y * gain }) < 0) === s0) lo = m; else hi = m; } return (lo + hi) / 2; };
      const big = (q) => Math.hypot(q.re, q.im) - 1, cross = (q) => q.im;
      if ((big(last) < 0) !== (big(a) < 0)) { const x = f(big), [r, j] = valueAt(sys, 0, x), ph = 180 + (Math.atan2(j * gain, r * gain) * 180) / Math.PI, deg = ph > 180 ? ph - 360 : ph; if (!size || Math.abs(deg) < Math.abs(size.phase)) size = { w: x, phase: deg }; }
      if ((last.im < 0) !== (a.im < 0) && last.re < 0 && a.re < 0 && Math.abs(last.im - a.im) < 1e3) { const x = f(cross), r = -valueAt(sys, 0, x)[0] * gain; if (!turn || Math.abs(Math.log(r)) < Math.abs(Math.log(turn.size))) turn = { w: x, size: r }; }
    }
    last = a;
  }
  return { size, turn };
}
