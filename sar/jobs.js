// The slow work, passes over the valley and the search for heights in them, done a pass at a time.
// The same code runs in the worker (work.js) or, where there is none, in slices on the page.

import { Record, Focus } from './radar.js';
import { valley } from './land.js';
import { Cloud } from './stack.js';

/** The grid (x, r) the passes' pictures are made on. */
export const GRID = { x0: -54, dx: 0.75, nx: 145, r0: 66, dr: 0.45, nr: 196 };
const lands = new Map(), kept = new Map(), tick = () => new Promise((r) => setTimeout(r));

/** One pass's finished picture; the last fifty or so are remembered. */
export function passPicture(land, p, { h, t }) {
  const lk = `${land.hill}|${land.tower}`, key = `${lk}|${p.lambda}|${p.B}|${p.D}|${p.noise}|${h}|${t}`; if (kept.has(key)) return kept.get(key);
  if (!lands.has(lk)) { if (lands.size > 3) lands.clear(); lands.set(lk, valley(land)); }
  const pic = new Focus(new Record(lands.get(lk), p, { h, t }), GRID).all().done(); pic.t = t; if (kept.size > 60) kept.delete(kept.keys().next().value); kept.set(key, pic); return pic;
}

/**
 * job: {name, id, land, p, passes: [{h, t}], cloud: options for Cloud or null}.  Sends {name, id, i, pic} for each pass, and
 * {name, id, points} at the end.  stale(): true once a newer job of the same name has come.
 */
export async function run(job, send, stale) {
  const pics = [];
  for (const [i, pass] of job.passes.entries()) { await tick(); if (stale()) return; const pic = passPicture(job.land, job.p, pass); pics.push(pic); if (job.pics !== false) send({ name: job.name, id: job.id, i, pic }); }
  if (!job.cloud) { send({ name: job.name, id: job.id, done: true }); return; }
  const cloud = new Cloud(pics, job.cloud); for (;;) { const done = cloud.step(job.slice || 40); await tick(); if (stale()) return; if (done) break; if (job.tell) send({ name: job.name, id: job.id, part: cloud.at / job.cloud.rows.nr }); }
  send({ name: job.name, id: job.id, points: cloud.points, done: true });
}
