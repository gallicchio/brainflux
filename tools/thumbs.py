#!/usr/bin/env python3
"""Make the landing page's thumbnails, docs/<demo>.jpg, from each demo as it runs.

    tools/thumbs.py                 # every demo listed below
    tools/thumbs.py imaging beams   # just these

Each demo is opened at 1400 x 900 with its address (usually #setup=...), left to run for a
moment, its drawer closed, and the top left of what is below the header (the pictures, mostly
without the controls) saved at 800 x 450: the cards are 16:9.  Needs Pillow.
"""
import os
import sys
sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser, ROOT
from PIL import Image

WIDTH = 1040   # of the page, in CSS pixels, that the thumbnail shows

# demo: (address, seconds to let it run[, JavaScript to run first])
DEMOS = {
    'thinfilms': ('#setup=soap', 3),
    'dispersion': ('#m=one&v=medium&w=1.9', 3),
    'interferometer': ('#setup=white', 3),
    'imaging': ('#setup=zernike', 3),
    'holography': ('#setup=tilt', 3),
    'tomography': ('#obj=phantom&panels=all', 1, '__app.state.playing = false; while (__app.sc.count < 120) __app.stepScan()'),
    'arrays': ('#setup=steer', 3),
    'radiointerferometer': ('#setup=uv', 4),
    'oct': ('#setup=volume', 1, '__app.hold(true); __app.B.finishNow(); __app.step(0, 1)'),
    'nmr': ('#setup=echo', 1, '__app.hold(true); __app.runTo(2.55e-3)'),
    'mri': ('#setup=fill', 1, "__app.hold(true); (() => { const v = __app.views.kspace; for (const q of [32, 31, 33, 30, 34, 29, 35, 28, 36, 27, 37, 26, 38, 25, 39]) v.acq.measure(q); v.scan.n = 15; v.cue(43, v.seq.tEcho + 0.5); __app.draw(); })()"),
    'mri3d': ('#setup=lesion', 1, "(async () => { while (!__app.loaded) await new Promise((ok) => setTimeout(ok, 50)); __app.hold(true); Object.assign(__app.state.model, { az: -0.7, el: 0.34 }); __app.at(4.6, { cut: 'corner' }); })()"),
    'beams': ('#setup=start', 3),
    'drums': ('#setup=filter', 10),
    'phasespace': ('#setup=anharmonic&t=8', 3),
    'maxwell2d': ('#setup=ftir', 12),
    'radiation': ('#setup=fastdipole', 3),
    'schrodinger2d': ('#setup=crystal', 1, '__app.runUntil(0.55 * __app.tEnd)'),
    'sar': ('#setup=cube', 1, "(async () => { __app.hold(true); __app.at({ n: 14 }); do { await new Promise((ok) => setTimeout(ok, 100)); __app.draw(); } while (!__app.idle); __app.draw(); })()"),
    'polezero': ('#setup=start', 1, "__app.hold(true); __app.pull('kick', 9.75, 14); __app.drop(); __app.draw()"),
    'action': ('#setup=pendulum', 2, '__app.bend(1)'),
    'quantumoptics': ('#setup=squeezevac', 1, '__app.hold(true); __app.step(1/30, 90)'),
}


def thumb(name, address, wait, js=None):
    with Browser(f'{name}/index.html{address}', size=(1400, 900)) as b:
        b.wait("document.readyState === 'complete'")
        b.sleep(1)
        b.key('Escape')
        if js:
            b.eval(js)
        b.sleep(wait)
        top = b.eval("(() => { const h = document.querySelector('header.bar'); return h ? h.getBoundingClientRect().bottom : 0; })()")
        png = b.screenshot(f'build/thumb-{name}.png')
    im = Image.open(png).convert('RGB')
    top = int(round(top))
    im = im.crop((0, top, WIDTH, top + WIDTH * 9 // 16)).resize((800, 450), Image.LANCZOS)
    out = os.path.join(ROOT, 'docs', f'{name}.jpg')
    im.save(out, quality=85, optimize=True)
    print(out, os.path.getsize(out))


if __name__ == '__main__':
    for name in sys.argv[1:] or DEMOS:
        thumb(name, *DEMOS[name])
