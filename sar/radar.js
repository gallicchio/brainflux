// Synthetic aperture radar, with nothing of the page in it.
//
// A radar flies along x at the height h over the line y = 0, and sends a pulse every few decimetres.  What
// it measures at each place is one complex number for each distance: how strong the echo from there is and
// where in its swing the wave comes back.  A thing at the distance R sends back the arrow
//
//     a exp(-4 pi i R / lambda)          (there and back is 2 R: the arrow turns once every lambda / 2).
//
// Everything after that is one trick: guess where (or how high, or how fast) a thing is, turn each arrow back
// by the angle that guess predicts, and add.  Class Record makes the measurements, class Focus does the adding.

export const C = 299792458, SPEED = 30, HEIGHT = 60, REACH = 75;            // m/s; the radar's speed (m/s), height and half the length of a pass (m)
export const NEAR = 50, FAR = 186;                                          // the distances listened to (m)
const TAU = 2 * Math.PI, DR = 0.2, NR = Math.round((FAR - NEAR) / DR) + 1, STEPS = 32;

/** Seeded random numbers: uniform in [0, 1). */
export function seeded(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Pairs of Gaussian numbers of spread 1, seeded. */
export function gaussians(n, seed = 1) {
  const u = seeded(seed), out = new Float64Array(n + 1);
  for (let i = 0; i < n; i += 2) { const r = Math.sqrt(-2 * Math.log(1 - u())), f = TAU * u(); out[i] = r * Math.cos(f); out[i + 1] = r * Math.sin(f); }
  return out;
}

const sinc = (x) => (Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));

/** The shape of one echo against distance after matching: a pulse of bandwidth B (Hz), its spectrum tapered
 *  (Hamming) to keep it from ringing.  1 at the middle; about 1.3 c / 2B wide at half its power. */
export function echoShape(d, B) { const x = (2 * B * d) / C; return sinc(x) + (0.23 / 0.54) * (sinc(x - 1) + sinc(x + 1)); }
/** How finely it tells distances (m), c / 2B. */
export const fineness = (B) => C / (2 * B);

/** The antenna, a plate D long: how strongly it sends and hears (both ways) at the angle whose sine is s. */
export const beam = (s, D, lambda) => sinc((D * s) / lambda) ** 2;
/** The sine of the angle to each side within which echoes are used: the beam's middle half, lambda / 2D. */
export const beamEdge = (D, lambda) => Math.min(0.7, lambda / (2 * D));
/** How wide the beam is on the ground at the distance R; that is also how long the radar sees a thing there. */
export const beamWidth = (R, D, lambda) => { const s = beamEdge(D, lambda); return (2 * R * s) / Math.sqrt(1 - s * s); };
/** The finest detail along the flight from a path as long as 2 R tan(theta), s = sin(theta): lambda / 4 s. */
export const finest = (s, lambda) => lambda / (4 * s);

/** The places (m) along the flight where a pulse is sent: at least two for every antenna's length. */
export function places(D, gap = 0) { const du = gap || Math.max(0.2, Math.min(1, D / 3)), half = Math.floor(REACH / du); return Float64Array.from({ length: 2 * half + 1 }, (_, i) => (i - half) * du); }

/** Lists of things that send echoes back, side by side.  rise: how fast each comes up (m a year); vx, vy: speeds (m/s). */
export function things(list) {
  list = [...list].sort((a, b) => a.x - b.x);
  const n = list.length, o = { n }; for (const k of ['x', 'y', 'z', 're', 'im', 'vx', 'vy', 'rise']) o[k] = Float64Array.from(list, (q) => q[k] || 0);
  list.forEach((q, i) => { if (q.a !== undefined) { const f = q.phase || 0; o.re[i] = q.a * Math.cos(f); o.im[i] = q.a * Math.sin(f); } });
  o.moves = o.vx.some((v) => v) || o.vy.some((v) => v); return o;
}

const COS = Float32Array.from({ length: 4097 }, (_, i) => Math.cos((TAU * i) / 4096)), SIN = Float32Array.from({ length: 4097 }, (_, i) => Math.sin((TAU * i) / 4096));

/**
 * What one pass records: a row for every place, a complex number for every DR of distance.
 * pass: {h (its height), t (when, in years), bump: (u) => [dy, dz]}.
 * p: {lambda, B, D, noise}.  Rows are worked out when first asked for.
 */
export class Record {
  constructor(items, p, pass = {}, u = places(p.D)) {
    Object.assign(this, { items, p, pass: { h: HEIGHT, t: 0, bump: null, ...pass }, u, rows: new Array(u.length).fill(null) });
    const half = Math.ceil((2.6 * C) / (2 * p.B) / DR); this.shape = Float32Array.from({ length: 2 * half + 1 }, (_, i) => echoShape((i - half) * DR, p.B)); this.half = half;
    const { h, t } = this.pass, n = items.n; this.q = Float64Array.from({ length: n }, (_, k) => items.y[k] ** 2 + (h - items.z[k] - items.rise[k] * t) ** 2);       // (distance at the nearest)^2
    this.edge = Math.min(0.98, p.lambda / p.D); this.far = items.n ? Math.sqrt(this.q.reduce((a, v) => Math.max(a, v), 0)) * (this.edge / Math.sqrt(1 - this.edge ** 2)) + (items.moves ? 30 : 0) + (this.pass.bump ? 4 : 0) : 0;     // (the beam's first dark direction; and how far along x that is)
    this.gain = Float32Array.from({ length: 513 }, (_, i) => beam((i / 512) * this.edge, p.D, p.lambda));
  }
  /** The distance from the place u to the thing k then. */
  distance(k, u) {
    const { items: o, pass: { h, t, bump } } = this, when = u / SPEED, x = o.x[k] + o.vx[k] * when, y = o.y[k] + o.vy[k] * when, [ey, ez] = bump ? bump(u) : [0, 0];
    return Math.hypot(x - u, y - ey, h + ez - o.z[k] - o.rise[k] * t);
  }
  row(i) {
    if (this.rows[i]) return this.rows[i];
    const { items: o, q, p, half, shape, edge, gain, pass } = this, u = this.u[i], a = new Float32Array(NR + 2 * half), b = new Float32Array(NR + 2 * half), turn = 2 / p.lambda, slow = o.moves || pass.bump, e2 = edge * edge;
    let k0 = 0, k1 = o.n; while (k0 < k1) { const m = (k0 + k1) >> 1; if (o.x[m] < u - this.far) k0 = m + 1; else k1 = m; }          // (they are in order of x)
    for (let k = k0; k < o.n && o.x[k] < u + this.far; k++) {
      let R, dx;
      if (slow) { R = this.distance(k, u); dx = o.x[k] + (o.vx[k] * u) / SPEED - u; if (dx * dx > e2 * R * R) continue; }
      else { dx = o.x[k] - u; const r2 = dx * dx + q[k]; if (dx * dx > e2 * r2) continue; R = Math.sqrt(r2); }
      const at = Math.round((R - NEAR) / DR) + half; if (at < 0 || at >= a.length) continue;
      const g = gain[((Math.abs(dx) / R / edge) * 512) | 0], f = R * turn, j = ((f - Math.floor(f)) * 4096) | 0, c = g * COS[j], s = -g * SIN[j];
      a[at] += c * o.re[k] - s * o.im[k]; b[at] += c * o.im[k] + s * o.re[k];
    }
    const re = new Float32Array(NR), im = new Float32Array(NR), m = shape.length;
    for (let at = 0; at < a.length; at++) { const x = a[at], y = b[at]; if (!x && !y) continue; for (let j = Math.max(0, 2 * half - at); j < m; j++) { const r = at + j - 2 * half; if (r >= NR) break; re[r] += x * shape[j]; im[r] += y * shape[j]; } }
    if (p.noise) { const g = gaussians(2 * NR, 1000 + 7919 * i + Math.round(1000 * (pass.h + 10 * pass.t))); for (let r = 0; r < NR; r++) { re[r] += p.noise * g[2 * r]; im[r] += p.noise * g[2 * r + 1]; } }
    return (this.rows[i] = { re, im });
  }
  /** The echo from the distance R in row i, between the samples. */
  at(i, R) { const { re, im } = this.row(i), f = (R - NEAR) / DR, k = Math.floor(f); if (k < 0 || k >= NR - 1) return [0, 0]; const w = f - k; return [re[k] + (re[k + 1] - re[k]) * w, im[k] + (im[k + 1] - im[k]) * w]; }
}
/** Two records of the same pass over different things, added: echoes simply add. */
export function together(a, b) { const o = Object.create(Record.prototype); Object.assign(o, { p: a.p, pass: a.pass, u: a.u, rows: new Array(a.u.length).fill(null) }); o.row = (i) => { if (o.rows[i]) return o.rows[i]; const p = a.row(i), q = b.row(i); return (o.rows[i] = { re: p.re.map((v, k) => v + q.re[k]), im: p.im.map((v, k) => v + q.im[k]) }); }; return o; }

/**
 * The arrows for one guessed place g {x, y, z, vy: guessed speed away}: what each pulse heard from the guess's
 * distance, turned back by that distance's angle.  Only from where the antenna looks at it.  {i, u, re, im}s.
 */
export function arrows(rec, g, { edge = beamEdge(rec.p.D, rec.p.lambda), path = null, from = -Infinity, to = Infinity, every = 1 } = {}) {
  const out = [], k = (2 * TAU) / rec.p.lambda;
  for (let i = 0; i < rec.u.length; i += every) {
    const u = rec.u[i]; if (u < from || u > to) continue;
    const [ey, ez] = path ? path(u) : [0, 0], y = g.y + ((g.vy || 0) * (u - g.x)) / SPEED - ey, R = Math.hypot(g.x - u, y, rec.pass.h + ez - (g.z || 0)); if (Math.abs(g.x - u) > edge * R) continue;
    const [a, b] = rec.at(i, R), c = Math.cos(k * R), s = Math.sin(k * R); out.push({ i, u, R, re: a * c - b * s, im: a * s + b * c });
  }
  return out;
}

/**
 * The adding, for every place of a picture at once.  A straight pass cannot tell two places apart that have the same x
 * and the same distance at the nearest, r = hypot(y, h - z); so the picture is kept as (x, r) and serves every height.
 * grid: {x0, dx, nx, r0, dr, nr}.  o: {edge, vy (guessed speed away), path (the flight's bumps, if known)}.  Pulses can be put in and taken out again in any order.
 */
export class Focus {
  constructor(rec, grid, o = {}) {
    const n = grid.nx * grid.nr; Object.assign(this, { rec, grid, edge: beamEdge(rec.p.D, rec.p.lambda), vy: 0, path: null, ...o, re: new Float32Array(n), im: new Float32Array(n), used: new Uint8Array(rec.u.length), count: 0 });
    // A table of each echo, already turned back, every 1/32 wavelength: a place then only has to look its distance up.
    this.inv = STEPS / rec.p.lambda; this.k0 = Math.floor(NEAR * this.inv); this.n = Math.ceil(FAR * this.inv) - this.k0; this.tr = new Float32Array(this.n + 1); this.ti = new Float32Array(this.n + 1);
    this.version = 0;
  }
  add(i, sign = 1) { if (this.used[i] === (sign > 0 ? 1 : 0)) return; this.used[i] = sign > 0 ? 1 : 0; this.count += sign; this.put(i, sign, -1, this.edge); }
  /** Use the echoes out to another sine from straight across: only the difference is added or taken away. */
  widen(edge) { if (edge === this.edge) return this; const more = edge > this.edge, a = Math.min(edge, this.edge), b = Math.max(edge, this.edge); for (let i = 0; i < this.used.length; i++) if (this.used[i]) this.put(i, more ? 1 : -1, a, b); this.edge = edge; this.version += 1; return this; }
  /** Add (sign 1) or take away (-1) the pulse i, at the places it sees at a sine above `inner` and up to `outer`. */
  put(i, sign, inner, outer) {
    this.version += 1; const { rec, grid: { x0, dx, nx, r0, dr, nr }, re, im, tr, ti, k0, n, inv } = this, { re: a, im: b } = rec.row(i), u = rec.u[i], step = 1 / (inv * DR), h = rec.pass.h, slope = (s) => s / Math.sqrt(1 - s * s);
    const [ey, ez] = this.path ? this.path(u) : [0, 0], w = this.vy / SPEED, plain = !ey && !ez && !w, tan = slope(outer), tan0 = inner < 0 ? -1 : slope(inner);
    // (Which rows of the table are needed: up to the farthest corner.)
    const top = Math.min(n, Math.ceil(((r0 + dr * nr) * Math.sqrt(1 + tan * tan) + 3) * inv) - k0), low = Math.max(0, Math.floor(((r0 - 3) * Math.sqrt(1 + Math.max(0, tan0) ** 2)) * inv) - k0);
    for (let k = low, f = ((k0 + low) / inv - NEAR) / DR; k < top; k++, f += step) {
      const j = f | 0; if (f < 0 || j >= NR - 1) { tr[k] = ti[k] = 0; continue; } const q = f - j, p = a[j] + (a[j + 1] - a[j]) * q, s = b[j] + (b[j + 1] - b[j]) * q;
      const t = (((k + k0) * 2) % STEPS) * (4096 / STEPS), c = COS[t] * sign, d = SIN[t] * sign; tr[k] = p * c - s * d; ti[k] = p * d + s * c;
    }
    for (let j = 0; j < nr; j++) {
      const R0 = r0 + dr * j, o = j * nx, c = R0 * R0, y0 = Math.sqrt(Math.max(0, c - h * h)) - ey, z2 = (h + ez) ** 2, far = R0 * tan, near = R0 * tan0;
      // The columns seen: all between -far and far, or two strips of them.
      for (let side = 0; side < (inner < 0 ? 1 : 2); side++) {
        const c0 = Math.max(0, side ? Math.floor((u + near - x0) / dx) + 1 : Math.ceil((u - far - x0) / dx)), c1 = Math.min(nx - 1, side || inner < 0 ? Math.floor((u + far - x0) / dx) : Math.ceil((u - near - x0) / dx) - 1);
        if (plain) for (let m = c0; m <= c1; m++) { const d = x0 + dx * m - u, k = ((Math.sqrt(d * d + c) * inv + 0.5) | 0) - k0; re[o + m] += tr[k]; im[o + m] += ti[k]; }
        else for (let m = c0; m <= c1; m++) { const d = x0 + dx * m - u, y = y0 - w * d, k = ((Math.sqrt(d * d + y * y + z2) * inv + 0.5) | 0) - k0; if (k >= low && k < top) { re[o + m] += tr[k]; im[o + m] += ti[k]; } }
      }
    }
  }
  /** Have just the pulses i for which want(i) holds. */
  only(want) { for (let i = 0; i < this.used.length; i++) this.add(i, want(i) ? 1 : -1); return this; }
  all() { return this.only(() => true); }
  /**
   * The finished picture, {re, im, grid}: each row turned back by 4 pi r / lambda, so that it changes slowly from row to
   * row and can be read between them.  Divided by the number of pulses that see a place.
   */
  done(out = null) {
    const { grid, re, im, rec } = this, { nx, r0, dr, nr } = grid, k = (2 * TAU) / rec.p.lambda, o = out && out.re.length === re.length ? out : { re: new Float32Array(re.length), im: new Float32Array(re.length) }, du = rec.u[1] - rec.u[0]; o.grid = grid; o.lambda = rec.p.lambda; o.h = rec.pass.h;
    for (let j = 0; j < nr; j++) { const R = r0 + dr * j, n = Math.max(1, (2 * R * this.edge) / Math.sqrt(1 - this.edge ** 2) / du), c = Math.cos(k * R) / n, s = -Math.sin(k * R) / n; for (let m = 0, q = j * nx; m < nx; m++, q++) { o.re[q] = re[q] * c - im[q] * s; o.im[q] = re[q] * s + im[q] * c; } }
    return o;
  }
}

/** A finished picture's value for the guess (x, r): what the sum is there, its arrows turned back for exactly that distance. */
export function look(pic, x, r) {
  const { x0, dx, nx, r0, dr, nr } = pic.grid, a = (x - x0) / dx, b = (r - r0) / dr, i = Math.floor(a), j = Math.floor(b); if (i < 0 || j < 0 || i >= nx - 1 || j >= nr - 1) return [0, 0];
  const u = a - i, v = b - j, q = j * nx + i, w0 = (1 - u) * (1 - v), w1 = u * (1 - v), w2 = (1 - u) * v, w3 = u * v, f = ((2 * TAU) / pic.lambda) * r;
  const p = pic.re[q] * w0 + pic.re[q + 1] * w1 + pic.re[q + nx] * w2 + pic.re[q + nx + 1] * w3, s = pic.im[q] * w0 + pic.im[q + 1] * w1 + pic.im[q + nx] * w2 + pic.im[q + nx + 1] * w3, c = Math.cos(f), d = Math.sin(f);
  return [p * c - s * d, p * d + s * c];
}

/** What the antenna makes of it without any adding: each echo put down straight ahead, at its distance.  Sizes only, on (x, r). */
export function aloneRow(rec, i, grid, out = new Float32Array(grid.nr)) { for (let j = 0; j < grid.nr; j++) { const [a, b] = rec.at(i, grid.r0 + grid.dr * j); out[j] = Math.hypot(a, b); } return out; }

/** A flight that is not straight: how far off (y, z) the radar is at u, for bumps of size a (m). */
export const bumpy = (a) => (a ? (u) => [a * 0.5 * Math.sin(u / 9 + 1), a * (0.7 * Math.sin(u / 11.5 + 0.6) + 0.45 * Math.sin(u / 5.2 + 2))] : null);
