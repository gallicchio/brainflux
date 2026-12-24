// The scanner's coils, and the fields they make.  A head-only scanner: small enough that the
// head fills the picture, but laid out as every MRI scanner is, five sets of coils one inside
// the other:
//
//   main    six superconducting windings round the bore.  Their places and turns cancel every
//           unevenness of the field along the axis up to the tenth power of z.  Always on.
//   z       a pair of rings carrying opposite currents (a Maxwell pair, sqrt(3) radii apart):
//           one adds to the main field at its end, the other takes away at its own.
//   y, x    four saddles each (as Golay's): their arcs over the +x side add to the field there,
//           those over the -x side take away.  y is the same coil turned by 90 degrees.  The
//           straight wires run along z and make no B_z at all.
//   radio   a "birdcage": eight rungs between two end rings, whose currents go as cos(phi), so
//           that the field inside is even and points across the bore.  It sends the pulse, and
//           then the same wires listen.
//
// Every field here is worked out from the wires that the page draws, piece by piece, by the
// Biot-Savart law.  All that matters of a gradient coil's field is its part along z: added to
// 1.5 T along z, a millitesla across it changes the length of the total by less than a millionth.
//
// Lengths in mm (as the pictures), currents in ampere-turns, fields in tesla.  x runs across the
// bore, y up (the patient lies face up, so towards the nose), z along the bore, up through the
// top of the head.  No DOM: the tests import this.

export const MU0 = 4e-7 * Math.PI;
export const GBAR = 42.577;                         // MHz per tesla: gamma / 2 pi for protons
export const B0 = 1.5;                              // tesla

/** Radii and places (mm). */
export const SIZE = {
  main: { a: 330, z: [0.162553, 0.537007, 1.193934], turns: [1, 1.347737, 3.455167], width: [44, 52, 92] },
  z: { a: 247, z: (247 * Math.sqrt(3)) / 2 },
  x: { a: 238, z1: 0.4037 * 238, z2: 1.6 * 238 },
  y: { a: 229, z1: 0.4037 * 229, z2: 1.6 * 229 },
  radio: { a: 146, h: 128, rungs: 8 },
  bore: 215, housing: { a: 392, h: 455 },
};

// ----------------------------------------------------------------------------- the wires

// A wire: {p: Float64Array of x, y, z..., w: its current for one ampere in the coil}.
function arc(a, z, from, to, n, w) {
  const p = new Float64Array(3 * (n + 1));
  for (let i = 0; i <= n; i++) { const t = from + ((to - from) * i) / n; p[3 * i] = a * Math.cos(t); p[3 * i + 1] = a * Math.sin(t); p[3 * i + 2] = z; }
  return { p, w };
}
const line = (x, y, z0, z1, w) => ({ p: Float64Array.of(x, y, z0, x, y, z1), w });

/** One closed saddle: an arc at z1, along the bore, back round at z2, and home. */
function saddle(a, z1, z2, phi, half, w, n = 24) {
  const inner = arc(a, z1, phi - half, phi + half, n, 1).p, outer = arc(a, z2, phi + half, phi - half, n, 1).p;
  const p = new Float64Array(inner.length + outer.length + 3);
  p.set(inner); p.set(outer, inner.length); p.set(inner.subarray(0, 3), inner.length + outer.length);
  return { p, w };
}

/** The wires of each coil.  A positive current makes the field grow towards +x, +y or +z. */
export const WIRES = {
  main: SIZE.main.z.flatMap((u, i) => [1, -1].map((s) => ({ ...arc(SIZE.main.a, s * u * SIZE.main.a, 0, 2 * Math.PI, 72, SIZE.main.turns[i]), width: SIZE.main.width[i] }))),
  z: [1, -1].map((s) => arc(SIZE.z.a, s * SIZE.z.z, 0, 2 * Math.PI, 72, s)),
  x: [0, Math.PI].flatMap((phi, side) => [1, -1].map((s) => saddle(SIZE.x.a, s * SIZE.x.z1, s * SIZE.x.z2, phi, Math.PI / 3, side ? -1 : 1))),
  y: [Math.PI / 2, -Math.PI / 2].flatMap((phi, side) => [1, -1].map((s) => saddle(SIZE.y.a, s * SIZE.y.z1, s * SIZE.y.z2, phi, Math.PI / 3, side ? -1 : 1))),
};
/** The radio coil's rungs and end-ring pieces; its currents (radioCurrents) turn round it. */
export const RADIO = (() => {
  const { a, h, rungs: n } = SIZE.radio, wires = [];
  const at = (i) => ((i + 0.5) * 2 * Math.PI) / n;
  for (let i = 0; i < n; i++) wires.push({ ...line(a * Math.cos(at(i)), a * Math.sin(at(i)), -h, h, 1), kind: 'rung', i });
  for (const s of [1, -1]) for (let i = 0; i < n; i++) wires.push({ ...arc(a, s * h, at(i), at(i + 1), 8, 1), kind: 'ring', i, s });
  return wires;
})();

/** The current in each of RADIO's wires when its field points along the angle phase: the rungs
 *  carry sin(phi - phase), and each piece of the end rings what the rungs before it bring. */
export function radioCurrents(phase) {
  const n = SIZE.radio.rungs, rung = Array.from({ length: n }, (_, i) => Math.sin(((i + 0.5) * 2 * Math.PI) / n - phase));
  // What comes up the rungs goes round the top ring and down the others (Kirchhoff): the ring's
  // current after rung i is the sum of the rungs up to it, less the mean, so that none is left over.
  const ring = []; let s = 0;
  for (let i = 0; i < n; i++) { s += rung[i]; ring.push(s); }
  const mean = ring.reduce((p, q) => p + q, 0) / n;
  return RADIO.map((w) => (w.kind === 'rung' ? rung[w.i] : (ring[w.i] - mean) * w.s));
}

// ----------------------------------------------------------------------------- the fields

/**
 * The field (T) at (x, y, z) mm of straight pieces of wire joining the points of each wire, in
 * turn: for a piece from A to B carrying I, with a and b the vectors from its ends to the point,
 *     B = (mu0 I / 4 pi) (a x b) (|a| + |b|) / (|a| |b| (|a| |b| + a . b)).
 * currents: one for each wire (its w by default), times amps.
 */
export function fieldOf(wires, x, y, z, amps = 1, currents = null, out = [0, 0, 0]) {
  let bx = 0, by = 0, bz = 0;
  for (let q = 0; q < wires.length; q++) {
    const { p, w } = wires[q], I = currents ? currents[q] : w;
    let ax = x - p[0], ay = y - p[1], az = z - p[2], la = Math.hypot(ax, ay, az);
    for (let i = 3; i < p.length; i += 3) {
      const cx = x - p[i], cy = y - p[i + 1], cz = z - p[i + 2], lc = Math.hypot(cx, cy, cz);
      const f = (I * (la + lc)) / (la * lc * (la * lc + ax * cx + ay * cy + az * cz));
      bx += f * (ay * cz - az * cy); by += f * (az * cx - ax * cz); bz += f * (ax * cy - ay * cx);
      ax = cx; ay = cy; az = cz; la = lc;
    }
  }
  // (1e3: the lengths are in mm.)
  const k = (MU0 / (4 * Math.PI)) * amps * 1e3;
  out[0] = bx * k; out[1] = by * k; out[2] = bz * k;
  return out;
}

/** B_z (T) at a point for a coil ('main', 'x', 'y', 'z') carrying amps ampere-turns. */
export const bz = (coil, x, y, z, amps = 1) => fieldOf(WIRES[coil], x, y, z, amps)[2];

/** Ampere-turns in the smallest main winding for B0 at the centre. */
export const MAIN_AMPS = B0 / bz('main', 0, 0, 0);
/** The gradient (T per mm) at the centre of a coil carrying one ampere-turn. */
export const PER_AMP = Object.fromEntries(['x', 'y', 'z'].map((c) => {
  const h = 2, at = (u) => bz(c, c === 'x' ? u : 0, c === 'y' ? u : 0, c === 'z' ? u : 0);
  return [c, (at(h) - at(-h)) / (2 * h)];
}));
/** The ampere-turns a gradient of G mT/m takes. */
export const ampsFor = (coil, G) => (G * 1e-6) / PER_AMP[coil];

/**
 * A map of what a coil adds to B_z over a plane through the centre: 'xz', 'yz' or 'xy',
 * n across by m, from -a to a (the plane's first axis) and -b to b (its second), in units of the
 * coil's gradient times mm (for the gradient coils: the value is the distance at which an ideal
 * coil would make the same field) or of B0 (main).  Row 0 is at -b.
 */
export function fieldMap(coil, plane, a, b, n, m) {
  const out = new Float32Array(n * m), unit = coil === 'main' ? B0 / MAIN_AMPS : PER_AMP[coil];
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const u = ((2 * (i + 0.5)) / n - 1) * a, v = ((2 * (j + 0.5)) / m - 1) * b;
    out[j * n + i] = (plane === 'xz' ? bz(coil, u, 0, v) : plane === 'yz' ? bz(coil, 0, u, v) : bz(coil, u, v, 0)) / unit;
  }
  return out;
}
