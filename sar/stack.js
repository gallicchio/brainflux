// Many passes, one arrow from each.  Each pass gives a picture whose every place holds an arrow; alone its angle
// looks random (it depends on how the stones lie), but from pass to pass it turns only because the distance has
// changed: by the radar flying higher (which tells the height), or by the ground having moved.
//
// A cell is (x, r): how far along the flight and how far from the lowest pass, height h0.  What is in the cell may be at
// any height z, and then stands at y = sqrt(r^2 - (h0 - z)^2).

const FOUR_PI = 4 * Math.PI;

/** Where a thing at the height z in the cell at the distance r stands. */
export const across = (r, z, h0) => Math.sqrt(Math.max(0, r * r - (h0 - z) ** 2));
/** Its distance from a pass at the height h, t years on, if it rises `rate` a year. */
export const distanceFrom = (r, z, h0, h, sink = 0) => Math.sqrt(Math.max(0, r * r - (h0 - z) ** 2) + (h - z - sink) ** 2);

/** The arrow of the picture `pic` for a thing in the cell (x, r) at the height z that rises `rate` a year: already turned back by the guess. */
export function arrowOf(pic, x, r, z, h0, rate = 0, t = 0) {
  const { x0, dx, nx, r0, dr, nr } = pic.grid, R = distanceFrom(r, z, h0, pic.h, rate * t), a = (x - x0) / dx, b = (R - r0) / dr, i = a | 0, j = b | 0; if (a < 0 || b < 0 || i >= nx - 1 || j >= nr - 1) return [0, 0];
  const u = a - i, v = b - j, q = j * nx + i, w0 = (1 - u) * (1 - v), w1 = u * (1 - v), w2 = (1 - u) * v, w3 = u * v, f = (FOUR_PI / pic.lambda) * R, c = Math.cos(f), s = Math.sin(f), g = pic.re, h = pic.im;
  const p = g[q] * w0 + g[q + 1] * w1 + g[q + nx] * w2 + g[q + nx + 1] * w3, m = h[q] * w0 + h[q + 1] * w1 + h[q + nx] * w2 + h[q + nx + 1] * w3; return [p * c - m * s, p * s + m * c];
}

/** arrowOf for a whole row of cells at the distance r, for flat ground (one distance and one angle serve them all). */
function arrowRow(pic, { x0, dx, nx }, r, h0, ox, oy) {
  const g = pic.grid, R = distanceFrom(r, 0, h0, pic.h), b = (R - g.r0) / g.dr, j = Math.floor(b), v = b - j, f = (FOUR_PI / pic.lambda) * R, c = Math.cos(f), s = Math.sin(f), { re, im } = pic; if (j < 0 || j >= g.nr - 1) { ox.fill(0); oy.fill(0); return; }
  for (let i = 0; i < nx; i++) { const a = (x0 + dx * i - g.x0) / g.dx, m = Math.floor(a), u = a - m; if (m < 0 || m >= g.nx - 1) { ox[i] = oy[i] = 0; continue; } const q = j * g.nx + m, l = q + g.nx, p0 = re[q] + (re[q + 1] - re[q]) * u, p1 = re[l] + (re[l + 1] - re[l]) * u, q0 = im[q] + (im[q + 1] - im[q]) * u, q1 = im[l] + (im[l + 1] - im[l]) * u, x = p0 + (p1 - p0) * v, y = q0 + (q1 - q0) * v; ox[i] = x * c - y * s; oy[i] = x * s + y * c; }
}

/**
 * Two pictures compared, cell by cell (cells: {x0, dx, nx, r0, dr, nr}, distances from the first pass): B's arrow turned back by A's,
 * averaged over 3 x 3 cells or so (`over` to each side).  Returns {phase, same (0 to 1: how well the neighbours agree), size}.
 */
export function compare(A, B, cells, over = 1) {
  const { x0, dx, nx, r0, dr, nr } = cells, n = nx * nr, re = new Float32Array(n), im = new Float32Array(n), pa = new Float32Array(n), pb = new Float32Array(n), h0 = A.h;
  const ax = new Float32Array(nx), ay = new Float32Array(nx), bx = new Float32Array(nx), by = new Float32Array(nx);
  for (let j = 0, q = 0; j < nr; j++) { arrowRow(A, cells, r0 + dr * j, h0, ax, ay); arrowRow(B, cells, r0 + dr * j, h0, bx, by); for (let i = 0; i < nx; i++, q++) { re[q] = bx[i] * ax[i] + by[i] * ay[i]; im[q] = by[i] * ax[i] - bx[i] * ay[i]; pa[q] = ax[i] ** 2 + ay[i] ** 2; pb[q] = bx[i] ** 2 + by[i] ** 2; } }
  const sum = (v) => { const h = new Float32Array(n), o = new Float32Array(n); for (let j = 0; j < nr; j++) for (let i = 0; i < nx; i++) { let s = 0; for (let k = Math.max(0, i - over); k <= Math.min(nx - 1, i + over); k++) s += v[j * nx + k]; h[j * nx + i] = s; } for (let j = 0; j < nr; j++) for (let i = 0; i < nx; i++) { let s = 0; for (let k = Math.max(0, j - over); k <= Math.min(nr - 1, j + over); k++) s += h[k * nx + i]; o[j * nx + i] = s; } return o; };
  const R = sum(re), I = sum(im), P = sum(pa), Q = sum(pb), phase = new Float32Array(n), same = new Float32Array(n), size = new Float32Array(n), m = (2 * over + 1) ** 2;
  for (let q = 0; q < n; q++) { phase[q] = Math.atan2(I[q], R[q]); same[q] = Math.hypot(R[q], I[q]) / Math.sqrt(P[q] * Q[q] + 1e-20); size[q] = Math.sqrt(P[q] / m); }
  return { cells, phase, same, size };
}

/** Put whole turns back into a map of angles, going from the surest places outwards (each neighbour the short way round). */
export function unwrap({ cells: { nx, nr }, phase, same, size }) {
  const n = nx * nr, out = new Float32Array(n), done = new Uint8Array(n), top = quantile(size, 0.5) || 1, sure = Float32Array.from(same, (v, q) => v * Math.min(1, size[q] / top)), B = 64, bins = Array.from({ length: B }, () => []), push = (q, from) => bins[Math.min(B - 1, Math.floor(sure[q] * B))].push(q, from);
  let best = 0; for (let q = 0; q < n; q++) if (sure[q] > sure[best]) best = q; push(best, best); out[best] = phase[best]; let top1 = B - 1;
  for (;;) {
    top1 = B - 1; while (top1 >= 0 && !bins[top1].length) top1--; if (top1 < 0) break;
    const from = bins[top1].pop(), q = bins[top1].pop(); if (done[q]) continue; done[q] = 1; out[q] = phase[q] + 2 * Math.PI * Math.round((out[from] - phase[q]) / (2 * Math.PI));
    const i = q % nx, j = (q / nx) | 0; if (i > 0 && !done[q - 1]) push(q - 1, q); if (i < nx - 1 && !done[q + 1]) push(q + 1, q); if (j > 0 && !done[q - nx]) push(q - nx, q); if (j < nr - 1 && !done[q + nx]) push(q + nx, q);
  }
  // The flat ground is at 0: take off whole turns so that most of it is.
  const m = quantile(out, 0.5), k = 2 * Math.PI * Math.round(m / (2 * Math.PI)); for (let q = 0; q < n; q++) out[q] -= k; return out;
}
/** The value a share f of the way up the list v (from about four thousand of its values). */
export function quantile(v, f) { const k = Math.max(1, Math.floor(v.length / 4096)), a = Float32Array.from({ length: Math.ceil(v.length / k) }, (_, i) => v[i * k]).sort(); return a[Math.max(0, Math.min(a.length - 1, Math.round(f * (a.length - 1))))]; }

/** The height that turns the arrow by `phase` between passes at h0 and h1. */
export function heightFrom(phase, r, h0, h1, lambda) {
  const b = h1 - h0, R = Math.sqrt(r * r + b * b + 2 * b * h0) - (phase * lambda) / FOUR_PI;     // the second pass's distance to the thing itself
  return h0 - (R * R - r * r - b * b) / (2 * b);
}
/** The height that turns it once round (m), seen from the distance r. */
export const onceRound = (r, b, lambda) => (lambda * r) / (2 * b);
/** The rise (m) that turns it by `phase` between two passes on the same track. */
export const riseFrom = (phase, r, z, h0, lambda) => (phase * lambda * r) / (FOUR_PI * (h0 - z));

/** How well the passes' arrows line up in the cell (x, r) for each guessed height: |sum| (its size), and as a share of the arrows' lengths. */
export function heights(pics, x, r, zs, h0, rate = 0) {
  const y = new Float64Array(zs.length); let all = 0;
  zs.forEach((z, i) => { let a = 0, b = 0; for (const p of pics) { const v = arrowOf(p, x, r, z, h0, rate, p.t); a += v[0]; b += v[1]; } y[i] = Math.hypot(a, b) / pics.length; all = Math.max(all, y[i]); });
  return { y, top: all };
}
/** The same for guesses of height and of rate at once: rows of rates, columns of heights; 1 where all line up. */
export function heightsAndRates(pics, x, r, zs, rates, h0) {
  const out = new Float32Array(zs.length * rates.length); let top = 0, at = 0;
  rates.forEach((v, j) => zs.forEach((z, i) => { let a = 0, b = 0, n = 0; for (const p of pics) { const q = arrowOf(p, x, r, z, h0, v, p.t); a += q[0]; b += q[1]; n += Math.hypot(q[0], q[1]); } const s = Math.hypot(a, b) / Math.max(n, 1e-9), k = j * zs.length + i; out[k] = s; if (s > top) { top = s; at = k; } }));
  return { v: out, top, z: zs[at % zs.length], rate: rates[Math.floor(at / zs.length)] };
}

/**
 * The whole valley as points in space: in every cell bright enough, the heights at which the arrows line up (and, given
 * rates to try, the rate).  All cells at one distance r need the same distances and angles for the same guesses, so these
 * are worked out once a row.  step(ms) does a slice of the work and says when it is done.
 * o: {rows: {r0, dr, nr}, skip (use every skip-th column of the pictures), from, to (x), zs, rates, floor (the least size), share}.
 */
export class Cloud {
  constructor(pics, o) {
    Object.assign(this, { pics, h0: pics[0].h, rates: [0], floor: 0.07, share: 0.6, skip: 1, from: -Infinity, to: Infinity, ...o, at: 0, points: [], done: false });
    const g = pics[0].grid; this.cols = []; for (let i = 0; i < g.nx; i += this.skip) { const x = g.x0 + g.dx * i; if (x >= this.from && x <= this.to) this.cols.push(i); }
    const M = pics.length, K = this.rates.length > 1 ? Math.ceil(this.zs.length / 2) * this.rates.length : 0; this.fine = new Table(M, this.zs.length); this.coarse = K ? new Table(M, K) : null;
  }
  step(ms = 8) {
    const t0 = performance.now(), { pics, h0, zs, rates, rows, floor, share } = this, M = pics.length, g = pics[0].grid, nz = zs.length, y = new Float64Array(nz), len = new Float64Array(nz);
    while (this.at < rows.nr) {
      if (performance.now() - t0 > ms) return false;
      const r = rows.r0 + rows.dr * this.at; this.at += 1;
      if (this.coarse) { let k = 0; for (const v of rates) for (let i = 0; i < nz; i += 2) this.coarse.set(k++, pics, r, zs[i], h0, v); } else for (let i = 0; i < nz; i++) this.fine.set(i, pics, r, zs[i], h0, 0);
      let last = NaN;
      for (const c of this.cols) {
        // (Is anything there at all?  The first pass's own size, at the ground's distance.)
        const j = Math.floor((r - g.r0) / g.dr); if (j < 0 || j >= g.nr || Math.hypot(pics[0].re[j * g.nx + c], pics[0].im[j * g.nx + c]) + Math.hypot(pics[0].re[(j + 1) * g.nx + c], pics[0].im[(j + 1) * g.nx + c]) < 1.2 * floor) continue;
        let rate = 0;
        if (this.coarse) { let best = 0, at = 0; for (let k = 0; k < this.coarse.n; k++) { const s = this.coarse.sum(k, pics, c); if (s > best) { best = s; at = k; } } rate = rates[Math.floor(at / Math.ceil(nz / 2))]; if (rate !== last) { for (let i = 0; i < nz; i++) this.fine.set(i, pics, r, zs[i], h0, rate); last = rate; } }
        let best = 0; for (let i = 0; i < nz; i++) { y[i] = this.fine.sum(i, pics, c) / M; len[i] = this.fine.length / M; if (y[i] > best) best = y[i]; } if (best < floor) continue;
        for (let i = 1; i < nz - 1; i++) if (y[i] >= floor && y[i] > y[i - 1] && y[i] >= y[i + 1] && y[i] > 0.5 * best && y[i] > share * len[i]) { const z = zs[i] + ((zs[1] - zs[0]) * 0.5 * (y[i - 1] - y[i + 1])) / Math.min(-1e-9, y[i - 1] - 2 * y[i] + y[i + 1]); this.points.push({ x: g.x0 + g.dx * c, y: across(r, z, h0), z, a: y[i], share: y[i] / len[i], rate }); }
      }
    }
    return (this.done = true);
  }
  all() { while (!this.step(1000)); return this.points; }
}
// For each guess k and pass m: which rows of the picture to read, how to mix them, and the angle to turn by.
class Table {
  constructor(M, n) { this.M = M; this.n = n; this.row = new Int32Array(M * n); this.w = new Float32Array(M * n); this.c = new Float32Array(M * n); this.s = new Float32Array(M * n); this.length = 0; }
  set(k, pics, r, z, h0, rate) {
    for (let m = 0, q = k * this.M; m < this.M; m++, q++) { const p = pics[m], { r0, dr, nr, nx } = p.grid, R = distanceFrom(r, z, h0, p.h, rate * p.t), b = (R - r0) / dr, j = Math.floor(b), f = (FOUR_PI / p.lambda) * R; this.row[q] = j < 0 || j >= nr - 1 ? -1 : j * nx; this.w[q] = b - j; this.c[q] = Math.cos(f); this.s[q] = Math.sin(f); }
  }
  /** The size of the sum of the passes' arrows in column i, for the guess k; and (in .length) the arrows' lengths together. */
  sum(k, pics, i) {
    let a = 0, b = 0, n = 0;
    for (let m = 0, q = k * this.M; m < this.M; m++, q++) { const o = this.row[q]; if (o < 0) continue; const { re, im, grid: { nx } } = pics[m], w = this.w[q], x = re[o + i] + (re[o + nx + i] - re[o + i]) * w, y = im[o + i] + (im[o + nx + i] - im[o + i]) * w, c = this.c[q], s = this.s[q]; a += x * c - y * s; b += x * s + y * c; n += Math.sqrt(x * x + y * y); }
    this.length = n; return Math.sqrt(a * a + b * b);
  }
}
