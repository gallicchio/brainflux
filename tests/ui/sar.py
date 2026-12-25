#!/usr/bin/env python3
"""Drive "Synthetic aperture radar" like a student: the nine steps by the Next button, the drags and
clicks the hints promise, the numbers the page quotes, the slow work in the worker and without one, the
drawer, the address, both themes and a phone's screen.  The clock is held and moved from here."""
import json, os, re, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', 'tools'))
from cdp import Browser

failures = []
def check(cond, msg):
    print(('ok    ' if cond else 'FAIL  ') + msg)
    if not cond: failures.append(msg)
def near(a, b, tol): return abs(a - b) <= tol

EXPS = ['ruler', 'split', 'stops', 'lineup', 'wrong', 'share', 'bumps', 'alone', 'tower', 'second', 'toofar', 'cube', 'few', 'swell', 'both', 'truck', 'speed']
COLOURS = "((sel) => { const c = document.querySelector(sel), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, s = new Set(); for (let i = 0; i < d.length; i += 4 * 97) s.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4)); return s.size; })"

with Browser('sar/index.html', size=(1400, 900)) as b:
    S = lambda k: b.eval(f'__app.state.{k}')
    def go(call, wait=True):
        b.eval(f'__app.{call}; __app.hold(true); __app.draw(); 0')
        if wait: b.wait('__app.idle', timeout=60)
        b.eval('__app.draw(); 0')
    def num(label):          # the number after some words of the readout
        t = b.eval("document.querySelector('#readout').textContent").replace('−', '-').replace('\u2007', ' ')
        m = re.search(re.escape(label) + r'\s*\+?(-?[\d.]+)', t); return float(m.group(1)) if m else float('nan')
    def frac(frame, x, y):   # a place of a graph, as fractions of its canvas
        sel = {'map': '#left' if S('step') in (5, 7) else '#picture', 'side': '#right', 'turns': '#right', 'series': '#right', 'both': '#right', 'rec': '#picture', 'prof': '#left'}[frame]
        w = b.box(sel); f = b.eval(f'[__app.frames.{frame}.X({x}), __app.frames.{frame}.Y({y})]'); return sel, (f[0] / w[2], f[1] / w[3])
    def drag(frame, a, c): sel, p = frac(frame, *a); _, q = frac(frame, *c); b.drag(sel, p, q); b.eval('__app.draw(); 0')

    b.wait('window.__app && __app.ready', timeout=30)
    c0 = S('clock'); b.sleep(0.6); check(S('play') and S('clock') != c0, 'it opens with a pulse on its way')
    b.eval('__app.hold(true); 0')
    # ------------------------------------------------------------ the steps, by the Next button
    titles = []
    for n in range(1, 10):
        b.eval('__app.step(1/30, 40); 0'); b.wait('__app.idle', timeout=60); b.eval('__app.step(1/30, 120); 0')
        titles.append(b.eval("document.querySelector('#step-title').textContent")); rich = [b.eval(f"{COLOURS}('{q}')") for q in ('#world', '#picture', '#left', '#right')]
        check(S('step') == n and min(rich) >= 4 and rich[0] > 12, f'step {n}, "{titles[-1]}": all four pictures drawn ({rich} colours)')
        if n < 9: b.click('#next'); b.eval('__app.hold(true); 0')
    check(len(set(titles)) == 9 and b.eval("document.querySelector('#next').disabled"), 'nine different steps, and Next stops at the last')
    # ------------------------------------------------------------ 1: distance and arrow
    go('goTo(1)'); d0, a0 = num('distance'), num('arrow at'); y = b.eval('Math.sqrt((Math.hypot(14, 82, 60) + 0.5) ** 2 - 14 ** 2 - 3600)')
    b.eval(f'__app.at({{marks: [{{x: 14, y: {y}}}]}}); 0'); check(near(num('distance') - d0, 0.5, 0.011) and near(num('arrow at'), a0, 1), f'step 1: half a wave farther, the arrow is back at {a0:.0f} degrees')
    drag('map', (14, y), (-20, 100)); check(near(S('marks[0].x'), -20, 0.6) and near(S('marks[0].y'), 100, 0.6), 'dragging the reflector on the map moves it')
    # ------------------------------------------------------------ 2: Doppler
    go('goTo(2)'); drag('rec', (-50, 120), (12, 120)); check(near(S('u'), 12, 0.6) and near(num('the arrow turns'), 0, 0.31), 'step 2: straight across from the reflector its arrow stands still')
    b.eval('__app.at({u: 30}); 0'); check(near(num('the arrow turns'), -2 * 30 * 18 / (18 ** 2 + 82 ** 2 + 3600) ** .5, 0.06), f"and 18 m past it turns {num('the arrow turns')} times a second")
    # ------------------------------------------------------------ 3: adding
    go('goTo(3, {u: 75})'); lined = "(() => { const m = /; the bar/; return +(/(\\d+)% lined/.exec(document.querySelector('#readout').textContent.replace(/\\u2007/g, ''))[1]); })()"
    a = b.eval(lined); drag('map', (0, 80), (2.2, 80)); c = b.eval(lined); drag('map', (2.2, 80), (20, 98)); e = b.eval(lined); check(a > 97 and c < 25 and e > 80, f'step 3: the arrows line up on a reflector ({a}%), not beside it ({c}%), and on another ({e}%)')
    go('setups.bumps()'); bad = b.eval(lined); b.eval("[...document.querySelectorAll('#knobs button')].find((q) => q.textContent === 'path known').click(); __app.draw(); 0"); good = b.eval(lined); check(bad < 75 and good > 97, f'a bumpy flight: {bad}%, and with the path known {good}%')
    # ------------------------------------------------------------ 4: no heights
    go('goTo(4, {u: 75})'); y0 = b.eval('Math.sqrt(__app.state.pr ** 2 - 3600)'); drag('side', (52, 0), (66, 17)); y1 = b.eval('Math.sqrt(__app.state.pr ** 2 - 3600)'); check(near(y0, 52, 0.1) and near(y1, 50.6, 1.2), f'step 4: the top of the tower wall, at y = 66 m, is drawn at {y1:.1f} m')
    # ------------------------------------------------------------ 5: two heights
    go('goTo(5)'); h = num('height'); check(near(h, 14, 0.8) and near(num('once round for every'), 13.3, 0.2), f'step 5: the hilltop comes out {h} m high'); drag('map', (-16, 87), (47, 80)); check(near(num('height'), 0, 0.8), f"and the open field {num('height')} m")
    p = b.eval("(() => { const r = document.querySelector('#picture').getBoundingClientRect(); __app.cam2.size(r.width, r.height); const q = __app.cam2.at(-16, 96, 14); return [q[0] / r.width, q[1] / r.height]; })()"); b.click('#picture', p); b.eval('__app.draw(); 0')
    check(near(S('px'), -16, 2.5) and near(num('height'), 14, 1.2), f"clicking the hilltop in the model picks it (x = {S('px'):.1f}, {num('height')} m)")
    # ------------------------------------------------------------ 6: many heights
    go('goTo(6)'); n = b.eval('__app.jobs.get("cloud").points.length'); check(n > 8000, f'step 6: {n} points in the model')
    drag('prof', (0.01, 10), (0.01, 0.4)); check(near(S('z'), 0.4, 0.4), 'dragging the graph guesses another height'); b.eval("[...document.querySelectorAll('#knobs button')].find((q) => q.textContent === 'Best guess').click(); __app.draw(); 0"); check(near(S('z'), 10, 0.6), '“Best guess” finds the wall again')
    p = b.eval("(() => { const r = document.querySelector('#picture').getBoundingClientRect(); __app.cam2.size(r.width, r.height); const q = __app.cam2.at(-2, 104, 19.5); return [q[0] / r.width, q[1] / r.height]; })()"); b.click('#picture', p); check(near(S('px'), -2, 2) and S('z') > 14, f"clicking the mast picks it ({S('px'):.1f}, {S('z'):.1f} m)")
    az = b.eval('__app.cam.az'); b.drag('#picture', (0.5, 0.5), (0.7, 0.4)); check(b.eval('__app.cam.az') > az + 0.3 and b.eval('__app.cam2.az === __app.cam.az'), 'dragging the model turns it, and the world with it')
    # ------------------------------------------------------------ 7: later
    go('goTo(7)'); check(near(num('risen'), 90, 5) and near(num('really'), 90, 0.5), f"step 7: the hill has risen {num('risen')} cm in three years, really 90"); drag('series', (36, 40), (12, 40)); check(S('k') == 4 and near(num('risen'), 30, 3), f"after one, {num('risen')} cm")
    # ------------------------------------------------------------ 8: both
    go('goTo(8)'); a = b.eval(lined); drag('both', (18, -16), (8, 10)); c = b.eval(lined); drag('both', (8, 10), (18, -16)); e = b.eval(lined); check(a > 85 and c < 45 and e > 80, f'step 8: the arrows line up for the true height and rate only ({a}%, {c}%, {e}%)')
    # ------------------------------------------------------------ 9: a mover
    go('goTo(9, {u: 75})'); peak = "(() => { const p = __app.picture(), g = p.grid; let b = 0, m = 0; for (let q = 0; q < p.re.length; q++) { const a = Math.hypot(p.re[q], p.im[q]); if (a > m) { m = a; b = q; } } return [g.x0 + g.dx * (b % g.nx), m]; })()"
    a = b.eval(peak); b.eval("[...document.querySelectorAll('#knobs button')].find((q) => q.textContent === 'Guess right').click(); __app.draw(); 0"); c = b.eval(peak); check(near(a[0], 21.5, 0.9) and near(c[0], 34.5, 0.6) and c[1] > a[1], f'step 9: the truck shows up at x = {a[0]:.1f} m, and at {c[0]:.1f} m, brighter, when its speed is guessed')
    # ------------------------------------------------------------ the readout keeps still
    for n, change in ((2, 'u: -70 + 12 * i'), (3, 'gx: -20 + 3 * i, gy: 60 + 4 * i'), (6, 'z: -4 + 2 * i, n: 1 + i'), (8, 'z: -4 + 2 * i, rate: -0.4 + 0.06 * i')):
        go(f'goTo({n})'); w = b.eval(f"""(() => {{ const at = () => [...document.querySelectorAll('#readout .fixnum')].map((e) => e.getBoundingClientRect().left); const all = []; for (let i = 0; i < 12; i++) {{ __app.at({{ {change} }}); all.push(at()); }} const n = Math.max(...all.map((a) => a.length)), full = all.filter((a) => a.length === n); return Math.max(...full.flatMap((a) => a.map((x, k) => Math.abs(x - full[0][k])))); }})()""")
        check(w < 0.5, f'step {n}: the readout keeps still while its numbers change ({w:.2f} px)')
    # ------------------------------------------------------------ the drawer and the address
    d = b.eval("""(() => { const h = document.querySelector('#help'), k = [...h.children]; return { first: k[1].className + k[1].querySelector('h3').textContent, math: k[1].querySelectorAll('math').length, bad: h.querySelectorAll('merror').length,
        order: [...h.querySelectorAll('.exp')].map((e) => e.dataset.setup), frames: h.querySelectorAll('figure.frame img').length, last: k.findIndex((e) => e.className === 'theory') > k.findLastIndex((e) => e.className === 'exp') }; })()""")
    check(d['first'] == 'startStart here' and d['math'] == 0 and d['bad'] == 0 and d['last'], 'the drawer starts with Start here, without equations, and ends with How it works; its equations render')
    check(d['order'] == EXPS and d['frames'] == len(EXPS) and sorted(b.eval('Object.keys(__app.setups)')) == sorted(EXPS), f"{len(d['order'])} experiments, each with its picture ({d['frames']})")
    for name in EXPS: b.eval(f'__app.setups[{json.dumps(name)}](); __app.hold(true); __app.step(1/30, 3); 0')
    check(not b.console, f'every set-up runs without a message in the console ({b.console[:2]})')
    b.goto('sar/index.html#step=6&n=5&gap=2&px=-2&pr=108&z=7'); b.wait('window.__app && __app.ready', timeout=30); check([S(k) for k in ('step', 'n', 'gap', 'px', 'pr', 'z', 'play')] == [6, 5, 2, -2, 108, 7, False], 'the address brings back a step with its settings')
    b.eval("location.hash = '#step=3&gx=900&gy=abc&part=0.5'; 0"); b.wait('__app.state.step === 3'); check(S('gx') == 52 and S('gy') == 80 and S('part') == 0.5 and S('u') == 75, 'nonsense in the address is brought within range')
    # ------------------------------------------------------------ without a worker
    b.call('Page.addScriptToEvaluateOnNewDocument', source='delete window.Worker;'); b.goto('sar/index.html?alone#setup=few'); b.wait('window.__app && __app.ready', timeout=30); b.wait('__app.idle', timeout=90); check(b.eval('__app.jobs.get("cloud").points.length') > 5000 and not b.console, 'without a worker the page does the work itself')
    # ------------------------------------------------------------ a phone; the dark
    b.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=2, mobile=True); b.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'dark'}])
    wide = []
    for n in range(1, 10): b.eval(f'__app.goTo({n}); __app.hold(true); __app.step(1/30, 6); 0'); wide.append(b.eval('document.documentElement.scrollWidth'))
    y = b.eval("['#rail', '.guide', '#world', '#picture', '#left', '#right', '#readout', '#knobs'].map((s) => document.querySelector(s).getBoundingClientRect().top)")
    check(max(wide) <= 390 and y == sorted(y), f'on a phone nothing sticks out ({max(wide)} px), and the words come before the pictures')
    check(b.eval("getComputedStyle(document.documentElement).getPropertyValue('--r-one').trim()") == '#6cb0ff' and not b.console, f'and in the dark, with no message in the console ({b.console[:2]})')

print(f'{len(failures)} failure(s)')
sys.exit(1 if failures else 0)
