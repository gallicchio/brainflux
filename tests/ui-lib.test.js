import { test, assert } from './harness.js';
import { fixedNum, FIGURE_SPACE, numSlot, setSlots, setGroups, readHash, writeHash } from '../lib/ui.js';
import { fillSlots, slotsWidth, Frame } from '../lib/plot.js';

const eq = (got, want) => assert(got === want, `expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);

test('fixedNum: fixed decimals, a true minus, no negative zero', () => {
  eq(fixedNum(1.25, 3), '1.250');
  eq(fixedNum(-1.25, 3), '−1.250');
  eq(fixedNum(-0.0004, 3), '0.000');
  eq(fixedNum(0.0004, 3, 8, { plus: '+' }), '+0.000');
  eq(fixedNum(2, 0), '2');
  eq(fixedNum(-2.5, 0), '−3');
  eq(fixedNum(NaN, 2), '–');
  eq(fixedNum(Infinity, 2), '∞');
  eq(fixedNum(-Infinity, 2), '−∞');
});

test('fixedNum: powers of ten only when the fixed form would overflow its width', () => {
  eq(fixedNum(123.456, 2, 7), '123.46');
  eq(fixedNum(-123.456, 2, 7), '−123.46');
  eq(fixedNum(123456.7, 2, 7), '1.23e5');
  eq(fixedNum(-123456.7, 2, 7), '−1.23e5');
  eq(fixedNum(1.5e-9, 2, 7), '0.00');            // small values round to zero, as fixed decimals do
  eq(fixedNum(6.02e23, 3, 8), '6.020e23');
  eq(fixedNum(6.02e23, 3, 6), '6.0e23');
  for (const v of [0, 1, -1, 9.999, -99.99, 1234.5, -98765.4, 1e12, -3e-3])
    assert(fixedNum(v, 2, 8).length <= 8, `${v} -> ${fixedNum(v, 2, 8)} fits in 8`);
});

test('fixedNum: tiny values in powers of ten, for quantities that span decades', () => {
  eq(fixedNum(1.818e-5, 3, 7, { tiny: true }), '1.82e−5');
  eq(fixedNum(-1.818e-5, 3, 8, { tiny: true }), '−1.82e−5');
  eq(fixedNum(0.25, 3, 7, { tiny: true }), '0.250');
  eq(fixedNum(0, 3, 7, { tiny: true }), '0.000');
  eq(fixedNum(2909.1, 3, 7, { tiny: true }), '2.909e3');
  eq(fixedNum(1.818e-5, 3, 7), '0.000');
});

test('fixedNum: the same length for any sign with plus and pad', () => {
  const lens = [3.21, -3.21, 0, -0.001].map((v) => fixedNum(v, 2, 6, { plus: FIGURE_SPACE, pad: true }).length);
  assert(lens.every((n) => n === 6), `lengths ${lens}`);
  eq(fixedNum(3.21, 2, 6, { plus: FIGURE_SPACE, pad: true }), `${FIGURE_SPACE}${FIGURE_SPACE}3.21`.padStart(6, FIGURE_SPACE));
  eq(fixedNum(-3.21, 2, 6, { pad: true }), `${FIGURE_SPACE}${FIGURE_SPACE}−3.21`.slice(-6));
});

test('setSlots: numbers in fixed slots; the words and slots stay put as the numbers change', () => {
  const box = document.createElement('div');
  box.style.cssText = 'position: absolute; left: 0; top: 0; font: 14px system-ui, sans-serif; white-space: nowrap';
  const css = document.createElement('style');
  css.textContent = '.fixnum { display: inline-block; text-align: right; white-space: pre; font-variant-numeric: tabular-nums; }';
  document.head.append(css);
  document.body.append(box);
  try {
    const show = (a, b) => setSlots(box, ['x = ', { v: a, dec: 3, w: 8 }, ' m, t = ', { v: b, dec: 1, w: 6 }, ' s']);
    show(1, 2);
    const slot = box.children[0], tail = box.lastChild;
    eq(slot.textContent, '1.000');
    eq(box.textContent, 'x = 1.000 m, t = 2.0 s');
    const range = document.createRange();
    const where = () => { range.selectNodeContents(tail); return range.getBoundingClientRect().left; };
    const x0 = where(), w0 = box.getBoundingClientRect().width;
    for (const [a, b] of [[-12.5, 1000], [0.0001, -3], [-1234.567, 99.9], [7, 0]]) {
      show(a, b);
      assert(box.children[0] === slot, 'the slot is kept when only the numbers change');
      assert(Math.abs(where() - x0) < 0.01 && Math.abs(box.getBoundingClientRect().width - w0) < 0.01,
        `the words after the numbers keep their place (${x0} -> ${where()}) for ${a}, ${b}`);
    }
    eq(box.children[0].textContent, '7.000');
    eq(box.children[1].textContent, '0.0');
    setSlots(box, ['y = ', { text: 'n/a', w: 4 }]);
    eq(box.textContent, 'y = n/a');
    box.textContent = '';                     // the content replaced from outside: built again
    setSlots(box, ['y = ', { text: 'n/a', w: 4 }]);
    eq(box.textContent, 'y = n/a');
    assert(numSlot(5).style.width === '5.5ch' && numSlot(5).classList.contains('fixnum'), 'numSlot: a fixnum 5.5ch wide');
  } finally { box.remove(); css.remove(); }
});

test('setSlots: a line that wraps never parts a number from the words touching it', () => {
  const box = document.createElement('div');
  box.style.cssText = 'position: absolute; left: 0; top: 0; font: 14px system-ui, sans-serif';
  const css = document.createElement('style');     // as in lib/style.css
  css.textContent = '.fixnum { display: inline-block; text-align: right; white-space: pre; } .nobr { white-space: nowrap; }';
  document.head.append(css);
  document.body.append(box);
  try {
    const range = document.createRange();
    const topOf = (w) => {
      const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode());) {
        const i = n.data.indexOf(w);
        if (i >= 0) { range.setStart(n, i); range.setEnd(n, i + w.length); return range.getBoundingClientRect().top; }
      }
      return NaN;
    };
    let lines = new Set();
    for (let ch = 6; ch <= 40; ch++) {
      box.style.width = `${ch}ch`;
      setSlots(box, ['the screen at ±', { v: -12.5, dec: 2, w: 7 }, '\u00a0mm, its width ', { v: 3.25, dec: 3, w: 6 }, ' µm across']);
      const slots = box.querySelectorAll('.fixnum'), r = slots[0].getBoundingClientRect();
      lines.add(Math.round(box.getBoundingClientRect().height));
      const on = (w) => topOf(w) >= r.top - 1 && topOf(w) < r.bottom;
      assert(on('±') && on('mm,'), `${ch}ch: "±" and "mm," on the first number's line (${topOf('±')}, ${topOf('mm,')}; the number ${r.top} to ${r.bottom})`);
      assert(slots[0].parentNode.className === 'nobr' && slots[1].parentNode.className === 'nobr', 'each number in a span.nobr');
      assert(box.textContent === 'the screen at ±−12.50\u00a0mm, its width 3.250 µm across', box.textContent);
    }
    assert(lines.size > 1, 'the line did wrap at some widths');
  } finally { box.remove(); css.remove(); }
});

test('setGroups: groups kept whole, joined by spaces; only the numbers change after the first time', () => {
  const box = document.createElement('div');
  document.body.append(box);
  try {
    const show = (v) => setGroups(box, ['the baseline', ['B = ', { v, dec: 3, w: 6 }, '\u00a0m'], ['(', { v: 2 * v, dec: 1, w: 5 }, ' fringes)']]);
    show(1.0644);
    eq(box.textContent, 'the baseline B = 1.064\u00a0m (2.1 fringes)');
    const spans = [...box.children];
    assert(spans.length === 2 && spans.every((g) => g.className === 'nobr'), 'two groups, each a span.nobr');
    show(-1.25);
    assert(box.children[0] === spans[0] && box.children[1] === spans[1], 'the groups are kept');
    eq(box.textContent, 'the baseline B = −1.250\u00a0m (−2.5 fringes)');
    box.innerHTML = '&nbsp;';
    show(2);
    eq(box.textContent, 'the baseline B = 2.000\u00a0m (4.0 fringes)');
  } finally { box.remove(); }
});

test('fillSlots: a canvas line is the same width, its words in the same places, for any numbers', () => {
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = '12px system-ui, sans-serif';
  const calls = [];
  const fill = ctx.fillText.bind(ctx);
  ctx.fillText = (t, x, y) => { calls.push([t, x, ctx.textAlign]); fill(t, x, y); };
  const widths = [], words = [];
  for (const v of [1, -1, 12.345, -999.999, 0]) {
    for (const align of ['left', 'center', 'right']) {
      calls.length = 0;
      ctx.textAlign = align;
      widths.push(fillSlots(ctx, ['v = ', { v, dec: 2, w: 7 }, ' m/s'], 100, 20));
      eq(ctx.textAlign, align);
      words.push(calls.filter(([t]) => t === ' m/s').map(([, x]) => x)[0]);
    }
  }
  assert(widths.every((w) => w === widths[0]), `widths ${widths}`);
  assert(slotsWidth(ctx, ['v = ', { v: 3, dec: 2, w: 7 }, ' m/s']) === widths[0], 'slotsWidth: the same width, without drawing');
  for (let i = 0; i < 3; i++) {
    const xs = words.filter((_, k) => k % 3 === i);
    assert(xs.every((x) => Math.abs(x - xs[0]) < 1e-9), `the unit stays put (${xs})`);
  }
});

test('Frame.axes: an x label too wide for the margins is drawn inside the canvas', () => {
  const canvas = document.createElement('canvas');
  canvas.width = 300; canvas.height = 120;
  const ctx = canvas.getContext('2d'), calls = [];
  const fill = ctx.fillText.bind(ctx);
  ctx.fillText = (t, x, y) => { calls.push({ t, x, y, w: ctx.measureText(t).width, align: ctx.textAlign }); fill(t, x, y); };
  const colors = { line: '#ccc', ink2: '#333', ink3: '#666' };
  for (const right of [12, 80]) {
    calls.length = 0;
    const F = new Frame(ctx, 300, 120, { right, bottom: 24 });
    F.axes({ xlabel: 'time since the kick (s)', colors });
    const c = calls.find((k) => k.t === 'time since the kick (s)');
    const x0 = c.align === 'right' ? c.x - c.w : c.x;
    assert(x0 >= 0 && x0 + c.w <= 300 + 1e-9, `right margin ${right}: the label spans ${x0.toFixed(0)} to ${(x0 + c.w).toFixed(0)} of 300 px`);
  }
});

test('slider: typed values kept within limits (the track widens only as far as they allow), and onRelease after a typed value', async () => {
  const { slider } = await import('../lib/ui.js');
  const got = [], released = [];
  const s = slider({ label: 'x', min: 0, max: 10, value: 5, limits: [0, 20], onInput: (v) => got.push(v), onRelease: (v) => released.push(v) });
  document.body.append(s);
  const type = (t) => { s.box.value = t; s.box.dispatchEvent(new Event('change')); };
  type('1e9'); eq(got.at(-1), 20); eq(s.value, 20); eq(released.at(-1), 20);
  type('-3'); eq(got.at(-1), 0);
  type('15'); eq(got.at(-1), 15); eq(released.length, 3);
  type('abc'); eq(got.length, 3);                       // not a number: nothing happens
  s.input.value = '500'; s.input.dispatchEvent(new Event('input')); eq(released.length, 3);
  s.input.dispatchEvent(new Event('change')); eq(released.length, 4);   // let go of the track
  eq(s.clamp(-1), 0); eq(s.clamp(99), 20);
  const g = slider({ label: 'g', min: 1, max: 10, value: 2, log: true, limits: [0.5, 50], onInput: (v) => got.push(v) });
  g.box.value = '0.01'; g.box.dispatchEvent(new Event('change')); eq(got.at(-1), 0.5);
  const free = slider({ label: 'f', min: 0, max: 1, value: 0.5, onInput: (v) => got.push(v) });
  free.box.value = '7'; free.box.dispatchEvent(new Event('change')); eq(got.at(-1), 7);   // no limits: as before
  s.remove();
});

test('keptPicture: the kept part drawn once while its key stays, again when the key or the size changes', async () => {
  const { keptPicture } = await import('../lib/plot.js');
  const cv = document.createElement('canvas');
  cv.style.width = '120px'; cv.style.height = '60px';
  document.body.append(cv);
  let draws = 0;
  const draw = (ctx, w, h) => { draws++; ctx.fillStyle = '#f00'; ctx.fillRect(0, 0, w / 2, h); return { half: w / 2 }; };
  const a = keptPicture(cv, 'one', draw);
  eq(draws, 1); eq(a.data.half, 60); eq(a.width, 120);
  const px = (x) => Array.from(cv.getContext('2d').getImageData(Math.round(x * a.dpr), 10, 1, 1).data).join(',');
  eq(px(10), '255,0,0,255'); eq(px(100), '0,0,0,0');
  keptPicture(cv, 'one', draw); eq(draws, 1);         // copied, not drawn
  eq(px(10), '255,0,0,255');
  keptPicture(cv, 'two', draw); eq(draws, 2);
  cv.style.width = '200px';
  const b = keptPicture(cv, 'two', draw); eq(draws, 3); eq(b.data.half, 100);
  cv.remove();
});

test('the address: written and read back, but never over a new address the page has not been told of yet', async () => {
  const was = location.href;
  try {
    writeHash({ a: 1, b: 'x^2', none: '' }); assert(location.hash === '#a=1&b=x%5E2' && readHash().b === 'x^2');
    const told = new Promise((r) => addEventListener('hashchange', r, { once: true }));
    location.hash = '#step=7'; writeHash({ a: 2 }); assert(location.hash === '#step=7', `a write that was due anyway replaced it: ${location.hash}`);
    await told; writeHash({ a: 3 }); assert(location.hash === '#a=3', 'once the page knows, it writes again');
  } finally { history.replaceState(null, '', was); }
});
