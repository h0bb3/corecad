"""A box with a hole, made by hand as a newcomer makes it, on a phone and on a desktop (t1499).

Run with: python tools/e2e_byhand.py ["https://corecad.vibedit.app/?test=1"] [--part phone|low|desktop] (all, without it;
the parts can run at the same time).
What a blind round found and what holds since: on a phone a tool's panel is a sheet along the lower edge with the model
framed over it, and the camera comes back unless it was moved; a size field has its value selected by the tap that
enters it; a hole placed by a tap is in the middle of the face or at a round number; "Through all" puts the depth away;
and the note on a chosen face says where sizes are changed.
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

SHOTS = ROOT / '.scratch'
IDLE = 'window.corecadReady && window.corecad && !corecad.busy'
READY = "document.getElementById('preview-state')?.textContent.includes('Preview ready')"
HINT = 'Dimensions changes sizes.'
# The outline of the model, the panel, the lower edge of the bars and the toast, all from the view's corner.
LOOK = '''(() => {
  const v = document.getElementById('viewport').getBoundingClientRect(),
    at = (e) => { const r = e.getBoundingClientRect(); return r.height ? { top: r.top - v.top, bottom: r.bottom - v.top, left: r.left - v.left, right: r.right - v.left } : null; },
    pts = corecad.pickBodies.flatMap(({ bbox: b, matrix: m }) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
      const p = [b[i & 1][0], b[(i >> 1) & 1][1], b[i >> 2][2]];
      return corecad.screen(m ? [0, 4, 8].map((r) => m[r] * p[0] + m[r + 1] * p[1] + m[r + 2] * p[2] + m[r + 3]) : p);
    })),
    xs = pts.map((p) => p[0] - v.left), ys = pts.map((p) => p[1] - v.top);
  return { w: v.width, h: v.height, left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys),
    under: Math.max(0, ...[...document.querySelectorAll('#viewport > :is(.viewbar, .sectionbar)')].map(at).filter(Boolean).map((r) => r.bottom)),
    panel: at(document.getElementById('panel')), toast: at(document.getElementById('toast')),
    room: getComputedStyle(document.getElementById('viewport')).getPropertyValue('--panel').trim() };
})()'''


def run(p, base, part):
    val = lambda key: p.js(f'document.getElementById({json.dumps(key)}).value')
    chosen = lambda: p.js('(() => { const e = document.activeElement; return [e.id, e.selectionStart, e.selectionEnd, e.value.length]; })()')
    note = lambda: p.js("document.getElementById('context-note').textContent")
    camera = lambda: p.js('JSON.stringify(corecad.viewport)')
    put_away = lambda key: p.js(f"document.getElementById({json.dumps(key)}).closest('.field').hidden")
    look = lambda: p.js(LOOK)

    def device(w, h, touch):
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=touch)
        p.call('Emulation.setTouchEmulationEnabled', enabled=touch, **({'maxTouchPoints': 5} if touch else {}))
        # each device begins with nothing: the browser keeps the project of the device before it
        p.call('Storage.clearDataForOrigin', origin='/'.join((base or p.base).split('/')[:3]), storageTypes='local_storage,indexeddb')
        p.goto(base or 'index.html?test=1', timeout=60)
        p.wait(IDLE, timeout=120)
        assert p.js('corecad.pickBodies.length') == 0, 'an empty project'
        p.wait(f'innerWidth === {w} && innerHeight === {h}')
        time.sleep(.4)

        def press(x, y=None):
            """A tap of a finger, or a click of the mouse, on a point or in the middle of what a selector names."""
            if isinstance(x, str):
                p.js(f'document.querySelector({json.dumps(x)}).scrollIntoView({{ block: "nearest", inline: "nearest" }})')
                x, y = p.centre(x)
            if touch:
                p.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=[dict(x=x, y=y)])
                p.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
            else:
                p.click(x, y)
            time.sleep(.35)
        return press

    def ready():
        p.wait(READY, timeout=90)
        time.sleep(.3)

    def closed():
        p.wait("document.getElementById('panel').hidden", timeout=30)
        p.wait(IDLE, timeout=90)
        time.sleep(.4)

    def box_and_hole(press, name, touch):
        """The round's first task, with what it found on the way. Leaves a 60 x 40 x 20 box with a 10 mm hole through its middle."""
        press('[data-action="box"]')
        ready()
        # one press in a size field selects what is in it: typing replaces it
        press('#box-x')
        assert chosen() == ['box-x', 0, 2, 2], ('the width is selected by the press that enters the field', chosen())
        p.type('60')
        assert val('box-x') == '60', val('box-x')
        press('#box-x')
        got = chosen()
        assert got[0] == 'box-x' and got[1] == got[2], ('a second press puts the caret', got)
        press('#box-y')
        assert chosen() == ['box-y', 0, 2, 2], chosen()
        p.type('40')
        ready()
        p.screenshot(SHOTS / f'e2e_byhand_{name}_box.png')
        yield 'box'
        press('#apply-feature')
        closed()
        # the top face, a few pixels beside its middle: the note says where sizes are changed, the hole takes the middle
        mid = p.js('corecad.screen([0, 0, 20])')
        press(mid[0] + 4, mid[1] - 3)
        p.wait(f'document.getElementById("context-note").textContent.includes({json.dumps(HINT)})', timeout=10)
        said = note()
        assert said.startswith('Flat face · 60 × 40 mm'), said
        assert ('Measure to another' in said) == touch, said
        press('#dimensions')
        p.wait('document.getElementById("dimensions").classList.contains("on")', timeout=10)
        assert HINT not in note(), ('with Dimensions on the note need not point there', note())
        press('#dimensions')
        p.wait('!document.getElementById("dimensions").classList.contains("on")', timeout=10)
        assert HINT in note(), note()
        p.js('document.getElementById("toast").hidden = true')
        p.screenshot(SHOTS / f'e2e_byhand_{name}_face.png')
        yield 'face'
        press('[data-action="hole"]')
        ready()
        assert [val('hole-x'), val('hole-y')] == ['0', '0'], ('a press close to the middle of the face is the middle', val('hole-x'), val('hole-y'))
        assert p.js("document.getElementById('hole-all').checked") and put_away('hole-depth'), 'Through all: no depth is shown'
        yield 'hole'
        # another place on the face: a round number, close to where the press was
        aim = [13.37, 7.21]
        at = p.js(f'corecad.screen([{aim[0]}, {aim[1]}, 20])')
        press(*at)
        ready()
        got = [val('hole-x'), val('hole-y')]
        assert all(len(v.partition('.')[2]) <= 1 for v in got), ('a round number of what a pixel is', got)
        assert all(abs(float(v) - a) <= 1 for v, a in zip(got, aim)), ('where the press was', got)
        assert got != ['0', '0'], got
        press('#hole-all')
        assert not put_away('hole-depth') and not p.js("document.getElementById('hole-depth').disabled"), 'a blind hole has its depth'
        press('#hole-all')
        assert put_away('hole-depth'), 'and Through all puts it away again'
        mid = p.js('corecad.screen([0, 0, 20])')
        press(mid[0] - 3, mid[1] + 4)
        ready()
        assert [val('hole-x'), val('hole-y')] == ['0', '0'], ('back to the middle', val('hole-x'), val('hole-y'))
        press('#hole-diameter')
        assert chosen() == ['hole-diameter', 0, 1, 1], ('a single digit is selected too', chosen())
        p.type('10')
        ready()
        p.screenshot(SHOTS / f'e2e_byhand_{name}_hole.png')
        press('#apply-feature')
        closed()
        # 60 x 40 x 20 less a 10 mm hole through it: 48 - 1.5708 cm3
        try:
            p.wait("document.getElementById('metrics').textContent.includes('46.43')", timeout=30)
        except TimeoutError:
            raise AssertionError(('the box with its hole', p.js("document.getElementById('metrics').textContent"), p.js("document.getElementById('status-text')?.textContent"), p.js("JSON.stringify(corecad.doc.parts.map((x) => x.features))")))
        yield 'made'

    if part in (None, 'phone'):
        press = device(390, 844, True)
        steps = box_and_hole(press, 'phone', True)
        for step in steps:
            got = look()
            if step in ('box', 'hole'):
                # the panel is a sheet along the lower edge, as wide as the screen, and the model stands whole over it
                sheet = got['panel']
                assert sheet and sheet['left'] <= 10 and sheet['right'] >= got['w'] - 10 and sheet['bottom'] >= got['h'] - 10, got
                assert sheet['top'] >= got['h'] * 0.45, ('the model has the upper half', got)
                assert got['top'] >= got['under'] - 1 and got['bottom'] <= sheet['top'] + 1 and got['left'] >= -1 and got['right'] <= got['w'] + 1, ('the model stands over the sheet', step, got)
                assert got['room'] not in ('', '0px'), got['room']
            else:
                assert not got['panel'] and got['room'] in ('', '0px'), got
        # the camera from before comes back with the sheet's closing; a camera that was moved stays
        mid = p.js('corecad.screen([20, 10, 20])')
        press(*mid)
        before = camera()
        press('[data-action="hole"]')
        ready()
        framed = camera()
        assert framed != before, 'the model was moved out from under the sheet'
        # what the page says stands over the sheet, not on its buttons
        p.js('(() => { const t = document.getElementById("toast"); t.textContent = "Said while a tool is open."; t.hidden = false; })()')
        got = look()
        assert got['toast'] and got['toast']['bottom'] <= got['panel']['top'] + 1, ('a message stands over the sheet', got)
        p.js('document.getElementById("toast").hidden = true')
        press('[data-action="cancel-feature"]')
        closed()
        assert camera() == before, 'Cancel gives the camera back'
        press(*p.js('corecad.screen([20, 10, 20])'))
        press('[data-action="hole"]')
        ready()
        x, y = look()['w'] / 2, 150 + p.rect('#viewport')[1]
        p.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=[dict(x=x, y=y)])
        for i in range(1, 9):
            p.call('Input.dispatchTouchEvent', type='touchMove', touchPoints=[dict(x=x + 6 * i, y=y)])
        p.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
        time.sleep(.3)
        turned = camera()
        assert turned != framed
        press('[data-action="cancel-feature"]')
        closed()
        assert camera() == turned, 'a camera turned by hand is left as it is'
        print('PASS phone: the sheet, the model over it, the fields, the hole in the middle, the note, the camera')

    if part in (None, 'low'):
        # a phone on its side: half of 390 px is no room for a form, so the panel stays at the side
        press = device(844, 390, True)
        press('[data-action="box"]')
        ready()
        got = look()
        assert got['panel'] and got['panel']['right'] - got['panel']['left'] <= 290 and got['panel']['left'] > got['w'] / 2, got
        assert got['room'] in ('', '0px'), got['room']
        press('#box-x')
        assert chosen() == ['box-x', 0, 2, 2], chosen()
        press('[data-action="cancel-feature"]')
        closed()
        print('PASS low window: the panel stays at the side')

    if part in (None, 'desktop'):
        press = device(1280, 800, False)
        before = None
        for step in box_and_hole(press, 'desktop', False):
            got = look()
            if step in ('box', 'hole'):
                assert got['panel'] and got['panel']['right'] - got['panel']['left'] <= 290 and got['room'] in ('', '0px'), got
            if step == 'face':
                before = camera()
                assert 'Sketch or Hole to continue' in note(), note()
            if step == 'hole':
                assert camera() == before, 'on a desktop the camera stays where it is'
        # Tab selects as it always did, and the fields of Move are size fields too
        press('[data-action="box"]')
        ready()
        press('#box-x')
        p.key('Tab')
        assert chosen() == ['box-y', 0, 2, 2], chosen()
        press('[data-action="cancel-feature"]')
        closed()
        print('PASS desktop: the fields, the hole in the middle, the note; the panel and the camera as before')


def main():
    args = sys.argv[1:]
    part = None
    if '--part' in args:
        i = args.index('--part')
        part = args[i + 1]
        del args[i:i + 2]
    SHOTS.mkdir(exist_ok=True)
    with Browser(size=(1280, 800)) as b:
        run(b.page, args[0] if args else None, part)
        errors = b.page.errors()
        assert not errors, f'console errors: {errors}'
    print('ALL BY HAND E2E PASSED')


if __name__ == '__main__':
    main()
