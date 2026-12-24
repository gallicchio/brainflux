// The head that is scanned: a made-up one, built from smooth shapes, with a face, a skull, a
// folded cortex over white matter, ventricles, a cerebellum, a brainstem and cord, eyes, tongue
// and airways, and one small lesion to find.  Given as the tissue at every point, so that the
// scan can average it over its voxels.  No DOM: the tests import this.
//
// mm; x from the patient's right (-) to left (+) as drawn, y towards the nose, z up through the
// top of the head.  z = 0 is near the middle of the brain's height; the top of the head is at
// about +108, the chin at -122.

import { TISSUES as T0, weighting } from '../mri/phantom.js';

/** The tissues (index = the number tissueOf returns): the MRI demo's values at 1.5 T, and muscle. */
export const NAMES = ['air', 'bone', 'fat', 'muscle', 'water', 'grey', 'white', 'lesion'];
export const AIR = 0, BONE = 1, FAT = 2, MUSCLE = 3, WATER = 4, GREY = 5, WHITE = 6, LESION = 7;
const MUSCLE_VALUES = { label: 'muscle', rho: 0.8, T1: 900, T2: 50 };
export const TISSUES = NAMES.map((n) => (n === 'air' ? { label: 'air', rho: 0, T1: 1, T2: 1 } : n === 'muscle' ? MUSCLE_VALUES : T0[n]));

/** How strongly a voxel full of each tissue rings in this scan (1: water, fully recovered). */
export function weightsOf(seq) { return Float32Array.from(TISSUES, (t) => (t.rho > 0 ? t.rho * weighting(t, seq) : 0)); }

// ------------------------------------------------------------------------------ shapes

// The distance to an ellipsoid's surface, nearly (exact at the surface; negative inside).
function ell(x, y, z, cx, cy, cz, a, b, c) {
  const u = (x - cx) / a, v = (y - cy) / b, w = (z - cz) / c, k0 = Math.sqrt(u * u + v * v + w * w);
  if (k0 < 1e-6) return -Math.min(a, b, c);
  const p = u / a, q = v / b, r = w / c;
  return (k0 * (k0 - 1)) / Math.sqrt(p * p + q * q + r * r);
}
// The distance to a rounded tube from A to B.
function tube(x, y, z, ax, ay, az, bx, by, bz, r) {
  const px = x - ax, py = y - ay, pz = z - az, dx = bx - ax, dy = by - ay, dz = bz - az;
  const h = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(px - h * dx, py - h * dy, pz - h * dz) - r;
}
// The union of two shapes, blended over a distance k; and a shape with a dent taken out of it.
function join(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - (h * h * k) / 4; }
function dent(a, b, k) { return -join(-a, b, k); }
const mirror = Math.abs;    // (most of the head is the same on both sides)

/** The distance (mm, about) to the skin: negative inside. */
export function skin(x, y, z) {
  const m = mirror(x);
  let d = ell(x, y, z, 0, -13, 27, 76, 96, 81);                             // cranium
  d = join(d, ell(x, y, z, 0, 34, -42, 58, 54, 66), 26);                    // face
  d = join(d, ell(m, y, z, 38, -12, -14, 34, 54, 46), 16);                  // temples
  d = join(d, ell(m, y, z, 42, 44, -40, 21, 27, 17), 16);                   // cheekbones
  d = join(d, ell(x, y, z, 0, 50, -92, 35, 36, 25), 24);                    // jaw
  d = join(d, ell(x, y, z, 0, 76, -103, 15, 14, 12), 14);                   // chin
  d = join(d, ell(x, y, z, 0, 73, 10, 46, 13, 9), 16);                      // brow
  d = dent(d, ell(m, y, z, 31, 96, -14, 15, 15, 11), 12);                   // eye sockets
  d = join(d, ell(m, y, z, 30, 72, -15, 13, 13, 12), 5);                    // eyes and lids
  d = join(d, tube(x, y, z, 0, 82, -6, 0, 104, -45, 7), 12);                // nose
  d = join(d, ell(m, y, z, 9, 95, -49, 8, 11, 7), 7);
  d = join(d, ell(x, y, z, 0, 88, -73, 22, 8, 4.5), 7);                     // lips
  d = join(d, ell(x, y, z, 0, 86, -82, 18, 8, 5), 6);
  d = join(d, tube(x, y, z, 0, -28, -70, 0, -40, -230, 52), 26);            // neck
  // Ears: a tilted shell with a hollow.
  { const u = m - 73, v = y + 12, c = 0.94, s = 0.34, uu = u * c + v * s * 0.6, vv = v * c - u * s * 0.6;
    let e = ell(uu, vv, z, 3, -3, -22, 6, 17, 30);
    e = dent(e, ell(uu, vv, z, 9, 0, -21, 6, 10, 20), 4);
    d = join(d, e, 6); }
  return d;
}

/** The distance to the skin of the head, neck, shoulders and chest: for the picture of the scanner. */
export function body(x, y, z) {
  if (z > -120) return skin(x, y, z);
  const m = mirror(x);
  let d = skin(x, y, z);
  d = join(d, ell(m, y, z, 122, -44, -300, 74, 58, 66), 60);                // shoulders
  d = join(d, ell(x, y, z, 0, -34, -560, 172, 98, 330), 60);                // chest
  d = join(d, tube(m, y, z, 192, -56, -320, 214, -70, -800, 38), 26);       // arms
  return d;
}

// The brain with its cerebellum: the distance to the surface the skull follows.
function brain(x, y, z) {
  let d = ell(x, y, z, 0, -13, 33, 65, 83, 63);
  d = join(d, ell(mirror(x), y, z, 33, 22, 0, 27, 34, 21), 14);             // temporal lobes
  return join(d, ell(x, y, z, 0, -60, -24, 47, 32, 25), 10);
}
// The furrows of the cortex: about how far (mm) a point is from the nearest one's middle.  They lie
// where a sum of smooth waves, bent by each other, is zero.
function furrow(x, y, z) {
  const m = mirror(x) + 7;
  const u = m * 0.21 + 1.5 * Math.sin(0.088 * z + 0.9) + 1.2 * Math.sin(0.075 * y + 2);
  const v = y * 0.2 + 1.7 * Math.sin(0.092 * m + 0.7) + 1.3 * Math.sin(0.083 * z + 1.1);
  const w = z * 0.21 + 1.5 * Math.sin(0.085 * y + 0.4) + 1.3 * Math.sin(0.1 * m);
  const s = (Math.sin(u) * Math.cos(v) + Math.sin(v) * Math.cos(w) + Math.sin(w) * Math.cos(u)) / 1.5;
  return Math.abs(s) / 0.15;
}

/** The place of the lesion, and its radius (mm). */
export const LESION_AT = { x: 33, y: -34, z: 45, r: 8.5 };

/** The tissue at a point: an index into NAMES. */
export function tissueOf(x, y, z) {
  if (x < -92 || x > 92 || y < -112 || y > 116 || z > 110) return AIR;
  const s = skin(x, y, z);
  if (s > 0) return AIR;
  const m = mirror(x);
  // Airways: nose, sinuses, mouth, throat.
  if (z < 20) {
    if (ell(x, y, z, 0, 64, -40, 8, 27, 16) < 0 && m > 1.6) return AIR;
    if (ell(m, y, z, 24, 54, -44, 11, 14, 14) < 0) return AIR;
    if (ell(x, y, z, 0, 28, -22, 11, 10, 8) < 0) return AIR;
    if (tube(x, y, z, 0, 22, -48, 0, 4, -100, 7) < 0 || tube(x, y, z, 0, 4, -100, 0, 0, -230, 9) < 0) return AIR;
    if (ell(x, y, z, 0, 58, -66, 19, 22, 2.6) < 0) return AIR;
  }
  if (ell(m, y, z, 9, 71, 14, 9, 5, 8) < 0) return AIR;                       // frontal sinuses
  const b = brain(x, y, z);
  if (b < 0) return inBrain(x, y, z, m, b);
  // The cord, in its fluid, in a stack of vertebrae.
  if (z < -28 && y < 0) {
    const cy = z > -80 ? -34 : -34 - (z + 80) * -0.07, r = Math.hypot(x, y - cy);
    if (r < 5.5) return WHITE;
    if (r < 9) return WATER;
    if (z < -52 && r < 12) return BONE;
    if (z < -58 && m < 15 && Math.abs(y - cy - 21) < 11) return ((z + 400) % 19) < 3.4 ? MUSCLE : FAT;   // discs between vertebrae (their marrow is bright)
    if (z < -58 && ell(x, y, z - (Math.round((z + 9) / 19) * 19 - 9), 0, cy - 26, 0, 5, 16, 5) < 0) return FAT;
  }
  // The skull round the brain, with a little marrow between its two tables; and the jaw.
  if (b < 2.6) return WATER;
  if (b < 9 && s < -3.5) return b > 4.6 && b < 6.8 && z > 0 ? FAT : BONE;
  // Eyes: fluid, a lens, and fat behind them.
  const e = ell(m, y, z, 30, 71, -15, 11.5, 11.5, 11.5);
  if (e < 0) return ell(m, y, z, 30, 79, -15, 5, 2.4, 5) < 0 ? MUSCLE : WATER;
  if (e < 1.4) return MUSCLE;
  if (tube(m, y, z, 30, 66, -15, 17, 34, -14, 11) < 0) return tube(m, y, z, 30, 62, -15, 12, 28, -12, 2.4) < 0 ? WHITE : FAT;
  if (ell(x, y, z, 0, 46, -91, 41, 42, 14) < 0 && ell(x, y, z, 0, 36, -90, 33, 43, 40) > 0 && y > -5) return BONE;
  if (ell(x, y, z, 0, 60, -58, 26, 27, 3) < 0) return BONE;                    // palate
  if (ell(x, y, z, 0, 48, -80, 23, 31, 15) < 0) return MUSCLE;                 // tongue
  if (s > -4.5) return FAT;                                                    // under the skin
  if (z < -20 && y > -10 && m > 40 && s > -13) return FAT;                     // cheeks
  if (z > 10) return FAT;
  // Muscle, with fat in the clefts between the muscles.
  return Math.abs(Math.sin(0.12 * m + 1.3 * Math.sin(0.06 * y + 1)) + Math.sin(0.1 * y + 1.1 * Math.sin(0.05 * z))) < 0.13 ? FAT : MUSCLE;
}

function inBrain(x, y, z, m, b) {
  // The cerebellum: thin leaves of grey on a branching white core.
  const c = ell(x, y, z, 0, -60, -24, 46, 31, 24);
  if (c < 0 && z < -1 + 0.06 * (y + 60)) {
    if (c > -1.6) return WATER;
    if (tube(m, y, z, 6, -46, -26, 22, -62, -26, 6) < 0) return WHITE;
    if (ell(x, y, z, 0, -40, -30, 6, 6, 7) < 0) return WATER;                  // the fourth ventricle
    const q = Math.atan2(z + 26, y + 44), r = Math.hypot(z + 26, y + 44, 0.5 * x);
    return Math.sin(17 * q + 0.1 * r) > 0.35 && r > 7 ? WHITE : GREY;
  }
  // The brainstem.
  if (z < 6 && tube(x, y, z, 0, -22, 8, 0, -34, -60, z < -14 && z > -34 ? 13.5 : 10) < 0) return WHITE;
  if (z < -24) return z < -26 && b > -6 ? WATER : m > 14 ? GREY : WATER;
  if (Math.hypot(x - LESION_AT.x, y - LESION_AT.y, z - LESION_AT.z) < LESION_AT.r) return LESION;
  // The ventricles: two horns that part towards the front and the back, and the slit between.
  const bend = 9 + 0.011 * (y + 8) ** 2 * (y < -8 ? 0.75 : 0.42);
  if (ell(m, y, z, bend, -10, 32 - 0.006 * (y + 5) ** 2, 6.5, 44, 9) < 0) return WATER;
  if (ell(x, y, z, 0, -10, 16, 2.6, 13, 10) < 0) return WATER;
  // The grey kernels deep in the brain.
  if (ell(m, y, z, 11, -14, 17, 9, 15, 9) < 0) return GREY;
  if (ell(m, y, z, 26 - 0.01 * (y - 6) ** 2, 6, 17, 5.5, 20, 10) < 0) return GREY;
  if (ell(m, y, z, bend + 7, 14, 30, 4.5, 14, 9) < 0) return GREY;
  // The fissure between the halves, down to the bridge of white matter that joins them.
  const bridge = ell(x, y, z, 0, -8, 34, 40, 42, 13) < 0;
  const deep = -b, f = furrow(x, y, z);
  if (!bridge && m < 1.6 && z > 2) return WATER;
  // The fissure at the temples (Sylvius), between the frontal and the temporal lobes.
  const syl = Math.abs(z - 6 - 0.22 * (y + 10)) + 0.55 * Math.max(0, 44 - m) + (y > 42 || y < -38 ? 20 : 0);
  // The grey ribbon, 3 or 4 mm thick, lines the outside, the fissures and the furrows, which
  // reach 12 to 20 mm in and hold a little fluid.
  const floor = 16 + 4 * Math.sin(0.11 * y + 0.07 * z);
  if (syl < 1.6 || deep < 1 || (f < 0.9 && deep < floor)) return WATER;
  return deep < 4.4 || (!bridge && m < 5) || syl < 5.2 || (f < 4.2 && deep < floor + 3) ? GREY : WHITE;
}

// ------------------------------------------------------------------------------ voxels

/**
 * One slice of the scan: n x n pixels of dx mm, thick mm through, centred on z.  Every pixel is
 * the average of the tissues' weights over its little box, from `spots` samples spread through
 * it.  Row 0 is at the top (y up, towards the nose); pixel (n/2, n/2) is at the origin.
 */
const SPOTS = [[-0.375, 0.125, -0.125], [0.125, 0.375, -0.375], [0.375, -0.125, 0.125], [-0.125, -0.375, 0.375]];
export function sliceImage(z, n, dx, thick, weights, spots = SPOTS) {
  const out = new Float64Array(n * n), k = 1 / spots.length;
  for (const [a, b, c] of spots) {
    const zz = z + c * thick;
    if (zz > 110) continue;
    for (let j = 0; j < n; j++) {
      const y = (n / 2 - j + b) * dx;
      if (y < -112 || y > 116) continue;
      for (let i = 0; i < n; i++) out[j * n + i] += k * weights[tissueOf((i - n / 2 + a) * dx, y, zz)];
    }
  }
  return out;
}
