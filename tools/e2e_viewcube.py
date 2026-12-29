"""The view cube in the corner of the 3D view (t1493), as a person uses it.

Run with: python tools/e2e_viewcube.py ["https://corecad.vibedit.app/"] (without ?test=1) [--part 844|390|1440|mouse|hands|light] (all, without it; the
parts can run at the same time).
On the example engine, in 1440 x 900 with a mouse and in 844 x 390 and 390 x 844 with a finger: a click on a side, an edge or
a corner turns the camera to its view and never chooses what lies behind; a drag turns the model; the cube lies over nothing
and under nothing, whichever bars and cards are open, in light and dark; it is away in a sketch and over a drawing; its list
does the same from the keyboard; and with less motion asked for the camera is there at once. The part `hands`: presses that are interrupted, double-clicks,
pinches, and a mouse and a finger at the same time. The part `light`: a pale plate, whose sides, chamfers and holes are told
apart from all around and never burn out to white.
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

SHOTS = ROOT / '.scratch'
BUILT = 'window.corecadReady && window.corecad && !corecad.busy && corecad.build && corecad.build.bodies.length === 8'
CHECKS = ['draft', 'thickness', 'overhangs', 'clearance', 'interference', 'holes', 'com', 'printbed', 'explode', 'joints']
# How far the camera is turned from a view of the cube, in degrees.
OFF = '''(async (id) => {
  const { quatFor } = await import(new URL('src/view/viewcube.js', document.baseURI)), q = quatFor(id), c = corecad.viewport.quat;
  return 2 * Math.acos(Math.min(1, Math.abs(q.reduce((s, v, i) => s + v * c[i], 0)))) * 180 / Math.PI;
})'''
# What lies over the view and touches the cube, and whether all of the cube is in the view.
LIES = '''(() => {
  const { x, y, size } = corecad.viewCube.box, v = document.getElementById('viewport').getBoundingClientRect(),
    over = [...document.querySelectorAll('#viewport > :not(.solid-surface, .overlay, .cube-list, .welcome), #viewport > .welcome > *')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width && r.height && r.left < x + size && r.right > x && r.top < y + size && r.bottom > y;
    });
  return { on: over.map((e) => e.id || e.className), inside: x >= v.left && y >= v.top && x + size <= v.right && y + size <= v.bottom, size };
})()'''


def run(p, base=None, part=None):
    press = lambda s: p.js(f'document.querySelector({json.dumps(s)}).click()')
    spot = lambda name: p.js(f'corecad.viewCubeAt({json.dumps(name)})')
    off = lambda name: p.js(f'{OFF}({json.dumps(name)})')
    cube = lambda: p.js('corecad.viewCube')
    chosen = lambda: p.js('[corecad.selection, corecad.selectedPart, corecad.pointed]')
    quat = lambda: p.js('corecad.viewport.quat')

    def settle():
        p.wait('corecad.viewCube && !corecad.viewCube.turning')
        time.sleep(.05)

    def tap(x, y):
        p.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=[dict(x=x, y=y)])
        p.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])

    def on_nothing(what):
        got = p.js(LIES)
        assert not got['on'] and got['inside'], (what, got)
        return got

    if base:    # the published page: without ?test=1, which has no example, as a first visit, and not counted as one
        assert 'test' not in base, 'the example engine is not opened with ?test=1'
        p.call('Storage.clearDataForOrigin', origin='/'.join(base.split('/')[:3]), storageTypes='local_storage,indexeddb')    # the test browser keeps its profile
        p.call('Page.addScriptToEvaluateOnNewDocument', source='try { localStorage.setItem("skipgc", "t"); } catch {}')
    p.goto(base or 'index.html')
    p.wait(BUILT, timeout=120)
    for w, h, mobile in ((1440, 900, False), (844, 390, True), (390, 844, True)):
        if part not in (None, str(w)):
            continue
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=mobile)
        p.call('Emulation.setTouchEmulationEnabled', enabled=mobile, **({'maxTouchPoints': 5} if mobile else {}))
        p.wait(f'innerWidth === {w} && innerHeight === {h}')
        time.sleep(.3)
        click = tap if mobile else p.click

        # ---- a click turns the camera, and the model behind the cube is left alone
        assert p.js('corecad.run("set_section", { plane: null })')['ok']
        press('[data-view="home"]')
        press('[data-action="fit"]')
        time.sleep(.2)
        # so close to its middle that the model fills the view, also behind the cube
        x, y, wide, high = p.rect('#viewport')
        for _ in range(9):
            p.wheel(x + wide / 2, y + high / 2, -200)
        time.sleep(.3)
        steps = p.js('JSON.stringify(corecad.doc)')
        b = cube()['box']
        click(b['x'] + b['size'] - 5, b['y'] + b['size'] - 7)
        time.sleep(.6)    # what is clicked is also what the person points at, once the pointer has rested (REST_MS)
        before = chosen()
        assert len(before[0]) == 1, ('the model is there: a click right beside the cube chooses it', before)
        for name in ('front', 'home', 'right', 'home', 'top', 'home', 'top-front', 'home', 'front-right', 'home', 'top-front-right'):
            x, y = spot(name)
            assert p.js(f'document.elementFromPoint({x}, {y}).className') == 'overlay', (name, 'nothing lies over it')
            click(x, y)
            settle()
            assert off(name) < .01, (w, name, off(name))
            assert chosen() == before, (w, name, 'a click on the cube chooses nothing', before, chosen())
        assert p.js('JSON.stringify(corecad.doc)') == steps, 'the project is as it was'
        print(f'PASS {w} x {h}: a click on a side, an edge, a corner and Home')

        # ---- the turn goes with a zoom, and is over when somebody else turns the camera
        click(*spot('front'))
        p.wheel(w * .55, h * .6, 100)
        settle()
        assert off('front') < .01, 'a zoom on the way does not stop it'
        click(*spot('home'))
        press('[data-view="top"]')
        time.sleep(.4)
        assert off('top') < .01, 'another view on the way is the one that stays'

        # ---- a drag of the cube turns the model
        press('[data-view="home"]')
        time.sleep(.2)
        time.sleep(.6)    # the mouse rests where it zoomed, on the model: that is pointed at from now on
        if chosen()[:2] != before[:2]:
            raise AssertionError(('views and a zoom choose nothing', before, chosen()))
        before = chosen()
        x, y = spot('front')
        was = quat()
        if mobile:
            p.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=[dict(x=x, y=y)])
            for i in range(1, 7):
                p.call('Input.dispatchTouchEvent', type='touchMove', touchPoints=[dict(x=x - 10 * i, y=y + 3 * i)])
            p.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
        else:
            p.drag(x, y, x - 60, y + 18)
        time.sleep(.45)
        assert quat() != was and all(off(n) > 3 for n in ('front', 'home', 'right', 'top')), 'dragged, not clicked'
        assert chosen() == before and p.js('JSON.stringify(corecad.doc)') == steps, ('a drag chooses nothing', before, chosen())
        print(f'PASS {w} x {h}: a drag of the cube, and a turn that something else comes into')

        # ---- in perspective
        press('#projection')
        press('[data-view="home"]')
        time.sleep(.2)
        assert not p.js('corecad.viewport.ortho')
        for name in ('top-right', 'home', 'right'):
            click(*spot(name))
            settle()
            assert off(name) < .01, ('in perspective', name)
        press('#projection')

        # ---- it lies over and under nothing, whatever is open, with the cut and its bar as the example has them
        assert p.js('corecad.run("set_section", { plane: "XZ", at: 0, flip: true })')['ok']
        press('[data-view="home"]')
        press('[data-action="fit"]')
        for theme in ('light', 'dark'):
            p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': theme}])
            time.sleep(.2)
            assert p.js('!!document.getElementById("example-note").offsetHeight')
            on_nothing('the example note')
            p.screenshot(SHOTS / f'e2e_viewcube_{w}x{h}_{theme}.png')
        away = []
        for check in CHECKS:
            press('#' + check)
            if check in ('clearance', 'interference'):
                p.wait(f'corecad.{check}?.status === "ready"', timeout=60)
            time.sleep(.3)
            if cube():
                on_nothing(check)
            else:
                away.append(check)
            press('#' + check)
            time.sleep(.1)
        assert not away or h == 390, (w, h, 'there is room for the cube with each of them', away)
        assert len(away) <= 2, ('in a low window it is seldom away', away)
        print(f'PASS {w} x {h}: clear of every bar and card' + (f' (no room with {", ".join(away)})' if away else ''))

    if part in (None, 'hands'):
        hands(p, press, spot, off, cube, chosen, quat, settle, on_nothing)

    if part in (None, 'mouse'):
        p.call('Emulation.setDeviceMetricsOverride', width=1440, height=900, deviceScaleFactor=1, mobile=False)
        p.call('Emulation.setTouchEmulationEnabled', enabled=False)
        p.wait('innerWidth === 1440')
        press('[data-view="home"]')
        press('[data-action="fit"]')
        time.sleep(.3)

        # ---- the mouse on the cube
        assert p.js('corecad.run("set_section", { plane: null })')['ok']
        x, y = spot('top')
        p.move(x, y)
        time.sleep(.1)
        assert cube()['hot'] == 'top' and p.js('document.querySelector(".overlay").style.cursor') == 'pointer'
        assert 'Top view' in p.js('document.querySelector(".overlay").title')
        p.screenshot(SHOTS / 'e2e_viewcube_hover.png')
        beside = p.js('''(() => { const b = corecad.scene.find((b) => b.name === 'Base') ?? corecad.scene[0], [lo, hi] = corecad.pickBodies.find((q) => q.id === b.id).bbox;
          return corecad.screen([hi[0] - 14, lo[1] + 6, hi[2]]); })()''')
        p.move(*beside)
        time.sleep(.1)
        assert cube()['hot'] is None and p.js('document.querySelector(".overlay").title') == ''
        had = p.js('corecad.selection')
        p.click(*beside)
        time.sleep(.1)
        assert p.js('corecad.selection.length') == 1 and p.js('corecad.selection') != had, 'the model away from it is chosen as before'

        # ---- the list, from the keyboard
        p.js('document.querySelector(".overlay").focus()')
        p.key('Tab')
        assert p.js('document.activeElement.className') == 'cube-list' and p.js('document.activeElement.getAttribute("aria-label")') == 'View cube'
        assert p.js('getComputedStyle(document.activeElement).opacity') == '1', 'it is seen while it has the focus'
        assert p.js('document.activeElement.value') == 'top-front-right', 'and says which view the camera has'
        assert p.js('document.activeElement.options.length') == 27
        p.screenshot(SHOTS / 'e2e_viewcube_list.png')
        p.key('b')    # as in every list: the next that begins with it
        settle()
        name = p.js('document.activeElement.value')
        assert name.startswith('b') and off(name) < .01, name
        p.js('document.activeElement.blur()')
        assert p.js('getComputedStyle(document.querySelector(".cube-list")).opacity') == '0'

        # ---- less motion
        p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-reduced-motion', 'value': 'reduce'}])
        p.click(*spot('home'))
        assert off('home') < .01 and not cube()['turning'], 'there at once'
        p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-reduced-motion', 'value': 'no-preference'}])

        # ---- beside a dialog, away in a sketch and over a drawing
        press('[data-action="box"]')
        p.wait('!document.getElementById("panel").hidden')
        time.sleep(.2)
        on_nothing('a dialog')
        p.key('Escape')
        press('[data-plane="XY"]')
        p.wait('corecad.sketch')
        time.sleep(.2)
        assert cube() is None and p.js('document.querySelector(".cube-list").hidden')
        p.wait('corecad.settled', timeout=60)
        press('[data-action="discard-sketch"]')
        p.wait('!corecad.sketch', timeout=20)
        p.wait('corecad.viewCube')
        part_id = p.js('corecad.parts[0].id')
        assert p.js(f'corecad.run("add_drawing", {{ part: {json.dumps(part_id)} }})')['ok']
        p.wait('!document.getElementById("sheet").hidden')
        time.sleep(.2)
        assert cube() is None and p.js('document.querySelector(".cube-list").hidden')
        press('[data-drawing]')
        p.wait('document.getElementById("sheet").hidden && corecad.viewCube')

        # ---- a picture of the view has the cube, without its button
        dots = p.js('''(async () => {
          const at = async () => { const r = await corecad.run('screenshot', { max: 4000 }), i = new Image(); i.src = r.result.png; await i.decode(); return i; },
            img = await at(), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), v = document.querySelector('.overlay').getBoundingClientRect(),
            k = img.width / v.width, spots = ['home', 'top'].map((n) => corecad.viewCubeAt(n));
          c.width = img.width; c.height = img.height; g.drawImage(img, 0, 0);
          return spots.map(([x, y]) => { const d = g.getImageData((x - v.left - 8) * k, (y - v.top - 8) * k, 16 * k, 16 * k).data, seen = new Set(); for (let i = 0; i < d.length; i += 4) seen.add(d[i] >> 3); return seen.size; });
        })()''')
        assert dots[0] <= 2 < dots[1], ('Home is not in the picture, and the cube is', dots)
        print('PASS the mouse, the list, less motion, a dialog, a sketch, a drawing and a picture')

    if part in (None, 'light'):
        light(p)    # last: it begins another project


def light(p):
    """The lights of the screen on a pale plate, which is where they burn out first."""
    def call(command, **a):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(a)})')
        assert r['ok'], (command, r)
        return r['result']

    def sketch(shapes, plane):
        call('add_to_sketch', sketch=call('add_sketch', plane=plane)['id'], shapes=shapes)

    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=900, deviceScaleFactor=1, mobile=False)
    call('new_document')
    call('edit_part', part=call('add_part')['part']['id'], name='Plate')
    sketch([{'type': 'rectangle', 'center': [0, 0], 'width': 80, 'height': 50}], 'XY')
    call('extrude', distance=20)
    call('chamfer', edges={'on': 'top', 'kind': 'line'}, distance=4)
    sketch([{'type': 'circle', 'center': [0, 0], 'diameter': 16}], 'top')
    call('extrude', operation='cut', distance=12)
    call('set_color', part='Plate', color='#e1e9ec')
    p.wait('corecad.settled', timeout=30)
    # a point of each side, away from the dashed lines of the planes: [name, the way it faces, where]
    sides = [['top', [0, 0, 1], [-25, 12, 20]], ['front', [0, -1, 0], [22, -25, 8]], ['right', [1, 0, 0], [40, 12, 8]], ['back', [0, 1, 0], [22, 25, 8]], ['left', [-1, 0, 0], [-40, 12, 8]],
             ['front chamfer', [0, -1, 1], [22, -23, 18]], ['right chamfer', [1, 0, 1], [38, 12, 18]], ['back chamfer', [0, 1, 1], [22, 23, 18]], ['left chamfer', [-1, 0, 1], [-38, 12, 18]],
             ['the floor of the hole', [0, 0, 1], [0, 0, 8]]]
    for theme in ('light', 'dark'):
        seen = set()
        p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': theme}])
        for id in ('top', 'top-front-right', 'top-front-left', 'top-back-right', 'top-back-left', 'top-front', 'top-right'):
            # as the cube turns the camera; read from the picture of the solids alone
            tones = p.js(f"""(async () => {{
              const {{ quatFor }} = await import(new URL('src/view/viewcube.js', document.baseURI)), sides = {json.dumps(sides)};
              const list = document.querySelector('.cube-list'); list.value = {json.dumps(id)}; list.dispatchEvent(new Event('change'));
              await new Promise((r) => setTimeout(r, 450));
              const shot = await corecad.run('screenshot', {{ max: 4000 }}), img = new Image(); img.src = shot.result.png; await img.decode();
              const c = document.createElement('canvas'), g = c.getContext('2d', {{ willReadFrequently: true }}); c.width = img.width; c.height = img.height; g.drawImage(img, 0, 0);
              const v = document.querySelector('.overlay').getBoundingClientRect(), k = img.width / v.width, [x, y, z, w] = corecad.viewport.quat, back = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
              return sides.filter(([, n]) => n.reduce((s, q, i) => s + q * back[i], 0) / Math.hypot(...n) > .2).filter(([name]) => name[0] !== 't' || name === 'top' || back[2] > .8).map(([name, , at]) => {{
                const [px, py] = corecad.screen(at), d = [...g.getImageData(Math.round((px - v.left) * k), Math.round((py - v.top) * k), 1, 1).data].slice(0, 3);
                return [name, d]; }});
            }})()""")
            seen.update(name for name, _ in tones)
            for name, rgb in tones:
                assert max(rgb) < 253, (theme, id, name, rgb, 'burnt out')
                assert min(rgb) > 60, (theme, id, name, rgb, 'lost in the dark')
            lum = {name: .2126 * r + .7152 * g + .0722 * b for name, (r, g, b) in tones}
            for name, value in lum.items():
                if name.endswith('chamfer'):
                    side = name.split()[0]
                    assert abs(value - lum['top']) > 4 and abs(value - lum.get(side, 0)) > 4, (theme, id, name, 'reads as its neighbour', lum)
        assert seen == {name for name, *_ in sides}, ('every side is read', seen)
    print('PASS a pale plate: no side burns out, and every chamfer is told from the top and from its side')


def hands(p, press, spot, off, cube, chosen, quat, settle, on_nothing):
    """What goes wrong when something comes in between."""
    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=900, deviceScaleFactor=1, mobile=False)
    p.call('Emulation.setTouchEmulationEnabled', enabled=True, maxTouchPoints=5)
    p.wait('innerWidth === 1440')
    call = lambda command, **a: p.js(f'corecad.run({json.dumps(command)}, {json.dumps(a)})')
    doc = lambda: p.js('JSON.stringify(corecad.doc)')

    def touch(kind, *points):
        p.call('Input.dispatchTouchEvent', type='touch' + kind, touchPoints=[dict(x=x, y=y, id=i) for i, x, y in points])

    def home():
        press('[data-view="home"]')
        time.sleep(.6)    # no longer the double-click of what was clicked before

    assert call('set_section', plane=None)['ok']
    press('[data-action="fit"]')

    # ---- called off
    home()
    now, had = quat(), chosen()
    x, y = spot('front')
    touch('Start', (0, x, y))
    touch('Cancel')
    time.sleep(.4)
    assert quat() == now and chosen() == had and not p.errors(), ('a finger that is called off', p.errors())

    # ---- a double-click is one click, in the middle of a side and where the cube has turned away from under it
    away = p.js("""(async () => { const m = await import(new URL('src/view/viewcube.js', document.baseURI)), v = corecad.viewport, { box } = corecad.viewCube, a = m.cubeShape(v, box);
      for (const id of ['top', 'front', 'right']) { const b = m.cubeShape({ ...v, quat: m.quatFor(id) }, box);
        for (let x = box.x; x < box.x + box.size; x++) for (let y = box.y; y < box.y + box.size; y++) if (m.hitCube(a, x, y) === id && !m.hitCube(b, x, y)) return [id, x, y]; }
      return null; })()""")
    assert away, 'there is such a place'
    for name, x, y in (('top', *spot('top')), away):
        for wait in (.1, .32):
            home()
            had = chosen()
            p.click(x, y, count=1)
            time.sleep(wait)
            p.move(x + 1, y)
            p.click(x + 1, y, count=2)
            time.sleep(.75)
            assert off(name) < .01, ('a double-click', name, wait, off(name))
            assert chosen() == had, ('nor is the model pointed at', name, wait, had, chosen())
    print('PASS a press that is called off, and double-clicks')

    # ---- pinches: two fingers are two fingers, whichever comes first and wherever they stand
    for order in (0, 1):
        home()
        dist, had = p.js('corecad.viewport.dist'), chosen()
        a, b = [(1, *spot('front')), (2, 700, 500)][::1 if order == 0 else -1]
        touch('Start', a)
        touch('Start', a, b)
        far = lambda q, k: (q[0], q[1] + (700 - q[1]) * k if q[0] == 1 else q[1], q[2] + (500 - q[2]) * k if q[0] == 1 else q[2])
        for k in (.2, .4, .6):
            touch('Move', far(a, k), far(b, k))
        touch('End', far(a, .6))
        touch('End')
        time.sleep(.4)
        assert p.js('corecad.viewport.dist') > dist * 1.5 and off('home') < .01 and chosen() == had, ('a pinch', order, p.js('corecad.viewport.dist'), dist, off('home'))
    press('[data-action="fit"]')
    print('PASS a pinch with a finger on the cube, first or second')

    # ---- a mouse that holds a joint's ring, and a finger on the cube meanwhile: only the ring is turned, and only while it is held
    for end in ('End', 'Cancel'):
        home()
        crank = p.js('corecad.doc.parts.find((x) => x.name === "Crankshaft").id')
        if p.js('corecad.jointHandle?.part') != crank:
            press(f'[data-part="{crank}"]')
        press('[data-view="front"]')
        time.sleep(.4)
        h = p.js('corecad.jointHandle')
        assert h and h['kind'] == 'ring', h
        p.move(h['x'], h['y'])
        p.down()
        p.move(h['x'] + (h['ahead'][0] - h['x']) / 2, h['y'] + (h['ahead'][1] - h['y']) / 2, steps=4, buttons=1)
        look = quat()
        x, y = spot('home')
        touch('Start', (3, x, y))
        p.up()
        touch(end)
        p.wait('corecad.settled', timeout=30)
        time.sleep(.3)
        steps = doc()
        assert quat() == look, 'the finger has not turned the camera'
        p.move(h['x'] + 90, h['y'] - 90, steps=4)
        time.sleep(.2)
        p.click(1000, 200)
        p.wait('corecad.settled', timeout=30)
        time.sleep(.2)
        assert doc() == steps, 'the ring was let go when the mouse was'
        assert call('undo')['ok']
        p.wait('corecad.settled', timeout=30)
    # a finger that holds the ring, and a mouse whose press began somewhere else: its release here is nobody's
    def ring():
        home()
        if p.js('corecad.jointHandle?.part') != crank:
            press(f'[data-part="{crank}"]')
        press('[data-view="front"]')
        time.sleep(.4)
        h = p.js('corecad.jointHandle')
        return h, (h['x'] + (h['ahead'][0] - h['x']) / 2, h['y'] + (h['ahead'][1] - h['y']) / 2)

    steps = doc()
    h, half = ring()
    touch('Start', (3, h['x'], h['y']))
    touch('Move', (3, *half))
    time.sleep(.2)
    x, y, wide, high = p.rect('#save-state')
    p.move(x + wide / 2, y + high / 2)
    p.down()
    p.move(*spot('home'), steps=3, buttons=1)
    p.up()
    time.sleep(.3)
    assert doc() == steps, 'the release of a press that began outside saves nothing'
    touch('Cancel')
    p.wait('corecad.settled', timeout=30)
    time.sleep(.2)
    assert doc() == steps and p.js('corecad.jointHandle.value') == h['value'], 'and a finger that is called off puts the joint back'
    # the browser takes the pointer from the view: the drag is called off, and its release means nothing
    h, half = ring()
    p.move(h['x'], h['y'])
    p.down()
    p.move(*half, steps=4, buttons=1)
    p.js("document.querySelector('#viewport canvas.overlay').releasePointerCapture(1)")
    p.move(half[0] + 20, half[1], buttons=1)
    p.move(x + wide / 2, y + high / 2, buttons=1)
    p.up()
    p.move(h['x'] + 90, h['y'] - 90, steps=4)
    p.click(1000, 200)
    p.wait('corecad.settled', timeout=30)
    time.sleep(.2)
    assert doc() == steps and p.js('corecad.doc.parts.find((x) => x.name === "Crankshaft").joint.value') == h['value'], 'a drag whose pointer is lost is called off'
    # an agent opens a drawing while a finger holds the ring: the joint is put back, and nothing made since is lost
    base = doc()
    h, half = ring()
    touch('Start', (3, h['x'], h['y']))
    touch('Move', (3, *half))
    time.sleep(.2)
    assert p.js('corecad.jointHandle.value') != h['value']
    made = call('add_drawing', part=crank)
    assert made['ok'], made
    p.wait('corecad.viewCube === null')
    touch('End')
    if p.js('!document.getElementById("sheet").hidden'):
        press(f'[data-drawing="{made["result"]["id"]}"]')
    p.wait('document.getElementById("sheet").hidden && corecad.viewCube')
    assert call('set_number', name='gap', value=2)['ok']
    p.wait('corecad.settled', timeout=30)
    assert p.js('corecad.doc.parts.find((x) => x.name === "Crankshaft").joint.value') == h['value']
    assert p.js("(() => { const r = document.querySelector('.joint-row .joint-range'); if (!r) return false; r.value = 60; for (const t of ['input', 'change']) r.dispatchEvent(new Event(t, { bubbles: true })); return true; })()")
    p.wait('corecad.settled && corecad.doc.parts.find((x) => x.name === "Crankshaft").joint.value === 60', timeout=30)
    assert p.js('corecad.doc.drawings.length === 1 && JSON.stringify(corecad.doc).includes(\'"gap"\')'), 'the drawing and the number are there'
    # and while the slider is held: what an agent does then is kept, and the joint is not moved
    p.js("(() => { const r = document.querySelector('.joint-row .joint-range'); r.value = 80; r.dispatchEvent(new Event('input', { bubbles: true })); })()")
    assert call('set_number', name='gap', value=3)['ok']
    p.js("document.querySelector('.joint-row .joint-range').dispatchEvent(new Event('change', { bubbles: true }))")
    p.wait('corecad.settled', timeout=30)
    kept = p.js('[corecad.doc.parts.find((x) => x.name === "Crankshaft").joint.value, JSON.stringify(corecad.doc.numbers ?? corecad.doc.params)]')
    assert kept[0] == 60 and '3' in kept[1], kept
    for _ in range(4):
        call('undo')
    p.wait('corecad.settled', timeout=30)
    content = lambda d: {k: v for k, v in json.loads(d).items() if k not in ('seq', 'pseq', 'meta')}
    assert content(doc())['parts'] == content(base)['parts'], 'and all of it can be undone'
    steps = doc()
    # a lost pointer with its button still down points at nothing
    home()
    had = chosen()
    x, y = spot('top')
    p.move(x, y)
    p.down()
    p.js("document.querySelector('#viewport canvas.overlay').releasePointerCapture(1)")
    p.move(x + 1, y, buttons=1)
    time.sleep(.5)
    assert chosen() == had, 'a press on the cube that is lost does not point at the model behind'
    p.up()
    # and the other way round: a finger drags the cube, and the mouse does nothing until it is let go
    home()
    had, steps = chosen()[:2], doc()
    x, y = spot('front')
    touch('Start', (3, x, y))
    touch('Move', (3, x - 30, y))
    p.click(700, 480)
    turned = quat()
    touch('Move', (3, x - 60, y))
    time.sleep(.2)    # a finger's move comes with the next picture
    assert quat() != turned and chosen()[:2] == had, 'the finger goes on, and the click chooses nothing'
    p.move(700, 480)
    p.down()
    p.move(x - 100, 60, buttons=1)    # out of the view, and let go there
    p.up()
    touch('End')
    assert doc() == steps
    home()
    p.move(*spot('home'))
    time.sleep(.1)
    assert cube()['hot'] == 'home', 'the mouse is heard again'
    # after a drag of the cube, what is lit is what is under the mouse now
    x, y = spot('front')
    p.drag(x, y, x + 28, y)
    time.sleep(.2)
    got = p.js(f"(async () => {{ const m = await import(new URL('src/view/viewcube.js', document.baseURI)); return m.hitCube(m.cubeShape(corecad.viewport, corecad.viewCube.box), {x + 28}, {y}); }})()")
    assert cube()['hot'] == got, (cube()['hot'], got)
    print('PASS a mouse and a finger at the same time')

    # ---- a sketch that an agent opens in the middle of a drag; a move comes before the next picture
    home()
    x, y = spot('front')
    p.move(x, y)
    p.down()
    p.move(x - 20, y, buttons=1)
    turned = p.js(f"""(() => {{
      const c = document.querySelector('#viewport canvas.overlay');
      document.querySelector('[data-plane="XY"]').click();
      const before = corecad.viewport.quat;
      c.dispatchEvent(new PointerEvent('pointermove', {{ clientX: {x - 90}, clientY: {y + 30}, buttons: 1, pointerId: 1, pointerType: 'mouse', bubbles: true }}));
      return [!!corecad.sketch, before, corecad.viewport.quat];
    }})()""")
    assert turned[0] and turned[1] == turned[2], ('the sketch stays straight', turned)
    p.move(x - 60, y, buttons=1)
    p.up()
    time.sleep(.3)
    assert quat() == turned[1] and cube() is None
    p.wait('corecad.settled', timeout=60)
    press('[data-action="discard-sketch"]')
    p.wait('!corecad.sketch && corecad.viewCube && corecad.settled', timeout=60)
    # the same with a finger, and a second one in the sketch: no pinch and no turn comes of the first; nor when the sketch closes
    home()
    x, y = spot('front')
    touch('Start', (0, x, y))
    press('[data-plane="XY"]')
    p.wait('corecad.sketch && corecad.settled', timeout=60)
    straight = p.js('[corecad.viewport.quat, corecad.viewport.dist]')
    touch('Start', (0, x, y), (1, 700, 480))
    touch('End', (0, x, y))
    touch('Move', (0, x - 80, y - 40))
    time.sleep(.2)
    assert p.js('[corecad.viewport.quat, corecad.viewport.dist]') == straight, 'the sketch stays as it was'
    press('[data-action="discard-sketch"]')
    p.wait('!corecad.sketch && corecad.viewCube && corecad.settled', timeout=60)
    now, had = quat(), chosen()
    touch('Move', (0, 700, 480))
    time.sleep(.5)
    touch('End')
    time.sleep(.4)
    assert quat() == now and chosen() == had, 'a finger left over from before means nothing'

    # ---- on a phone, a card that opens under the finger: the cube makes room at once, and letting go chooses nothing
    p.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=1, mobile=True)
    p.wait('innerWidth === 390')
    home()
    for name, args, shut in (('inspect_holes', {'show': True}, '#holes'), ('recommend_orientation', {'show': True}, None)):
        now, had = quat(), chosen()[:2]
        x, y = spot('top')
        touch('Start', (0, x, y))
        assert call(name, **args)['ok']
        time.sleep(.4)
        if cube():
            on_nothing(name)
        touch('End')
        time.sleep(.5)
        assert chosen()[:2] == had, (name, 'the row that came under the finger is not clicked')
        assert quat() == now or off('top') < .01
        if shut:
            assert not p.js('corecad.holes.active || corecad.holes.chosen?.length'), p.js('corecad.holes')
            press(shut)
            time.sleep(.3)
    # nor by a finger that meant nothing, since the mouse had the view
    home()
    p.move(195, 450)
    p.down(button='right')
    touch('Start', (0, *spot('top')))
    p.up(button='right')
    assert call('inspect_holes', show=True)['ok']
    time.sleep(.4)
    touch('End')
    time.sleep(.5)
    assert not p.js('corecad.holes.active || corecad.holes.chosen?.length'), p.js('corecad.holes')
    press('#holes')
    print('PASS a sketch and a card that open during a press')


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
    print('ALL VIEW CUBE E2E PASSED')


if __name__ == '__main__':
    main()
