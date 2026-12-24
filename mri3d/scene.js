// The scanner, cut open and seen in parallel projection: the main magnet's windings, the
// gradient coils and the radio coil in their real places, the patient, and what the fields do.
// Whatever carries a current now is lit, with chevrons running the way the current goes.  Things
// are drawn from the back: far halves of the coils, the patient, what is inside the head, near
// halves.  What does not move (the housing, the windings, the unlit coils, the patient) is kept
// in pictures of its own and drawn again only when the view turns.

import { SIZE, WIRES, RADIO, radioCurrents, bz, PER_AMP, ampsFor } from './coils.js';
import { bench, project, drawVolume } from './render.js';
import { N, DX, FOV, DZ, GX, GZ, zOf } from './scan.js';
import { fitCanvas } from '../lib/plot.js';
import { arrow, haloText, FONT, SMALL, BOLD } from '../mri/draw.js';

const TAU = 2 * Math.PI;
/** The angle from the tipped magnetism M to the pulse's field B.  Protons turn clockwise about the
 *  main field, and dM/dt = gamma M x B tips M further from z only if B is a quarter turn ahead. */
export const PULSE_LEAD = -Math.PI / 2;
/** What each step's view holds: turned by az, el (radians), a cylinder of radius r and half
 *  length h about z0 filling the picture; and the way the head is cut open. */
export const SHOTS = {
  1: { az: 0.5, el: 0.3, r: 385, h: 430, z0: -20, cut: 'x' },
  2: { az: 0.5, el: 0.3, r: 165, h: 165, z0: -8, cut: 'x' },
  3: { az: 0.5, el: 0.3, r: 165, h: 165, z0: -8, cut: 'x' },
  4: { az: 0.36, el: 0.26, r: 225, h: 235, z0: 0, cut: 'x' },
  5: { az: 0.95, el: 0.34, r: 195, h: 215, z0: 10, cut: 'z' },
  6: { az: 0.95, el: 0.34, r: 195, h: 215, z0: 10, cut: 'z' },
  7: { az: 0.95, el: 0.34, r: 195, h: 215, z0: 10, cut: 'z' },
  8: { az: 0.72, el: 0.32, r: 300, h: 330, z0: 0, cut: 'z' },
};
export const EXAGGERATE = 1000;                 // the drawn arrows' share of the gradients' field
const ARROW = 40, TALL = 62;                    // mm: the lengths drawn for 1.5 T

/** A volume's picture, kept until something changes; small while it moves, sharp when it stops. */
export class SolidPicture {
  constructor() { this.canvas = document.createElement('canvas'); this.key = ''; this.fine = false; this.cost = 1e-3; }
  /** Draw into ctx at (x, y, w, h); moving: spend at most `budget` ms.  Returns true if sharp. */
  draw(ctx, vol, cam, x, y, w, h, scale, opts, key, moving = false, budget = 22) {
    const full = `${key}|${w}x${h}|${scale.toFixed(4)}|${cam.back.map((v) => v.toFixed(4))}`;
    if (this.key !== full || (!moving && !this.fine)) {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      let q = Math.min(2, 1.5 * dpr);          // (finer than the screen, to smooth the edges)
      if (moving) q = Math.max(0.3, Math.min(dpr, Math.sqrt(budget / (this.cost * w * h))));
      const W = Math.max(8, Math.round(w * q)), H = Math.max(8, Math.round(h * q));
      if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; this.img = null; }
      const c = this.canvas.getContext('2d');
      this.img = this.img || c.createImageData(W, H);
      const t0 = performance.now();
      drawVolume(vol, cam, W, H, scale * q, this.img.data, opts);
      this.cost = 0.6 * this.cost + (0.4 * (performance.now() - t0)) / (W * H);
      c.putImageData(this.img, 0, 0);
      this.key = full; this.fine = !moving;
    }
    ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = moving ? 'low' : 'high';
    ctx.drawImage(this.canvas, x, y, w, h);
    ctx.restore();
    return this.fine;
  }
}

export class Scene {
  constructor(canvas) {
    this.canvas = canvas;
    this.view = { ...SHOTS[1] };
    this.head = new SolidPicture(); this.rest = new SolidPicture();
    this.layers = { back: document.createElement('canvas'), body: document.createElement('canvas'), front: document.createElement('canvas') };
  }

  /** Aim the camera for a canvas of w x h. */
  aim(w, h) {
    const v = this.view, cam = bench(v.az, v.el), wide = (e) => v.h * Math.abs(e[2]) + v.r * Math.hypot(e[0], e[1]);
    this.cam = cam; this.w = w; this.h = h;
    this.scale = Math.min((0.47 * w) / wide(cam.right), (0.47 * h) / wide(cam.up));
    const c = project(cam, 0, 0, v.z0);
    this.cx = w / 2 - c[0] * this.scale; this.cy = h / 2 + c[1] * this.scale;
  }
  at(x, y, z) { const p = project(this.cam, x, y, z); return [this.cx + p[0] * this.scale, this.cy - p[1] * this.scale, p[2]]; }

  /** A wire in pieces on the near (or far) side of the axis: arrays of screen points. */
  pieces(p, near) {
    const out = []; let run = null;
    for (let i = 0; i < p.length; i += 3) {
      const q = this.at(p[i], p[i + 1], p[i + 2]), side = q[2] >= 0 === near;
      if (side) { if (!run) { run = []; out.push(run); if (this.last) run.push(this.last); } run.push(q); } else if (run) { run.push(q); run = null; }
      this.last = q;
    }
    this.last = null;
    return out;
  }
  wire(ctx, p, near, colour, width, alpha, cap = 'round') {
    ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = cap;
    for (const run of this.pieces(p, near)) { ctx.beginPath(); run.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.stroke(); }
    ctx.restore();
  }
  /** Chevrons along a wire, every `gap` mm, moved on by `shift` mm, the way a current of this sign goes. */
  chevrons(ctx, p, near, sign, strength, shift, gap, size, colour) {
    if (strength < 0.03) return;
    ctx.save(); ctx.strokeStyle = colour; ctx.lineWidth = Math.max(1.2, 0.3 * size); ctx.lineCap = ctx.lineJoin = 'round'; ctx.globalAlpha = Math.min(1, 0.35 + 0.65 * strength);
    let next = ((((sign > 0 ? shift : -shift) % gap) + gap) % gap), gone = 0;
    for (let i = 3; i < p.length; i += 3) {
      const dx = p[i] - p[i - 3], dy = p[i + 1] - p[i - 2], dz = p[i + 2] - p[i - 1], L = Math.hypot(dx, dy, dz);
      while (next <= gone + L && L > 0) {
        const f = (next - gone) / L, a = this.at(p[i - 3] + f * dx, p[i - 2] + f * dy, p[i - 1] + f * dz);
        if (a[2] >= 0 === near) {
          const b = this.at(p[i - 3] + f * dx + (dx / L) * 10 * sign, p[i - 2] + f * dy + (dy / L) * 10 * sign, p[i - 1] + f * dz + (dz / L) * 10 * sign);
          const u = Math.atan2(b[1] - a[1], b[0] - a[0]), s = size * (0.55 + 0.45 * strength), squash = Math.min(1, Math.hypot(b[0] - a[0], b[1] - a[1]) / (10 * this.scale) + 0.25);
          ctx.beginPath();
          ctx.moveTo(a[0] - s * squash * Math.cos(u) - s * 0.7 * Math.sin(u), a[1] - s * squash * Math.sin(u) + s * 0.7 * Math.cos(u));
          ctx.lineTo(a[0], a[1]);
          ctx.lineTo(a[0] - s * squash * Math.cos(u) + s * 0.7 * Math.sin(u), a[1] - s * squash * Math.sin(u) - s * 0.7 * Math.cos(u));
          ctx.stroke();
        }
        next += gap;
      }
      gone += L;
    }
    ctx.restore();
  }

  ring(ctx, a, z, from = 0, to = TAU, move = true) {
    for (let i = 0; i <= 48; i++) { const t = from + ((to - from) * i) / 48, q = this.at(a * Math.cos(t), a * Math.sin(t), z); if (i || !move) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }
  }
  /** The angles round z at which a cylinder's near side ends. */
  limbs() { const m = Math.atan2(this.cam.back[1], this.cam.back[0]); return [m - Math.PI / 2, m + Math.PI / 2]; }

  /** The housing's shell, the main windings, the coils that are not lit. */
  still(ctx, near, lit, c, step) {
    const { housing, bore, main } = SIZE, [a0, a1] = this.limbs(), from = near ? a0 : a1, to = near ? a1 : a0 + TAU;
    const back = !near;
    const first = step === 1;
    if (back && first) {
      // The far half of the shell, as a trough, and the bed.
      ctx.fillStyle = c.shell; ctx.strokeStyle = c.shellEdge; ctx.lineWidth = 1;
      ctx.beginPath(); this.ring(ctx, housing.a, -housing.h, from, to); this.ring(ctx, housing.a, housing.h, to, from, false); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = c.bore;
      ctx.beginPath(); this.ring(ctx, bore, -housing.h, from, to); this.ring(ctx, bore, housing.h, to, from, false); ctx.closePath(); ctx.fill();
    }
    // The main windings: six bands, in full where they are the subject and faint afterwards.
    const on = lit.main, ends = [a0, a1].map((t) => this.at(Math.cos(t) * main.a, Math.sin(t) * main.a, 0));
    const shade = ctx.createLinearGradient(ends[0][0], ends[0][1], ends[1][0], ends[1][1]), body = on ? c.main : c.idle;
    shade.addColorStop(0, body); shade.addColorStop(0.5, first && !near ? c.mainMid : body); shade.addColorStop(1, body);
    for (const w of WIRES.main) {
      const z = w.p[2], h = w.width / 2;
      ctx.globalAlpha = first ? (near ? 0.26 : 0.95) : near ? 0 : 0.13; ctx.fillStyle = shade;
      ctx.beginPath(); this.ring(ctx, main.a, z - h, from, to); this.ring(ctx, main.a, z + h, to, from, false); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = first ? (near ? 0.55 : 0.8) : near ? 0.13 : 0.28; ctx.strokeStyle = body; ctx.lineWidth = 1;
      for (const s of [-1, 1]) { ctx.beginPath(); this.ring(ctx, main.a, z + s * h, from, to); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
    // The coils that carry nothing in this step: thin and grey.
    const thin = Math.max(1, 4 * this.scale);
    for (const coil of ['z', 'x', 'y']) if (!lit[coil]) for (const w of WIRES[coil]) this.wire(ctx, w.p, near, c.idle, thin, (near ? 0.3 : 0.45) * (first ? 1 : 0.5));
    if (!lit.radio) for (const w of RADIO) this.wire(ctx, w.p, near, c.idle, thin, near ? 0.3 : 0.45);
    if (near && first) {
      // The near end of the shell: its rim, and the outline of the rest.
      ctx.strokeStyle = c.shellEdge; ctx.lineWidth = 1; ctx.globalAlpha = 0.8;
      const end = Math.sign(this.cam.back[2]) || 1;
      for (const a of [housing.a, bore]) { ctx.beginPath(); this.ring(ctx, a, end * housing.h); ctx.stroke(); }
      ctx.beginPath(); this.ring(ctx, housing.a, -end * housing.h, from, to); ctx.stroke();
      for (const t of [a0, a1]) { const p = this.at(housing.a * Math.cos(t), housing.a * Math.sin(t), -housing.h), q = this.at(housing.a * Math.cos(t), housing.a * Math.sin(t), housing.h); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
  }

  layer(name, key, draw) {
    const cv = this.layers[name], main = this.canvas, dpr = window.devicePixelRatio || 1;
    if (cv.key !== key || cv.width !== main.width || cv.height !== main.height) {
      cv.width = main.width; cv.height = main.height; cv.key = key;
      const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); draw(c);
    }
    this.ctx.save(); this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.drawImage(cv, 0, 0); this.ctx.restore();
  }

  /**
   * Draw it.  s: {step, k, lit {main, radio, z, y, x: is the coil used in this step?},
   * now {z, y, x: gradients (mT/m), b1: the pulse (0 to 1), hear: how loudly the coil hears},
   * run {z, y, x: how far (mm) the chevrons have run}, turn: the angle the protons have turned to,
   * tip, grow: (tissue) => how far its magnetism has grown, moving, fieldT: the main field,
   * slicePic: a canvas of the slice's phases or null}.
   */
  draw(s, vols, c) {
    const { ctx, width: w, height: h } = fitCanvas(this.canvas);
    this.ctx = ctx; this.aim(w, h);
    ctx.clearRect(0, 0, w, h);
    const { cam, scale } = this, shot = this.view;
    const key = [w, h, shot.az, shot.el, shot.r, shot.h, shot.z0, s.step === 1, ...Object.values(s.lit), c.key].join();
    this.layer('back', `b${key}`, (q) => this.still(q, false, s.lit, c, s.step));
    this.coils(ctx, s, false, c);
    this.bed(ctx, c);

    // The patient: whichever part is further away first.
    const cutX = shot.cut === 'x', top = zOf(s.k) + DZ / 2;
    const cut = s.uncut ? null : cutX ? { x: 3, sx: -1, on: [true, false, false] } : { z: top, sz: 1, on: [false, false, true] };
    const at = [0, 0, 0];
    const centre = this.at(0, 0, 0), box = (r) => { const b = Math.ceil(r * scale); return [Math.round(centre[0]) - b, Math.round(centre[1]) - b, 2 * b, 2 * b]; };
    const drawHead = (g) => { if (vols.head) { const b = box(170); this.sharp = this.head.draw(g, vols.head, cam, ...b, scale, { cut, tint: c.skin, grey: c.grey, at }, `h${vols.headKey}|${cut ? (cutX ? 'x' : top) : ''}|${c.key}`, s.moving); } };
    const drawRest = (g) => {
      if (!vols.patient) return;
      // (Only the part of it that the canvas shows.)
      const p = this.at(0, -30, -440), r = 400 * scale, x0 = Math.max(0, Math.floor(p[0] - r)), x1 = Math.min(w, Math.ceil(p[0] + r)), y0 = Math.max(0, Math.floor(p[1] - r)), y1 = Math.min(h, Math.ceil(p[1] + r));
      if (x1 - x0 < 4 || y1 - y0 < 4) return;
      const mx = ((x0 + x1) / 2 - this.cx) / scale, my = (this.cy - (y0 + y1) / 2) / scale, look = [0, 1, 2].map((i) => cam.right[i] * mx + cam.up[i] * my);
      this.rest.draw(g, vols.patient, cam, x0, y0, x1 - x0, y1 - y0, scale, { tint: c.gown, at: look }, `r${c.key}|${x0},${y0}`, s.moving, 10);
    };
    const patient = (g) => { if (cam.back[2] >= 0) { drawRest(g); drawHead(g); } else { drawHead(g); drawRest(g); } };
    // (Still: kept at the canvas's own size, so that a frame only copies it.)
    if (s.moving) patient(ctx); else this.layer('body', `p${key}|${vols.headKey}|${!!vols.patient}|${cut ? (cutX ? 'x' : top) : ''}`, patient);

    if (s.step === 1) this.fieldLines(ctx, s, c);
    if (cutX) this.protons(ctx, s, vols, c);
    if (shot.cut === 'z' && s.slicePic && s.inHead) this.slice(ctx, s, c);
    this.fieldArrows(ctx, s, c);
    if (s.step === 2 || s.step === 3) this.turning(ctx, s, c);
    this.coils(ctx, s, true, c);
    this.layer('front', `f${key}`, (q) => this.still(q, true, s.lit, c, s.step));
    this.words(ctx, s, c);
  }

  bed(ctx, c) {
    const pts = [[-150, -122, 118], [150, -122, 118], [150, -122, -640], [-150, -122, -640]].map((p) => this.at(...p));
    ctx.save(); ctx.fillStyle = c.bed; ctx.strokeStyle = c.shellEdge; ctx.lineWidth = 1;
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  }

  /** The coils in use, lit by their currents. */
  coils(ctx, s, near, c) {
    const { scale } = this;
    if (s.step === 1 && s.fieldT > 0) for (const w of WIRES.main) this.chevrons(ctx, w.p, near, 1, near ? 0.25 : 0.5, s.run.main, 260, Math.max(4, 14 * scale), c.onCoil);
    const width = Math.max(2.2, 9 * scale), G = { z: GZ, x: GX, y: GX };
    for (const coil of ['x', 'y', 'z']) {
      if (!s.lit[coil]) continue;
      const g = s.now[coil] / G[coil], a = Math.min(1, Math.abs(g));
      for (const w of WIRES[coil]) {
        if (a > 0.02) this.wire(ctx, w.p, near, c[coil], width + 7, 0.22 * a * (near ? 0.8 : 1));
        this.wire(ctx, w.p, near, c[coil], width * (0.45 + 0.55 * a), (near ? 0.22 : 0.4) + (near ? 0.5 : 0.6) * a);
        this.chevrons(ctx, w.p, near, Math.sign(w.w * g), a, s.run[coil], 95, Math.max(4.5, 15 * scale), c.onCoil);
      }
    }
    if (s.lit.radio) {
      const loud = Math.max(s.now.b1, s.now.hear), I = radioCurrents(s.now.b1 > 0.01 ? s.turn + PULSE_LEAD : s.turn);
      RADIO.forEach((w, i) => {
        const a = Math.min(1, Math.abs(I[i]) * loud);
        if (a > 0.04) this.wire(ctx, w.p, near, c.radio, width + 7, 0.25 * a, 'butt');
        this.wire(ctx, w.p, near, c.radio, width * (0.4 + 0.45 * a), ((near ? 0.3 : 0.5) + 0.5 * a) * (s.step > 3 && near ? 0.6 : 1), 'butt');
      });
    }
  }

  /** The main field: long straight lines through the bore. */
  fieldLines(ctx, s, c) {
    if (!(s.fieldT > 0)) return;
    ctx.save(); ctx.strokeStyle = ctx.fillStyle = c.main; ctx.globalAlpha = 0.85;
    for (const [x, y] of [[0, 150], [150, 60], [150, -60], [-150, 60], [-150, -60]]) {
      const a = this.at(x, y, -400), b = this.at(x, y, 430);
      ctx.setLineDash([]); arrow(ctx, a[0], a[1], b[0], b[1], 11, 2);
    }
    ctx.restore();
  }

  /** The magnetism of small pieces of the head, on the face it is cut open at (x = 3). */
  protons(ctx, s, vols, c) {
    if (!vols.head) return;
    const { step } = s, L = 17, vol = vols.head, zk = zOf(s.k), gap = 23;
    const shift = step === 4 ? ((zk % gap) + gap) % gap : 0;
    ctx.save();
    for (let j = -4; j <= 4; j++) for (let k = -6; k <= 6; k++) {
      const y = j * gap - 8, z = k * gap + shift;
      const i3 = [Math.round(4 / vol.d[0] + vol.nx / 2), Math.round(y / vol.d[1] + vol.ny / 2), Math.round((z - vol.z0) / vol.d[2])];
      if (i3[2] < 0 || i3[2] >= vol.nz || i3[1] < 0 || i3[1] >= vol.ny) continue;
      const v = vol.value[i3[2] * vol.n + i3[1] * vol.nx + i3[0]];
      if (v < 34) continue;
      const m = s.grow(v), picked = step !== 4 || Math.abs(z - zk) < DZ;
      const tip = picked ? s.tip : 0, turn = s.turn;
      const d = [Math.sin(tip) * Math.cos(turn), Math.sin(tip) * Math.sin(turn), Math.cos(tip)].map((u) => u * L * m);
      const a = this.at(3, y, z), b = this.at(3 + d[0], y + d[1], z + d[2]);
      ctx.strokeStyle = c.haloDark; ctx.fillStyle = c.haloDark; ctx.globalAlpha = 0.75; arrow(ctx, a[0], a[1], b[0], b[1], 8, 4);
      ctx.globalAlpha = 1; ctx.strokeStyle = ctx.fillStyle = tip > 0.03 ? c.spin : c.spinRest; arrow(ctx, a[0], a[1], b[0], b[1], 6, 2);
    }
    ctx.restore();
    if (step === 4) this.slab(ctx, s, c);
  }
  /** The slab that the pulse picks, as a thin box round the head. */
  slab(ctx, s, c) {
    const z = zOf(s.k), a = 104, b = 128, lit = Math.min(1, Math.sin(s.tip) + 0.25);
    ctx.save(); ctx.strokeStyle = c.z; ctx.fillStyle = c.z; ctx.lineWidth = 1.5;
    for (const dz of [-DZ / 2, DZ / 2]) {
      ctx.beginPath(); [[-a, -118], [a, -118], [a, b], [-a, b]].forEach(([x, y], i) => { const p = this.at(x, y, z + dz); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); ctx.closePath();
      ctx.globalAlpha = 0.13 * lit; ctx.fill(); ctx.globalAlpha = 0.9; ctx.stroke();
    }
    ctx.restore();
  }

  /** The slice, coloured by its protons' directions, in its place in the head. */
  slice(ctx, s) {
    const z = zOf(s.k) + DZ / 2, h = FOV / 2, o = this.at(-h - DX / 2, h + DX / 2, z), u = this.at(h - DX / 2, h + DX / 2, z), v = this.at(-h - DX / 2, -h + DX / 2, z), dpr = window.devicePixelRatio || 1;
    ctx.save(); ctx.globalAlpha = s.sliceAlpha;
    ctx.setTransform((dpr * (u[0] - o[0])) / N, (dpr * (u[1] - o[1])) / N, (dpr * (v[0] - o[0])) / N, (dpr * (v[1] - o[1])) / N, dpr * o[0], dpr * o[1]);
    ctx.imageSmoothingEnabled = true; ctx.drawImage(s.slicePic, 0, 0);
    ctx.restore();
  }

  /** Arrows for the whole field, always along the bore: longer where a gradient coil adds to
   *  it, shorter where it takes away (its share drawn EXAGGERATE times too large). */
  fieldArrows(ctx, s, c) {
    const rows = this.rows || (this.rows = (() => {
      const g = (p) => ({ p, z: bz('z', ...p) / PER_AMP.z, x: bz('x', ...p) / PER_AMP.x, y: bz('y', ...p) / PER_AMP.y }), seven = [-96, -64, -32, 0, 32, 64, 96];
      return { z: [-2, -1, 0, 1, 2].map((i) => g([0, 172, i * 62])), across: seven.map((x) => [x, 128]), up: seven.map((y) => [-108, y - 6]), g };
    })());
    let sets = [];
    if (s.step === 4) sets = [rows.z];
    else if (s.step >= 5 && s.step < 8) {
      const z = zOf(s.k) + DZ / 2;
      if (rows.k !== s.k) { rows.k = s.k; rows.a = rows.across.map(([x, y]) => rows.g([x, y, z])); rows.b = rows.up.map(([x, y]) => rows.g([x, y, z])); }
      if (s.lit.x) sets.push(rows.a);
      if (s.lit.y) sets.push(rows.b);
    }
    if (!sets.length || !(s.fieldT > 0)) return;
    ctx.save();
    for (const list of sets) {
      const tall = s.step === 4 ? ARROW : TALL, all = list.map((r) => {
        const rel = (((r.z * s.now.z + r.x * s.now.x + r.y * s.now.y) * 1e-6) / 1.5) * EXAGGERATE, len = tall * Math.max(0.12, 1 + rel), [x, y, z] = r.p, from = s.step === 4 ? z - len / 2 : z;
        return { rel, a: this.at(x, y, from), b: this.at(x, y, from + len), flat: this.at(x, y, z + tall) };
      });
      if (s.step > 4) {                         // the line their tips make, and where it is with no current
        const path = (key) => { ctx.beginPath(); all.forEach((q, i) => (i ? ctx.lineTo(q[key][0], q[key][1]) : ctx.moveTo(q[key][0], q[key][1]))); ctx.stroke(); };
        ctx.strokeStyle = c.halo; ctx.lineWidth = 4; path('b');
        ctx.strokeStyle = c.main; ctx.lineWidth = 1.2; ctx.setLineDash([4, 4]); path('flat'); ctx.setLineDash([]); ctx.lineWidth = 1.6; path('b');
      }
      for (const { rel, a, b } of all) {
        ctx.strokeStyle = ctx.fillStyle = c.halo; arrow(ctx, a[0], a[1], b[0], b[1], 13, 6.5);
        ctx.strokeStyle = ctx.fillStyle = rel > 0.02 ? c.more : rel < -0.02 ? c.less : c.main;
        arrow(ctx, a[0], a[1], b[0], b[1], 10, 3);
      }
    }
    ctx.restore();
  }

  /** The head's whole magnetism as one big arrow, with the path of its tip, and the pulse's field. */
  turning(ctx, s, c) {
    const L = 118, o = this.at(0, 0, 0), tip = (th, ph) => this.at(L * Math.sin(th) * Math.cos(ph), L * Math.sin(th) * Math.sin(ph), L * Math.cos(th));
    ctx.save();
    if (s.trail?.length > 1) {
      ctx.strokeStyle = c.spin; ctx.lineWidth = 1.6; ctx.globalAlpha = 0.6; ctx.beginPath();
      s.trail.forEach(([th, ph], i) => { const p = tip(th, ph); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); ctx.stroke(); ctx.globalAlpha = 1;
    }
    const m = tip(s.tip, s.turn);
    ctx.strokeStyle = ctx.fillStyle = c.haloDark; arrow(ctx, o[0], o[1], m[0], m[1], 25, 11);
    ctx.strokeStyle = ctx.fillStyle = c.spin; arrow(ctx, o[0], o[1], m[0], m[1], 20, 6.5);
    if (s.now.b1 > 0.02) {
      const ph = s.turn + PULSE_LEAD, l = 40 + 55 * s.now.b1, b = this.at(l * Math.cos(ph), l * Math.sin(ph), 0);
      ctx.strokeStyle = ctx.fillStyle = c.haloDark; arrow(ctx, o[0], o[1], b[0], b[1], 14, 6);
      ctx.strokeStyle = ctx.fillStyle = c.radio; arrow(ctx, o[0], o[1], b[0], b[1], 12, 3.4);
      ctx.font = BOLD; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      haloText(ctx, 'pulse', b[0] + 0.2 * (b[0] - o[0]) , b[1] + 0.2 * (b[1] - o[1]) - 8, c.radio, c.halo);
    }
    ctx.restore();
  }

  /** The axes, and the names of what is on. */
  words(ctx, s, c) {
    const { h } = this, L = 34, o = [44, h - 40];
    ctx.save(); ctx.font = BOLD; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const [name, v, colour] of [['x', [1, 0, 0], c.x], ['y', [0, 1, 0], c.y], ['z', [0, 0, 1], c.z]]) {
      const p = project(this.cam, ...v), e = [o[0] + L * p[0], o[1] - L * p[1]];
      ctx.strokeStyle = ctx.fillStyle = colour; arrow(ctx, o[0], o[1], e[0], e[1], 7, 2);
      haloText(ctx, name, o[0] + (L + 10) * p[0], o[1] - (L + 10) * p[1], colour, c.halo);
    }
    // (A plate behind the names, so that they read over the coils.)
    const lines = ['main', 'radio', 'z', 'y', 'x'].filter((q) => s.lit[q]).length;
    ctx.globalAlpha = 0.82; ctx.fillStyle = c.halo; ctx.beginPath(); ctx.roundRect(5, 4, 246, 9 + 17 * lines, 6); ctx.fill(); ctx.globalAlpha = 1;
    ctx.textAlign = 'left'; ctx.textBaseline = 'top'; let y = 9;
    const say = (text, colour, dim) => { ctx.globalAlpha = dim ? 0.6 : 1; ctx.font = dim ? FONT : BOLD; ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(15, y + 7, 4.5, 0, TAU); ctx.fill(); haloText(ctx, text, 25, y, colour, c.halo); ctx.globalAlpha = 1; y += 17; };
    const kA = (coil) => `${Math.round(Math.abs(ampsFor(coil, s.now[coil])))} ampere-turns`;
    if (s.lit.main) say(s.fieldT > 0 ? 'main magnet: 1.5 T along z, always on' : 'main magnet: off', c.main, s.step > 3);
    if (s.lit.radio) say(s.now.b1 > 0.02 ? 'radio coil: sending the pulse' : s.now.listening ? 'radio coil: listening' : 'radio coil: quiet', c.radio, !(s.now.b1 > 0.02 || s.now.listening));
    for (const coil of ['z', 'y', 'x']) if (s.lit[coil]) say(Math.abs(s.now[coil]) > 1e-6 ? `${coil} coil: ${kA(coil)}` : `${coil} coil: no current`, c[coil], !(Math.abs(s.now[coil]) > 1e-6));
    if (s.step >= 4 && s.step < 8) {
      ctx.font = SMALL; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
      haloText(ctx, 'arrows: the field, always along z', this.w - 8, h - 21, c.ink2, c.halo);
      haloText(ctx, `(the coils’ share drawn ${EXAGGERATE}×)`, this.w - 8, h - 7, c.ink2, c.halo);
    }
    ctx.restore();
  }
}
