"""On a phone and in a low window the model has the room while a check is on (t1383).

Run with: python tools/e2e_smallview.py ["https://corecad.vibedit.app/"] [--part 844|390|1440|moves] (all, without it; the parts can
run at the same time).
On the example engine, with its Section open, in 844 x 390, 390 x 844 and 1440 x 900, light and dark: for each of the
checks the starter note is away, what the page says is low and at the lower edge, the model stands whole under the bars,
and Off gives back the note and the camera, unless the camera was moved. On a desktop nothing of this happens.
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

SHOTS = ROOT / '.scratch'
BUILT = 'window.corecadReady && window.corecad && !corecad.busy && corecad.build && corecad.build.bodies.length === 8'
CHECKS = ['draft', 'thickness', 'overhangs', 'clearance', 'interference', 'holes', 'com', 'printbed']
# The outline of the model, the lower edge of the bars across it, the note and the toast, all from the view's corner.
LOOK = '''(() => {
  const v = document.getElementById('viewport').getBoundingClientRect(),
    at = (e) => { const r = e.getBoundingClientRect(); return r.height ? { top: r.top - v.top, bottom: r.bottom - v.top, left: r.left - v.left, right: r.right - v.left, high: r.height } : null; },
    pts = corecad.pickBodies.flatMap(({ bbox: b, matrix: m }) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
      const p = [b[i & 1][0], b[(i >> 1) & 1][1], b[i >> 2][2]];
      return corecad.screen(m ? [0, 4, 8].map((r) => m[r] * p[0] + m[r + 1] * p[1] + m[r + 2] * p[2] + m[r + 3]) : p);
    })),
    xs = pts.map((p) => p[0] - v.left), ys = pts.map((p) => p[1] - v.top),
    bars = [...document.querySelectorAll('#viewport > :is(.viewbar, .sectionbar)')].map(at).filter(Boolean);
  return { w: v.width, h: v.height, left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys),
    under: Math.max(0, ...bars.filter((r) => r.right > v.width / 2).map((r) => r.bottom)), beside: Math.max(0, ...bars.filter((r) => r.right <= v.width / 2).map((r) => r.right)), note: at(document.getElementById('example-note')), toast: at(document.getElementById('toast')) };
})()'''


def run(p, base=None, part=None):
    def size(w, h, mobile):
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=mobile)
        p.call('Emulation.setTouchEmulationEnabled', enabled=mobile, **({'maxTouchPoints': 5} if mobile else {}))
        p.wait(f'innerWidth === {w} && innerHeight === {h}')
        time.sleep(.3)

    press = lambda s: p.js(f'document.querySelector({json.dumps(s)}).click()')
    look = lambda: p.js(LOOK)
    outline = lambda g: [round(g[k], 1) for k in ('left', 'right', 'top', 'bottom')]

    def turn(check, on):
        press('#' + check)
        p.wait(f'document.getElementById("{check}").classList.contains("on") === {json.dumps(on)}', timeout=20)
        if on and check in ('clearance', 'interference'):
            p.wait(f'corecad.{check}.status === "ready"', timeout=60)
        time.sleep(.25)

    p.goto(base or 'index.html')
    p.wait(BUILT, timeout=120)
    for w, h, mobile in ((844, 390, True), (390, 844, True), (1440, 900, False)):
        if part not in (None, str(w)):
            continue
        size(w, h, mobile)
        for theme in ('light', 'dark'):
            p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': theme}])
            press('[data-action="fit"]')
            p.js('document.getElementById("toast").hidden = true')
            time.sleep(.25)
            was = look()
            assert was['note'], 'the note of the example shows before'
            for check in CHECKS:
                turn(check, True)
                got = look()
                p.screenshot(SHOTS / f'e2e_smallview_{check}_{w}x{h}_{theme}.png')
                if mobile:
                    assert not got['note'], (check, w, h, 'the note is away')
                    if got['h'] - got['under'] > 112:
                        assert got['top'] >= got['under'] and got['bottom'] <= got['h'] and got['left'] >= got['beside'] and got['right'] <= got['w'], (check, w, h, got)
                    if got['toast']:
                        assert got['toast']['high'] <= 36 and got['toast']['bottom'] >= got['h'] - 10, (check, w, h, got['toast'])
                        assert got['toast']['right'] <= got['left'] or got['toast']['top'] >= got['bottom'], (check, w, h, 'the toast is off the model', got)
                else:
                    assert got['note'], (check, 'the note stays on a desktop')
                    if check != 'printbed':
                        assert outline(got) == outline(was), (check, 'the camera stays on a desktop')
                p.js('document.getElementById("toast").hidden = true')
                turn(check, False)
                back = look()
                assert back['note'] and outline(back) == outline(was), (check, w, h, 'Off gives back the note and the camera', outline(was), outline(back))
        print(f'PASS {w} x {h}: every check, light and dark')

    if part not in (None, 'moves'):
        return
    # two checks, Fit, and a camera somebody has moved
    size(390, 844, True)
    press('[data-action="fit"]')
    was = look()
    turn('overhangs', True)
    turn('thickness', True)
    both = look()
    assert both['top'] >= both['under'], both
    turn('overhangs', False)
    turn('thickness', False)
    assert outline(look()) == outline(was), 'the camera is back after the last one'
    turn('draft', True)
    clear = outline(look())
    press('[data-action="fit"]')
    time.sleep(.2)
    got = look()
    assert got['top'] >= got['under'] and not got['note'], ('Fit keeps clear of the bars', got)
    assert p.js('corecad.run("set_view", { view: "top" })')['ok']
    time.sleep(.2)
    moved = outline(look())
    assert moved != clear
    turn('draft', False)
    assert outline(look()) == moved, 'a camera that was moved is left where it is'
    print('PASS two checks at once, Fit, and a camera that was moved')


def main():
    args = sys.argv[1:]
    part = None
    if '--part' in args:
        i = args.index('--part')
        part = args[i + 1]
        del args[i:i + 2]
    SHOTS.mkdir(exist_ok=True)
    with Browser(size=(1440, 900)) as b:
        run(b.page, args[0] if args else None, part)
        errors = b.page.errors()
        assert not errors, f'console errors: {errors}'
    print('ALL SMALL VIEW E2E PASSED')


if __name__ == '__main__':
    main()
