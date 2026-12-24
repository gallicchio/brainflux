import { test, assert, close } from './harness.js';
import { MU0, GBAR, B0, SIZE, WIRES, RADIO, radioCurrents, fieldOf, bz, MAIN_AMPS, PER_AMP, ampsFor } from '../mri3d/coils.js';
import * as S from '../mri3d/scan.js';
import { NAMES, TISSUES, tissueOf, weightsOf, sliceImage, LESION_AT, LESION, GREY, WHITE, skin, AIR } from '../mri3d/head.js';
import { Volume, bench, upright, project, insideOf, grown, drawVolume } from '../mri3d/render.js';
import { solidOf, brainOf, slice } from '../mri3d/build.js';
import { PULSE_LEAD } from '../mri3d/scene.js';
import { sliceProfile, fwhm } from '../mri/bloch.js';

const { N, NZ, DX, DZ, FOV, GB, T, ALL_ON } = S;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** The head's slices, made once for all the tests that want them. */
let SLICES = null; const slices = () => (SLICES = SLICES || Array.from({ length: NZ }, (_, k) => slice(k)));
const rms = (a, b) => { let s = 0, t = 0; for (let i = 0; i < a.length; i++) { s += (a[i] - b[i]) ** 2; t += b[i] ** 2; } return Math.sqrt(s / t); };

test('coils: the wires’ field against closed forms: a straight wire, and a ring on its axis', () => {
  // A wire of 200 mm along z, seen from 50 mm at its middle: mu0 I / (4 pi d) (2 sin a), sin a = 100/|(50, 100)|.
  const wire = [{ p: Float64Array.of(0, 0, -100, 0, 0, 100), w: 1 }], b = fieldOf(wire, 50, 0, 0, 3);
  close(b[1] / ((MU0 * 3) / (4 * Math.PI * 0.05) * 2 * (100 / Math.hypot(50, 100))), 1, 1e-12, 'straight wire, along +y'); close(b[0], 0, 1e-20); close(b[2], 0, 1e-20);
  // The z coil's rings are 72 straight pieces each: within a part in a thousand of true rings.
  const { a, z: h } = SIZE.z, ring = (z) => (MU0 * a * a) / (2 * (a * a + z * z) ** 1.5) * 1e3;
  for (const z of [30, 90]) close(bz('z', 0, 0, z) / (ring(z - h) - ring(z + h)), 1, 2e-3, `Maxwell pair at z = ${z}`);
});

test('coils: the main magnet is 1.5 T, along +z, even to 12 parts in a million over the head', () => {
  close(bz('main', 0, 0, 0, MAIN_AMPS), B0, 1e-12);
  let worst = 0;
  for (const z of [-100, -60, 0, 60, 100, 108]) for (const [x, y] of [[0, 0], [70, 0], [0, 85], [-50, -60]]) if (tissueOf(x, y, z) !== AIR || (x === 0 && y === 0)) worst = Math.max(worst, Math.abs(bz('main', x, y, z, MAIN_AMPS) / B0 - 1));
  assert(worst < 12.5e-6, `${(worst * 1e6).toFixed(1)} ppm`);
  return `${(worst * 1e6).toFixed(1)} ppm with ${(MAIN_AMPS / 1e3).toFixed(0)} thousand ampere-turns in the middle windings`;
});

test('coils: the gradients at the centre against closed forms (a Maxwell pair; arcs of 120 degrees)', () => {
  const g = (a, z) => { const R = Math.hypot(a, z); return (3 * a * a) / R ** 5 - 1 / R ** 3; };
  for (const c of ['x', 'y']) {
    const { a, z1, z2 } = SIZE[c], want = ((Math.sqrt(3) * MU0 * a) / Math.PI) * (g(a, z1) - g(a, z2)) * 1e3;
    close(PER_AMP[c] / want, 1, 3e-3, `${c} coil`);
  }
  // Two rings sqrt(3) a apart: 0.6413 mu0 I / a^2.
  const a = SIZE.z.a; close(PER_AMP.z / ((0.64129 * MU0) / (a * a) * 1e3), 1, 2e-3, 'z coil');
  return `amps for the scan's gradients: z ${ampsFor('z', S.GZ).toFixed(0)}, x ${ampsFor('x', S.GX).toFixed(0)}`;
});

test('coils: each gradient coil’s B_z grows along its own axis, straight to 10% over the brain, and not along the others', () => {
  for (const [c, u] of [['x', 0], ['y', 1], ['z', 2]]) for (const p of [[40, 30, 20], [-60, 20, -30], [30, -70, 50], [10, 60, 60]]) {
    close(bz(c, ...p) / PER_AMP[c], p[u], 0.1 * Math.max(20, Math.abs(p[u])), `${c} at ${p}`);
    const q = p.map((v, i) => (i === u ? 0 : v)); close(bz(c, ...q) / PER_AMP[c], 0, 1e-9, `${c} on its middle plane`);
  }
});

test('coils: what a gradient coil makes across the bore changes |B| by less than a thousandth of its B_z', () => {
  let worst = 0;
  for (const c of ['x', 'y', 'z']) for (const p of [[70, 30, 60], [40, 80, -50], [60, 60, 90]]) {
    const b = fieldOf(WIRES[c], ...p, ampsFor(c, c === 'z' ? S.GZ : S.GX)), across = Math.hypot(b[0], b[1]);
    worst = Math.max(worst, across ** 2 / (2 * B0) / Math.abs(b[2]));
    close(Math.hypot(b[0], b[1], B0 + b[2]) - B0, b[2], 1e-3 * Math.abs(b[2]), `${c} at ${p}`);
  }
  return `at most ${worst.toExponential(1)}`;
});

test('coils: the radio coil’s field points across the bore where it is told to, evenly, and its currents close', () => {
  for (const ph of [0, 0.7, 2.9]) {
    const I = radioCurrents(ph), b = fieldOf(RADIO, 0, 0, 0, 1, I), b0 = Math.hypot(b[0], b[1]);
    close(b[2], 0, 1e-12); close(b[0] / b0, Math.cos(ph), 1e-9); close(b[1] / b0, Math.sin(ph), 1e-9);
    for (const p of [[50, 0, 0], [0, 60, 30], [-40, 40, -50]]) { const q = fieldOf(RADIO, ...p, 1, I); close(Math.hypot(q[0] - b[0], q[1] - b[1]) / b0, 0, 0.25, `at ${p}`); }
    // At the top of rung i: what comes up the rung is what the ring carries off beyond what came in.
    const n = SIZE.radio.rungs, rung = I.slice(0, n), top = I.slice(n, 2 * n);
    for (let i = 0; i < n; i++) close(top[i] - top[(i + n - 1) % n], rung[i], 1e-12, 'Kirchhoff');
  }
});

test('the pulse’s field, a quarter turn ahead of the tipped protons, tips them further from z', () => {
  // dM/dt = gamma M x B, with M tipped by th towards the angle ph.
  for (const ph of [0, 1.1, 4]) for (const th of [0.01, 0.8]) {
    const M = [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)], B = [Math.cos(ph + PULSE_LEAD), Math.sin(ph + PULSE_LEAD), 0], d = cross(M, B);
    close(dot(d, [Math.cos(th) * Math.cos(ph), Math.cos(th) * Math.sin(ph), -Math.sin(th)]), 1, 1e-12, 'dM/dt is along growing th');
  }
});

test('the repeat: a 90 degree pulse for a 5 mm slab; at the echo everything is unwound but the y coil’s stripes', () => {
  close(S.tipAt(T.pulse1), Math.PI / 2, 1e-12); close(S.tipAt(-9), 0, 0); close(GBAR * B0, S.F0, 1e-9);
  let area = 0; const n = 20000; for (let i = 0; i < n; i++) area += (S.pulseShape(T.pulse0 + ((i + 0.5) * S.PULSE) / n) * S.PULSE) / n;
  close(GBAR * S.B1_PEAK * 1e-3 * area, 0.25, 1e-5, 'gamma B1 area: a quarter turn');
  for (const m of [0, 1, -63, 64]) { const w = S.windings(T.echo, m); close(w.kx, 0, 1e-12); close(w.kz, 0, 1e-12); close(w.ky * FOV, m, 1e-9, 'stripes'); }
  close((S.windings(S.readTime(65), 0).kx - S.windings(S.readTime(64), 0).kx) * FOV, 1, 1e-9, 'one cycle across the field of view a column');
  assert(NZ * (T.end - T.start + 2) < S.TR, 'the 48 slices fit in one repeat');
  // The slab, from the Bloch equations of the MRI demo.
  const zs = Float64Array.from({ length: 241 }, (_, i) => -12 + i * 0.1), p = sliceProfile({ Gz: S.GZ, bw: S.BW, T: S.PULSE, flip: Math.PI / 2, zs }), w = fwhm(zs, p.mxy);
  close(w, DZ, 0.7, 'the slab’s width at half height');
  return `B1 ${S.B1_PEAK.toFixed(1)} microtesla; slab ${w.toFixed(2)} mm; readout ${S.READ.toFixed(2)} ms`;
});

test('the signal, summed over the slice as the coils wind it, is the table’s rows; with coils off too', () => {
  const img = slices()[29], at = Float64Array.from({ length: N }, (_, p) => S.readTime(p)); let worst = 0;
  for (const off of [null, 'x', 'y', 'radio', 'main']) {
    const on = { ...ALL_ON }; if (off) on[off] = false;
    const tab = S.table(img, on);
    for (const m of [0, 7, -31, 64]) {
      const s = S.signal(img, m, at, on), q = S.rowOf(m) * N;
      if (m === 64) continue;     // (the Nyquist row: the same numbers as step -64)
      for (let p = 0; p < N; p++) worst = Math.max(worst, Math.hypot(s.re[p] / N - tab.re[q + p], s.im[p] / N - tab.im[q + p]));
    }
  }
  assert(worst < 1e-10, String(worst)); return `largest difference ${worst.toExponential(1)}`;
});

test('the picture: all the rows give the slice back; no y coil, one level line; no x coil, one upright line; no z coil, the whole head', () => {
  const img = slices()[27], back = S.picture(S.table(img)); assert(rms(back, img) < 1e-6, 'the slice comes back');
  const off = (c) => ({ ...ALL_ON, [c]: false }), cols = new Float64Array(N), rows = new Float64Array(N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { cols[i] += img[j * N + i]; rows[j] += img[j * N + i]; }
  const noy = S.picture(S.table(img, off('y'))), nox = S.picture(S.table(img, off('x')));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i += 3) { close(noy[j * N + i], j === N / 2 ? cols[i] : 0, 1e-6, 'no y'); close(nox[j * N + i], i === N / 2 ? rows[j] : 0, 1e-6, 'no x'); }
  const all = S.heard(slices(), 27, off('z')), q = 70 * N + 64; let sum = 0; for (const s of slices()) sum += s[q]; close(all[q], sum, 1e-5, 'no z: summed from end to end');
  assert(S.picture(S.table(img, off('radio'))).every((v) => v === 0), 'no radio coil, nothing');
});

test('sixteen rows from the middle blur the picture up and down, not left to right', () => {
  const img = slices()[29], done = new Uint8Array(N); for (let i = 0; i < 16; i++) done[S.rowOf(S.ORDER[i])] = 1;
  const p = S.picture(S.table(img), done); let up = 0, side = 0;
  for (let j = 1; j < N; j++) for (let i = 1; i < N; i++) { const q = j * N + i; up = Math.max(up, Math.abs(p[q] - p[q - N])); side = Math.max(side, Math.abs(p[q] - p[q - 1])); }
  assert(side > 2.5 * up, `steepest left to right ${side.toFixed(2)}, up and down ${up.toFixed(2)}`);
  assert(new Set(S.ORDER).size === N && Math.min(...S.ORDER) === -63 && Math.max(...S.ORDER) === 64, 'every step once');
});

test('the head: one lesion on one side, a brain of 1.2 to 1.6 litres, and 48 slices that hold all of it', () => {
  const { x, y, z } = LESION_AT; assert(tissueOf(x, y, z) === LESION && tissueOf(-x, y, z) !== LESION, 'on one side only');
  assert([x - 7, x + 7].every((u) => tissueOf(u, y, z) === LESION) && [GREY, WHITE].includes(tissueOf(x - 12, y, z)), 'in the white matter');
  assert(skin(0, -13, 27) < -60 && skin(0, 0, 130) > 0 && tissueOf(0, 0, 110.5) === AIR, 'closed at the crown');
  const w = weightsOf(S.SEQ), at = Object.fromEntries(NAMES.map((n, i) => [n, w[i]]));
  assert(at.fat > at.white && at.white > at.grey && at.grey > at.lesion && at.lesion > at.water && at.bone === 0, 'T1-weighted: fat, white, grey, lesion, fluid');
  close(sliceImage(200, 16, 16, 5, w).reduce((a, b) => a + b, 0), 0, 0, 'nothing beyond the crown');
  assert(TISSUES.length === NAMES.length);
});

test('the solid: made of the scan’s pictures; without the z coil every slice is the same', () => {
  const vol = solidOf(slices()), brain = brainOf(vol); let inside = 0, b = 0;
  for (let i = 0; i < vol.value.length; i++) { inside += vol.inside[i] ? 1 : 0; b += brain.inside[i] ? 1 : 0; }
  const litre = (DX * DX * DZ) / 1e6; assert(b * litre > 1.2 && b * litre < 1.6, `brain ${(b * litre).toFixed(2)} l`);
  const j = Math.round(LESION_AT.y / DX + N / 2), i = Math.round(LESION_AT.x / DX + N / 2), k = S.sliceAt(LESION_AT.z), v = (a) => vol.value[k * vol.n + j * N + a];
  assert(v(i) < 0.8 * v(N - i), 'the lesion is darker than the same place on the other side');
  const no = solidOf(slices(), { ...ALL_ON, z: false }); for (const q of [5000, 8200, 9000]) assert(no.value[q] === no.value[20 * no.n + q], 'the same in every slice');
  assert(solidOf(slices(), { ...ALL_ON, radio: false }).inside.every((u) => u === 0), 'no radio coil, no solid');
  return `head ${(inside * litre).toFixed(2)} l, brain ${(b * litre).toFixed(2)} l`;
});

test('the drawing of a solid: a ball’s outline, shading and cut face; the strides never jump the surface', () => {
  const n = 64, nz = 40, d = [3, 3, 5], z0 = -97.5, r = 60, vol = new Volume(n, n, nz, d, z0), at = (i, j, k) => [(i - n / 2) * d[0], (j - n / 2) * d[1], z0 + k * d[2]];
  for (let k = 0; k < nz; k++) { const v = new Uint8Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (Math.hypot(...at(i, j, k)) < r) v[j * n + i] = 200; vol.setSlice(k, v); }
  vol.finish();
  for (let q = 0; q < 4000; q++) { const i = (q * 37) % n, j = (q * 101) % n, k = (q * 13) % nz, free = vol.skip[(k * n * n) / 4 + (j >> 1) * (n / 2) + (i >> 1)]; assert(free <= Math.max(0, Math.hypot(...at(i, j, k)) - r) + 1e-6, `stride ${free} at ${at(i, j, k)}`); }
  for (const cam of [bench(0.5, 0.3), upright(-0.7, 0.2)]) {
    const c = cross(cam.right, cam.up); for (let i = 0; i < 3; i++) close(c[i], cam.back[i], 1e-12, 'a right-handed view'); close(project(cam, ...cam.back)[2], 1, 1e-12);
    const W = 160, out = new Uint8ClampedArray(W * W * 4); drawVolume(vol, cam, W, W, 1, out, { tint: [200, 200, 200] });
    let area = 0; for (let i = 3; i < out.length; i += 4) area += out[i] ? 1 : 0;
    close(area / (Math.PI * r * r), 1, 0.06, 'the outline’s area');
    const grey = (x, y) => out[4 * ((W / 2 - y) * W + W / 2 + x)]; assert(grey(-25, 32) > 1.5 * grey(30, -38), 'lit from the upper left');
    drawVolume(vol, cam, W, W, 1, out, { cut: { z: 0, sz: 1, on: [false, false, true] } }); const p = project(cam, 10, 10, 0); const q = 4 * (Math.round(W / 2 - p[1]) * W + Math.round(W / 2 + p[0]));
    if (cam.back[2] > 0) close(out[q], 200, 2, 'the cut face shows the numbers');
  }
});

test('inside and outside: a dark hole in the head is inside; growing from a seed stops at a dark wall', () => {
  const v = new Uint8Array(144).fill(0); for (let j = 2; j < 10; j++) for (let i = 2; i < 10; i++) v[j * 12 + i] = i > 4 && i < 7 && j > 4 && j < 7 ? 0 : 200;
  const m = insideOf(v, 12, 12, 30); assert(m[5 * 12 + 5] === 255 && m[0] === 0 && m[12 + 11] === 0 && m[2 * 12 + 2] === 255);
  const vol = new Volume(12, 12, 2, [1, 1, 1], 0); vol.value.fill(150); for (let k = 0; k < 2; k++) for (let j = 0; j < 12; j++) vol.value[k * 144 + j * 12 + 6] = 10;
  const g = grown(vol, [2, 2, 0], 100, 200); assert(g[3 * 12 + 5] === 255 && g[144 + 8] === 0 && g[3 * 12 + 9] === 0, 'not past the wall');
});
