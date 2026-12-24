#!/usr/bin/env python3
"""Drive "Poles and zeros" like a student: drag poles, zeros and curves with the pointer, cross the line,
let go a hundred copies, close a loop and turn its gain, and check that the numbers and pictures follow."""
import json, math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', 'tools'))
from cdp import Browser

failures = []
def check(cond, msg):
    print(('ok    ' if cond else 'FAIL  ') + msg)
    if not cond: failures.append(msg)
def near(a, b, tol): return abs(a - b) <= tol

EXPS = ['start', 'one', 'shares', 'resonance', 'notch', 'cancel', 'wrongway', 'land', 'pull', 'allpass', 'cloud', 'line', 'hill', 'pushed', 'noise', 'drift', 'servo', 'toomuch', 'broom', 'broomzero', 'shower']

with Browser('polezero/index.html', size=(1400, 900)) as b:
    b.wait('window.__app && __app.ready', timeout=60)
    b.eval('__app.hold(true); 0')
    items = lambda: b.eval('__app.state.items.map((q) => [q.kind, q.re, q.pair ? q.im : null])')
    text = lambda sel: b.eval(f'document.querySelector({json.dumps(sel)}).innerText').replace('\n', ' ')
    squeezed = lambda sel='#readout': ''.join(text(sel).split())
    colours = lambda sel: b.eval("((sel) => { const c = document.querySelector(sel), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, s = new Set(); for (let i = 0; i < d.length; i += 4 * 97) s.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4)); return s.size; })(" + json.dumps(sel) + ")")
    def setup(name): b.eval(f'__app.setups.{name}(); __app.hold(true); __app.draw(); 0')
    def plane(re, im):
        w, h = b.box('#plane')[2:]; x, y = b.eval(f'[__app.view.X({re}), __app.view.Y({im})]'); return x / w, y / h
    def curve(n, x, dy=0):
        w, h = b.box(f'#{n}')[2:]; px, py = b.eval(f'(() => {{ __app.draw(); const o = __app.frames[{json.dumps(n)}]; return [o.f.X({x}), o.f.Y(o.value({x}))]; }})()'); return px / w, (py - dy) / h
    def tab(i): b.click(f'#rail button:nth-child({i})'); b.eval('__app.hold(true); __app.draw(); 0')

    # ------------------------------------------------------------ dragging poles and zeros
    check(items() == [['p', -0.4, 3]] and min(colours(c) for c in ('#plane', '#size', '#kick', '#second')) > 4, 'it opens with one pair of poles and its four pictures')
    r = squeezed(); check('fadesbyeevery2.50s' in r and 'swingsonceevery2.09s' in r and 'size×3.808' in r, f'the readout says what the pole does ({r[:80]})')
    peak = lambda: b.eval('(() => { const y = [...__app.D.kick]; return Math.max(...y.slice(-60).map(Math.abs)); })()')
    p0 = peak(); b.drag('#plane', plane(-0.4, 3), plane(-1.5, 3)); q = items()[0]; p1 = peak()
    check(near(q[1], -1.5, 0.03) and near(q[2], 3, 0.03) and p1 < 1e-3 * p0, f'dragging the × left makes the ringing die sooner ({p0:.1e} to {p1:.1e} at the end)')
    b.eval('__app.draw(); 0'); b.drag('#plane', plane(-1.5, -3), plane(0.3, -4)); q = items()[0]
    check(near(q[1], 0.3, 0.03) and near(q[2], 4, 0.03) and peak() > 10, 'its mirror image can be dragged too; over the line, the answer grows')
    b.key('z', modifiers=2) if 'modifiers' in b.key.__code__.co_varnames else b.click('#edit-row button:nth-child(2)'); check(near(items()[0][1], -1.5, 0.03), 'Undo puts it back')
    b.eval('__app.draw(); 0'); b.drag('#plane', plane(-1.5, 3), plane(-1, 0)); q = items(); check(len(q) == 2 and all(v[2] is None and near(v[1], -1, 0.03) for v in q), 'a pair dropped on the axis becomes two real poles')
    b.eval('__app.draw(); 0'); b.drag('#plane', plane(-1, 0), plane(-2, 0)); q = sorted(v[1] for v in items()); check(near(q[0], -2, 0.03) and near(q[1], -1, 0.03), 'which can be dragged apart along it')
    b.eval('__app.draw(); 0'); b.drag('#plane', plane(-2, 0), plane(-1.2, 2)); q = items(); check(len(q) == 1 and near(q[0][2], 2, 0.05), 'and lifted off it, they are a pair again')
    setup('one'); b.drag('#plane', plane(-1, 0), plane(-2, 2)); q = items(); check(len(q) == 1 and q[0][2] is None and near(q[0][1], -2, 0.03), 'a single real pole stays on the axis')
    b.click('.add button:nth-child(4)'); check(len(items()) == 1 and 'never has more zeros than poles' in text('.toast'), 'more zeros than poles are refused, with the reason')
    b.click('.add button:nth-child(2)'); b.click('.add button:nth-child(4)'); q = items(); check([v[0] for v in q] == ['p', 'p', 'z'], 'the buttons add poles and zeros')
    b.eval('__app.draw(); 0'); z = q[2]; b.eval("document.querySelector('#plane').focus()"); b.key('ArrowLeft'); b.key('ArrowDown'); q = items()[2]; check(near(q[1], z[1] - 0.05, 1e-6) and near(q[2], z[2] - 0.05, 1e-6), 'the arrow keys move the chosen one')
    b.key('Delete'); check(len(items()) == 2, 'and Delete takes it away')
    # ------------------------------------------------------------ what the experiments say
    setup('cancel'); before = b.eval('Math.max(...[...__app.D.kick].slice(-80).map(Math.abs))'); b.drag('#plane', plane(-0.9, 2.2), plane(-0.25, 3)); after = b.eval('Math.max(...[...__app.D.kick].slice(-80).map(Math.abs))')
    check(after < 0.06 * before, f'a zero dropped on the pole silences the ringing ({before:.3f} to {after:.1e})')
    setup('resonance'); s = b.eval('Math.hypot(...[__app.D.sys].map(() => 0)) || __app.D.second.reduce((a, v) => Math.max(a, Math.abs(v)), 0)'); check(near(s, 12.5, 0.25) and 'size×12.5' in squeezed(), f'near the line the tone comes out 12.5 times as large ({s:.2f})')
    setup('notch'); check(b.eval('Math.max(...[...__app.D.second].slice(-60).map(Math.abs))') < 1e-4 and 'isblocked' in squeezed(), 'the notch: the tone at the zero dies out')
    setup('wrongway'); y = b.eval('[Math.min(...__app.D.second), __app.D.second[__app.D.second.length - 1]]'); check(y[0] < -0.3 and near(y[1], 1, 0.01), f'a zero on the right: first down to {y[0]:.2f}, then up to {y[1]:.2f}')
    setup('allpass'); check(b.eval('[0.5, 1.5, 2.5, 4].every((w) => Math.abs(__app.frames.size.value(w)) < 1e-9)'), 'the all-pass filter lets every frequency through at full size')
    # ------------------------------------------------------------ pulling curves
    setup('pull'); y0 = b.eval('__app.frames.size.value(2.9)'); a, c = curve('size', 2.9), curve('size', 2.9, 40); b.drag('#size', a, c, steps=10); y1 = b.eval('(__app.draw(), __app.frames.size.value(2.9))'); q = min((v for v in items() if v[2]), key=lambda v: abs(v[2] - 2.9))
    check(y1 - y0 > 0.25 and q[1] > -0.6, f'pulling the frequency curve up at 2.9 lifts it {10 ** (y1 - y0):.1f} times and brings a pole to the line ({q[1]:.2f})')
    setup('start'); a, c = curve('second', 6.75), curve('second', 6.75, 25); before = items()[0]; b.drag('#second', a, c, steps=10); q = items()[0]; check(q[1] > before[1] + 0.05, f'pulling the step’s curve up at 6.75 s makes it ring longer ({before[1]} to {q[1]:.2f})')
    setup('start'); a, c = curve('kick', 11.25), curve('kick', 11.25, 45); b.drag('#kick', a, c, steps=10); check(items()[0][1] > -0.15, f'and a late dot of the kick’s curve pulls the pole to the line ({items()[0][1]:.2f})')
    setup('start'); a = curve('size', 1, -60); b.drag('#size', a, curve('size', 4, -60)); w = b.eval('__app.state.w'); check(near(w, 4, 0.05) and items()[0][1] == -0.4, f'away from the curve a drag chooses the frequency instead ({w:.2f})')
    b.eval('__app.draw(); 0'); b.drag('#plane', plane(0, w), plane(0, 1)); check(near(b.eval('__app.state.w'), 1, 0.03), 'as does the violet dot on the plane')
    # ------------------------------------------------------------ a hundred copies
    tab(2); check(b.eval('__app.state.view') == 2 and items()[0][1] == -0.4 and 'stable:whatevertheystartedwithisforgotten' in squeezed(), 'the second view takes over the same system, and says it is stable')
    seen = lambda: b.eval('[__app.D.seen[0], __app.D.seen[__app.D.seen.length - 1], __app.D.cloud.count]')
    v = seen(); check(v[2] == 100 and v[1] < 0.02 * v[0], f'100 copies close up from {v[0]:.2f} to {v[1]:.4f}')
    b.eval('__app.draw(); 0'); b.drag('#plane', plane(-0.4, 3), plane(0.3, 3)); v = seen(); check(v[1] > 30 * v[0] and 'unstable' in text('#readout'), f'over the line they spread from {v[0]:.2f} to {v[1]:.0f}')
    setup('hill'); b.eval('__app.at(5.5); 0'); sides = b.eval('(() => { const c = __app.D.cloud; let l = 0, r = 0; for (let q = 0; q < c.count; q++) { const v = c.y[q * c.M + c.M - 1]; if (v < -1) l++; if (v > 1) r++; } return [l, r]; })()')
    check(min(sides) > 30 and colours('#bowl') > 8, f'from the top of the hill {sides[0]} go one way and {sides[1]} the other')
    setup('noise'); lo = b.eval('[__app.D.cloud.spread[150], __app.D.cloud.spread[300]]'); check(near(lo[0], lo[1], 0.02 * lo[1]) and 'shaken by its own noise' in text('#guide-text'), 'shaken by noise, a stable cloud stops widening, and the words change with it')
    setup('drift'); lo = b.eval('[__app.D.cloud.spread[150], __app.D.cloud.spread[__app.D.cloud.M - 1]]'); check(near(lo[1] / lo[0], math.sqrt(b.eval('(__app.D.cloud.M - 1) / 150')), 0.01), 'a pole at zero: it widens as the square root of the time')
    t0 = b.eval('__app.state.t'); b.eval('__app.hold(false); 0'); b.sleep(0.8); b.eval('__app.hold(true); 0'); check(b.eval('__app.state.t') > t0 + 0.5, 'the clock runs'); b.click('#c-play button'); check(b.eval('__app.state.playing') is False, 'Pause stops it')
    # ------------------------------------------------------------ feedback
    setup('start'); tab(3); check(b.eval('__app.state.items.length') == 2 and b.eval('__app.state.K') == 1, 'the third view opens on the motor, K = 1')
    tab(1); check(items() == [['p', -0.4, 3]], 'and going back finds the first system as it was')
    setup('toomuch'); check('3.00timesthisK' in squeezed(), 'three lags at K = 4 can take three times as much'); poles = lambda: b.eval('__app.D.poles')
    top = lambda: max((p for p in poles()), key=lambda p: p[1])
    p = top(); target = b.eval('(() => { const tr = __app.D.track, j = __app.D.poles.reduce((b, p, i, a) => (p[1] > a[b][1] ? i : b), 0); for (let i = 0; i < tr.gains.length; i++) if (tr.gains[i] > 16) return [...tr.at[i][j], tr.gains[i]]; })()')
    b.drag('#plane', plane(p[0], p[1]), plane(target[0] + 0.05, target[1] - 0.05)); K = b.eval('__app.state.K'); check(near(K, target[2], 1.2) and top()[0] > 0 and 'unstable' in text('#readout'), f'dragging a loop’s pole along its track past the line takes K to {K:.1f}: unstable')
    b.eval("document.querySelectorAll('#c3 .seg')[1].children[1].click(); __app.hold(true); __app.at(18); 0"); v = seen(); check(v[1] > 3 * v[0], 'and 100 starts run apart')
    setup('servo'); a, c = curve('loop', 3), curve('loop', 3, 20); b.drag('#loop', a, c, steps=8); check(b.eval('__app.state.K') > 1.2 and [v[1] for v in items()] == [0, -1], f"pulling the loop's answer turns K (to {b.eval('__app.state.K'):.2f}) and leaves the system's own poles alone")
    setup('broom'); a = b.eval('__app.D.right'); setup('broomzero'); c = b.eval('__app.D.right'); check(near(a, 0, 1e-6) and c < -1, f'the broom: pushing against the lean alone leaves it swinging (σ = {a:.2f}); with a zero it stands (σ = {c:.2f})'); check('BelowK=0.72itisunstable' in squeezed(), 'and the readout gives the least K that holds it')
    b.eval("document.querySelectorAll('#c3 .seg')[0].children[1].click(); __app.hold(true); __app.draw(); 0"); check(b.eval('__app.D.right') == 1.2, 'with the loop open it falls')
    setup('shower'); k = b.eval('__app.D.cross.find((q) => q.out).gain'); check(near(k, 0.791, 0.001), f'the shower goes over the line at K = {k:.3f}')
    # ------------------------------------------------------------ the readout keeps still
    for name, js in (('start', '__app.state.items[0].re = -0.2 - 0.07 * i; __app.state.items[0].im = 1 + 0.2 * i;'), ('cloud', '__app.state.items[0].re = -0.2 - 0.02 * i;'), ('toomuch', '__app.state.K = 1 + 0.7 * i;')):
        setup(name); w = b.eval("(() => { const at = () => [...document.querySelectorAll('#readout .fixnum')].map((e) => e.getBoundingClientRect().left); let a = null, m = 0; for (let i = 0; i < 12; i++) { " + js + " __app.touch(); const x = at(); if (a && a.length === x.length) x.forEach((v, q) => { m = Math.max(m, Math.abs(v - a[q])); }); a = x; } return m; })()")
        check(w < 0.5, f'{name}: the readout keeps still while its numbers change ({w:.2f} px)')
    # ------------------------------------------------------------ the drawer and the address
    d = b.eval("""(() => { const h = document.querySelector('#help'), k = [...h.children]; return { first: k[1].className + k[1].querySelector('h3').textContent, math: k[1].querySelectorAll('math').length, bad: h.querySelectorAll('merror').length,
        order: [...h.querySelectorAll('.exp')].map((e) => e.dataset.setup), nums: [...h.querySelectorAll('.exp h3')].map((e) => parseInt(e.textContent)), frames: h.querySelectorAll('figure.frame img').length, last: k.findIndex((e) => e.className === 'theory') > k.findLastIndex((e) => e.className === 'exp') }; })()""")
    check(d['first'] == 'startStart here' and d['math'] == 0 and d['bad'] == 0 and d['last'], 'the drawer starts with Start here, without equations, and ends with How it works; its equations render')
    check(d['order'] == EXPS and d['nums'] == list(range(1, 22)) and d['frames'] == 21 and sorted(b.eval('Object.keys(__app.setups)')) == sorted(EXPS) and sorted(b.eval("[...document.querySelectorAll('#preset option')].map((e) => e.value).filter(Boolean)")) == sorted(EXPS), f"{len(d['order'])} experiments in order, each with its picture ({d['frames']}) and in the list of presets")
    b.goto('polezero/index.html?1#view=1&p=-0.6~2.5_-1.25&z=0~4&w=1.5&land=true&T=22'); b.wait('window.__app && __app.ready', timeout=30); check(items() == [['p', -0.6, 2.5], ['p', -1.25, None], ['z', 0, 4]] and b.eval('[__app.state.w, __app.state.land, __app.state.T].join()') == '1.5,true,22', 'the address brings back the poles, the zeros and the settings')
    b.goto('polezero/index.html?2#view=3&p=abc_1e99_-1&z=-2_-3_-4&K=-5&T=1e9'); b.wait('window.__app && __app.ready', timeout=30); b.eval('__app.draw(); 0'); check([v[0] for v in items()] == ['p', 'z'] and b.eval('__app.state.K > 0 && __app.state.T <= 300'), 'a broken address does no harm')
    check(not b.console, f'no message in the console ({b.console[:2]})')
    # ------------------------------------------------------------ a phone; the dark
    b.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=2, mobile=True)
    b.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'dark'}])
    wide = []
    for n in EXPS: setup(n); wide.append(b.eval('document.documentElement.scrollWidth'))
    y = b.eval("['#rail', '.guide', '#plane', '#loop', '#hint', '#edit'].map((s) => document.querySelector(s).getBoundingClientRect().top)")
    check(max(wide) <= 390 and y == sorted(y), f'on a phone nothing sticks out ({max(wide)} px), and the words come before the pictures')
    setup('start'); b.eval("document.querySelector('#plane').scrollIntoView({ block: 'center' }); __app.draw(); 0"); b.sleep(0.2)
    y0 = b.eval('scrollY'); bx = b.box('#plane'); fx, fy = plane(-0.4, 3); gx, gy = plane(-1, 1.5); at = lambda u, v: [{'x': bx[0] + u * bx[2], 'y': bx[1] + v * bx[3]}]
    b.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=at(fx, fy))
    for i in range(1, 9): b.call('Input.dispatchTouchEvent', type='touchMove', touchPoints=at(fx + (gx - fx) * i / 8, fy + (gy - fy) * i / 8)); b.sleep(0.02)
    b.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[]); q = items()[0]; check(near(q[1], -1, 0.05) and near(q[2], 1.5, 0.05) and b.eval('scrollY') == y0, f'a finger drags a pole, down the page too, and the page stays ({q[1]:.2f}, {q[2]:.2f})')
    check(b.eval("getComputedStyle(document.documentElement).getPropertyValue('--pz-3').trim()") == '#5fcf7c' and not b.console, 'and in the dark, with no message in the console')

print(f'{len(failures)} failure(s)')
sys.exit(1 if failures else 0)
