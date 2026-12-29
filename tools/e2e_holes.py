"""The hole table (Holes) in the 3D view, as CSV and with inspect_holes (t1394).

Run with: python tools/e2e_holes.py ["https://corecad.vibedit.app/"] [--part engine|solids|layout] (all, without it).
On the example engine and on a plate with one hole of each kind: the button, the card, a click on a size and on a hole,
Focus, the blue walls and the axis also in the exported picture, Section, X-ray, Explode, Animate and Show alone, the
downloaded CSV, inspect_holes, the keyboard, both themes, 1440 x 900, 844 x 390 and 390 x 844, what it is put away by,
and that the project, Undo and the exports stay as they were.
"""
import csv
import json
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

BUILT = 'window.corecadReady && window.corecad && !corecad.busy && corecad.build && corecad.build.bodies.length === 8'
SHOTS = ROOT / '.scratch'
# Counts the blue pixels of a picture: the walls of holes, in light and dark.
BLUE = '''(async (url) => {
  const img = await createImageBitmap(await (await fetch(url)).blob()), c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 2] - d[i] > 90 && d[i + 2] - d[i + 1] > 35) n++;
  return n;
})'''


def run(p, base=None, part=None, folder=None):
    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        if not r['ok']:
            raise AssertionError(f'{command}{args}: {r["error"]}')
        return r['result']

    def refused(text, **args):
        r = p.js(f'corecad.run("inspect_holes", {json.dumps(args)})')
        assert not r['ok'] and text in r['error'], r

    def step(text):
        print('PASS ' + text)

    def settle():
        time.sleep(.2)
        p.wait('corecad.settled', timeout=60)

    def size(w, h, mobile=False):
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=mobile)
        p.call('Emulation.setTouchEmulationEnabled', enabled=mobile, **({'maxTouchPoints': 5} if mobile else {}))
        p.wait(f'innerWidth === {w} && innerHeight === {h}')
        time.sleep(.25)

    def theme(value):
        p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': value}])
        time.sleep(.25)

    press = lambda s: p.js(f'document.querySelector({json.dumps(s)}).click()')
    kept = lambda: p.js('JSON.stringify([corecad.doc, document.getElementById("undo").disabled])')
    shown = lambda s: p.js(f'(() => {{ const e = document.querySelector({json.dumps(s)}); return !e.hidden && getComputedStyle(e).display !== "none"; }})()')
    text = lambda s: p.js(f'document.querySelector({json.dumps(s)}).textContent.trim()')
    state = lambda: p.js('corecad.holes')
    blue = lambda: p.js(f'{BLUE}({json.dumps(call("screenshot")["png"])})')
    rows = lambda: p.js('[...document.querySelectorAll("#holes-list > button")].map((b) => b.innerText)')
    camera = lambda: p.js('JSON.stringify(corecad.viewport)')

    def pick(words, nth=0):
        """A real click in the middle of the nth row that has these words."""
        at = p.js(f'''(() => {{
          const row = [...document.querySelectorAll('#holes-list > button')].filter((b) => b.innerText.includes({json.dumps(words)}))[{nth}];
          row.scrollIntoView({{ block: 'nearest' }});
          const r = row.getBoundingClientRect(), box = row.parentElement.getBoundingClientRect(),
            y = (Math.max(r.top, box.top) + Math.min(r.bottom, box.bottom)) / 2;
          return [r.x + r.width / 2, y];
        }})()''')
        p.click(*at)
        time.sleep(.2)

    def on_screen():
        """The ends of what is chosen are inside the picture and not under the card."""
        got = p.js('''(() => {
          const v = document.getElementById('viewport').getBoundingClientRect(), c = document.getElementById('holesbar').getBoundingClientRect(), H = corecad.holes;
          return H.holes.filter((h) => H.chosen.includes(h.id)).flatMap((h) => {
            const b = corecad.pickBodies.find((x) => x.id === h.body), m = b.matrix;
            return [h.local.a, h.local.b].map((q) => {
              const [x, y] = corecad.screen(m ? [0, 4, 8].map((r) => m[r] * q[0] + m[r + 1] * q[1] + m[r + 2] * q[2] + m[r + 3]) : q);
              return { seen: x > v.left && x < v.right && y > v.top && y < v.bottom, under: x > c.left && x < c.right && y > c.top && y < c.bottom, x, y };
            });
          });
        })()''')
        assert got and all(g['seen'] for g in got), got
        return got

    def off():
        assert not shown('#holesbar') and state() is None and 'holes' not in p.js('corecad.looking')
        assert not p.js('document.getElementById("holes").classList.contains("on")')

    def download(name):
        for old in folder.glob('*'):
            old.unlink()
        p.call('Browser.setDownloadBehavior', behavior='allow', downloadPath=str(folder))
        p.click('#holes-csv')
        end = time.time() + 10
        while not (folder / name).exists() and time.time() < end:
            time.sleep(.05)
        raw = (folder / name).read_bytes()
        assert raw.startswith(b'\xef\xbb\xbf'), 'a spreadsheet reads Ø and ä with the mark first'
        return list(csv.DictReader(raw.decode('utf-8-sig').splitlines()))

    def engine():
        before, stl = kept(), call('export', format='stl')['base64']
        assert shown('#holes')
        assert p.js('(() => { const v = document.querySelector(".viewbar"); return v.scrollWidth <= v.clientWidth; })()'), 'every button of the view bar is in sight at 1440 px'
        off()
        call('set_section', plane=None)
        plain = blue()
        p.click('#holes')
        p.wait('!document.getElementById("holesbar").hidden', timeout=5)
        assert text('#holes-title') == '16 holes · 9 sizes', text('#holes-title')
        assert not shown('#holes-focus') and shown('#holes-csv')
        lit = blue()
        p.screenshot(SHOTS / 'e2e_holes_all.png')
        assert lit > plain + 150, ('every wall that is in sight is blue', plain, lit)
        first = rows()
        assert '4×' in first[0] and 'Ø 9 × 8 mm' in first[0] and 'Through' in first[0] and '~M8 clearance' in first[0], first
        was = camera()
        pick('Ø 9 × 8 mm')
        got = state()
        assert len(got['chosen']) == 4 and len(rows()) == len(first) + 4 and shown('#holes-focus'), rows()
        on_screen()
        assert blue() > 800 and camera() != was
        p.screenshot(SHOTS / 'e2e_holes_group.png')
        pick('at (60, 32, -51)')
        assert len(state()['chosen']) == 1 and any(n > 50 for n in [blue()])
        assert p.js('corecad.looking.holes.chosen')[0]['text'] == 'Ø 9 × 8 mm · Through · ~M8 clearance'
        near = on_screen()
        assert not any(g['under'] for g in near), near
        framed = camera()
        call('set_view', view='top')
        assert camera() != framed
        p.click('#holes-focus')
        time.sleep(.2)
        on_screen()
        assert kept() == before and call('export', format='stl')['base64'] == stl
        step('the engine: 16 holes in 9 sizes; a size and a hole are marked and framed, Focus brings them back; nothing of the project changes')

        # ---- the other ways of looking
        for name in ('light', 'dark'):
            theme(name)
            full = blue()
            assert full > 1500, (name, full)
            p.screenshot(SHOTS / f'e2e_holes_{name}.png')
        theme('light')
        call('set_section', plane='XZ', at=32)
        half = blue()
        assert 200 < half < full, ('the cut goes through the hole', half, full)
        p.screenshot(SHOTS / 'e2e_holes_section.png')
        call('set_section', plane='XZ', at=0, flip=True)
        kept_side = blue()
        call('set_section', plane='XZ', at=0, flip=False)
        assert min(kept_side, blue()) < 60 < max(kept_side, blue()), 'a hole on the side that is taken away is not drawn'
        if blue() > 60:
            call('set_section', plane='XZ', at=0, flip=True)
        p.click('#holes-focus')
        assert p.js('corecad.looking.section') is None and blue() > 1500, 'Focus lifts a cut that hides the hole'
        assert 'Section is off' in text('#toast'), text('#toast')
        call('set_section', plane='XZ', at=0)
        pick('Ø 9 × 8 mm')
        assert 'Section hides 2 of these 4 holes' in text('#toast') and p.js('corecad.looking.section') is not None, text('#toast')
        call('set_section', plane=None)
        pick('at (60, 32, -51)')
        p.click('#xray')
        assert blue() > 1500
        p.click('#xray')
        numbers = state()['holes']
        press('#explode')
        time.sleep(.3)
        assert state() and state()['holes'] == numbers, 'Explode moves the picture, not the numbers'
        p.click('#holes-focus')
        time.sleep(.2)
        on_screen()
        assert blue() > 1500, 'marked where Explode has the part'
        press('#explode')
        pick('Ø 14 × 10 mm')
        press('#joints')
        p.wait('!document.getElementById("jointbar").hidden', timeout=5)
        p.js('document.querySelector("#jointbar button").click()')
        time.sleep(.6)
        assert p.js('corecad.animation.playing') and state()['holes'] == numbers and state()['chosen']
        assert blue() > 500, 'the mark follows the rod'
        p.js('document.querySelector("#jointbar button").click()')
        press('#joints')
        step('Section, X-ray, Explode, Animate and both themes')

        # ---- one card at a time; what puts it away
        for other, bar in (('clearance', 'clearancebar'), ('interference', 'interferencebar'), ('draft', 'draftbar')):
            if not state():
                press('#holes')
            press('#' + other)
            p.wait(f'!document.getElementById("{bar}").hidden', timeout=10)
            off()
            press('#holes')
            assert shown('#holesbar') and not shown('#' + bar), bar
        for enter, leave in (
            (lambda: (press('[data-action="sketch"]'), p.wait('!!document.querySelector("#panel [data-plane=XY]")'), press('#panel [data-plane="XY"]'),
                      p.wait('document.getElementById("mode-pill").textContent.trim() === "SKETCH"')), lambda: press('[data-action="discard-sketch"]')),
            (lambda: (call('add_drawing', part='o1'), p.wait('!document.getElementById("sheet").hidden')), lambda: press('#sheet [data-action="sheet-close"]')),
        ):
            if not state():
                press('#holes')
            enter()
            off()
            assert not shown('#holes')
            leave()
            p.wait('!document.getElementById("holes").hidden', timeout=10)
        # ---- one part alone, then all again
        press('#holes')
        p.js('document.querySelector(\'[data-part="o1"]\').click()')
        press('#browser-actions [data-action="alone"]')
        time.sleep(.3)
        assert text('#holes-title') == '4 holes' and call('inspect_holes')['count'] == 4, text('#holes-title')
        press('#alonebar [data-action="alone-off"]')
        time.sleep(.3)
        assert text('#holes-title') == '16 holes · 9 sizes'
        call('new_document', name='Next')
        settle()
        off()
        assert not shown('#holes')
        step('one card at a time; a sketch, a drawing and another project put it away; Show alone')

    def plate():
        call('new_document', name='Å, plate')
        settle()
        pid = call('add_part')['part']['id']
        call('edit_part', part=pid, name='Lid, "top"')

        def solid(shapes, distance, offset=0, **more):
            s = call('add_sketch', plane='XY', part=pid, **({'offset': offset} if offset else {}))['id']
            call('add_to_sketch', sketch=s, shapes=shapes)
            return call('extrude', sketch=s, distance=distance, **more)

        def bore(d, at, z0, z1):
            return solid([{'type': 'circle', 'center': at, 'diameter': d}], z1 - z0, z0, operation='cut')

        solid([{'type': 'rectangle', 'center': [0, 0], 'width': 80, 'height': 50}], 8)
        for at in ([-32, -18], [32, -18], [-32, 18], [32, 18]):
            bore(3.2, at, 0, 8)
        bore(2.5, [0, -15], 2, 8)
        bore(4.5, [0, 0], 0, 8)
        bore(8, [0, 0], 3.5, 8)
        settle()
        return pid, bore

    def solids():
        pid, bore = plate()
        r = call('inspect_holes')
        assert r['count'] == 6 and r['checked_solids'] == 1 and 'shown' not in r and not shown('#holesbar'), r
        assert [g['text'] for g in r['groups']] == ['1× Ø 2.5 × 6 mm Blind', '4× Ø 3.2 × 8 mm Through', '1× Ø 4.5 × 8 mm Counterbore Ø 8 × 4.5 · Through'], r['groups']
        blind, bolt, bored = r['holes'][0], r['holes'][1], r['holes'][-1]
        assert blind['type'] == 'blind' and blind['center'] == [0, -15, 5] and blind['entry'] == [0, -15, 8] and blind['direction'] == [0, 0, -1], blind
        assert bolt['text'] == 'Ø 3.2 × 8 mm · Through · ~M3 clearance' and bolt['axis'] == 'Z', bolt
        assert bored['steps'] == [{'diameter_mm': 8, 'depth_mm': 4.5}, {'diameter_mm': 4.5, 'depth_mm': 3.5}] and bored['reference']['socket_head'], bored
        radius = call('measure', **{'from': {'face': bolt['faces'][0], 'body': bolt['body']}})
        assert '3.2' in json.dumps(radius), ('the faces are those of list_faces and measure', radius)
        refused('no part', part='Nothing')
        refused('true or false', show='yes')
        assert call('inspect_holes', part='Lid, "top"', show=True)['shown'] and shown('#holesbar')
        assert text('#holes-title') == '6 holes · 3 sizes in Lid, "top"', text('#holes-title')
        assert call('get_selection')['looking']['holes'] == {'count': 6, 'part': pid}
        assert call('inspect_holes', show=False)['shown'] is False
        off()
        step('inspect_holes: through, blind and counterbore with their numbers, one part, show, and what it refuses')

        p.click('#holes')
        got = download('Å, plate-holes.csv')
        assert len(got) == 6 and [float(x['Diameter (mm)']) for x in got] == [2.5, 3.2, 3.2, 3.2, 3.2, 4.5], got
        assert got[0]['Part'] == 'Lid, "top"' and got[0]['Ends'] == 'Blind' and got[0]['Depth (mm)'] == '6' and got[0]['Reference'] == '~M3 tap drill', got[0]
        assert [got[-1][k] for k in ('Type', 'Ends', 'Head diameter (mm)', 'Head depth (mm)', 'X (mm)', 'Y (mm)', 'Z (mm)', 'Axis')] == ['Counterbore', 'Through', '8', '4.5', '0', '0', '4', 'Z'], got[-1]
        step('the CSV has a row for each hole, with quoted names')

        # ---- the keyboard, and a hole that stays chosen while the model changes
        p.js('document.querySelector("#holes-list > button").focus()')
        p.key('Enter')
        time.sleep(.2)
        assert state()['chosen'] == [blind['id']] and p.js('document.activeElement.dataset.holeRow') == 'h ' + blind['id']
        bore(6, [20, 0], 0, 8)
        settle()
        now = state()
        assert len(now['holes']) == 7 and [h['center'] for h in now['holes'] if h['id'] in now['chosen']] == [[0, -15, 5]], now
        call('move_part', part=pid, position=[100, 0, 0], rotation=[90, 0, 0])
        settle()
        now = state()
        assert [h['axis'] for h in now['holes'] if h['id'] in now['chosen']] == ['Y'], 'the chosen hole goes with its part'
        call('undo'), call('undo')
        settle()
        assert text('#holes-title') == '6 holes · 3 sizes' and state()['chosen']
        # ---- a rebuild gives new meshes, also of a solid it did not change: the marks go with them
        pick('Ø 2.5 × 6 mm')
        marked = blue()
        call('add_part')
        settle()
        p.click('#holes-focus')  # the command frames the model again
        time.sleep(.2)
        assert state()['chosen'] and blue() > .9 * marked > 100, ('the mark is still there after a part was added', marked, blue())
        call('undo')
        settle()
        # ---- a hole that goes leaves nothing chosen, not the one that gets its number
        call('new_document', name='Two')
        settle()
        two = call('add_part')['part']['id']
        cuts = []
        for shape, more in ((dict(type='rectangle', center=[0, 0], width=60, height=30), {}), (dict(type='circle', center=[-20, 0], diameter=5.5), dict(operation='cut')), (dict(type='circle', center=[20, 0], diameter=5.5), dict(operation='cut'))):
            s = call('add_sketch', plane='XY', part=two)['id']
            call('add_to_sketch', sketch=s, shapes=[shape])
            cuts.append(call('extrude', sketch=s, distance=10, **more)['id'])
        settle()
        press('#holes')
        pick('Ø 5.5 × 10 mm')
        pick('at (-20, 0, 5)')
        assert len(state()['chosen']) == 1
        call('move_part', part=two, rotation=[180, 0, 0])
        settle()
        assert len(state()['chosen']) == 1, 'turned over it is the same hole, though its ends have changed places'
        call('undo')
        settle()
        assert [h['center'] for h in state()['holes'] if h['id'] in state()['chosen']] == [[-20, 0, 5]], state()
        call('edit_feature', id=cuts[1], suppressed=True)
        settle()
        assert len(state()['holes']) == 1 and state()['chosen'] == [] and not shown('#holes-focus'), state()
        call('undo')
        settle()
        assert len(state()['holes']) == 2 and state()['chosen'] == []
        # ---- on a phone Done gives the camera back, also when opening the card did not need to move it
        press('#holesbar .interference-done')
        size(390, 844, True)
        call('set_view', view='top')
        press('[data-action="fit"]')
        time.sleep(.3)
        was = camera()
        press('#holes')
        time.sleep(.2)
        assert camera() == was, 'the plate is clear of the card already'
        pick('Ø 5.5 × 10 mm')
        pick('at (-20, 0, 5)')
        assert camera() != was
        press('#holesbar .interference-done')
        time.sleep(.2)
        assert camera() == was, 'the camera from before the hole was looked at'
        size(1440, 900)
        press('#holes')
        # ---- a feature's dialog closes it; no holes, and it says so
        press('[data-action="box"]')
        p.wait('!document.getElementById("panel").hidden', timeout=5)
        off()
        p.key('Escape')
        call('new_document', name='Block')
        settle()
        pid = call('add_part')['part']['id']
        s = call('add_sketch', plane='XY', part=pid)['id']
        call('add_to_sketch', sketch=s, shapes=[{'type': 'rectangle', 'center': [0, 0], 'width': 20, 'height': 20}])
        call('extrude', sketch=s, distance=5)
        settle()
        p.click('#holes')
        assert text('#holes-title') == 'No cylindrical holes in visible parts' and not shown('#holes-csv') and not shown('#holes-list') and not shown('#holes-focus')
        assert p.js('(() => { const t = document.getElementById("holes-title"); return t.scrollWidth <= t.clientWidth; })()'), 'the words fit'
        p.screenshot(SHOTS / 'e2e_holes_none.png')
        assert call('inspect_holes')['count'] == 0
        p.click('#holesbar .interference-done')
        off()
        step('the keyboard; a hole stays chosen and marked through a rebuild, a move and Undo, and no other takes its place; Done on a phone; a dialog closes the card; no holes')

    def layout():
        if part is None:  # solids left Block open. A reload would restore its autosave.
            press('[data-action="new"]')
            press('[data-modal="example"]')
            p.wait(BUILT, timeout=120)
            settle()
        # ---- on a phone Done gives back the camera from before, also after a hole was framed
        size(390, 844, True)
        assert p.js('corecad.looking.section') is not None, 'the example opens cut: one of the holes chosen below is on the side taken away'
        was = camera()
        press('#holes')
        pick('Ø 9 × 8 mm')
        pick('at (60, -32, -51)')
        time.sleep(.5)  # the bars are measured again when the cut is lifted
        assert p.js('corecad.looking.section') is None
        ends = on_screen()
        assert abs(ends[0]['y'] - ends[1]['y']) > 40, ('the hole is seen close', ends)
        p.screenshot(SHOTS / 'e2e_holes_single_390.png')
        assert camera() != was
        press('#holesbar .interference-done')
        time.sleep(.2)
        assert camera() == was, 'the model stands where it stood, clear of the note'
        p.screenshot(SHOTS / 'e2e_holes_done_390.png')
        size(1440, 900)
        plate()
        p.click('#holes')
        call('set_section', plane='XZ')
        for w, h, mobile in ((1440, 900, False), (844, 390, True), (390, 844, True)):
            size(w, h, mobile)
            for name in ('light', 'dark'):
                theme(name)
                pick('Ø 3.2 × 8 mm')
                got = p.js('''(() => {
                  const at = (s) => { const e = document.querySelector(s); return e && e.offsetHeight ? e.getBoundingClientRect() : null; },
                    v = at('#viewport'), s = at('#sectionbar'), c = at('#holesbar'), n = at('#example-note'), tip = at('#context-note'),
                    list = document.getElementById('holes-list').getBoundingClientRect();
                  return {
                    unreachable: [...document.querySelectorAll('#holesbar .interference-head button:not([hidden])')].filter((e) => {
                      const r = e.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) !== e;
                    }).map((e) => e.id),
                    wide: document.documentElement.scrollWidth > innerWidth || document.getElementById('holes-list').scrollWidth > document.getElementById('holes-list').clientWidth,
                    cut: [...document.querySelectorAll('.hole-main b, .hole-ref')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent),
                    overCut: s.bottom > c.top + .5, overNote: !!n && n.top < c.bottom && n.left < c.right, overTip: !!tip && document.getElementById('context-note').textContent !== '' && tip.top < c.bottom - .5 && tip.left < c.right,
                    outside: c.right > v.right || c.bottom > v.bottom, low: list.height < 60,
                    stacked: Math.abs(parseFloat(getComputedStyle(document.getElementById('viewport')).getPropertyValue('--holes')) - c.height - 8) > 1,
                  };
                })()''')
                p.screenshot(SHOTS / f'e2e_holes_{w}x{h}_{name}.png')
                assert not any(got.values()), (w, h, name, got)
                under = [g for g in on_screen() if g['under']]
                assert not under, (w, h, name, 'behind the card', under)
        theme('light')
        # ---- with the print bed too, its bar stands under the card
        size(1440, 900)
        press('#printbed')
        time.sleep(.3)
        assert p.js('document.getElementById("printbedbar").getBoundingClientRect().top >= document.getElementById("holesbar").getBoundingClientRect().bottom')
        press('#printbed')
        step('the card fits at 1440 x 900, 844 x 390 and 390 x 844, light and dark')

    if base:  # the test browser's profile may keep a project from an earlier run there, and the page would open that
        p.call('Storage.clearDataForOrigin', origin='/'.join(base.split('/')[:3]), storageTypes='local_storage')
    p.goto(base or 'index.html')
    p.wait(BUILT, timeout=120)
    settle()
    for name, go in (('engine', engine), ('solids', solids), ('layout', layout)):
        if part in (None, name):
            go()
    # the page's visit counter turns many loads from one address away: that is not the page's error
    errors = [e for e in p.errors() if 'goatcounter' not in e]
    assert not errors, errors


if __name__ == '__main__':
    args = sys.argv[1:]
    part = None
    if '--part' in args:
        i = args.index('--part')
        part = args[i + 1]
        del args[i:i + 2]
    with Browser(size=(1440, 900)) as b, tempfile.TemporaryDirectory() as folder:
        try:
            run(b.page, args[0] if args else None, part, Path(folder))
        except Exception:
            b.page.screenshot(SHOTS / f'e2e_holes_{part or "all"}_failure.png')
            print(b.page.errors())
            raise
    print('ALL HOLES CHECKS PASSED')
