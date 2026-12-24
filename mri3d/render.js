// Drawing a volume of voxels as a solid: rays through the volume until they meet a surface, one
// for each pixel, with parallel projection (so that flat things in the same scene can be drawn
// by the canvas with an affine transform).  Works on the scan's own data: what is inside the head
// and what is outside is read off the slices.  No DOM: returns bytes; the tests import this.

/**
 * A view: parallel projection.  right, up: the screen's axes; back: towards the viewer.
 * bench(az, el): the scanner's scene, y up on the screen and z (the bore) to the right at az = 0.
 * upright(az, el): the finished model, z up, the face towards the viewer at az = 0.  Radians.
 */
export function bench(az, el) {
  const c = Math.cos(az), s = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  return { right: [s, 0, c], up: [se * c, ce, -se * s], back: [-c * ce, se, s * ce] };
}
export function upright(az, el) {
  const c = Math.cos(az), s = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  return { right: [-c, s, 0], up: [-s * se, -c * se, ce], back: [s * ce, c * ce, se] };
}
/** The screen place (mm from the centre, right and up) and the depth (towards the viewer) of a point. */
export const project = (cam, x, y, z) => [
  cam.right[0] * x + cam.right[1] * y + cam.right[2] * z,
  cam.up[0] * x + cam.up[1] * y + cam.up[2] * z,
  cam.back[0] * x + cam.back[1] * y + cam.back[2] * z,
];

/**
 * A volume: nx x ny x nz voxels of d = [dx, dy, dz] mm; voxel (i, j, k) centred on
 * ((i - nx/2) dx, (j - ny/2) dy, z0 + k dz).
 *   value   the brightness, 0 to 255
 *   inside  255 in the head and 0 outside
 *   solid   how far inside (+) or outside (-) its slice's outline each voxel is, in pixels: in
 *           between two slices the outline is where the average of theirs is zero, so that thick
 *           slices make a smooth crown and not a flight of steps
 *   skip    on a grid half as fine across: a distance (mm) that a ray can surely go from there
 *           without meeting the head, to cross the empty space around it in a few strides.
 */
export class Volume {
  constructor(nx, ny, nz, d, z0) {
    Object.assign(this, { nx, ny, nz, d, z0, n: nx * ny });
    const N = nx * ny * nz;
    this.value = new Uint8Array(N); this.inside = new Uint8Array(N); this.solid = new Float32Array(N).fill(-20);
    this.skip = new Uint8Array(N / 4);
  }

  /** Put in slice k: value (nx x ny, 0 to 255, row 0 at the lowest y), and find its inside. */
  setSlice(k, value, level = 40) {
    this.value.set(value, k * this.n);
    this.inside.set(insideOf(value, this.nx, this.ny, level), k * this.n);
  }

  /** After the slices are in: the outlines' distances and the empty space's. */
  finish() {
    const { nx, ny, nz, n, inside } = this, raw = new Float32Array(n * nz);
    for (let k = 0; k < nz; k++) raw.set(blur3(outline(inside.subarray(k * n, (k + 1) * n), nx, ny), nx, ny), k * n);
    for (let k = 0; k < nz; k++) {
      const a = Math.max(0, k - 1) * n, b = k * n, c = Math.min(nz - 1, k + 1) * n;
      for (let i = 0; i < n; i++) this.solid[b + i] = 0.25 * (raw[a + i] + raw[c + i]) + 0.5 * raw[b + i];
    }
    this.strides();
    return this;
  }

  strides() {
    const { nx, ny, nz, n, solid, d } = this, w = nx / 2, h = ny / 2, m = w * h, D = new Float32Array(m * nz).fill(255);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (solid[k * n + j * nx + i] > -0.8) D[k * m + (j >> 1) * w + (i >> 1)] = 0;
    // Two sweeps, each voxel taking its neighbours' distances plus the way to them.
    const near = [];
    for (let c = -1; c <= 0; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (c < 0 || b < 0 || (b === 0 && a < 0)) near.push([a, b, c, Math.hypot(2 * a * d[0], 2 * b * d[1], c * d[2])]);
    for (const s of [1, -1]) for (let kk = 0; kk < nz; kk++) for (let jj = 0; jj < h; jj++) for (let ii = 0; ii < w; ii++) {
      const k = s > 0 ? kk : nz - 1 - kk, j = s > 0 ? jj : h - 1 - jj, i = s > 0 ? ii : w - 1 - ii, q = k * m + j * w + i;
      let v = D[q];
      if (v === 0) continue;
      for (const [a, b, c, len] of near) {
        const x = i + s * a, y = j + s * b, z = k + s * c;
        if (x < 0 || y < 0 || z < 0 || x >= w || y >= h || z >= nz) continue;
        const t = D[z * m + y * w + x] + len;
        if (t < v) v = t;
      }
      D[q] = v;
    }
    // (Chains of steps overshoot the straight way by up to a tenth; and a voxel's own size.)
    const own = Math.hypot(2 * d[0], 2 * d[1], d[2]);
    for (let q = 0; q < D.length; q++) this.skip[q] = Math.max(0, Math.min(255, 0.9 * D[q] - own));
  }
}

/** How far (pixels) each pixel is inside (+) or outside (-) the outline of a mask, up to 20. */
function outline(mask, nx, ny) {
  const n = nx * ny, out = new Float32Array(n), a = new Float32Array(n), b = new Float32Array(n), r2 = Math.SQRT2;
  for (let i = 0; i < n; i++) { a[i] = mask[i] ? 20 : 0; b[i] = mask[i] ? 0 : 20; }
  for (const D of [a, b]) {
    for (let j = 1; j < ny; j++) for (let i = 1; i < nx - 1; i++) { const q = j * nx + i; if (D[q]) D[q] = Math.min(D[q], D[q - 1] + 1, D[q - nx] + 1, D[q - nx - 1] + r2, D[q - nx + 1] + r2); }
    for (let j = ny - 2; j >= 0; j--) for (let i = nx - 2; i > 0; i--) { const q = j * nx + i; if (D[q]) D[q] = Math.min(D[q], D[q + 1] + 1, D[q + nx] + 1, D[q + nx + 1] + r2, D[q + nx - 1] + r2); }
  }
  for (let i = 0; i < n; i++) out[i] = mask[i] ? a[i] - 0.5 : 0.5 - b[i];
  return out;
}
/** A slice smoothed over its neighbours, 1 2 1 each way, twice (the edges are left). */
function blur3(v, nx, ny) {
  let a = v, b = Float32Array.from(v);
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const q = j * nx + i;
      b[q] = (4 * a[q] + 2 * (a[q - 1] + a[q + 1] + a[q - nx] + a[q + nx]) + a[q - nx - 1] + a[q - nx + 1] + a[q + nx - 1] + a[q + nx + 1]) / 16;
    }
    [a, b] = [b, a];
  }
  return a;
}

/** The inside of one slice: everything that the dark outside, flooding in from the edges, cannot
 *  reach (so bone and air inside the head, as dark as the outside, still count as head). */
export function insideOf(v, nx, ny, level) {
  const n = nx * ny, out = new Uint8Array(n).fill(255), stack = new Int32Array(n);
  let top = 0;
  const seed = (i) => { if (out[i] && v[i] < level) { out[i] = 0; stack[top++] = i; } };
  for (let i = 0; i < nx; i++) { seed(i); seed(n - 1 - i); }
  for (let j = 0; j < ny; j++) { seed(j * nx); seed(j * nx + nx - 1); }
  while (top) {
    const i = stack[--top], x = i % nx;
    if (x > 0) seed(i - 1);
    if (x < nx - 1) seed(i + 1);
    if (i >= nx) seed(i - nx);
    if (i < n - nx) seed(i + nx);
  }
  return out;
}

/** The voxels joined to a seed through others brighter than level and darker than top: with the
 *  scan's own numbers, the brain, cut off from the scalp by the dark skull and fluid around it. */
export function grown(vol, seed, level, top) {
  const { nx, ny, nz, n, value } = vol, out = new Uint8Array(n * nz), stack = [seed[2] * n + seed[1] * nx + seed[0]];
  out[stack[0]] = 255;
  while (stack.length) {
    const q = stack.pop(), i = q % n, x = i % nx, y = (i / nx) | 0, z = (q / n) | 0;
    const go = (p) => { if (!out[p] && value[p] >= level && value[p] <= top) { out[p] = 255; stack.push(p); } };
    if (x > 0) go(q - 1);
    if (x < nx - 1) go(q + 1);
    if (y > 0) go(q - nx);
    if (y < ny - 1) go(q + nx);
    if (z > 0) go(q - n);
    if (z < nz - 1) go(q + n);
  }
  return out;
}

// The value of a at a place between voxels, or `out` outside the volume.
function between(a, x, y, z, nx, n, X, Y, Z, out) {
  if (!(x >= 0 && y >= 0 && z >= 0 && x <= X && y <= Y && z <= Z)) return out;
  const i = x | 0, j = y | 0, k = z | 0, fx = x - i, fy = y - j, fz = z - k, q = k * n + j * nx + i, r = q + n;
  const a0 = a[q], a1 = a[q + nx], b0 = a[r], b1 = a[r + nx];
  const p0 = a0 + (a[q + 1] - a0) * fx, p1 = a1 + (a[q + nx + 1] - a1) * fx, q0 = b0 + (a[r + 1] - b0) * fx, q1 = b1 + (a[r + nx + 1] - b1) * fx;
  const u = p0 + (p1 - p0) * fy, v = q0 + (q1 - q0) * fy;
  return u + (v - u) * fz;
}
// (Two of them, so that each is only ever given one kind of array.)
const depthIn = (a, x, y, z, nx, n, X, Y, Z) => between(a, x, y, z, nx, n, X, Y, Z, -9);
function brightness(a, x, y, z, nx, n, X, Y, Z) {
  if (!(x >= 0 && y >= 0 && z >= 0 && x <= X && y <= Y && z <= Z)) return 0;
  const i = x | 0, j = y | 0, k = z | 0, fx = x - i, fy = y - j, fz = z - k, q = k * n + j * nx + i, r = q + n;
  const u = (a[q] * (1 - fx) + a[q + 1] * fx) * (1 - fy) + (a[q + nx] * (1 - fx) + a[q + nx + 1] * fx) * fy;
  const v = (a[r] * (1 - fx) + a[r + 1] * fx) * (1 - fy) + (a[r + nx] * (1 - fx) + a[r + nx + 1] * fx) * fy;
  return u * (1 - fz) + v * fz;
}

/**
 * The volume seen by cam, into out (RGBA bytes, w x h pixels, scale pixels per mm, centred on the
 * point at): opts
 *   cut: {x, y, z, on: [bool, bool, bool]}: the corner beyond (x, y, z) along every axis that is on
 *        (sx, sy, sz: its side, +1 or -1) is taken away, and the faces show the scan's values;
 *   tint: the surface's colour; light: towards the lamp, in the view's axes (right, up, back);
 *   grey: 256 display levels for the values; alpha: 0 to 255.
 */
export function drawVolume(vol, cam, w, h, scale, out, opts = {}) {
  const { cut = null, tint = [224, 206, 190], light = [-0.42, 0.55, 0.72], grey = null, alpha = 255, at = [0, 0, 0] } = opts;
  const { nx, ny, nz, n, d, z0, solid, value, inside, skip } = vol, m = n / 4, wx = nx / 2;
  new Uint32Array(out.buffer, out.byteOffset, w * h).fill(0);
  // The view in the volume's own coordinates (voxels): origin and steps.
  const toV = (v) => [v[0] / d[0], v[1] / d[1], v[2] / d[2]], R = toV(cam.right), U = toV(cam.up), B = toV(cam.back);
  const o0 = [at[0] / d[0] + nx / 2, at[1] / d[1] + ny / 2, (at[2] - z0) / d[2]], dims = [nx - 1.001, ny - 1.001, nz - 1.001];
  const step = 2.2, S = [-B[0] * step, -B[1] * step, -B[2] * step], far = 400;
  const ll = Math.hypot(...light), L = [0, 1, 2].map((i) => (light[0] * cam.right[i] + light[1] * cam.up[i] + light[2] * cam.back[i]) / ll);
  // The corner taken away, as a box in voxels.
  let c0 = null, c1 = null;
  if (cut && cut.on.some(Boolean)) {
    c0 = [-1e9, -1e9, -1e9]; c1 = [1e9, 1e9, 1e9];
    [[cut.x, cut.sx, nx / 2, d[0], 0], [cut.y, cut.sy, ny / 2, d[1], 0], [cut.z, cut.sz, 0, d[2], z0]].forEach(([v, s, c, dd, z], i) => {
      if (!cut.on[i]) return;
      const u = (v - z) / dd + c;
      if ((s ?? 1) > 0) c0[i] = u; else c1[i] = u;
    });
  }
  const X1 = dims[0], Y1 = dims[1], Z1 = dims[2];
  const xs = S[0], ys = S[1], zs = S[2];
  for (let py = 0; py < h; py++) {
    const sy = (h / 2 - py - 0.5) / scale;
    for (let px = 0; px < w; px++) {
      const sx = (px + 0.5 - w / 2) / scale;
      const ox = o0[0] + R[0] * sx + U[0] * sy + B[0] * far, oy = o0[1] + R[1] * sx + U[1] * sy + B[1] * far, oz = o0[2] + R[2] * sx + U[2] * sy + B[2] * far;
      // Where the ray is inside the volume's box: t from ta to tb (in steps).
      let ta = 0, tb = 1e9;
      { let lo, hi;
        if (Math.abs(xs) > 1e-9) { lo = (0 - ox) / xs; hi = (dims[0] - ox) / xs; if (lo > hi) { const q = lo; lo = hi; hi = q; } if (lo > ta) ta = lo; if (hi < tb) tb = hi; } else if (ox < 0 || ox > dims[0]) continue;
        if (Math.abs(ys) > 1e-9) { lo = (0 - oy) / ys; hi = (dims[1] - oy) / ys; if (lo > hi) { const q = lo; lo = hi; hi = q; } if (lo > ta) ta = lo; if (hi < tb) tb = hi; } else if (oy < 0 || oy > dims[1]) continue;
        if (Math.abs(zs) > 1e-9) { lo = (0 - oz) / zs; hi = (dims[2] - oz) / zs; if (lo > hi) { const q = lo; lo = hi; hi = q; } if (lo > ta) ta = lo; if (hi < tb) tb = hi; } else if (oz < 0 || oz > dims[2]) continue; }
      if (ta >= tb) continue;
      // Where it is inside the corner taken away: from ca to cb, leaving through the face `face`.
      let ca = 1e9, cb = -1e9, face = -1;
      if (c0) {
        let lo = -1e9, hi = 1e9, ok = true;
        for (let i = 0; i < 3 && ok; i++) {
          const o = i === 0 ? ox : i === 1 ? oy : oz, s = S[i];
          if (Math.abs(s) < 1e-9) { if (o < c0[i] || o > c1[i]) ok = false; continue; }
          let a = (c0[i] - o) / s, b = (c1[i] - o) / s; if (a > b) { const q = a; a = b; b = q; }
          if (a > lo) lo = a;
          if (b < hi) { hi = b; face = i; }
        }
        if (ok && lo < hi) { ca = lo; cb = hi; }
      }
      const q4 = 4 * (py * w + px);
      let t = ta, hit = 0, now = 0, was = -9, tw = ta;
      for (; t < tb; t += 1) {
        if (t >= ca && t < cb) {        // through the corner: on to the face behind it
          t = cb;
          if (t >= tb) break;
          was = -9; tw = t;
          const x = ox + xs * t, y = oy + ys * t, z = oz + zs * t;
          if (inside[(Math.min(nz - 1, (z + 0.5) | 0)) * n + ((y + 0.5) | 0) * nx + ((x + 0.5) | 0)]) { hit = 2; break; }
        }
        const x = ox + xs * t, y = oy + ys * t, z = oz + zs * t, i = (x + 0.5) | 0, j = (y + 0.5) | 0, k = (z + 0.5) | 0;
        const free = skip[k * m + (j >> 1) * wx + (i >> 1)];
        if (free > step) { t += free / step - 1; continue; }
        // (Far from the outline the nearest voxel will do.)
        const rough = solid[k * n + j * nx + i];
        now = rough < -1.5 ? rough : depthIn(solid, x, y, z, nx, n, X1, Y1, Z1);
        if (now >= 0) { hit = 1; break; }
        was = now; tw = t;
      }
      if (!hit) continue;
      if (hit === 2) {
        const v = brightness(value, ox + xs * t, oy + ys * t, oz + zs * t, nx, n, X1, Y1, Z1) | 0, g = (grey ? grey[v] : v) * (face === 2 ? 1 : face === 0 ? 0.94 : 0.88);
        out[q4] = g; out[q4 + 1] = g; out[q4 + 2] = g; out[q4 + 3] = alpha;
        continue;
      }
      // Onto the surface itself: between the last place outside and this one, in proportion.
      if (t > tw) {
        const m = t - ((t - tw) * now) / (now - was), x = ox + xs * m, y = oy + ys * m, z = oz + zs * m, v = depthIn(solid, x, y, z, nx, n, X1, Y1, Z1);
        if (v < 0) { tw = m; was = v; } else { t = m; now = v; }
        if (now > was) t -= ((t - tw) * now) / (now - was);
      }
      const x = ox + xs * t, y = oy + ys * t, z = oz + zs * t, e = 1.3, ez = (e * d[0]) / d[2];
      let gx = depthIn(solid, x - e, y, z, nx, n, X1, Y1, Z1) - depthIn(solid, x + e, y, z, nx, n, X1, Y1, Z1), gy = depthIn(solid, x, y - e, z, nx, n, X1, Y1, Z1) - depthIn(solid, x, y + e, z, nx, n, X1, Y1, Z1);
      let gz = (depthIn(solid, x, y, z - ez, nx, n, X1, Y1, Z1) - depthIn(solid, x, y, z + ez, nx, n, X1, Y1, Z1));
      const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1; gx /= gl; gy /= gl; gz /= gl;
      const lam = Math.max(0, gx * L[0] + gy * L[1] + gz * L[2]), facing = Math.max(0, gx * cam.back[0] + gy * cam.back[1] + gz * cam.back[2]);
      const shade = 0.2 + 0.72 * lam + 0.12 * facing;
      out[q4] = tint[0] * shade; out[q4 + 1] = tint[1] * shade; out[q4 + 2] = tint[2] * shade; out[q4 + 3] = alpha;
    }
  }
  return out;
}
