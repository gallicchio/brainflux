#!/usr/bin/env python3
"""Drive "Inside an MRI scanner" like a student: the eight steps in order, what each one measures,
the numbers the page quotes, the drags and clicks the hints promise, each coil switched off, the
drawer, the address, both themes and a phone's screen.  The clock is held and moved from here."""
import json, math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', 'tools'))
from cdp import Browser

failures = []
def check(cond, msg):
    print(('ok    ' if cond else 'FAIL  ') + msg)
    if not cond: failures.append(msg)
def near(a, b, tol): return abs(a - b) <= tol

EXPS = ['start', 'pulse', 'listen', 'moveslice', 'column', 'stripes', 'picture', 'fewrows', 'nox', 'noz', 'stack', 'lesion', 'brain']
USES = {1: 'main', 2: 'main,radio', 3: 'main,radio', 4: 'main,radio,z', 5: 'main,radio,z,x', 6: 'main,radio,z,y,x', 7: 'main,radio,z,y,x', 8: 'main,radio,z,y,x'}
LIT = "[...document.querySelectorAll('.coil:not(.unused)')].map((e) => e.dataset.coil).join()"
CENTRE = "((sel) => { const c = document.querySelector(sel), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const s = new Set(); for (let i = 0; i < d.length; i += 4 * 97) s.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4)); return s.size; })"

with Browser('mri3d/index.html', size=(1400, 900)) as b:
    b.wait('window.__app && __app.ready', timeout=60)
    b.wait('__app.loaded', timeout=60)
    b.eval('__app.hold(true); __app.goTo(1); __app.step(1/30, 30); 0')
    # ------------------------------------------------------------ the steps, by the Next button
    check(b.eval('__app.state.step') == 1 and near(b.eval('__app.state.u'), 1, 0.01), 'it opens on the magnet, with the protons lining up')
    titles = []
    for n in range(1, 9):
        lit = ','.join(sorted(b.eval(LIT).split(','))); want = ','.join(sorted(USES[n].split(',')))
        b.eval('__app.step(1/30, 12); 0')
        titles.append(b.eval("document.querySelector('#step-title').textContent"))
        rich = b.eval(f"{CENTRE}('#scene')"), b.eval(f"{CENTRE}('#panel')"), b.eval(f"{CENTRE}('#timeline')")
        check(lit == want and min(rich) > 4 and rich[0] > 60, f'step {n}, "{titles[-1]}": uses {USES[n]}; all three pictures drawn ({rich} colours)')
        if n < 8: b.click('#next'); b.eval('__app.hold(true); 0')
    check(len(set(titles)) == 8 and b.eval("document.querySelector('#next').disabled"), 'eight different steps, and Next stops at the last')
    b.eval("document.activeElement.blur()"); b.key('ArrowLeft'); check(b.eval('__app.state.step') == 7, 'the left arrow goes back a step')
    # ------------------------------------------------------------ what each measures
    b.eval('__app.goTo(2); __app.hold(true); 0')
    tip0 = b.eval('__app.at(-1.3).tip'); tip1 = b.eval('__app.at(1.18).tip')
    check(tip0 == 0 and near(tip1, math.pi / 2, 1e-6), f'step 2: the pulse tips the protons from 0 to {math.degrees(tip1):.1f} degrees')
    b.eval('__app.goTo(4); __app.hold(true); __app.at(0.2); 0')
    f = b.eval("document.querySelector('#readout').innerText").replace(' ', '').replace('\n', '')
    check('27.5mm' in f and '63.8749MHz' in f, f'step 4: the slice at 27.5 mm is picked at 63.8655 + 0.00937 MHz ({f[:60]})')
    r = b.box('#panel'); k0 = b.eval('__app.state.k')
    X = lambda z: (46 + (z + 120) / 240 * (r[2] - 60)) / r[2]
    b.drag('#panel', (X(27.5), 0.35), (X(-40), 0.35)); k1 = b.eval('__app.state.k')
    check(k0 == 29 and k1 == 15 or k1 == 16, f'dragging the graph moves the slice (from slice {k0} to {k1})')
    b.drag('#panel', (0.2, 0.5 * 0), (0.2, 0.0))
    b.eval('__app.goTo(5); __app.hold(true); __app.at(6.1); 0')
    good = b.eval("""(() => { const s = __app.state, n = 128, col = new Float64Array(n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) col[i] += s.heard[j * n + i];
        const top = Math.max(...col), got = Math.max(...s.spectrum); let w = 0; for (let i = 0; i < n; i++) w = Math.max(w, Math.abs(col[i] / top - s.spectrum[i] / got)); return w; })()""")
    check(good < 1e-3, f'step 5: the signal sorted by pitch is the slice summed along its columns (within {good:.0e})')
    b.eval('__app.at(4.2); 0'); blur = b.eval("Math.max(...__app.state.spectrum) / __app.state.shadowPeak")
    check(blur < 0.2, f'and before the echo it has hardly begun ({blur:.2f} of its height)')
    b.eval('__app.goTo(6); __app.hold(true); __app.at(3.4, {m: 5}); 0')
    check(near(b.eval('__app.state.wind.ky') * 256, 5, 1e-6), 'step 6: the y coil at step 5 leaves five stripes across the field of view')
    size = min((r[2] - 34) // 2, 0.62 * r[3]); x0 = round((r[2] - 2 * size - 14) / 2) + size + 14
    b.click('#panel', ((x0 + size / 2) / r[2], (42 + size * (64 - 20 + 0.5) / 128) / r[3])); m = b.eval('__app.state.m')
    check(m in (19, 20, 21), f'clicking a row of the table goes to its step ({m})')
    b.eval('__app.hold(true); __app.step(1/30, 240); 0'); check(b.eval('__app.state.rows[64 - __app.state.m] === 1 || __app.state.count > 0'), 'and measures it')
    # ------------------------------------------------------------ the picture and the solid
    b.eval('__app.goTo(7); __app.hold(true); 0')
    rms = "(() => { const s = __app.state; let a = 0, c = 0; for (let i = 0; i < 16384; i++) { a += (s.picture[i] - s.heard[i]) ** 2; c += s.heard[i] ** 2; } return Math.sqrt(a / c); })()"
    errs = []
    for n in (8, 32, 128):
        b.eval(f'for (let i = 0; i < 9000 && __app.state.count < {n}; i++) __app.step(1/40, 1); 0'); errs.append(b.eval(rms))
    check(errs[0] > errs[1] > errs[2] and errs[2] < 1e-6, f'step 7: the picture closes on the slice as rows come in (differences {errs[0]:.2f}, {errs[1]:.2f}, {errs[2]:.0e} at 8, 32 and 128 rows)')
    check('64 s' in b.eval("document.querySelector('#readout').innerText"), 'and the readout says how long the scan takes')
    for coil, words in (('y', 'left from right but not up from down'), ('x', 'up from down but not left from right'), ('z', 'whole head'), ('radio', 'silent'), ('main', 'nothing to hear')):
        b.eval(f"document.querySelector('[data-coil={coil}] button').click(); __app.draw(); 0")
        got = b.eval("""(() => { const p = __app.state.picture; let rows = new Set(), cols = new Set(), top = 0; for (const v of p) top = Math.max(top, v);
            if (top > 1e-9) p.forEach((v, i) => { if (v > 0.05 * top) { rows.add(i >> 7); cols.add(i & 127); } }); return [rows.size, cols.size]; })()""")
        ok = {'y': got[0] == 1 and got[1] > 45, 'x': got[1] == 1 and got[0] > 60, 'z': got[0] > 90 and got[1] > 60}.get(coil, got == [0, 0])
        check(ok and words in b.eval("document.querySelector('#lost').textContent"), f'without the {coil} coil the picture fills {got[0]} rows and {got[1]} columns, and the page says why')
        b.eval(f"document.querySelector('[data-coil={coil}] button').click(); __app.draw(); 0")
    b.eval('__app.goTo(8); __app.hold(true); for (let i = 0; i < 9000 && __app.state.stack < 48; i++) __app.step(1/20, 1); 0')
    check(b.eval('__app.state.stack') == 48 and '786' in b.eval("document.querySelector('#readout').innerText"), 'step 8: 48 slices stacked, 786 thousand numbers')
    az = b.eval('__app.state.model.az'); b.drag('#panel', (0.5, 0.4), (0.7, 0.4)); az2 = b.eval('__app.state.model.az')
    check(az2 - az > 0.4 and not b.eval('__app.state.spin'), f'dragging the head turns it ({az:.2f} to {az2:.2f} rad) and stops its own turning')
    b.click('#panel', (0.05, 0.96)); check(b.eval('__app.state.cut') == 'z' and b.eval('__app.state.cutAt.z') < -70, 'clicking the first picture of the strip cuts the head there')
    b.eval("document.querySelector('[data-coil=z] button').click(); 0"); b.wait("__app.solidKey === '11011'", timeout=30)
    check(b.eval("document.querySelector('#busy').hidden"), 'without the z coil the solid is made again')
    same = b.eval('(() => { const v = __app.vols.solid; for (let i = 0; i < v.n; i += 11) if (v.value[i] !== v.value[30 * v.n + i]) return false; return true; })()'); check(same, 'and is the same in every slice')
    # ------------------------------------------------------------ turning the scanner; the timeline
    b.eval('__app.goTo(4); __app.hold(true); __app.at(0); 0'); v0 = b.eval('__app.scene.view.az'); b.drag('#scene', (0.5, 0.5), (0.6, 0.5)); check(b.eval('__app.scene.view.az') > v0 + 0.2, 'dragging the scanner turns it')
    b.drag('#timeline', (0.3, 0.5), (0.6, 0.5)); t = b.eval('__app.state.t'); check(1.5 < t < 4.5 and not b.eval('__app.state.playing'), f'dragging along the timeline goes to that moment ({t:.2f} ms) and stops the clock')
    # ------------------------------------------------------------ the readout keeps still
    for n in (4, 6, 7):
        b.eval(f'__app.goTo({n}); __app.hold(true); __app.step(1/20, 1); 0')
        w = b.eval("""(() => { const at = () => [...document.querySelectorAll('#readout .fixnum')].map((e) => e.getBoundingClientRect().left); const a = at(); let m = 0; for (let i = 0; i < 12; i++) { __app.state.k = 4 + 3 * i; __app.step(1/20, 25); at().forEach((x, q) => { m = Math.max(m, Math.abs(x - a[q])); }); } return m; })()""")
        check(w < 0.5, f'step {n}: the readout keeps still while its numbers change ({w:.2f} px)')
    # ------------------------------------------------------------ the drawer and the address
    d = b.eval("""(() => { const h = document.querySelector('#help'), k = [...h.children]; return { first: k[1].className + k[1].querySelector('h3').textContent, math: k[1].querySelectorAll('math').length, bad: h.querySelectorAll('merror').length,
        order: [...h.querySelectorAll('.exp')].map((e) => e.dataset.setup), frames: h.querySelectorAll('figure.frame img').length, last: k.findIndex((e) => e.className === 'theory') > k.findLastIndex((e) => e.className === 'exp') }; })()""")
    check(d['first'] == 'startStart here' and d['math'] == 0 and d['bad'] == 0 and d['last'], 'the drawer starts with Start here, without equations, and ends with How it works; its equations render')
    check(d['order'] == EXPS and d['frames'] == len(EXPS), f"{len(d['order'])} experiments, each with its picture ({d['frames']})")
    for name in b.eval('Object.keys(__app.setups)'):
        b.eval(f'__app.setups[{json.dumps(name)}](); __app.hold(true); __app.step(1/30, 2); 0')
    check(not b.console, f'every set-up runs without a message in the console ({b.console[:2]})')
    b.goto('mri3d/index.html#step=7&off=x&z=2.5'); b.wait('window.__app && __app.loaded', timeout=60)
    check(b.eval('[__app.state.step, __app.state.on.x, __app.state.k].join()') == '7,false,24', 'the address brings back the step, the coil that is off, and the slice')
    b.goto('mri3d/index.html?again#step=8&cut=x&at=33'); b.wait('window.__app && __app.loaded', timeout=60)
    check(b.eval('[__app.state.stack, __app.state.cut, __app.state.cutAt.x].join()') == '48,x,33', 'and the cut of the solid')
    # ------------------------------------------------------------ a phone; the dark
    b.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=2, mobile=True)
    b.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'dark'}])
    wide = []
    for n in range(1, 9):
        b.eval(f'__app.goTo({n}); __app.hold(true); __app.step(1/30, 6); 0'); wide.append(b.eval('document.documentElement.scrollWidth'))
    y = b.eval("['#rail', '.guide', '#scene', '#panel', '#timeline', '#coils'].map((s) => document.querySelector(s).getBoundingClientRect().top)")
    check(max(wide) <= 390 and y == sorted(y), f'on a phone nothing sticks out ({max(wide)} px), and the words come before the pictures')
    check(b.eval("getComputedStyle(document.documentElement).getPropertyValue('--m-z').trim()") == '#5fcf7c' and not b.console, 'and in the dark, with no message in the console')

print(f'{len(failures)} failure(s)')
sys.exit(1 if failures else 0)
