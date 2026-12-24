// The slow jobs, done once: the head's slices, and the solids made from them.  The page's worker
// (work.js) runs these; if a browser has no module workers, the page runs them itself.  No DOM.

import { sliceImage, weightsOf, body } from './head.js';
import { Volume, grown } from './render.js';
import { N, DX, NZ, DZ, Z0, SEQ, ALL_ON, alive, zOf, heard, table, picture, whiteOf } from './scan.js';

/** Values from 0 to 255: 255 is the brightness `white` or more. */
export const LEVEL = 30;                        // below this (of 255) is outside, or empty
function bytes(img, white, n = N) {
  const v = new Uint8Array(n * n), s = 255 / white;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) v[(n - 1 - j) * n + i] = Math.min(255, img[j * n + i] * s);
  return v;
}

/** One slice of the head as the scan's tissues weigh it: what the slice's voxels ring with. */
export const slice = (k) => Float32Array.from(sliceImage(zOf(k), N, DX, DZ, weightsOf(SEQ)));

/** The whole head at half the pixels, one sample each: quick, to have something to show. */
export function roughHead() {
  const n = N / 2, vol = new Volume(n, n, NZ, [2 * DX, 2 * DX, DZ], Z0), w = weightsOf(SEQ);
  for (let k = 0; k < NZ; k++) vol.setSlice(k, bytes(sliceImage(zOf(k), n, 2 * DX, DZ, w, [[0, 0, 0]]), whiteOf([], ALL_ON), n), LEVEL);
  return vol.finish();
}

/** The patient below the neck, for the picture of the scanner. */
export function patient() {
  const vol = new Volume(68, 44, 68, [8, 8, 10], -780), { nx, ny, nz, n, d, z0 } = vol;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    vol.solid[k * n + j * nx + i] = Math.max(-20, Math.min(20, -body((i - nx / 2) * d[0], (j - ny / 2) * d[1], z0 + k * d[2]) / d[0]));
  }
  vol.strides();
  return vol;
}

/** The solid made of the pictures a scan with these coils gives, one for each slice. */
export function solidOf(slices, on = ALL_ON) {
  const vol = new Volume(N, N, NZ, [DX, DX, DZ], Z0);
  if (alive(on)) {
    const pics = [];
    // (Without the z coil every "slice" is the same picture, of the whole head seen end on.)
    for (let k = 0; k < NZ; k++) pics.push(on.z || k === 0 ? picture(table(heard(slices, k, on), on)) : pics[0]);
    const white = on.x && on.y && on.z ? whiteOf([], on) : Math.max(...pics.map((p) => whiteOf(p, on)));
    pics.forEach((p, k) => vol.setSlice(k, bytes(p, white), LEVEL));
  }
  return vol.finish();
}

/** Only the brain of a scanned head: everything joined to a place in the white matter that is
 *  as bright as brain, which stops at the dark fluid and bone round it. */
export function brainOf(vol) {
  const out = new Volume(vol.nx, vol.ny, vol.nz, vol.d, vol.z0), seed = [N / 2 + 8, N / 2, 32];
  out.value.set(vol.value);
  if (vol.value[seed[2] * vol.n + seed[1] * vol.nx + seed[0]] < 92) return out.finish();
  out.inside.set(grown(vol, seed, 92, 200));
  return out.finish();
}

/** A volume as a plain message and back. */
export const pack = (v) => ({ nx: v.nx, ny: v.ny, nz: v.nz, d: v.d, z0: v.z0, n: v.n, value: v.value, inside: v.inside, solid: v.solid, skip: v.skip });
export const buffersOf = (v) => [v.value.buffer, v.inside.buffer, v.solid.buffer, v.skip.buffer];
