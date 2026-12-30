"""A box with a hole, made by hand as a newcomer makes it, on a phone and on a desktop (t1499).

Run with: python tools/e2e_byhand.py ["https://corecad.vibedit.app/?test=1"] [--part phone|sheet|low|desktop|left] (all,
without it; the parts can run at the same time).
What a blind round found and what holds since: on a phone a tool's panel is a sheet along the lower edge with the model
framed over it, and the camera comes back unless it was moved; a size field has its value selected by the tap that
enters it; a hole placed by a tap is in the middle of the face or at a round number; "Through all" puts the depth away;
and the note on a chosen face says where sizes are changed.
`left` holds what that round left and the next one mended (t1515), on a phone and on a desktop: the start screen names
Box and Sketch where they are seen; Export is in the bar without pushing it; a value on its way and a hole without its
face raise no warning; the part is "Part 1" over its step "Box1"; the note says that the hole comes back while the box
is edited; with Dimensions on no measured number repeats one that can be typed over; a number typed into the model has
a button for Enter and is kept by a press beside it; the note on a face does not keep an old size; each format of Export
has its button beside its words, and the files' name is asked for; and a view chosen while Move and a hole of Holes
are both open does not leave the camera on the hole.
"""
import json, math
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


PARTS = ('phone', 'sheet', 'low', 'desktop', 'left')
# each format of Export: whether its words stand beside its button, in the same row
FORMATS = """[...document.querySelectorAll('#modal-root .export-format')].map((row) => {
  const b = row.querySelector('button').getBoundingClientRect(), w = row.querySelector('p').getBoundingClientRect();
  return [row.querySelector('button').textContent.trim(), b.right <= w.left && Math.abs(b.top - w.top) < 10 && w.width > 120, row.querySelector('p').textContent];
})"""
# whether an element is in sight: inside the window, and not under another element at its middle
SEEN = """((sel) => { const e = document.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect();
  if (!r.width || r.left < 0 || r.right > innerWidth + 1 || r.top < 0 || r.bottom > innerHeight + 1) return false;
  const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!at && (e === at || e.contains(at)); })"""


def run(p, base, part):
    val = lambda key: p.js(f'document.getElementById({json.dumps(key)}).value')
    chosen = lambda: p.js('(() => { const e = document.activeElement; return [e.id, e.selectionStart, e.selectionEnd, e.value.length]; })()')
    note = lambda: p.js("document.getElementById('context-note').textContent")
    camera = lambda: p.js('JSON.stringify(corecad.viewport)')
    put_away = lambda key: p.js(f"document.getElementById({json.dumps(key)}).closest('.field').hidden")
    look = lambda: p.js(LOOK)

    if base:    # the published page: not counted as a visit
        p.call('Page.addScriptToEvaluateOnNewDocument', source='try { localStorage.setItem("skipgc", "t"); } catch {}')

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
        assert camera() == framed, 'the same model over the same sheet is framed the same'
        x, y = look()['w'] / 2, 150 + p.rect('#viewport')[1]
        p.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=[dict(x=x, y=y)])
        for i in range(1, 9):
            p.call('Input.dispatchTouchEvent', type='touchMove', touchPoints=[dict(x=x + 6 * i, y=y)])
        p.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
        time.sleep(.3)
        turned = camera()
        assert turned != framed
        # a preview drawn again leaves it too
        press('#hole-diameter')
        p.type('8')
        ready()
        assert camera() == turned, 'a camera turned by hand stays while the hole is changed'
        press('[data-action="cancel-feature"]')
        closed()
        assert camera() == turned, 'a camera turned by hand is left as it is'
        print('PASS phone: the sheet, the model over it, the fields, the hole in the middle, the note, the camera')

    if part in (None, 'sheet'):
        # what a review of the sheet found (t1499): a plate with a hole through its middle, made by hand
        press = device(390, 844, True)
        js_click = lambda sel: (p.js(f'document.querySelector({json.dumps(sel)}).click()'), time.sleep(.4))
        metrics = lambda text: p.wait(f"document.getElementById('metrics').textContent.includes({json.dumps(text)})", timeout=30)
        press('[data-action="box"]')
        ready()
        for key, text in (('box-x', '160'), ('box-y', '120'), ('box-z', '10')):
            press('#' + key)
            p.type(text)
        ready()
        press('#apply-feature')
        closed()
        metrics('192 cm')
        top = lambda x, y: p.js(f'corecad.screen([{x}, {y}, 10])')
        mid = top(0, 0)
        press(mid[0] + 3, mid[1] + 2)
        press('[data-action="hole"]')
        ready()
        assert [val('hole-x'), val('hole-y')] == ['0', '0']
        press('#hole-diameter')
        p.type('4')
        ready()
        press('#apply-feature')
        closed()
        metrics('191.9 cm')
        home = camera()

        # the middle of the face is now in the hole: a tap beside it is not drawn into it
        mid, at = top(0, 0), top(9, 0)
        assert 12 < math.hypot(at[0] - mid[0], at[1] - mid[1]) <= 22, ('close enough to the middle to be taken for it', mid, at)
        press(*at)
        press('[data-action="hole"]')
        ready()
        got = [float(val('hole-x')), float(val('hole-y'))]
        assert abs(got[0] - 9) <= 1 and abs(got[1]) <= 1, ('a hole beside the hole, where the tap was', got)
        assert p.js("document.getElementById('preview-error').hidden"), p.js("document.getElementById('preview-error').textContent")

        # Fit, asked for while the sheet is open, keeps the model over it; the bar of Section too
        js_click('[data-action="fit"]')
        got = look()
        assert got['bottom'] <= got['panel']['top'] + 1 and got['top'] >= got['under'] - 1, ('Fit over the sheet', got)
        js_click('#section')
        p.wait('!document.getElementById("sectionbar").hidden', timeout=10)
        time.sleep(.4)
        got = look()
        assert got['top'] >= got['under'] - 1 and got['bottom'] <= got['panel']['top'] + 1, ('under the bar of Section and over the sheet', got)
        js_click('#section')
        p.wait('document.getElementById("sectionbar").hidden', timeout=10)
        press('[data-action="cancel-feature"]')
        closed()
        fitted = camera()
        assert json.loads(fitted)['dist'] <= json.loads(home)['dist'] * 1.01, ('the camera of Fit, without the sheet', fitted, home)

        # Print bed frames the bed, the sheet frames that over itself, and each gives back what it took
        js_click('#printbed')
        p.wait('!document.getElementById("printbedbar").hidden', timeout=10)
        time.sleep(.4)
        bed = camera()
        assert bed != fitted
        press(*top(40, 30))
        press('[data-action="hole"]')
        ready()
        assert camera() != bed, 'the sheet frames the bed and the model over itself'
        box = p.js('corecad.printbed')
        ys = [p.js(f'corecad.screen([{x}, {y}, {z}])')[1] - p.rect('#viewport')[1] for x in (box['lo'][0], box['hi'][0]) for y in (box['lo'][1], box['hi'][1]) for z in (box['lo'][2], box['hi'][2])]
        got = look()
        assert min(ys) >= got['under'] - 1 and max(ys) <= got['panel']['top'] + 1, ('the bed too stands under the bars and over the sheet', min(ys), max(ys), got)
        js_click('[data-action="printbed-off"]')
        p.wait('document.getElementById("printbedbar").hidden', timeout=10)
        time.sleep(.4)
        got = look()
        assert got['bottom'] <= got['panel']['top'] + 1, ('without the bed the model is still over the sheet', got)
        press('[data-action="cancel-feature"]')
        closed()
        assert camera() == fitted, 'the bed and the sheet are gone: the camera from before both'
        # the other way round: the sheet first, then a check, then the sheet away, then the check
        press(*top(40, 30))
        press('[data-action="hole"]')
        ready()
        js_click('#com')
        p.wait('!document.getElementById("combar").hidden', timeout=10)
        time.sleep(.4)
        press('[data-action="cancel-feature"]')
        closed()
        js_click('#com')
        p.wait('document.getElementById("combar").hidden', timeout=10)
        time.sleep(.4)
        assert camera() == fitted, 'a check that came while the sheet was open gives the camera back as well'

        # close on a detail the sheet leaves the camera; zoomed out by hand it stays through a new preview
        vx, vy, vw, vh = p.rect('#viewport')
        zoom = lambda dy: [p.call('Input.dispatchMouseEvent', type='mouseWheel', x=vx + vw / 2, y=vy + 200, deltaX=0, deltaY=dy) for _ in range(6)] and time.sleep(.4)
        zoom(-240)
        got = look()
        assert got['left'] < 0 and got['right'] > got['w'], ('close on a detail', got)
        close = camera()
        # a point of the top face that is in the picture, clear of the bars
        seen = [q for q in (top(x, y) for x in range(-70, 71, 10) for y in range(-50, 51, 10) if abs(x) > 20 or abs(y) > 20)
                if vx + 40 < q[0] < vx + vw - 40 and vy + 80 < q[1] < vy + vh - 60]
        assert seen, 'some of the top face is in the picture'
        press(*seen[len(seen) // 2])
        assert note().startswith('Flat face'), note()
        press('[data-action="hole"]')
        ready()
        assert camera() == close, 'close on a detail: the camera is left'
        zoom(120)
        away = camera()
        assert away != close
        press('#hole-diameter')
        p.type('6')
        ready()
        assert camera() == away, 'zoomed by hand while the sheet is open: a new preview leaves the camera'
        press('[data-action="cancel-feature"]')
        closed()
        assert camera() == away
        js_click('[data-action="fit"]')

        # Move: the part goes with the finger and comes back with it, and the picture stands still meanwhile
        press(*top(40, 30))
        press('[data-action="move-part"]')
        p.wait('!document.getElementById("panel").hidden && corecad.arrows', timeout=10)
        time.sleep(.6)
        got = look()
        assert got['bottom'] <= got['panel']['top'] + 1, ('the part to be moved stands over the sheet', got)
        held = camera()
        z = next(a for a in p.js('corecad.arrows') if a['axis'] == 2)
        x0, y0 = z['a'][0] + (z['b'][0] - z['a'][0]) * .7, z['a'][1] + (z['b'][1] - z['a'][1]) * .7
        p.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=[dict(x=x0, y=y0)])
        for dy in (*range(-3, -31, -3), *range(-27, 1, 3)):
            p.call('Input.dispatchTouchEvent', type='touchMove', touchPoints=[dict(x=x0, y=y0 + dy)])
            time.sleep(.05)
            if dy == -30:
                assert float(val('move-z')) > 0, ('the part goes up with the finger', val('move-z'))
                assert camera() == held, 'the picture stands still under the finger'
        p.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
        time.sleep(.3)
        assert float(val('move-z')) == 0, ('back where the finger began: the part too', val('move-z'))
        assert camera() == held, 'and the camera has not followed the part'
        # a bar that comes while the part is placed takes room: the arrows stay clear of it
        js_click('#section')
        p.wait('!document.getElementById("sectionbar").hidden', timeout=10)
        time.sleep(.5)
        got = look()
        assert got['top'] >= got['under'] - 1 and got['bottom'] <= got['panel']['top'] + 1, ('the part under the bar of Section, over the sheet', got)
        tip = min(min(a['a'][1], a['b'][1]) for a in p.js('corecad.arrows'))
        assert tip >= got['under'] + p.rect('#viewport')[1] - 1, ('the arrows are under the bar too', tip, got)
        js_click('#section')
        p.wait('document.getElementById("sectionbar").hidden', timeout=10)
        press('[data-action="cancel-move"]')
        closed()
        time.sleep(.3)
        assert camera() == fitted, 'the camera from before Move'

        # a part made larger in its panel stays in sight: it was not looked at close when the sheet opened
        js_click('#browser-content [data-feature]')
        js_click('[data-action="edit-feature"]')
        ready()
        got = look()
        assert got['bottom'] <= got['panel']['top'] + 1, got
        press('#box-y')
        p.type('200')
        ready()
        got = look()
        assert got['bottom'] <= got['panel']['top'] + 1 and got['top'] >= got['under'] - 1 and got['left'] >= -1 and got['right'] <= got['w'] + 1, ('the larger plate over the sheet', got)
        # and when Print bed has come and gone meanwhile
        js_click('#printbed')
        p.wait('!document.getElementById("printbedbar").hidden', timeout=10)
        time.sleep(.4)
        js_click('[data-action="printbed-off"]')
        p.wait('document.getElementById("printbedbar").hidden', timeout=10)
        time.sleep(.4)
        got = look()
        assert got['bottom'] <= got['panel']['top'] + 1 and got['top'] >= got['under'] - 1, ('the larger plate over the sheet after Print bed', got)
        press('[data-action="cancel-feature"]')
        closed()
        time.sleep(.3)
        assert camera() == fitted, 'the camera from before the edit'

        # Show alone while a sheet is open: over the sheet, and Back to model gives the camera from before the sheet
        press(*top(40, 30))
        js_click('[data-action="colour"]')
        p.wait('!document.getElementById("panel").hidden', timeout=10)
        time.sleep(.4)
        js_click('[data-action="alone"]')
        p.wait('!!document.querySelector(\'[data-action="alone-off"]\')', timeout=10)
        time.sleep(.5)
        got = look()
        assert got['bottom'] <= got['panel']['top'] + 1, ('alone, and over the sheet', got)
        js_click('#panel .panel-actions button')
        p.wait('document.getElementById("panel").hidden', timeout=10)
        js_click('[data-action="alone-off"]')
        time.sleep(.5)
        assert camera() == fitted, 'Back to model: from where the model was seen before the sheet'
        print('PASS phone, the sheet and the others: a hole beside a hole, Fit, Section, Print bed, a check, a close camera, Move')

    def left(press, name, touch):
        """What the first blind round left (t1515), from a new project to the exported file."""
        seen = lambda sel: p.js(f'{SEEN}({json.dumps(sel)})')
        status = lambda: p.js("document.getElementById('status').textContent")
        error = lambda: p.js("(() => { const e = document.getElementById('preview-error'); return e.hidden ? '' : e.textContent; })()")
        state = lambda: p.js("document.getElementById('preview-state').textContent")
        size = lambda: p.js("corecad.doc.features.find((f) => f.type === 'box').size")
        js_click = lambda sel: (p.js(f'document.querySelector({json.dumps(sel)}).click()'), time.sleep(.4))
        vx, vy, vw, vh = p.rect('#viewport')

        # the start screen: what is done by hand names Box and Sketch, and is in sight with its planes
        hand = p.js("document.querySelector('#welcome .plane-choices > span').textContent")
        assert 'Box' in hand and 'Sketch' in hand and 'toolbar above' in hand, hand
        # its bold words are as large as the line they stand in
        sizes = p.js("(() => { const s = document.querySelector('#welcome .plane-choices > span'); return [getComputedStyle(s).fontSize, ...[...s.querySelectorAll('b')].map((b) => getComputedStyle(b).fontSize)]; })()")
        assert len(set(sizes)) == 1, sizes
        if touch:
            # the steps for an agent reach down to the status bar and fade out there: there is more to push up
            w = p.js("(() => { const w = document.getElementById('welcome'), r = w.getBoundingClientRect(), v = document.getElementById('viewport').getBoundingClientRect(); return { gap: v.bottom - r.bottom, more: w.scrollHeight - w.clientHeight, mask: getComputedStyle(w).maskImage || getComputedStyle(w).webkitMaskImage }; })()")
            assert abs(w['gap']) <= 1 and w['more'] > 40 and 'gradient' in w['mask'], w
        assert seen('#welcome .plane-choices > span') and seen('#welcome [data-plane="XY"]'), 'the way by hand is in sight on the start screen'
        order = p.js("[document.querySelector('#welcome .plane-choices').getBoundingClientRect().bottom, document.getElementById('agent-start').getBoundingClientRect().top]")
        assert order[0] <= order[1], ('and comes before the steps for an agent', order)
        assert seen('#agent-start [data-action="start-copy"]'), 'and so is the first step for an agent'
        # Export is in the bar as it stands: nothing has to be pushed sideways
        assert p.js("document.querySelector('.app-actions').scrollLeft") == 0 and seen('[data-action="export-menu"]'), 'Export is in sight'
        p.js("document.getElementById('start-address').value = ''")  # the tab's address is not for a picture
        p.screenshot(SHOTS / f'e2e_byhand_{name}_start.png')

        # a value on its way: no warning in the middle of it, and the model stays; it is said when the typing rests
        press('[data-action="box"]')
        ready()
        press('#box-x')
        p.key('Backspace')
        time.sleep(.5)
        assert val('box-x') == '' and error() == '' and 'attention' not in status(), ('an empty field in the middle of typing raises nothing', error(), status())
        assert state() == 'Waiting for the value…', state()
        assert p.js('corecad.pickBodies.length') == 1, 'and the preview stays as it was'
        assert p.js("document.getElementById('apply-feature').disabled"), 'but it cannot be applied'
        p.wait("!document.getElementById('preview-error').hidden", timeout=5)
        assert 'positive' in error() and 'attention' not in status(), (error(), status())
        p.type('6')
        assert error() == '', 'the next key takes the warning away'
        p.type('0')
        press('#box-y')
        p.type('0')
        time.sleep(.3)
        assert error() == '', 'a 0 on its way to another number'
        press('#box-z')     # the field is left with the 0 in it: that is said at once
        time.sleep(.3)
        assert 'positive' in error(), error()
        press('#box-y')
        p.type('40')
        ready()
        if touch:
            # On the sheet what is wrong stands at the lower edge of the form. The field it is about is brought clear
            # of it: under it the «abc» was not read, and a tap on the field met the words instead.
            gap = "(() => document.getElementById('preview-error').getBoundingClientRect().top - document.getElementById('prim-px').getBoundingClientRect().bottom)()"
            p.js("(document.getElementById('prim-px').scrollIntoView({ block: 'nearest' }), 1)")
            time.sleep(.2)
            press('#prim-px')
            p.type('abc')
            p.wait("!document.getElementById('preview-error').hidden", timeout=5)
            time.sleep(.3)
            assert 'finite number' in error() and p.js(gap) >= 0, ('the place that is no number is clear of what is wrong', error(), p.js(gap))
            press('#box-x')
            press('#prim-px')
            assert p.js('document.activeElement.id') == 'prim-px', ('a tap on the field is a tap on it', p.js('document.activeElement.id'))
            p.key('a', modifiers=2)
            p.type('0')
            ready()
            assert error() == '', error()
            # The words also come when the field is left, which is the tap on the next one. The form does not move
            # under that tap: the 60 is selected by it, and typed over (moved, it took a 60 to 6060).
            p.js("(document.querySelector('#panel .panel-body').scrollTop = 0, document.getElementById('prim-px').scrollIntoView({ block: 'nearest' }), 1)")
            time.sleep(.2)
            press('#prim-px')
            p.key('a', modifiers=2)
            p.type('abc')
            press('#box-x')
            time.sleep(.4)
            # with nothing typed yet: the focus on the width does not undo that the place is brought clear
            assert 'finite number' in error() and p.js(gap) >= 0, ('the place is clear of what is wrong when it is left', error(), p.js(gap))
            p.type('60')
            assert val('box-x') == '60', ('the tap that leaves the place selects the width', val('box-x'))
            p.wait("!document.getElementById('preview-error').hidden", timeout=5)  # typing took the words away for a moment
            time.sleep(.3)
            assert 'finite number' in error() and p.js(gap) >= 0, ('and the place is clear of what is wrong afterwards', error(), p.js(gap))
            press('#prim-px')
            p.key('a', modifiers=2)
            p.type('0')
            ready()
            assert error() == '', error()
        press('#apply-feature')
        closed()
        # the part and its first step no longer read as the same thing
        assert p.js('[corecad.doc.parts[0].name, corecad.doc.features[0].name]') == ['Part 1', 'Box1']

        # Hole before a face is chosen: it waits, and nothing needs attention
        press('[data-action="hole"]')
        p.wait("!document.getElementById('panel').hidden", timeout=10)
        time.sleep(1.2)
        p.wait(IDLE, timeout=60)
        assert state() == 'Waiting for a flat face.' and error() == '' and status() == 'Ready', (state(), error(), status())
        assert 'near its middle to centre it' in p.js("document.getElementById('face-prompt').textContent"), 'where the hole lands is said before the click'
        assert p.js("document.getElementById('apply-feature').disabled")
        p.screenshot(SHOTS / f'e2e_byhand_{name}_hole_waits.png')
        mid = p.js('corecad.screen([0, 0, 20])')
        press(mid[0] + 3, mid[1] - 2)
        ready()
        if touch:
            # a finger's double tap on the one digit keeps it selected: a 10 typed over the 5 is 10, not 105
            x, y = p.centre('#hole-diameter')
            for _ in range(2):
                p.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=[dict(x=x, y=y)])
                time.sleep(.05)
                p.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
                time.sleep(.08)
            time.sleep(.3)
            assert chosen() == ['hole-diameter', 0, 1, 1], ('the 5 is selected after a double tap', chosen())
            # a hole wider than the box: what is wrong is in sight on the sheet, at the lower edge of the form
            p.type('105')
            p.wait("!document.getElementById('preview-error').hidden", timeout=30)
            time.sleep(.3)
            where = p.js("(() => { const e = document.getElementById('preview-error').getBoundingClientRect(), b = document.querySelector('#panel .panel-body').getBoundingClientRect(); return { top: e.top, bottom: e.bottom, from: b.top, to: b.bottom, text: document.getElementById('preview-error').textContent }; })()")
            assert 'whole body' in where['text'] and where['top'] >= where['from'] and where['bottom'] <= where['to'] + 1, where
            # and not over the field it is about: that one is read, and a tap on it is a tap on it
            gap = "(() => document.getElementById('preview-error').getBoundingClientRect().top - document.getElementById('%s').getBoundingClientRect().bottom)()"
            assert p.js(gap % 'hole-diameter') >= 0, ('the diameter is clear of what is wrong', p.js(gap % 'hole-diameter'))
            # a tap on the words is on the words: what lies hidden under them (Through all) is not pressed by it
            # (on a lower screen, 390 x 780, where Through all does lie under them)
            p.call('Emulation.setDeviceMetricsOverride', width=390, height=780, deviceScaleFactor=1, mobile=True)
            p.wait('innerHeight === 780')
            time.sleep(.4)
            through = p.js("document.getElementById('hole-all').checked")
            at = p.js("""(() => {
              const mid = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
              const box = document.getElementById('hole-all'), said = document.getElementById('preview-error');
              document.querySelector('#panel .panel-body').scrollTop += mid(box)[1] - mid(said)[1];
              const [x, y] = mid(box);
              return { x, y, under: !!document.elementFromPoint(x, y)?.closest('#preview-error') };
            })()""")
            assert at['under'], ('Through all lies under the words', at)
            press(at['x'], at['y'])
            assert p.js("document.getElementById('hole-all').checked") == through and 'whole body' in error(), ('a tap on the words changed nothing', error())
            p.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=1, mobile=True)
            p.wait('innerHeight === 844')
            time.sleep(.4)
            press('#hole-diameter')
            p.key('a', modifiers=2)
        else:
            press('#hole-diameter')
        p.type('10')
        ready()
        press('#apply-feature')
        closed()
        p.wait("document.getElementById('metrics').textContent.includes('46.43')", timeout=30)

        # the box edited: the hole is away from the preview, and the note over the model says that it comes back
        js_click('#browser-content [data-feature]')
        js_click('[data-action="edit-feature"]')
        ready()
        said = note()
        assert said.startswith('Hole1 comes after Box1') and 'comes back with Apply or Cancel' in said, said
        got = look()    # the note takes no presses: where it stands says whether it is seen
        at = p.js("(() => { const r = document.getElementById('context-note').getBoundingClientRect(), v = document.getElementById('viewport').getBoundingClientRect(); return { top: r.top - v.top, bottom: r.bottom - v.top, left: r.left, right: r.right }; })()")
        assert at['top'] >= got['under'] - 1 and at['left'] >= 0 and at['right'] <= got['w'] + 1 and at['bottom'] <= (got['panel']['top'] if touch else got['h']), ('the note is in sight over the model', at, got)
        p.screenshot(SHOTS / f'e2e_byhand_{name}_edit_box.png')
        press('[data-action="cancel-feature"]')
        closed()
        assert 'comes after' not in note(), note()

        # Dimensions: the 60 and the 40 measured on the chosen face are not shown beside those that can be typed over
        at = p.js('corecad.screen([20, 10, 20])')
        press(*at)
        assert note().startswith('Flat face · 60 × 40 mm'), note()
        measured = lambda: sorted(n['text'] for n in p.js('corecad.numbers') if n['kind'] in ('measure', 'pointed'))
        assert measured() == ['40', '60'], ('with Dimensions off the face has its sizes on it', measured())
        press('#dimensions')
        p.wait('document.getElementById("dimensions").classList.contains("on")', timeout=10)
        time.sleep(.3)
        got = p.js('corecad.numbers')
        assert measured() == [], ('no measured number repeats one that drives the model', got)
        assert sorted(n['text'] for n in got if n['kind'] == 'driving') == ['20', '40', '60', 'Ø 10'], got
        p.js('document.getElementById("toast").hidden = true')
        p.screenshot(SHOTS / f'e2e_byhand_{name}_dimensions.png')

        # a number typed into the model: a press beside it keeps it, and the note of the face does not keep the old size
        width = lambda: next(d for d in p.js('corecad.dimensions') if d['key'] == 'size.0')
        beside = next(q for q in ((vx + x, vy + y) for y in (vh - 120, vh - 180, 110) for x in (24, vw - 24)) if not p.js(f'corecad.pick([{q[0]}, {q[1]}])'))
        d = width()
        press(d['x'], d['y'])
        p.wait('!!document.getElementById("dim-input")', timeout=5)
        box = p.js("""(() => { const i = document.getElementById('dim-input').getBoundingClientRect(), o = document.getElementById('dim-ok').getBoundingClientRect();
          return { gap: Math.max(o.left - i.right, i.left - o.right), foot: o.bottom - i.bottom, over: Math.min(o.bottom, i.bottom) - Math.max(o.top, i.top), ok: [o.left, o.right, o.width, o.height], w: innerWidth }; })()""")
        # beside the field and standing on its lower edge: the number's name is drawn just under the field
        assert 0 <= box['gap'] <= 12 and abs(box['foot']) <= 1.5 and box['over'] > 20 and box['ok'][0] >= 0 and box['ok'][1] <= box['w'] and box['ok'][2] >= (36 if touch else 26), ('the button for Enter stands beside the field', box)
        assert seen('#dim-ok')
        p.type('70')
        p.screenshot(SHOTS / f'e2e_byhand_{name}_number.png')
        press(*beside)
        p.wait('!document.getElementById("dim-input") && corecad.settled && corecad.doc.features[0].size[0] === 70', timeout=60)
        time.sleep(.4)
        assert '60 × 40' not in note(), ('the note does not keep the size the face had', note())
        # the button is Enter
        d = width()
        press(d['x'], d['y'])
        p.wait('!!document.getElementById("dim-input")', timeout=5)
        p.type('80')
        press('#dim-ok')
        p.wait('!document.getElementById("dim-input") && corecad.settled && corecad.doc.features[0].size[0] === 80', timeout=60)
        # the box made longer is still whole in the picture, with room for its numbers
        time.sleep(.5)
        got = look()
        assert got['left'] >= 30 and got['right'] <= got['w'] - 30 and got['top'] >= got['under'] and got['bottom'] <= got['h'] - 30, ('the longer box and its numbers are in the picture', got)
        # a number that cannot be is let go with its reason, and a press beside an unchanged one changes nothing
        d = width()
        press(d['x'], d['y'])
        p.wait('!!document.getElementById("dim-input")', timeout=5)
        p.type('-5')
        press(*beside)
        p.wait('!document.getElementById("dim-input") && corecad.settled', timeout=60)
        assert size() == [80, 40, 20] and not p.js('document.getElementById("toast").hidden'), (size(), 'the reason is said')
        d = width()
        press(d['x'], d['y'])
        p.wait('!!document.getElementById("dim-input")', timeout=5)
        press(*beside)
        p.wait('!document.getElementById("dim-input") && corecad.settled', timeout=60)
        assert size() == [80, 40, 20]
        # Escape still leaves it
        if not touch:
            d = width()
            press(d['x'], d['y'])
            p.wait('!!document.getElementById("dim-input")', timeout=5)
            p.type('33')
            p.key('Escape')
            time.sleep(.5)
            assert size() == [80, 40, 20] and not p.js('!!document.getElementById("dim-input")')
        press('#dimensions')
        p.wait('!document.getElementById("dimensions").classList.contains("on")', timeout=10)
        # the note on a face, Dimensions off: chosen, then the part is changed by its panel
        press(*p.js('corecad.screen([20, 10, 20])'))
        assert note().startswith('Flat face · 80 × 40 mm'), note()
        p.call('Runtime.evaluate', expression="corecad.run('edit_feature', { id: 'f1', size: [80, 50, 20] })", awaitPromise=True)
        p.wait('corecad.settled && corecad.doc.features[0].size[1] === 50', timeout=60)
        time.sleep(.4)
        assert '80 × 40' not in note(), ('changed by a command too', note())
        p.call('Runtime.evaluate', expression="corecad.run('edit_feature', { id: 'f1', size: [80, 40, 20] })", awaitPromise=True)
        p.wait('corecad.settled && corecad.doc.features[0].size[1] === 40', timeout=60)

        if touch:
            # a view chosen while Move and a hole of Holes are both open: when both are closed the model is seen whole
            # again, turned as it was chosen, and not the hole
            js_click('[data-action="fit"]')
            home = json.loads(camera())
            js_click('#holes')
            p.wait('!document.getElementById("holesbar").hidden && !!document.querySelector("#holes-list > button")', timeout=30)
            js_click('#holes-list > button')
            p.wait('corecad.holes && corecad.holes.chosen.length === 1', timeout=10)
            time.sleep(.5)
            hole = json.loads(camera())
            assert hole['dist'] < home['dist'] * .8, ('the hole is looked at close', hole, home)
            js_click('#browser-content [data-part]')
            js_click('[data-action="move-part"]')
            p.wait('!document.getElementById("panel").hidden && corecad.arrows', timeout=10)
            time.sleep(.5)
            js_click('[data-view="top"]')
            time.sleep(.5)
            top = json.loads(camera())
            assert top['quat'] != hole['quat']
            press('[data-action="cancel-move"]')
            closed()
            js_click('[data-action="holes-off"]')
            p.wait('document.getElementById("holesbar").hidden', timeout=10)
            time.sleep(.5)
            back = json.loads(camera())
            assert back['quat'] == top['quat'], ('turned as it was chosen', back, top)
            assert back['target'] == home['target'] and back['dist'] == home['dist'], ('and the whole model again, not the hole', back, home)
            js_click('[data-view="home"]')
            time.sleep(.3)

        # Export: each format's button stands beside what is said of it, and the files' name is asked for
        press('[data-action="export-menu"]')
        p.wait('!!document.querySelector("#modal-root .export-format")', timeout=10)
        time.sleep(.4)
        formats = p.js(FORMATS)
        assert [f[0] for f in formats] == ['3MF', 'STL', 'STEP', 'GLB', 'PNG'] and all(f[1] for f in formats), formats
        assert 'triangle mesh' in formats[1][2] and 'printing' in formats[0][2], formats
        assert seen('#modal-root [data-modal="stl"]') and seen('#export-name'), 'the STL button and the name are in sight as the dialog opens'
        assert seen('#modal-root [data-modal="dxf"]') and seen('#modal-root [data-modal="cancel"]'), 'and so are the 2D files under the formats, and Cancel'
        assert val('export-name') == 'Untitled'
        words = p.js("document.querySelector('#modal-root .panel-body').textContent")
        assert 'Project name, which names the files' in words and 'Choose a format to save the file:' in words, words
        focus = p.js('document.activeElement.id || document.activeElement.dataset.modal')
        # with a mouse the name is selected, to type over; a finger gets no keyboard over the dialog before it asks for it
        assert focus == ('3mf' if touch else 'export-name'), focus
        p.screenshot(SHOTS / f'e2e_byhand_{name}_export.png')
        if touch:
            press('#export-name')
            p.key('a', modifiers=2)
        p.type('Box with a hole')
        p.js('window.__lastExport = null')
        press('#modal-root [data-modal="stl"]')
        p.wait('window.__lastExport?.format === "stl"', timeout=60)
        assert p.js('window.__lastExport.name') == 'Box with a hole.stl', p.js('window.__lastExport')
        assert p.js('corecad.doc.meta.name') == 'Box with a hole', 'the name given is the project\'s'
        # a name left as it is renames nothing, and Cancel keeps a typed one out
        press('[data-action="export-menu"]')
        p.wait('!!document.getElementById("export-name")', timeout=10)
        assert val('export-name') == 'Box with a hole'
        if touch:
            press('#export-name')
            p.key('a', modifiers=2)
        p.type('Something else')
        press('#modal-root [data-modal="cancel"]')
        p.wait('!document.querySelector("#modal-root .modal")', timeout=10)
        assert p.js('corecad.doc.meta.name') == 'Box with a hole'
        print(f'PASS {name}, what the first round left: the start screen, Export, no warning on the way, Part 1, the note of later steps, '
              'Dimensions, a number on the model, the note of a face, Export by format and name' + (', the camera after Move and a hole' if touch else ''))

    def reviewed(press):
        """What the code review of t1515 found: a number typed on the model against what is pressed straight after it
        (that press keeps the number, opens another number if it is on one, and does nothing else), an agent at work
        meanwhile, Export's name, and what the form refuses."""
        cmd = lambda name, args: p.call('Runtime.evaluate', expression=f'corecad.run({json.dumps(name)}, {json.dumps(args)})', awaitPromise=True)
        sizes = lambda: p.js("corecad.doc.features.filter((f) => f.type === 'box').map((f) => f.size)")
        dim = lambda key: next(d for d in p.js('corecad.dimensions') if d['key'] == key and d['feature'] == 'f1')
        field = lambda: p.js('document.getElementById("dim-input")?.value ?? null')
        error = lambda: p.js("(() => { const e = document.getElementById('preview-error'); return e.hidden ? '' : e.textContent; })()")
        vx, vy, vw, vh = p.rect('#viewport')
        beside = (vx + vw - 60, vy + vh - 120)

        def settle():
            p.wait('corecad.settled && !document.getElementById("dim-input")', timeout=60)
            time.sleep(.5)

        def open_dim(key):
            d = dim(key)
            p.click(d['x'], d['y'])
            p.wait('!!document.getElementById("dim-input")', timeout=5)

        # two boxes of the same size, apart
        press('[data-action="box"]')
        ready()
        press('#apply-feature')
        closed()
        press('[data-action="box"]')
        ready()
        # a place that is no number is refused like a size: Apply kept the place of before without a word
        press('#prim-px')
        p.type('abc')
        time.sleep(1.9)
        assert p.js('document.getElementById("apply-feature").disabled') and 'finite number' in error(), ('a place that is no number', error())
        invalid = lambda key: p.js(f'document.getElementById({json.dumps(key)}).getAttribute("aria-invalid")')
        assert invalid('prim-px') == 'true' and p.js('document.getElementById("preview-error").getAttribute("role")') == 'alert'
        # the field that is marked is the one that is refused, not the one typed in last
        press('#box-y')
        p.type('33')
        time.sleep(1.9)
        assert invalid('prim-px') == 'true' and invalid('box-y') is None and 'finite number' in error(), (invalid('prim-px'), invalid('box-y'), error())
        p.key('a', modifiers=2)
        p.type('30')
        # a 0 is a number: the feature refuses it without saying of which field, so no field is marked on a guess
        press('#prim-px')
        p.key('a', modifiers=2)
        p.type('0')
        press('#box-x')
        p.type('0')
        press('#box-y')
        p.type('33')
        time.sleep(1.9)
        assert error() and invalid('box-x') is None and invalid('box-y') is None and invalid('prim-px') is None, (error(), 'no field is marked')
        p.key('a', modifiers=2)
        p.type('30')
        press('#box-x')
        p.type('40')
        press('#prim-px')
        p.key('a', modifiers=2)
        p.type('65')
        ready()
        assert error() == '' and invalid('prim-px') is None
        press('#apply-feature')
        closed()
        assert sizes() == [[40, 30, 20], [40, 30, 20]] and p.js('corecad.doc.features[0].id') == 'f1', sizes()
        # Dimensions on the first part: what is measured on the other part is still said, though it is as long
        press('#dimensions')
        p.wait('document.getElementById("dimensions").classList.contains("on")', timeout=10)
        press('#browser-content [data-part]')
        x, y = p.js('corecad.screen([65, 0, 20])')
        p.call('Input.dispatchMouseEvent', type='mouseMoved', x=x - 3, y=y - 2)
        p.call('Input.dispatchMouseEvent', type='mouseMoved', x=x, y=y)
        time.sleep(1.4)
        pointed = [n['text'] for n in p.js('corecad.numbers') if n['kind'] == 'pointed']
        assert '40' in pointed and '30' in pointed, ('the sizes of the face pointed at on the other part', pointed)

        # The press that leaves a changed number keeps it, and is not also a press on what lies under it: the number is
        # tried first, and what began meanwhile began from the project without it, and put that back.
        # X and then Y: the press on Y keeps X and opens Y at once, to type in; its number is tried after X's
        open_dim('size.0')
        p.type('65')
        d = dim('size.1')
        p.click(d['x'], d['y'])
        assert field() == '30', ('Y opens with the press that left X', field())
        p.type('35')
        press('#dim-ok')
        settle()
        assert sizes()[0] == [65, 35, 20], ('X and then Y, with no wait between', sizes())
        # a number that was emptied is let go by the press that leaves it, and that press does no more: nothing is undone
        open_dim('size.0')
        p.key('Backspace')
        press('#undo')
        settle()
        assert sizes()[0] == [65, 35, 20] and field() is None, ('an emptied number, and Undo pressed', sizes())
        # a key straight after such a press is the person's: only what the pointer does is taken for a moment after it
        shown = 'document.getElementById("dimensions").classList.contains("on")'
        # (the press and the key are given in the page, in one go: apart, they may come later than that moment)
        open_dim('size.0')
        p.key('Backspace')
        p.js("""(() => {
          const at = document.getElementById('undo'), r = at.getBoundingClientRect();
          const o = { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
          at.dispatchEvent(new PointerEvent('pointerdown', { ...o, buttons: 1 }));
          at.dispatchEvent(new PointerEvent('pointerup', o));
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', code: 'KeyD', bubbles: true, cancelable: true }));
          return 1;
        })()""")
        assert field() is None and not p.js(shown) and sizes()[0] == [65, 35, 20], ('D straight after the press that left a number', field(), p.js(shown), sizes())
        p.key('d')
        assert p.js(shown)
        # a number that was refused and left as it stands is let go by the press on the next number, which opens: the
        # canvas under that press does not get it, and so does not take the focus from the new field
        open_dim('size.0')
        p.type('-3')
        p.key('Enter')
        p.wait('document.getElementById("toast").textContent.length > 0 && !document.documentElement.classList.contains("dim-wait")', timeout=30)
        d = dim('size.1')
        p.click(d['x'], d['y'])
        time.sleep(0.3)
        assert field() == '35' and sizes()[0] == [65, 35, 20], ('a refused X, and then Y', field(), sizes())
        p.key('Escape')
        # keys while a number is tried do nothing: Undo, Move, a tool. Commands asked before it make the trial long.
        # The next number, opened meanwhile and left as it stood, is done at once: the first is still tried, and held
        tried = 'document.documentElement.classList.contains("dim-wait")'
        def queue(x):  # commands asked before the number: they leave the box as it is, and take five builds
            p.js("(() => { for (const y of [31, 32, 33, 34, 35]) corecad.run('edit_feature', { id: 'f1', size: [%d, y, 20] }); return 1; })()" % x)

        other = dim('size.1')
        open_dim('size.0')
        p.type('66')
        queue(65)
        p.click(other['x'], other['y'])
        assert field() is not None and p.js(tried), 'Y is open while X is tried'
        p.key('Enter')
        assert field() is None and p.js(tried), 'Y, left as it stood, is done; X is still being tried, and the page still waits'
        p.key('z', modifiers=2)
        p.key('m')
        p.key('Delete')
        press('[data-action="box"]')
        settle()
        assert sizes()[0] == [66, 35, 20] and p.js('document.getElementById("panel").hidden') and p.js('document.getElementById("redo").disabled'), ('keys and a press while the number was tried', sizes())
        assert p.js('corecad.doc.features.length') == 2, 'nothing was deleted'
        # a number opened again while it is still tried says what it becomes, and stands where its number then is
        first, other = dim('size.0'), dim('size.1')
        p.click(first['x'], first['y'])
        p.wait('!!document.getElementById("dim-input")', timeout=5)
        p.type('70')
        queue(66)
        p.click(other['x'], other['y'])
        p.click(first['x'], first['y'])
        assert field() == '66', ('opened again at once, as it still is', field())
        p.wait(f'!{tried} && document.getElementById("dim-input")?.value === "70"', timeout=60)
        now = dim('size.0')
        at = p.js("(() => { const r = document.getElementById('dim-input').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()")
        assert field() == '70' and sizes()[0] == [70, 35, 20], ('the field follows the number that was tried', field(), sizes())
        assert abs(at[0] - now['x']) < 2 and abs(at[1] - now['y']) < 2, ('and stands on it', at, now)
        p.key('Escape')
        cmd('edit_feature', {'id': 'f1', 'size': [65, 35, 20]})
        p.wait('corecad.settled', timeout=60)
        # a tool: the press keeps the number; pressed again, the tool begins from the project that has it
        open_dim('size.0')
        p.type('86')
        press('[data-action="box"]')
        settle()
        assert sizes()[0] == [86, 35, 20] and p.js('document.getElementById("panel").hidden'), sizes()
        press('[data-action="box"]')
        ready()
        press('#box-x')
        p.type('16')
        ready()
        press('#apply-feature')
        closed()
        assert sizes() == [[86, 35, 20], [40, 30, 20], [16, 30, 20]], ('Box after the number', sizes())
        # Undo: the press keeps the number and takes nothing back; pressed again, it takes back the number
        press('#browser-content [data-part]')
        open_dim('size.1')
        p.type('50')
        press('#dim-ok')
        settle()
        open_dim('size.0')
        p.type('90')
        press('#undo')
        settle()
        assert sizes()[0] == [90, 50, 20], ('the press on Undo kept the number', sizes())
        press('#undo')
        time.sleep(.6)
        assert sizes()[0] == [86, 50, 20], sizes()
        press('#undo')
        time.sleep(.6)
        assert sizes()[0] == [86, 35, 20], sizes()
        # the list of parts: the eye of the part is not pressed with it (its button is drawn anew by the build)
        open_dim('size.0')
        p.type('53')
        press('#browser-content [data-part-eye]')
        settle()
        assert sizes()[0] == [53, 35, 20] and not p.js('corecad.doc.parts[0].hidden'), (sizes(), 'the part is not hidden')
        # a double click on the part's name does not open Move over the project without the number
        open_dim('size.0')
        p.type('86')
        x, y = p.centre('#browser-content [data-part]')
        for count in (1, 2):
            p.call('Input.dispatchMouseEvent', type='mousePressed', x=x, y=y, button='left', buttons=1, clickCount=count)
            p.call('Input.dispatchMouseEvent', type='mouseReleased', x=x, y=y, button='left', buttons=0, clickCount=count)
        settle()
        assert sizes()[0] == [86, 35, 20] and p.js('document.getElementById("panel").hidden'), ('no Move was opened by the press that left the number', sizes())
        # and the page takes presses again
        press('#dimensions')
        p.wait('!document.getElementById("dimensions").classList.contains("on")', timeout=10)
        press('#dimensions')
        p.wait('document.getElementById("dimensions").classList.contains("on")', timeout=10)
        assert not p.js('document.documentElement.classList.contains("dim-wait")')
        # Tab applies, and leaves the focus on something
        open_dim('size.0')
        p.type('81')
        p.key('Tab')
        settle()
        assert sizes()[0] == [81, 35, 20] and p.js('document.activeElement !== document.body'), (sizes(), p.js('document.activeElement.tagName'))
        # a number only looked at is not rounded to what the field shows
        cmd('edit_feature', {'id': 'f1', 'size': [100 / 3, 35, 20]})
        p.wait('corecad.settled', timeout=60)
        open_dim('size.0')
        assert field() == '33.333333', field()
        p.click(*beside)
        settle()
        assert sizes()[0] == [100 / 3, 35, 20], sizes()
        # a number that cannot be is let go, and the reason is said
        open_dim('size.0')
        p.type('-5')
        p.click(*beside)
        settle()
        said = p.js('document.getElementById("toast").hidden ? "" : document.getElementById("toast").textContent')
        assert sizes()[0] == [100 / 3, 35, 20] and len(said) > 12 and 'changed meanwhile' not in said, (sizes(), said)
        # an agent changes the box while its X is typed: the number is put into the box as it is then
        open_dim('size.0')
        p.type('80')
        cmd('edit_feature', {'id': 'f1', 'size': [40, 50, 60]})
        p.wait('corecad.settled && corecad.doc.features[0].size[2] === 60', timeout=60)
        assert field() == '80', 'the field stays while the model is built again'
        p.click(*beside)
        settle()
        assert sizes()[0] == [80, 50, 60], ('typed while an agent changed the box', sizes())
        # the same when the command was asked as a function, and the field is left before it is done
        open_dim('size.0')
        p.type('70')
        p.js("(corecad.commands.edit_feature({ id: 'f1', size: [40, 30, 20] }), document.getElementById('dim-input').blur(), 1)")
        settle()
        assert sizes()[0] == [70, 30, 20], ('a command asked just before the field was left', sizes())
        cmd('edit_feature', {'id': 'f1', 'size': [80, 50, 60]})
        p.wait('corecad.settled', timeout=60)

        # Export: a name left as it stood is not written back over one given meanwhile
        cmd('edit_document', {'name': 'A'})
        press('[data-action="export-menu"]')
        p.wait('!!document.getElementById("export-name")', timeout=10)
        assert val('export-name') == 'A'
        cmd('edit_document', {'name': 'B'})
        time.sleep(.4)
        assert val('export-name') == 'B', 'the field follows the project while it is not typed over'
        p.js('window.__lastExport = null')
        press('#modal-root [data-modal="stl"]')
        p.wait('!!window.__lastExport', timeout=60)
        assert p.js('corecad.doc.meta.name') == 'B' and p.js('window.__lastExport.name').startswith('B STL'), p.js('window.__lastExport')
        # one that is typed renames in one step of Undo
        press('[data-action="export-menu"]')
        p.wait('!!document.getElementById("export-name")', timeout=10)
        p.type('C')
        p.js('window.__lastExport = null')
        press('#modal-root [data-modal="stl"]')
        p.wait('!!window.__lastExport', timeout=60)
        assert p.js('corecad.doc.meta.name') == 'C' and p.js('window.__lastExport.name').startswith('C STL')
        press('#undo')
        time.sleep(.6)
        assert p.js('corecad.doc.meta.name') == 'B' and sizes()[0] == [80, 50, 60], 'exactly the name is taken back'
        # another project closes the dialog: its name and its files are of the project before
        press('[data-action="export-menu"]')
        p.wait('!!document.getElementById("export-name")', timeout=10)
        cmd('new_document', {'name': 'D'})
        p.wait('!document.querySelector("#modal-root .modal")', timeout=10)
        assert p.js('corecad.doc.meta.name') == 'D'
        print('PASS reviewed: a number on the model against the next press, Tab, an agent meanwhile, a value only looked at; '
              'the other part\'s measures; a place that is no number; Export\'s name')

    if part in (None, 'left'):
        for name, (w, h, touch) in (('left_phone', (390, 844, True)), ('left_desktop', (1280, 800, False))):
            press = device(w, h, touch)
            left(press, name, touch)
        reviewed(device(1280, 800, False))
        # A narrow window with a mouse, whose button is down for a while: the form, where what is wrong stands over
        # its lower edge, does not move under the press that leaves the refused field, and that press selects the
        # field it is on (moved before the release, a 60 typed there was 560).
        press = device(390, 844, False)
        press('[data-action="box"]')
        ready()
        press('#prim-px')
        p.key('a', modifiers=2)
        p.type('5')
        ready()
        press('#box-x')
        p.key('a', modifiers=2)
        p.type('abc')
        p.js("(document.getElementById('prim-px').scrollIntoView({ block: 'nearest' }), 1)")
        time.sleep(.2)
        scrolled = "document.querySelector('#panel .panel-body').scrollTop"
        before = p.js(scrolled)
        p.move(*p.centre('#prim-px'))
        p.down()
        time.sleep(.25)
        held = p.js(scrolled)
        p.up()
        time.sleep(.4)
        assert held == before, ('the form stays while the button is down', before, held)
        p.type('60')
        assert p.js("document.getElementById('prim-px').value") == '60', ('the press selected the place', p.js("document.getElementById('prim-px').value"))
        gap = p.js("(() => { const e = document.getElementById('preview-error'); return e.hidden ? null : e.getBoundingClientRect().top - document.getElementById('prim-px').getBoundingClientRect().bottom; })()")
        assert gap is None or gap >= 0, ('and the place is clear of what is wrong', gap)
        p.key('Escape')
        print('PASS a narrow window with a mouse: the form does not move under a press')
        # a low window that is not a phone: the end of the agent's steps can be reached by scrolling
        for w, h in ((844, 390), (1280, 480), (761, 600)):
            device(w, h, False)
            for sel in ('#agent-start .start-close', '#agent-start [data-action="start-copy"]', '#agent-start [data-action="start-copy-address"]', '#welcome [data-plane="YZ"]'):
                p.js(f'document.querySelector({json.dumps(sel)}).scrollIntoView({{ block: "nearest" }})')
                time.sleep(.2)
                assert p.js(f'{SEEN}({json.dumps(sel)})'), (w, h, sel, 'can be scrolled into sight')
        print('PASS the start screen in low windows: every control of it can be reached')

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
        # Tab selects as it always did, and a drag over a part of a value selects that part
        press('[data-action="box"]')
        ready()
        press('#box-x')
        p.key('Tab')
        assert chosen() == ['box-y', 0, 2, 2], chosen()
        p.type('123.4567')
        p.key('Tab')
        x, y, w, h = p.rect('#box-y')
        p.call('Input.dispatchMouseEvent', type='mousePressed', x=x + 22, y=y + h / 2, button='left', buttons=1, clickCount=1)
        for dx in (30, 38, 46):
            p.call('Input.dispatchMouseEvent', type='mouseMoved', x=x + dx, y=y + h / 2, button='left', buttons=1)
        p.call('Input.dispatchMouseEvent', type='mouseReleased', x=x + 46, y=y + h / 2, button='left', buttons=0, clickCount=1)
        time.sleep(.3)
        got = chosen()
        assert got[0] == 'box-y' and got[1] < got[2] and got[2] - got[1] < got[3], ('a part of the value, as it was dragged over', got)
        # a double click in a field that is entered selects the word under it
        p.key('Tab')
        press('#box-y')
        assert chosen() == ['box-y', 0, 8, 8], chosen()
        p.type('12+34+56')
        p.key('Tab')
        x, y, w, h = p.rect('#box-y')
        at = p.js('''(() => { const e = document.getElementById('box-y'), c = document.createElement('canvas').getContext('2d'), st = getComputedStyle(e);
          c.font = st.font; return parseFloat(st.paddingLeft) + parseFloat(st.borderLeftWidth) + c.measureText('12+3').width; })()''')
        for count in (1, 2):
            p.call('Input.dispatchMouseEvent', type='mousePressed', x=x + at, y=y + h / 2, button='left', buttons=1, clickCount=count)
            p.call('Input.dispatchMouseEvent', type='mouseReleased', x=x + at, y=y + h / 2, button='left', buttons=0, clickCount=count)
        time.sleep(.3)
        assert chosen() == ['box-y', 3, 5, 8], ('the word under the pointer, not the whole value', chosen())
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
        assert part in PARTS, f'--part is one of {", ".join(PARTS)}'
    SHOTS.mkdir(exist_ok=True)
    with Browser(size=(1280, 800)) as b:
        run(b.page, args[0] if args else None, part)
        errors = b.page.errors()
        assert not errors, f'console errors: {errors}'
    print('ALL BY HAND E2E PASSED')


if __name__ == '__main__':
    main()
