"""CoreCAD's modelling acceptance path. All edits use real pointer/key events.

Run with: python tools/e2e.py. Inspection reads state and projects coordinates;
it never inserts geometry or edits the document through JavaScript.
"""
import json
import sys
from browser import Browser


def run(p, url='index.html?test=1'):
    def wait(expr='!corecad.busy', timeout=30):
        return p.wait('window.corecad && (' + expr + ')', timeout=timeout)

    def at(point, **kwargs):
        xy = p.js('corecad.screen(' + json.dumps(point) + ')')
        p.click(*xy, **kwargs)

    def fill(selector, value):
        p.click(selector)
        p.key('a', modifiers=2)
        p.type(str(value))

    def choose(selector, index):
        p.click(selector)
        p.key('Home')
        for _ in range(index):
            p.key('ArrowDown')
        p.key('Enter')
        p.key('Tab')

    def apply():
        wait('!document.getElementById("apply-feature").disabled')
        p.click('#apply-feature')
        wait('!corecad.busy && !corecad.editing')

    def dimension(point, value):
        at(point)
        p.key('d')
        p.wait('!!document.getElementById("dim-value")')
        fill('#dim-value', value)
        p.key('Enter')

    p.goto(url)
    wait('window.corecadReady && !corecad.busy', 45)
    p.click('[data-action="new"]')      # the test autosave of an earlier run at this address, if any, is left behind
    p.click('[data-modal="new"]')
    wait()
    p.click('[data-plane="XY"]')
    p.key('r')
    at([0, 0])
    at([57, 37])
    p.key('Escape')
    dimension([28.5, 0], 60)
    dimension([60, 18.5], 40)
    assert p.js('corecad.dof') == 0, 'Plate should be fully constrained'
    p.screenshot('.scratch/e2e-01-sketch.png')
    p.key('Enter', modifiers=2)
    wait('!corecad.busy && !corecad.editing')
    p.key('e')
    apply()
    assert abs(p.js('corecad.build.bodies[0].volume') - 24000) < .01
    print('PASS dimensioned plate and 10 mm extrusion')

    p.click('[data-view="top"]')
    at([45, 20, 10])
    assert p.js('corecad.selection[0]?.type') == 'face'
    p.key('s')
    wait('!!corecad.sketch')
    p.key('c')
    at([45, 20])
    xy = p.js('corecad.screen([49,20])')
    p.move(*xy)
    p.key('4')
    p.key('Enter')
    p.key('Escape')
    p.key('Enter', modifiers=2)
    wait('!corecad.busy && !corecad.editing')
    p.key('e')
    choose('#feature-operation', 2)
    p.click('#feature-all')
    p.click('#feature-flip')
    apply()
    assert abs(p.js('corecad.build.bodies[0].volume') - (24000 - 160 * 3.141592653589793)) < .02
    print('PASS face sketch and 8 mm through cut')
    p.screenshot('.scratch/e2e-02-cut.png')

    # The four vertical edges can be selected from two standard diagonal views.
    # Orbit using pointer input, and verify each projected point hits its intended edge.
    p.key('f')
    edges = wait('corecad.pickBodies[0].mesh.edges.map((e,i)=>({e,i})).filter(x=>x.e.kind==="line" && Math.abs(x.e.a[2]-x.e.b[2])>9 && !x.e.seam)')
    assert len(edges) == 4
    chosen = set()
    for turn in range(8):
        for item in edges:
            if item['i'] in chosen:
                continue
            xy = p.js('corecad.screen(' + json.dumps(item['e']['mid']) + ')')
            rect = p.rect('#panel')
            if rect[0] <= xy[0] <= rect[0] + rect[2] and rect[1] <= xy[1] <= rect[1] + rect[3]:
                continue
            hit = p.js('corecad.pick(' + json.dumps(xy) + ',"edge")')
            if hit and hit['edge'] == item['i']:
                p.click(*xy)
                wait('!corecad.busy && corecad.build.tag === JSON.stringify(corecad.draft) && corecad.draft.edges.length === ' + str(len(chosen) + 1))
                chosen.add(item['i'])
        if len(chosen) == 4:
            break
        r = p.rect('#viewport')
        p.drag(r[0] + 350, r[1] + 300, r[0] + 260, r[1] + 300, button='right')
    assert len(chosen) == 4, f'Only selected {len(chosen)} edges'
    fill('#blend-size', 4)
    apply()
    assert abs(p.js('corecad.build.bodies[0].volume') - 23360) < .03
    p.click('[data-view="home"]')
    p.click('[data-action="fit"]')
    p.screenshot('.scratch/e2e-03-fillet.png')
    print('PASS four real edge fillets')

    p.click('[data-feature="f2"]')
    p.click('[data-action="edit-feature"]')
    fill('#feature-distance', 20)
    apply()
    assert abs(p.js('corecad.build.bodies[0].volume') - 46720) < .05
    assert p.js('corecad.build.features.every(f=>f.status==="ok")')
    assert abs(p.js('corecad.build.features[2].frame.o[2]') - 20) < 1e-6
    p.key('z', modifiers=2)
    wait('!corecad.busy && Math.abs(corecad.build.bodies[0].volume-23360)<.03')
    p.key('y', modifiers=2)
    wait('!corecad.busy && Math.abs(corecad.build.bodies[0].volume-46720)<.05')
    print('PASS upstream height edit, references, undo and redo')

    for fmt in ['stl', 'step']:
        p.click('[data-action="export-menu"]')
        p.click('[data-modal="' + fmt + '"]')
        p.wait('window.__lastExport?.format===' + json.dumps(fmt), timeout=30)
        assert p.js('window.__lastExport.size') > 1000
    p.key('s', modifiers=2)
    count = p.js('corecad.doc.features.length')
    p.goto(url)
    wait('window.corecadReady && !corecad.busy', 40)
    assert p.js('corecad.doc.features.length') == count
    assert abs(p.js('corecad.build.bodies[0].volume') - 46720) < .05
    print('PASS exports and autosave reload')
    assert not p.errors(), p.errors()


def phone(p, url='index.html?test=1'):
    """The project the run left, on a phone: the page as wide as the screen, the tree a drawer, and fingers
    that turn the model (one), zoom it (two) and choose (a tap)."""
    p.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=2, mobile=True)
    p.call('Emulation.setTouchEmulationEnabled', enabled=True, maxTouchPoints=5)
    p.goto(url)
    p.wait('window.corecadReady && !corecad.busy && corecad.build?.bodies?.length > 0', timeout=40)
    assert p.js('document.documentElement.scrollWidth') == 390, p.js('document.documentElement.scrollWidth')
    tree = 'document.querySelector(".browser").getBoundingClientRect()'
    assert p.js(tree + '.right') <= 0, 'the tree is put away on a phone'
    p.click('#tree-toggle')
    p.wait(tree + '.left >= 0')
    touch = lambda kind, pts: p.call('Input.dispatchTouchEvent', type=kind, touchPoints=[{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)])
    r = p.js('(() => { const r = document.getElementById("viewport").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()')
    touch('touchStart', [(375, r[1] + 150)])  # on the model, beside the drawer
    touch('touchEnd', [])
    p.wait(tree + '.right <= 0')
    print('PASS phone: as wide as the screen; the tree is a drawer that a tap on the model closes')
    towards = lambda: p.js('corecad.run("get_selection").then(s => s.result.looking.camera.towards)')
    before = towards()
    touch('touchStart', [(r[0] - 60, r[1] + 120)])
    for i in range(1, 9):
        touch('touchMove', [(r[0] - 60 + i * 15, r[1] + 120)])
    touch('touchEnd', [])
    after = towards()
    assert sum(abs(a - b) for a, b in zip(before, after)) > 0.2, (before, after)
    span = lambda: p.js('(() => { const a = corecad.screen([0, 0, 0]), b = corecad.screen([10, 0, 0]); return Math.hypot(a[0] - b[0], a[1] - b[1]); })()')
    s0 = span()
    touch('touchStart', [(r[0] - 30, r[1]), (r[0] + 30, r[1])])
    for i in range(1, 9):
        touch('touchMove', [(r[0] - 30 - i * 10, r[1]), (r[0] + 30 + i * 10, r[1])])
    touch('touchEnd', [])
    assert span() > s0 * 1.5, (s0, span())
    print('PASS phone: one finger turns the model, two fingers zoom it')
    p.click('[data-action="fit"]')
    p.wait('!corecad.busy')
    touch('touchStart', [(r[0], r[1])])
    touch('touchEnd', [])
    p.wait('corecad.run("get_selection").then(s => s.result.selected.length > 0)', timeout=10)
    print('PASS phone: a tap on the model chooses what is there')
    assert not p.errors(), p.errors()


if __name__ == '__main__':
    with Browser(size=(1440, 960)) as browser:
        try:
            run(browser.page, sys.argv[1] if len(sys.argv) > 1 else 'index.html?test=1')
            phone(browser.page, sys.argv[1] if len(sys.argv) > 1 else 'index.html?test=1')
        except Exception:
            p = browser.page
            print('State:', p.js('({doc:window.corecad?.doc,sketch:window.corecad?.sketch,draft:window.corecad?.draft,build:window.corecad?.build?.features})'))
            print('Console:', p.errors())
            p.screenshot('.scratch/e2e-failure.png')
            raise
    print('ALL E2E CHECKS PASSED')
