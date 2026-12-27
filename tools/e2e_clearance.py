"""Clearance analysis in the 3D view and through check_clearance (t1341).

    python tools/e2e_clearance.py [address of the page] [--only blocks|engine]

Blocks 0.1 mm apart, in contact and over the limit; the list, the presets and the typed limit; a row framed with
its line in the picture; one solid, Show alone, Move, a sketch, Interference and Explode; the Engine; the layout at
1440x900, 844x390 and 390x844 in both themes. The document, Undo and the exports stay as they were.
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

SCRATCH = ROOT / '.scratch'


def run(p, page, only=None):
    SCRATCH.mkdir(exist_ok=True)

    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        assert r['ok'], (command, args, r)
        return r['result']

    def step(text):
        print('PASS ' + text)

    def size(w, h):
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=w < 1000)
        p.wait(f'innerWidth === {w} && innerHeight === {h}')
        p.js('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
        time.sleep(0.2)

    def block(name, size, pos=(0, 0, 0)):
        pid = call('add_part')['part']['id']
        call('edit_part', part=pid, name=name)
        s = call('add_sketch', plane='XY', part=pid)['id']
        call('add_to_sketch', sketch=s, shapes=[{'type': 'rectangle', 'center': [0, 0], 'width': size[0], 'height': size[1]}])
        call('extrude', sketch=s, distance=size[2])
        call('move_part', part=pid, position=list(pos))
        return pid

    def press(selector):
        p.js(f'document.querySelector({json.dumps(selector)}).scrollIntoView({{inline: "nearest", block: "nearest"}})')
        p.click(selector)

    def theme():
        """The other theme; on a phone its button is scrolled out of the header, where a click would miss it."""
        was = p.js('getComputedStyle(document.body).colorScheme + getComputedStyle(document.body).backgroundColor')
        press('#theme-button')
        p.wait(f'getComputedStyle(document.body).colorScheme + getComputedStyle(document.body).backgroundColor !== {json.dumps(was)}')

    shown = lambda sel: p.js(f'!document.querySelector({json.dumps(sel)}).hidden')
    title = lambda: p.js('document.getElementById("clearance-title").textContent')
    rows = lambda: p.js('[...document.querySelectorAll(".clearance-row")].map(r => r.textContent)')
    kept = lambda: p.js('JSON.stringify(corecad.doc)')

    # STEP has the time in it, so the triangles and the 3MF are compared
    files = lambda: [call('export', format='stl'), call('export', format='3mf')]

    def ready(count=None):
        p.wait('corecad.settled && corecad.clearance && corecad.clearance.status === "ready"'
               + ('' if count is None else f' && corecad.clearance.count === {count}'), timeout=30)

    def line_length():
        """How long the line between the two points is on the screen, and that both are in the free part of the view."""
        return p.js('''(() => {
          const c = corecad.clearance, hit = c.pairs[c.activeIndex],
            [a, b] = [corecad.screen(hit.pointA), corecad.screen(hit.pointB)],
            v = document.getElementById('viewport').getBoundingClientRect(),
            bar = document.getElementById('clearancebar').getBoundingClientRect(),
            free = (q) => q[0] > v.left && q[0] < v.right && q[1] > v.top && q[1] < v.bottom && !(q[0] < bar.right && q[1] < bar.bottom);
          return { px: Math.hypot(a[0] - b[0], a[1] - b[1]), free: free(a) && free(b) };
        })()''')

    def ink():
        """Pixels of the picture (Export PNG takes the same) in the line's amber, in the light theme."""
        return p.js('''(async () => {
          const r = await corecad.run('screenshot', { max: 1400 }), img = new Image();
          img.src = r.result.png;
          await img.decode();
          const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          const d = g.getImageData(0, 0, c.width, c.height).data;
          let n = 0;
          for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 138) < 14 && Math.abs(d[i + 1] - 74) < 14 && d[i + 2] < 20) n++;
          return n;
        })()''')

    def layout(label, others=(), scrolled=True):
        g = p.js('''(() => {
          const box = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
          return { over: document.documentElement.scrollWidth > innerWidth, view: box('#viewport'), viewbar: box('.viewbar'),
            card: box('#clearancebar'), title: box('#clearance-title'), row: box('.clearance-row.active'), done: box('#clearancebar .interference-done'), field: box('#clearance-mm') };
        })()''')
        v, c = g['view'], g['card']
        assert not g['over'], (label, g)
        assert c[1] >= g['viewbar'][3] - 1 and c[0] >= v[0] and c[2] <= v[2] and c[3] <= v[3] + 1, (label, g)
        for inner in (g['title'], g['done'], g['field'], *([g['row']] if scrolled else [])):
            assert inner[0] >= c[0] and inner[1] >= c[1] - 1 and inner[2] <= c[2] and inner[3] <= c[3] + 1, (label, g)
        for sel in others:
            r = p.js(f'(() => {{ const r = document.querySelector({json.dumps(sel)}).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }})()')
            assert r[3] <= c[1] + 1 or r[1] >= c[3] - 1 or r[0] >= c[2] or r[2] <= c[0], (label, sel, r, c)

    size(1440, 900)
    p.goto(page)
    p.wait('window.corecadReady && window.corecad && corecad.settled', timeout=120)
    p.js('corecad.run("new_document", { name: "Clearance" })')

    def blocks():
        # ---- one solid: offered, and says that there is nothing to compare
        assert not shown('#clearance'), 'nothing to look at in an empty project'
        base = block('Base', [20, 20, 10])
        p.wait('corecad.settled && !document.getElementById("clearance").hidden')
        press('#clearance')
        ready(0)
        assert title() == 'Only one visible solid' and 'at least two' in p.js('document.getElementById("clearance-list").textContent')
        assert call('check_clearance') == dict(min_mm=0.2, count=0, checked_solids=1, checked_pairs=0, pairs=[], unchecked=[])
        step('one visible solid: a plain message and an empty answer')

        # ---- 0.1 mm apart, in contact, 0.25 mm apart
        lid = block('Lid', [20, 20, 10], (20.1, 0, 0))
        block('Foot', [10, 20, 10], (0, 20, 0))
        block('Handle', [20, 20, 10], (0, -20.25, 0))
        ready(2)
        r = rows()
        assert r[0] == 'Base ↔ FootTouching' and '0.1 mm' in r[1], r
        p.click('[data-clearance="0.15"]')
        ready()
        before, stl = kept(), files()
        step(f'the open card follows the model: {r}')

        p.click('[data-clearance="0.2"]')
        ready()
        names = lambda: sorted(tuple(x['names']) for x in call('check_clearance')['pairs'])
        assert ('Base', 'Lid') in names() and ('Base', 'Handle') not in names(), names()
        p.click('[data-clearance="0.3"]')
        ready()
        assert p.js('document.querySelector(\'[data-clearance="0.3"]\').getAttribute("aria-pressed")') == 'true'
        assert any(x.startswith('Base ↔ Handle') and x.endswith('0.25 mm') for x in rows()), rows()
        gaps = p.js('corecad.clearance.pairs.map(q => q.distance)')
        assert gaps == sorted(gaps), 'tightest first'

        # typed: takes effect with Enter; a bad value is refused and the old one comes back
        p.click('#clearance-mm')
        p.js('document.getElementById("clearance-mm").select()')
        p.type('0.05')
        p.key('Enter')
        ready(1)
        assert title() == '1 pair under 0.05 mm' and rows() == ['Base ↔ FootTouching'], (title(), rows())
        assert p.js('document.querySelectorAll("#clearance-presets .on").length') == 0
        p.click('#clearance-mm')
        p.js('document.getElementById("clearance-mm").select()')
        p.type('50')
        assert p.js('document.getElementById("clearance-mm").classList.contains("bad")')
        p.key('Enter')
        assert p.js('document.getElementById("clearance-mm").value') == '0.05' and p.js('corecad.clearance.minMm') == 0.05
        step('presets and a typed limit; a limit outside 0.01 to 10 mm is refused')

        # ---- the command
        a = call('check_clearance', min_mm=0.2)
        row = next(x for x in a['pairs'] if x['names'] == ['Base', 'Lid'])
        assert row['parts'] == [base, lid] and row['status'] == 'tight' and row['distance_mm'] == 0.1, row
        assert [row['point_a'][0], row['point_b'][0]] == [10, 10.1] and row['point_a'][1:] == row['point_b'][1:], row
        assert next(x for x in a['pairs'] if x['names'] == ['Base', 'Foot'])['status'] == 'touching', a
        for bad in (0, -1, 11, 'x'):
            e = p.js(f'corecad.run("check_clearance", {{ min_mm: {json.dumps(bad)} }})')
            assert not e['ok'] and 'min_mm' in e['error'], e
        assert call('get_selection')['looking']['clearance'] == {'min_mm': 0.05}
        assert kept() == before and files() == stl, 'the project and its exports are untouched'
        step('check_clearance: pairs, least distance, nearest points; bad limits refused; the project untouched')

        # ---- a row: the pair framed, the line in the picture, also with the camera along the gap
        p.click('[data-clearance="0.2"]')
        ready()
        index = p.js('corecad.clearance.pairs.findIndex(q => q.nameA === "Base" && q.nameB === "Lid")')
        for view in ('home', 'right', 'top'):
            call('set_view', view=view)
            none = ink()
            p.click(f'[data-clearance-idx="{index}"]')
            time.sleep(0.3)
            seen = line_length()
            assert seen['free'] and seen['px'] > 8, (view, seen)
            assert p.js(f'document.querySelector(\'[data-clearance-idx="{index}"]\').getAttribute("aria-pressed")') == 'true'
            some = ink()
            assert some > none + 60, (view, none, some)
            if view == 'home':
                p.screenshot(SCRATCH / 'e2e_clearance_pair_light.png')
            p.click('[data-clearance="0.2"]')  # measured again: nothing chosen
            ready()
            assert p.js('corecad.clearance.activeIndex') is None
        # by keyboard, and the focus stays in the list
        p.js(f'document.querySelector(\'[data-clearance-idx="0"]\').focus()')
        p.key('Enter')
        time.sleep(0.2)
        assert p.js('corecad.clearance.activeIndex') == 0 and p.js('document.activeElement.dataset.clearanceIdx') == '0'
        p.screenshot(SCRATCH / 'e2e_clearance_touching.png')
        p.click(f'[data-clearance-idx="{index}"]')
        theme()
        time.sleep(0.3)
        p.screenshot(SCRATCH / 'e2e_clearance_pair_dark.png')
        theme()
        # nothing of all this is a step of Undo: that takes back the last move made before it, and Redo makes it again
        assert kept() == before and files() == stl
        call('undo')
        ready()
        assert json.loads(kept())['parts'][-1]['pos'] == [0, 0, 0], 'Undo takes back the placing of Handle'
        call('redo')
        ready()
        assert json.loads(kept())['parts'] == json.loads(before)['parts']
        p.click('[data-clearance="0.5"]')
        ready()
        p.js(f'document.querySelector(`.clearance-row`).click()')
        assert files() == stl, 'the exports are the same with a pair shown'
        p.click('[data-clearance="0.2"]')
        ready()
        step('a row frames its pair with the line in view, from the side even when the camera looked along the gap')

        # ---- what else is going on in the page
        press('#interference')
        p.wait('corecad.interference && corecad.interference.status === "ready"', timeout=30)
        assert p.js('corecad.clearance') is None and not shown('#clearancebar'), 'one of the two is open'
        press('#clearance')
        ready()
        assert p.js('corecad.interference') is None and not shown('#interferencebar')
        press('#explode')
        p.wait('!document.getElementById("explodebar").hidden && !corecad.clearance')
        assert call('check_clearance')['pairs'][0]['names'] == ['Base', 'Foot'], 'where the parts stand, not where Explode shows them'
        press('#clearance')
        ready()
        assert not shown('#explodebar')

        p.js(f'document.querySelector(`.part-row[data-part="{lid}"]`).click()')
        p.click('#tools [data-action="move-part"]')
        p.wait('!!corecad.moving')
        assert p.js('corecad.clearance.status') == 'stale' and not shown('#clearance-recheck') and rows() == []
        # another limit with the part in the hand: kept, and measured when it is let go of
        p.click('[data-clearance="0.3"]')
        time.sleep(0.6)
        assert p.js('corecad.clearance.status') == 'stale' and rows() == [] and p.js('corecad.clearance.minMm') == 0.3
        call('cancel_edit')
        ready()
        assert p.js('corecad.clearance.minMm') == 0.3 and any(x.endswith('0.25 mm') for x in rows()), rows()
        p.click('[data-clearance="0.2"]')
        ready()
        call('move_part', part=lid, position=[20.18, 0, 0])
        p.wait('corecad.clearance?.status === "ready" && corecad.clearance.pairs.some(q => q.nameB === "Lid" && Math.abs(q.distance - 0.18) < 1e-6)', timeout=30)
        call('edit_part', part=lid, hidden=True)
        p.wait('corecad.clearance?.status === "ready" && !corecad.clearance.pairs.some(q => q.nameB === "Lid")', timeout=30)
        call('undo')
        p.wait('corecad.clearance?.status === "ready" && corecad.clearance.pairs.some(q => q.nameB === "Lid")', timeout=30)
        call('move_part', part=lid, position=[15, 0, 0])
        p.wait('corecad.clearance?.status === "ready" && corecad.clearance.pairs[0].status === "overlap"', timeout=30)
        assert rows()[0].endswith('Overlap'), rows()
        assert call('check_clearance')['pairs'][0]['overlap_mm3'] == call('check_interference')['total_volume'] == 1000

        p.js(f'document.querySelector(`.part-row[data-part="{base}"]`).click()')
        p.click('[data-action="alone"]')
        p.wait('corecad.clearance?.status === "ready" && corecad.clearance.solids === 1')
        assert title() == 'Only one visible solid' and call('check_clearance')['checked_solids'] == 1
        p.click('[data-action="alone-off"]')
        p.wait('corecad.clearance?.status === "ready" && corecad.clearance.solids === 4')

        p.click('#tools [data-action="box"]')
        p.wait('!!corecad.draft')
        assert p.js('corecad.clearance') is None and not shown('#clearance')
        assert call('check_clearance')['checked_solids'] == 4, 'the project, without the box that is not made yet'
        call('cancel_edit')
        p.wait('!document.getElementById("clearance").hidden')
        press('#clearance')
        ready()
        sketch = json.loads(kept())['features'][0]['id']
        p.js(f'document.querySelector(`.tree-row[data-feature="{sketch}"]`).dispatchEvent(new MouseEvent("dblclick", {{ bubbles: true }}))')
        p.wait('!!corecad.sketch')
        assert p.js('corecad.clearance') is None and not shown('#clearance') and not shown('#clearancebar'), 'a sketch closes it'
        call('cancel_edit')
        p.wait('!document.getElementById("clearance").hidden')
        press('#clearance')
        ready()
        p.click('[data-action="clearance-off"]')
        assert p.js('corecad.clearance') is None and not shown('#clearancebar') and not shown('#clearance-recheck')
        step('Interference, Explode, Move, hiding, an overlap, Show alone, a feature dialog and a sketch')

        # ---- parts that all keep their distance
        call('new_document', name='Free')
        block('One', [10, 10, 10])
        block('Two', [10, 10, 10], (10.5, 0, 0))
        p.wait('corecad.settled')
        press('#clearance')
        ready(0)
        assert title() == 'All parts clear 0.2 mm' and not shown('#clearance-list')
        p.click('[data-clearance="0.5"]')
        ready(0)
        assert title() == 'All parts clear 0.5 mm', 'a gap of the limit itself is enough'
        p.screenshot(SCRATCH / 'e2e_clearance_free.png')
        step('all parts clear')

    def engine():
        # ---- the engine, cut open as it comes
        project = json.loads((ROOT / 'assets' / 'engine.corecad').read_text(encoding='utf-8'))
        call('load_document', document=project)
        p.wait('corecad.settled && corecad.build.bodies.length === 8', timeout=60)
        assert p.js('corecad.clearance') is None, 'another project closes it'
        call('set_view', view='home')
        call('set_section', plane='XZ')
        press('#clearance')
        ready()
        answer = call('check_clearance')
        assert answer['checked_solids'] == 8 and answer['unchecked'] == [] and answer['pairs'][0]['status'] == 'overlap', answer
        assert {'Crankcase', 'Crankshaft'} in [set(x['names']) for x in answer['pairs']], answer
        p.click('[data-clearance="0.5"]')
        ready()
        piston = p.js('corecad.clearance.pairs.findIndex(q => [q.nameA, q.nameB].sort().join() === "Cylinder,Piston")')
        assert piston == len(rows()) - 1 and rows()[piston].endswith('0.4 mm'), rows()
        p.screenshot(SCRATCH / 'e2e_clearance_engine.png')
        for w, h in ((1440, 900), (844, 390), (390, 844)):
            for dark in (False, True):
                size(w, h)
                call('set_view', view='home')
                press(f'[data-clearance-idx="{piston}"]')
                time.sleep(0.3)
                layout(f'{w}x{h}', ['#sectionbar'])
                seen = line_length()
                assert seen['free'] and seen['px'] > 8, (w, h, seen)
                p.screenshot(SCRATCH / f'e2e_clearance_engine_{w}x{h}_{"dark" if dark else "light"}.png')
                theme()
                time.sleep(0.2)
        # a low window with more bars open than it has room for: the limit, a row and Done can still be reached
        size(568, 320)
        press('#overhangs')
        p.wait('!document.getElementById("overhangbar").hidden')
        time.sleep(0.2)
        layout('568x320 with Section and Overhangs', scrolled=False)
        for sel in ('[data-clearance="0.5"]', '.clearance-row', '[data-action="clearance-off"]'):
            assert p.js(f'''(() => {{ const e = document.querySelector({json.dumps('#clearancebar ' + sel)}); e.scrollIntoView({{ block: "nearest" }});
              const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)); }})()'''), sel
        press(f'[data-clearance-idx="{piston}"]')
        time.sleep(0.3)
        assert line_length()['free'], 'the pair is framed beside the card'
        p.screenshot(SCRATCH / 'e2e_clearance_low.png')
        p.click('[data-action="clearance-off"]')
        p.wait('!corecad.clearance')
        step('the engine: contacts, one overlap, the piston 0.4 mm from its cylinder; 1440x900, 844x390, 390x844, light and dark')

    for part in (blocks, engine):
        if only in (None, part.__name__):
            part()
    assert not p.errors(), p.errors()
    print('ALL CLEARANCE CHECKS PASSED')


if __name__ == '__main__':
    with Browser() as b:
        args = sys.argv[1:]
        only = None
        if '--only' in args:
            i = args.index('--only'); only = args[i + 1]; del args[i:i + 2]
        run(b.page, args[0] if args else 'index.html?test=1', only)
