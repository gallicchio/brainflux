// The scan itself: what the coils' currents do in each repeat, the one signal the radio coil hears,
// the table of numbers it fills (k-space), and the pictures the inverse Fourier transform makes of
// it.  Any coil can be left off: nothing here is special-cased for the page's "what if" switches,
// the same sums simply lose a gradient.  No DOM: the tests, the page and its worker import this.
//
// Lengths in mm, times in ms from the middle of the pulse, gradients in mT/m, frequencies in kHz.

import { fft2Centered } from '../lib/fft.js';

export const GB = 0.042577;                       // kHz per (mT/m mm), and cycles/mm per (mT/m ms)
export const F0 = 63.8655;                        // MHz, at 1.5 T

// The scan: 48 slices of 5 mm, each 128 x 128 pixels of 2 mm.
export const N = 128, DX = 2, FOV = N * DX, NZ = 48, DZ = 5, Z0 = -117.5;
export const zOf = (k) => Z0 + k * DZ;
export const sliceAt = (z) => Math.max(0, Math.min(NZ - 1, Math.round((z - Z0) / DZ)));

// The gradients, and what follows from them.
export const GZ = 8, GX = 5;
export const BW = GB * GZ * DZ;                   // the pulse's band (kHz): one slice's thickness
export const PULSE = 4 / BW;                      // the pulse: a sinc of four lobes' width
export const READ = N / (FOV * GB * GX);          // the time to read one row
export const LOBE = 2;                            // the y coil's pulse, and its neighbours
export const T = (() => {
  const pulse1 = PULSE / 2, enc0 = pulse1 + 0.18, enc1 = enc0 + LOBE, read0 = enc1 + 0.2, read1 = read0 + READ;
  return { start: -1.6, pulse0: -PULSE / 2, pulse1, enc0, enc1, read0, echo: (read0 + read1) / 2, read1, end: 6.4 };
})();
export const TR = 500, TE = T.echo;
export const SEQ = { type: 'gre', TR, TE, alpha: Math.PI / 2, T2prime: 60 };

/** The y coil's gradient for step m (-63 to 64): m waves across the field of view. */
export const gyOf = (m) => m / (FOV * GB * LOBE);
/** The order of the steps: the middle of the table first, then outwards on both sides. */
export const ORDER = Int16Array.from({ length: N }, (_, i) => (i === 0 ? 0 : i & 1 ? (i + 1) / 2 : -i / 2));
/** The row of the table that step m fills (row 0, the top, is m = 64). */
export const rowOf = (m) => N / 2 - m;

export const ALL_ON = { main: true, radio: true, z: true, y: true, x: true };
export const alive = (on) => on.main && on.radio;

/** The gradients (mT/m) at time t in the repeat that makes step m. */
export function gradients(t, m, on = ALL_ON) {
  const pulse = t >= T.pulse0 && t < T.pulse1, enc = t >= T.enc0 && t < T.enc1, read = t >= T.read0 && t < T.read1;
  return {
    z: !on.z ? 0 : pulse ? GZ : enc ? (-GZ * PULSE) / 2 / LOBE : 0,
    y: on.y && enc ? gyOf(m) : 0,
    x: !on.x ? 0 : enc ? (-GX * READ) / 2 / LOBE : read ? GX : 0,
  };
}

/** The radio pulse's field (between -0.2 and 1 of its peak) at time t. */
export function pulseShape(t) {
  if (t <= T.pulse0 || t >= T.pulse1) return 0;
  const u = t * BW * Math.PI, s = Math.abs(u) < 1e-9 ? 1 : Math.sin(u) / u;
  return s * (0.5 + 0.5 * Math.cos((2 * Math.PI * t) / PULSE));
}
const CUM = (() => {
  const n = 400, c = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) c[i + 1] = c[i] + pulseShape(T.pulse0 + ((i + 0.5) * PULSE) / n);
  return { n, c, area: (c[n] * PULSE) / n };
})();
/** How far the protons have been tipped at time t (radians, 0 to pi/2). */
export function tipAt(t) {
  const u = Math.max(0, Math.min(1, (t - T.pulse0) / PULSE)) * CUM.n, i = Math.min(CUM.n - 1, Math.floor(u));
  return ((CUM.c[i] + (CUM.c[i + 1] - CUM.c[i]) * (u - i)) / CUM.c[CUM.n]) * (Math.PI / 2);
}
/** The pulse's peak field (microtesla) for a quarter turn: gamma B1 (area) = 1/4 cycle. */
export const B1_PEAK = (0.25 / (GB * 1e3 * CUM.area)) * 1e3;

const span = (t, a, b) => Math.max(0, Math.min(b, t) - a);
/** How many cycles per mm the slice's phase is wound by along x and y, and along z (kz), at t. */
export function windings(t, m, on = ALL_ON) {
  const enc = span(t, T.enc0, T.enc1);
  return {
    kx: on.x ? GB * GX * (span(t, T.read0, T.read1) - (READ / 2) * (enc / LOBE)) : 0,
    ky: on.y ? GB * gyOf(m) * enc : 0,
    kz: on.z ? GB * GZ * (span(t, 0, T.pulse1) - (PULSE / 2) * (enc / LOBE)) : 0,
  };
}
/** What a slab wound by kz across its thickness still adds up to (1 once it is unwound). */
export function slabFactor(kz) { const u = Math.PI * kz * DZ; return Math.abs(u) < 1e-9 ? 1 : Math.sin(u) / u; }

// ------------------------------------------------------------------- what is measured

/** What the radio coil hears of: the picked slice, or without the z coil the whole head, seen
 *  through from end to end.  slices: NZ pictures (row 0 at the top). */
export function heard(slices, k, on = ALL_ON) {
  if (on.z) return slices[k];
  const out = new Float64Array(N * N);
  for (const s of slices) for (let i = 0; i < out.length; i++) out[i] += s[i];
  return out;
}

/**
 * The signal, after the receiver has taken away the 63.87 MHz that every proton shares: the sum
 * over the picture img of (brightness) exp(-2 pi i (kx x + ky y)), at the times ts of the repeat
 * for step m.  Returns {re, im}.
 */
export function signal(img, m, ts, on = ALL_ON) {
  const re = new Float64Array(ts.length), im = new Float64Array(ts.length);
  if (!alive(on)) return { re, im };
  const pr = new Float64Array(N), pi = new Float64Array(N);
  let was = NaN;
  ts.forEach((t, a) => {
    if (t < T.pulse1) return;
    const { kx, ky, kz } = windings(t, m, on);
    if (ky !== was) {                              // the picture summed along y, with its stripes
      was = ky; pr.fill(0); pi.fill(0);
      for (let j = 0; j < N; j++) {
        const p = -2 * Math.PI * ky * (N / 2 - j) * DX, c = Math.cos(p), s = Math.sin(p);
        for (let i = 0, q = j * N; i < N; i++, q++) { const v = img[q]; if (v) { pr[i] += v * c; pi[i] += v * s; } }
      }
    }
    let sr = 0, si = 0;
    for (let i = 0; i < N; i++) {
      const p = -2 * Math.PI * kx * (i - N / 2) * DX, c = Math.cos(p), s = Math.sin(p);
      sr += pr[i] * c - pi[i] * s; si += pr[i] * s + pi[i] * c;
    }
    const f = slabFactor(kz);
    re[a] = sr * f; im[a] = si * f;
  });
  return { re, im };
}
/** The time at which column p of the table is read. */
export const readTime = (p) => T.echo + ((p - N / 2) * READ) / N;

/** The whole table for one picture: row rowOf(m), column p holds the signal of step m at readTime(p),
 *  over N (the unitary transform).  With a coil off, every row, or every column, is the middle one. */
export function table(img, on = ALL_ON) {
  const re = Float64Array.from(img), im = new Float64Array(N * N);
  if (!alive(on)) { re.fill(0); return { re, im }; }
  // (Rows count downwards, against y: a transform of rows gives exp(+2 pi i ky y), so row q of the
  // FFT is step q - N/2 with the sign turned, which is rowOf's order.)
  fft2Centered(re, im, N, N, false);
  if (on.y && on.x) return { re, im };
  const r2 = new Float64Array(N * N), i2 = new Float64Array(N * N), h = N / 2;
  for (let q = 0; q < N; q++) for (let p = 0; p < N; p++) {
    const from = (on.y ? q : h) * N + (on.x ? p : h);
    r2[q * N + p] = re[from]; i2[q * N + p] = im[from];
  }
  return { re: r2, im: i2 };
}

/** The picture (its magnitude) from the rows of a table with done[row] set. */
export function picture(tab, done = null) {
  const re = new Float64Array(N * N), im = new Float64Array(N * N);
  for (let q = 0; q < N; q++) if (!done || done[q]) {
    re.set(tab.re.subarray(q * N, (q + 1) * N), q * N); im.set(tab.im.subarray(q * N, (q + 1) * N), q * N);
  }
  fft2Centered(re, im, N, N, true);
  for (let i = 0; i < re.length; i++) re[i] = Math.hypot(re[i], im[i]);
  return re;
}

/** The brightness (a list of pictures' values) that is drawn white: the usual window for a whole
 *  scan, and the brightest hundredth when a coil is off and everything lands on one line. */
export const WHITE = 0.5;
export function whiteOf(img, on = ALL_ON) {
  if (on.x && on.y && on.z) return WHITE;
  const v = Float64Array.from(img).filter((a) => a > 1e-6).sort();
  return v.length ? v[Math.floor(0.97 * (v.length - 1))] : 1;
}
