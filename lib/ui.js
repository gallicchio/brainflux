// Small DOM helpers shared by the demos: sliders with typed values, toggle groups, typed
// expressions with live previews and automatic parameter sliders, the experiments drawer, and
// state kept in the URL so that an instructor can link to a particular set-up.

import { tryParse, identifierMathML } from './expr.js';
import { renderMath } from './mathml.js';

/** document.createElement with properties, attributes ('data-*', 'aria-*') and children. */
export function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k.includes('-') || k === 'for' || k === 'role') e.setAttribute(k, v);
    else e[k] = v;
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return e;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Format a number compactly for a readout. */
export function fmt(v, digits = 3) {
  if (!Number.isFinite(v)) return String(v);
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) return v.toExponential(digits - 1).replace('e+', 'e');
  return String(+v.toPrecision(digits));
}

// ------------------------------------------------------- readouts that keep still
//
// A live number shown in a readout must not move anything as it changes: not its own digits,
// not the words after it, not the controls beside it.  So each number gets a slot of its own, a
// fixed number of characters wide, its text right-aligned in tabular figures; it is written with
// a fixed number of decimals (chosen per quantity), a true minus sign, and in powers of ten only
// when the fixed form would not fit.

/**
 * v with dec decimals, in at most w characters (else in powers of ten, as many decimals as fit):
 * "−1.250", never "−0.000".  plus: what goes before a positive number ('' by default; '+' for an
 * explicit sign, or FIGURE_SPACE to keep the sign's place in text that is not right-aligned).
 * pad: fill with figure spaces on the left to w characters, for a slot in plain text (a canvas
 * label, say) where the font's figures are all one width.  tiny: for a quantity that spans many
 * decades, values too small to show with dec decimals go to powers of ten too, not to zero.
 */
export function fixedNum(v, dec = 2, w = Infinity, { plus = '', pad = false, tiny = false } = {}) {
  let s;
  if (!Number.isFinite(v)) s = Number.isNaN(v) ? '–' : (v < 0 ? '−∞' : plus + '∞');
  else {
    const small = v !== 0 && Math.abs(v) < 10 ** -dec;
    if (!(tiny && small) && Math.abs(v) < 0.5 * 10 ** -dec) v = 0;
    const sign = v < 0 ? '−' : plus, a = Math.abs(v);
    s = a < 1e21 && !(tiny && small) ? sign + a.toFixed(dec) : null;   // (toFixed gives powers of ten itself past 1e21)
    for (let p = dec; (s === null || s.length > w) && p >= 0; p--) s = sign + a.toExponential(p).replace('e+', 'e').replace('e-', 'e−');
  }
  return pad && Number.isFinite(w) && s.length < w ? FIGURE_SPACE.repeat(w - s.length) + s : s;
}
export const FIGURE_SPACE = ' ';

/** A slot for a live number: w characters wide, its text right-aligned in tabular figures. */
export function numSlot(w, props = {}) {
  const cls = props.class ? `fixnum ${props.class}` : 'fixnum';
  return el('span', { ...props, class: cls, style: { width: `${w + 0.5}ch`, ...(props.style || {}) } });
}

/**
 * Show a line of words and live numbers in e, each number in a slot of its own (numSlot), so that
 * nothing in the line moves as the numbers change.  parts: strings, and for each number
 * {v, dec, w, plus, tiny} (formatted by fixedNum) or {text, w} (already formatted); {html} puts in
 * markup (MathML, say).  A number is kept on one line with the words touching it (up to the
 * nearest spaces: "±", " mm,"), in a span.nobr, as a line that wraps must not part them.  The
 * line is rebuilt only when its words or slots change (or when e's content was replaced
 * meanwhile); otherwise only the numbers' text is set.
 */
export function setSlots(e, parts) {
  const key = parts.map((p) => (typeof p === 'string' ? p : p.html !== undefined ? `\u0001${p.html}` : `\u0000${p.w}|${p.class || ''}`)).join('\u0002');
  let top = e._slotTop;
  if (e._slotKey !== key || !top || top.length !== e.childNodes.length || top.some((n, i) => e.childNodes[i] !== n)) {
    e._slotKey = key;
    const slots = [];
    top = [];
    let group = null;        // the span.nobr holding a number and the words touching it
    parts.forEach((p, i) => {
      if (typeof p === 'string') {
        if (group) {
          const k = p.indexOf(' ');
          if (k < 0) { group.append(p); return; }
          if (k > 0) group.append(p.slice(0, k));
          group = null; p = p.slice(k);
        }
        if (p) top.push(document.createTextNode(p));
        return;
      }
      if (p.html !== undefined) { group = null; const h = el('span'); h.innerHTML = p.html; top.push(h); return; }
      if (!group) {
        group = el('span', { class: 'nobr' });
        const last = top[top.length - 1];
        if (last instanceof Text) {
          const k = last.data.lastIndexOf(' ') + 1;
          if (k < last.data.length) { group.append(last.data.slice(k)); last.data = last.data.slice(0, k); }
        }
        top.push(group);
      }
      group.append(slots[i] = numSlot(p.w, p.class ? { class: p.class } : {}));
    });
    e._slotTop = top;
    e._slotEls = slots;
    e.replaceChildren(...top);
  }
  parts.forEach((p, i) => {
    if (typeof p === 'string' || p.html !== undefined) return;
    const s = p.text !== undefined ? String(p.text) : fixedNum(p.v, p.dec ?? 2, p.w, { plus: p.plus ?? '', tiny: p.tiny });
    const slot = e._slotEls[i];
    if (slot.textContent !== s) slot.textContent = s;
  });
}

/**
 * Like setSlots, for a line made of groups that may wrap only between them: a string is words
 * that may wrap; an array is parts for setSlots kept on one line ("B = 1.064 m").  The groups are
 * joined by spaces.  Rebuilt only when the kinds of group change; otherwise only the numbers.
 */
export function setGroups(e, groups) {
  const key = groups.map((g) => (typeof g === 'string' ? `t${g}` : 'g')).join('\u0001');
  if (e._groupKey !== key || !e._groupSpans || e._groupSpans.some((g) => g.parentNode !== e)) {
    e._groupKey = key;
    const spans = [];
    e.replaceChildren(...groups.flatMap((g, i) => [...(i ? [' '] : []), typeof g === 'string' ? g : (spans.push(el('span', { class: 'nobr' })), spans[spans.length - 1])]));
    e._groupSpans = spans;
  }
  let k = 0;
  for (const g of groups) if (typeof g !== 'string') setSlots(e._groupSpans[k++], g);
}

let sliderCount = 0;

/**
 * A slider with a label and a number box that stay in step.
 *   opts: label (text, or a MathML string when labelHTML is true), min, max, step, value,
 *         log (logarithmic track), onInput(value), title;
 *         limits: [lo, hi], the values the page can take: a typed value outside them is brought
 *           inside (the track widens for typed values, but never past these);
 *         onRelease(value): when the user lets go of the track, or has typed a value (after
 *           onInput): the moment for work too slow to do at every step of a drag.
 * Returns the element, with .value (get/set), .setRange(min, max) and .clamp(v) (v within limits).
 */
export function slider(opts) {
  const id = `s${++sliderCount}`;
  const { min, max, log = false } = opts;
  let lo = min, hi = max;
  const STEPS = 1000;
  const range = el('input', { type: 'range', id, min: 0, max: STEPS, step: 1, title: opts.title });
  const box = el('input', { type: 'number', step: opts.step ?? 'any', 'aria-label': opts.label });
  const label = el('label', { for: id, title: opts.title });
  if (opts.labelHTML) label.innerHTML = opts.label; else label.textContent = opts.label;
  const wrap = el('div', { class: 'slider' }, label, range, box);
  const [limLo, limHi] = opts.limits || [-Infinity, Infinity];
  const clamp = (v) => Math.max(limLo, Math.min(limHi, v));
  let value = opts.value;

  const toPos = (v) => {
    if (log) return Math.round((Math.log(v / lo) / Math.log(hi / lo)) * STEPS);
    return Math.round(((v - lo) / (hi - lo)) * STEPS);
  };
  const fromPos = (p) => {
    let v = log ? lo * Math.pow(hi / lo, p / STEPS) : lo + ((hi - lo) * p) / STEPS;
    if (opts.step && !log) v = Math.round(v / opts.step) * opts.step;
    return +v.toPrecision(6);
  };
  const show = () => {
    range.value = Math.max(0, Math.min(STEPS, toPos(value)));
    box.value = +(+value).toPrecision(5);
  };
  range.addEventListener('input', () => {
    value = fromPos(+range.value);
    box.value = +value.toPrecision(5);
    opts.onInput?.(value);
  });
  // ('change' on a range input: the pointer let go, or a key's step done.)
  range.addEventListener('change', () => opts.onRelease?.(value));
  box.addEventListener('change', () => {
    let v = parseFloat(box.value);
    if (!Number.isFinite(v) || (log && v <= 0)) { show(); return; }
    v = clamp(v);
    if (log && !(v > 0)) { show(); return; }
    value = v;
    // Typed values may go outside the track: widen it.
    if (v < lo) lo = v;
    if (v > hi) hi = v;
    show();
    opts.onInput?.(value);
    opts.onRelease?.(value);
  });
  show();
  Object.defineProperty(wrap, 'value', {
    get: () => value,
    set: (v) => { value = v; show(); },
  });
  wrap.setRange = (a, b) => { lo = a; hi = b; show(); };
  wrap.clamp = clamp;
  wrap.input = range;
  wrap.box = box;
  return wrap;
}

/**
 * A row of mutually exclusive buttons.  items: [{value, label, title, html}].
 * Returns the element with .value (get/set).
 */
export function segmented(items, value, onChange, opts = {}) {
  const wrap = el('div', { class: 'seg', role: 'group', 'aria-label': opts.label });
  const buttons = items.map((it) => {
    const b = el('button', { type: 'button', title: it.title || '', 'aria-pressed': String(it.value === value), class: it.class });
    if (it.html) b.innerHTML = it.html; else b.textContent = it.label;
    b.addEventListener('click', () => { set(it.value); onChange?.(it.value); });
    wrap.append(b);
    return b;
  });
  function set(v) {
    value = v;
    items.forEach((it, i) => buttons[i].setAttribute('aria-pressed', String(it.value === v)));
  }
  Object.defineProperty(wrap, 'value', { get: () => value, set });
  return wrap;
}

/** A toggle button (aria-pressed).  Returns the button with .on (get/set). */
export function toggle(label, on, onChange, title = '') {
  const b = el('button', { type: 'button', title, 'aria-pressed': String(!!on) });
  if (label.startsWith('<')) b.innerHTML = label; else b.textContent = label;
  b.addEventListener('click', () => { set(!on); onChange?.(on); });
  function set(v) { on = !!v; b.setAttribute('aria-pressed', String(on)); }
  Object.defineProperty(b, 'on', { get: () => on, set });
  return b;
}

/** Sensible slider ranges for a parameter, guessed from its name. */
export function guessRange(name, hints = {}) {
  if (hints[name]) return hints[name];
  const L = hints.L ?? 10;
  if (/^(x|y)0$/.test(name) || /^(x|y)c$/.test(name) || name === 'b') return { min: -L, max: L, value: 0 };
  if (/^(sigma|s|w|width|a|L|d|R|r0|b0)\d*$/.test(name)) return { min: 0.05 * L, max: L, value: 0.1 * L };
  if (/^(p|k|kx|ky|p0|k0)\d*$/.test(name)) return { min: -10, max: 10, value: 2 };
  if (/^(V|U|E|A|F|g|lambda|alpha|beta)\d*$/.test(name)) return { min: 0, max: 20, value: 5 };
  if (/^(omega|w0|f|nu)\d*$/.test(name)) return { min: 0, max: 5, value: 1 };
  if (/^(n|m)\d*$/.test(name)) return { min: 0, max: 10, value: 1, step: 1 };
  if (/^(phi|phase|theta|delta)\d*$/.test(name)) return { min: -Math.PI, max: Math.PI, value: 0 };
  return { min: -10, max: 10, value: 1 };
}

/**
 * A typed expression: an input, a MathML preview of what was understood, an error line, and a
 * slider for every free parameter (kept, with its value, as long as the name is used).
 *   opts: label (HTML), value, variables, onChange(expr, params) called on every valid change
 *         and every parameter move; onRelease(expr, params) when a parameter's slider is let go
 *         (see slider); hints: { name: {min, max, value, step, limits} }; reserved: names that
 *         are supplied by the demo (no sliders).
 * Returns the element with .set(source, params), .params (current values), .expr.
 */
export function exprField(opts) {
  const input = el('input', { type: 'text', spellcheck: false, autocomplete: 'off', value: opts.value || '' });
  const label = el('label');
  label.innerHTML = opts.label;
  const preview = el('div', { class: 'preview', 'aria-live': 'polite' });
  const error = el('div', { class: 'error' });
  const paramsBox = el('div', { class: 'params' });
  const wrap = el('div', { class: 'expr' }, el('div', { class: 'line' }, label, input), preview, error, paramsBox);
  const sliders = new Map();
  const values = { ...(opts.params || {}) };
  let current = null;

  function sync(fire = true) {
    const r = tryParse(input.value, { variables: opts.variables || ['x'] });
    if (r.error) {
      input.classList.add('bad');
      error.textContent = r.error + (r.pos !== undefined ? ` (at character ${r.pos + 1})` : '');
      return;
    }
    input.classList.remove('bad');
    error.textContent = '';
    current = r.expr;
    preview.innerHTML = (opts.prefix || '') + current.mathml();
    const wanted = current.parameters.filter((p) => !(opts.reserved || []).includes(p));
    for (const [name, s] of sliders) if (!wanted.includes(name)) { s.remove(); sliders.delete(name); }
    for (const name of wanted) {
      if (sliders.has(name)) continue;
      const g = guessRange(name, opts.hints || {});
      if (values[name] === undefined) values[name] = g.value;
      const lo = Math.min(g.min, values[name]), hi = Math.max(g.max, values[name]);
      const s = slider({
        label: `<math>${identifierMathML(name)}</math>`, labelHTML: true, min: lo, max: hi,
        step: g.step, value: values[name], limits: g.limits,
        onInput: (v) => { values[name] = v; opts.onChange?.(current, paramValues()); },
        onRelease: opts.onRelease ? (v) => opts.onRelease(current, paramValues()) : undefined,
      });
      sliders.set(name, s);
    }
    // Keep the sliders in the order the names appear.
    for (const name of wanted) paramsBox.append(sliders.get(name));
    if (fire) opts.onChange?.(current, paramValues());
  }
  function paramValues() {
    const out = {};
    for (const name of sliders.keys()) out[name] = values[name];
    return out;
  }
  let timer = 0;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(sync, 150); });
  input.addEventListener('change', () => { clearTimeout(timer); sync(); });

  wrap.set = (source, params = {}, fire = true) => {
    input.value = source;
    for (const [k, v] of Object.entries(params)) {
      values[k] = v;
      if (sliders.has(k)) { sliders.get(k).remove(); sliders.delete(k); }
    }
    sync(fire);
  };
  // New slider ranges (for a new domain, say): the sliders are rebuilt on the next set().
  wrap.setHints = (hints) => { opts.hints = hints; };
  wrap.setParam = (name, v, fire = true) => {
    values[name] = v;
    if (sliders.has(name)) sliders.get(name).value = v;
    if (fire && current) opts.onChange?.(current, paramValues());
  };
  Object.defineProperty(wrap, 'expr', { get: () => current });
  Object.defineProperty(wrap, 'params', { get: paramValues });
  Object.defineProperty(wrap, 'source', { get: () => input.value });
  wrap.input = input;
  sync(false);
  return wrap;
}

/**
 * The experiments drawer.  Every <article class="exp" data-setup="name"> inside it gets a
 * "Set it up" button that calls setups[name]().  Math in $...$ is rendered.  An experiment with
 * data-frame="WxH" also gets its still picture, frames/name.webp (made by tools/frames.py),
 * under the button: what the experiment looks like when it is working.  Clicking it sets it up.
 */
export function drawer(drawerEl, openButton, setups = {}) {
  renderMath(drawerEl);
  const close = el('button', { type: 'button', class: 'icon', title: 'Close', 'aria-label': 'Close' }, '✕');
  const header = drawerEl.querySelector('header');
  header?.append(close);
  const setOpen = (open) => {
    drawerEl.classList.toggle('open', open);
    openButton?.setAttribute('aria-expanded', String(open));
  };
  close.addEventListener('click', () => setOpen(false));
  openButton?.addEventListener('click', () => setOpen(!drawerEl.classList.contains('open')));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  for (const art of drawerEl.querySelectorAll('.exp[data-setup]')) {
    const name = art.dataset.setup;
    const b = el('button', { type: 'button', class: 'primary setup' }, 'Set it up');
    b.addEventListener('click', () => {
      setups[name]?.();
      if (window.matchMedia('(max-width: 900px)').matches) setOpen(false);
    });
    const h = art.querySelector('h3');
    (h ? h.nextSibling : art.firstChild) ? art.insertBefore(b, h ? h.nextSibling : art.firstChild) : art.append(b);
    const size = /^(\d+)x(\d+)$/.exec(art.dataset.frame || '');
    if (size) {
      const title = (h?.textContent || name).trim();
      const img = el('img', { src: `frames/${name}.webp`, width: size[1], height: size[2], loading: 'lazy', decoding: 'async',
        alt: `A still of this experiment when it is working: ${title}`, title: 'Set it up' });
      img.addEventListener('click', () => b.click());
      b.after(el('figure', { class: 'frame' }, img));
    }
  }
  return { open: () => setOpen(true), close: () => setOpen(false) };
}

let toastTimer = 0;
/** A short message at the bottom of the window. */
export function toast(text, ms = 2500) {
  let t = $('.toast');
  if (!t) { t = el('div', { class: 'toast', role: 'status' }); document.body.append(t); }
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ------------------------------------------------------------------- state in the URL

/** Read the URL hash as a plain object of strings: #a=1&b=x%5E2 -> {a: '1', b: 'x^2'}. */
export function readHash() {
  const out = {};
  const h = location.hash.replace(/^#/, '');
  if (!h) return out;
  for (const [k, v] of new URLSearchParams(h)) out[k] = v;
  return out;
}

// The hash as this page last saw or wrote it.  Pages write their state a moment after a change; a new address
// (a link followed, a hash typed) may have arrived meanwhile, its hashchange event still on the way.
let knownHash = globalThis.location?.hash;
globalThis.addEventListener?.('hashchange', () => { knownHash = location.hash; });

/** Write an object into the hash without adding a history entry; not over a new address the page has yet to be told of. */
export function writeHash(obj) {
  if (location.hash !== knownHash) return;
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  history.replaceState(null, '', s ? `#${s}` : location.pathname + location.search);
  knownHash = location.hash;
}

/** Copy text to the clipboard, falling back to a prompt. */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { window.prompt('Copy this:', text); return false; }
}
