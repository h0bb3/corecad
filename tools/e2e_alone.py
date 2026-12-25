"""One part shown alone, and the way back to what was shown (t1099; src/app.js, setAlone).

Run with: python tools/e2e_alone.py. The engine, by mouse at 1400 px and by finger at 390 px: Show alone leaves
only the selected part and frames it, Back to model brings the same parts back with the same hidden, from the same
camera. It never changes the project. The others come back by themselves when something needs them.
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

BUILT = '!corecad.busy && corecad.build && corecad.build.bodies.length === 8'
ALONE, BACK = '#browser-actions [data-action="alone"]', '#alonebar [data-action="alone-off"]'


def run(p):
    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        if not r['ok']:
            raise AssertionError(f'{command}{args}: {r["error"]}')
        return r['result']

    def step(text):
        print('PASS ' + text)

    def settle():
        time.sleep(.3)
        p.wait('corecad.settled', timeout=60)

    parts = lambda: {x['name']: x['id'] for x in p.js('corecad.doc.parts')}
    drawn = lambda: sorted({b['part'] for b in p.js('corecad.scene')})
    text = lambda s: p.js(f'document.querySelector({json.dumps(s)}).textContent.trim()')
    there = lambda s: p.js(f'!!document.querySelector({json.dumps(s)})')
    bar = lambda: p.js('!document.querySelector("#alonebar").hidden')
    alone = lambda: (p.js('corecad.looking').get('alone') or {}).get('name')
    camera = lambda: p.js('corecad.viewport')
    row = lambda pid: f'.part-row[data-part="{pid}"] .tree-name'
    kept = lambda: p.js('JSON.stringify([corecad.doc.parts, corecad.doc.features, corecad.doc.bodies])')

    def framed():
        """The part's box, in the middle of the view and large in it."""
        x0, y0, w, h = p.rect('#viewport')
        at = p.js('''(() => { const m = corecad.pickBodies.flatMap((b) => [0,1,2,3,4,5,6,7].map((i) => {
          const q = [0,1,2].map((k) => b.bbox[(i >> k) & 1][k]), t = b.matrix;
          return corecad.screen(t ? [0,1,2].map((r) => t[4*r]*q[0] + t[4*r+1]*q[1] + t[4*r+2]*q[2] + t[4*r+3]) : q); })); return m; })()''')
        xs, ys = [q[0] for q in at], [q[1] for q in at]
        assert min(xs) >= x0 and max(xs) <= x0 + w and min(ys) >= y0 and max(ys) <= y0 + h, ('outside the view', at)
        assert max((max(xs) - min(xs)) / w, (max(ys) - min(ys)) / h) > .4, ('small in the view', at)

    p.goto('index.html?alone=1')
    p.wait('window.corecadReady && window.corecad && ' + BUILT, timeout=120)
    settle()
    o = parts()
    everything = drawn()
    assert len(everything) == 8 and not bar()

    def box(size, at=(0, 0)):
        """A block, as a part of its own."""
        pid = call('add_part')['part']['id']
        s = call('add_sketch', plane='XY', part=pid)
        x, y = at
        call('add_to_sketch', sketch=s['id'], shapes=[dict(type='rectangle', center=[x, y], width=size[0], height=size[1])])
        call('extrude', sketch=s['id'], distance=size[2])
        settle()
        return pid

    def hit(selector):
        """A click in the tree, which is longer than its window."""
        p.js(f'document.querySelector({json.dumps(selector)}).scrollIntoView({{block: "center"}})')
        p.click(selector)

    # ---- the task: the flywheel is hidden already, and is after as before
    hit(f'[data-part-eye="{o["Flywheel"]}"]'); settle()
    before = drawn()
    assert o['Flywheel'] not in before and len(before) == 7, (before, o)
    hit(row(o['Piston'])); settle()
    cam, doc = camera(), kept()
    p.click(ALONE); settle()
    assert drawn() == [o['Piston']] and alone() == 'Piston' and bar(), 'the piston, without the rod that stands under it'
    assert text('#alonebar .bar-label') == 'Only Piston' and text('#metrics').startswith('1 body')
    framed()
    assert kept() == doc, 'nothing in the project is changed'
    assert not there(ALONE) and there('#browser-actions [data-action="alone-off"]')
    assert p.js(f'document.querySelector(\'[data-part="{o["Base"]}"]\').classList.contains("aside-part")')
    p.screenshot(ROOT / '.scratch' / 'e2e_alone_1.png')
    shot = call('screenshot')
    assert shot['alone']['name'] == 'Piston' and 'no other part' in shot['note']
    assert call('get_selection')['looking']['alone'] == {'part': o['Piston'], 'name': 'Piston'}
    p.click(BACK); settle()
    assert drawn() == before and alone() is None and not bar() and kept() == doc
    assert camera() == cam, 'seen from where it was seen'
    assert 'alone' not in call('screenshot') and 'alone' not in p.js('corecad.looking')
    step('Show alone leaves the piston and frames it; Back to model: the same parts, the flywheel still hidden, the same camera')

    # ---- from one part to another, a hidden part, and the eyes meanwhile
    p.click(ALONE); settle()
    hit(row(o['Flywheel'])); settle()
    p.click(ALONE); settle()
    assert drawn() == [o['Flywheel']], 'a hidden part is seen when it is asked for'
    framed()
    hit(f'[data-part-eye="{o["Base"]}"]'); settle()
    assert drawn() == [o['Flywheel']] and text('#toast') == 'Base will be hidden when you go back to the model.', text('#toast')
    hit(f'[data-part-eye="{o["Base"]}"]'); settle()
    assert text('#toast') == 'Base will be shown when you go back to the model.'
    # Show all hidden while a part is alone: unhides in the project without leaving Show alone (t1134).
    assert there('[data-action="show-all"]')
    hit('[data-action="show-all"]'); settle()
    assert drawn() == [o['Flywheel']] and bar() and not there('[data-action="show-all"]')
    assert text('#toast') == 'All hidden parts will be shown when you go back to the model.', text('#toast')
    p.click('#undo'); settle()
    assert there('[data-action="show-all"]') and p.js(f'corecad.doc.parts.find(x => x.id === {json.dumps(o["Flywheel"])}).hidden')
    p.click('#browser-actions [data-action="alone-off"]'); settle()
    assert drawn() == before and camera() == cam, 'back past both'
    # With nothing hidden in the project, Show alone does not bring up the Show all hidden button.
    hit('[data-action="show-all"]'); settle()
    hit(row(o['Piston'])); p.click(ALONE); settle()
    assert bar() and not there('[data-action="show-all"]')
    p.click(BACK); settle()
    p.click('#undo'); settle()
    assert drawn() == before
    step('from one part straight to another, also a hidden one; back is still to the model as it was')

    # ---- the cut: kept, but one that takes the whole part away waits
    assert p.js('corecad.looking.section')
    call('set_section', plane='XY', at=-20)               # the piston and the cylinder are above it
    cut = p.js('corecad.looking.section')
    hit(row(o['Piston'])); settle()
    p.click(ALONE); settle()
    assert p.js('corecad.looking.section') is None and drawn() == [o['Piston']]
    p.click(BACK); settle()
    assert p.js('corecad.looking.section') == cut
    call('set_section', plane='XZ', at=0, flip=True)
    p.click(ALONE); settle()
    assert p.js('corecad.looking.section.plane') == 'XZ', 'a cut through the part is wanted'
    p.click(BACK); settle()
    step('a cut through the part stays; one that would take away all of it waits until the others are back')

    # ---- the others come back when they are needed
    p.click(ALONE); settle()
    hit(row(o['Base'])); p.key('m'); settle()
    assert drawn() == before and not bar(), 'moving another part shows the model'
    p.key('Escape'); settle()
    hit(row(o['Piston'])); p.click(ALONE); settle()
    p.key('m'); settle()
    assert drawn() == [o['Piston']] and bar(), 'the part itself can be moved alone'
    now = camera()
    p.click(BACK); settle()
    assert drawn() == before and camera() == now, 'not a jump in the middle of a move'
    p.key('Escape'); settle()
    p.click(ALONE); settle()
    box([5, 5, 5])
    assert len(drawn()) == 8 and not bar(), 'what an agent makes is seen'
    p.click('#undo'); settle()
    assert drawn() == before
    hit(row(o['Piston'])); p.click(ALONE); settle()
    hit(row(o['Rod']))
    p.click('#browser-actions [data-action="alone"]'); settle()
    assert drawn() == [o['Rod']]
    call('delete_part', part=o['Rod']); settle()
    assert not bar() and o['Rod'] not in drawn() and len(drawn()) == 6, 'the part alone is gone: the others are there'
    p.click('#undo'); settle()
    assert drawn() == before
    step('moving another part, a new part or the loss of the part itself brings the model back; a move of the part does not')

    # ---- what a review found: a choice that is out of sight, a turned part and a cut, other parts changed meanwhile
    def alone_from(name):
        hit(row(o[name])); settle()
        p.click(ALONE); settle()

    def in_view(name):
        x0, y0, w, h = p.rect('#viewport')
        x, y = p.js(f"""(() => {{ const b = corecad.pickBodies.find((b) => b.part === {json.dumps(o[name])}), t = b.matrix,
          q = [0,1,2].map((k) => (b.bbox[0][k] + b.bbox[1][k]) / 2);
          return corecad.screen([0,1,2].map((r) => t[4*r]*q[0] + t[4*r+1]*q[1] + t[4*r+2]*q[2] + t[4*r+3])); }})()""")
        return x0 < x < x0 + w and y0 < y < y0 + h

    call('set_section', plane=None)
    hit(f'[data-part-eye="{o["Piston"]}"]'); settle()
    alone_from('Piston')
    x, y, w, h = p.rect('#viewport')
    face = next([x + w / 2, y + h / 2 + dy] for dy in range(-120, 121, 15)
                if (p.js(f'corecad.pick([{x + w / 2}, {y + h / 2 + dy}])') or {}).get('type') == 'face')
    p.click(*face); settle()
    assert [s['type'] for s in p.js('corecad.selection')] == ['face']
    p.click('.toolbar [data-action="colour"]')
    assert 'face of Piston' in text('#panel'), text('#panel')
    p.click(BACK); settle()
    assert p.js('corecad.selection') == [] and 'the whole of Piston' in text('#panel'), 'a face of a hidden part is not chosen'
    p.click('#panel [data-action="close-panel"]')
    hit(f'[data-part-eye="{o["Piston"]}"]'); settle()
    call('set_section', plane='XY', at=-52)               # through the box of the turned flywheel, not through it
    alone_from('Flywheel')
    assert p.js('corecad.looking.section') is None, 'the cut left nothing of it'
    p.click(BACK); settle()
    assert p.js('corecad.looking.section.at') == -52
    call('set_section', plane=None)
    alone_from('Spark plug')
    hit(row(o['Base'])); p.key('m'); settle()
    assert not bar() and in_view('Base'), 'the camera goes back with the others'
    p.key('Escape'); settle()
    alone_from('Piston')
    hit(row(o['Crankshaft'])); settle()
    p.js("""(() => { const f = document.querySelector('.joint-value'); f.value = '30'; f.dispatchEvent(new Event('change', { bubbles: true })); })()"""); settle()
    assert not bar(), 'a joint of another part'
    p.click('#undo'); settle()
    alone_from('Piston')
    hit(f'[data-part-colour="{o["Base"]}"]'); settle()
    assert not bar(), 'the colour of another part'
    p.click('#panel [data-action="close-panel"]')
    alone_from('Piston')
    s = [f['id'] for f in p.js('corecad.doc.features') if f['part'] == o['Rod'] and f['type'] == 'sketch'][-1]
    hit(f'[data-feature="{s}"]'); settle()
    assert bar()
    p.click('[data-action="replane"]'); settle()
    assert not bar() and o['Rod'] in drawn(), 'a face of the rod can be chosen'
    p.click('#panel [data-action="close-panel"]'); settle()
    step('a face out of sight is let go; a turned part and a cut; a joint, a colour, a plane of another part show the model, framed')

    # ---- a used-up tool, a group, a part with nothing in it
    call('new_document', name='Three'); settle()
    a = box([20, 20, 20])
    b = box([8, 8, 30], (0, 0))
    call('combine', part=a, operation='cut', **{'with': [b]}); settle()
    assert drawn() == [a]
    hit(row(b)); p.click(ALONE); settle()
    assert drawn() == [b], 'a tool that is used up is seen alone'
    p.click(BACK); settle()
    assert drawn() == [a]
    empty = call('add_part')['part']['id']; settle()
    hit(row(empty)); p.click(ALONE); settle()
    assert not bar() and drawn() == [a] and 'no solid' in text('#toast'), text('#toast')
    c = box([4, 4, 4], (30, 0))
    g = call('add_group')['part']['id']
    for x in (a, c):
        call('move_part', part=x, parent=g)
    d = box([9, 9, 9], (50, 0)); settle()
    hit(row(g)); p.click(ALONE); settle()
    assert drawn() == sorted([a, c]), drawn()
    p.click(BACK); settle()
    assert drawn() == sorted([a, c, d])
    hit(row(d)); p.click(ALONE); settle()
    call('new_document', name='Other'); settle()
    assert not bar() and alone() is None
    step('a tool that was used up, a group with what is in it; an empty part says so; another project is whole')

    # ---- a phone: from the drawer, by finger
    p.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=2, mobile=True)
    p.call('Emulation.setTouchEmulationEnabled', enabled=True, maxTouchPoints=5)
    p.js('localStorage.removeItem("corecad.autosave.v1")')
    p.goto('index.html?alone=2')
    p.wait('location.search === "?alone=2" && window.corecadReady && window.corecad && ' + BUILT, timeout=120)
    settle()
    before, cam = drawn(), camera()
    p.tap('#tree-toggle'); time.sleep(.4)
    p.js(f'document.querySelector(\'[data-part="{o["Piston"]}"]\').scrollIntoView({{block: "center"}})')
    p.tap(row(o['Piston'])); settle()
    p.screenshot(ROOT / '.scratch' / 'e2e_alone_2.png')
    p.tap(ALONE); time.sleep(.4); settle()
    assert drawn() == [o['Piston']] and not p.js('document.body.classList.contains("tree-open")'), 'the drawer is out of the way'
    framed()
    for s in (BACK, '#section-at', '[data-action="section-off"]'):
        x, y, w, h = p.rect(s)
        assert x >= 0 and x + w <= 390 and p.js(f'document.elementFromPoint({x + w / 2}, {y + h / 2}) === document.querySelector({json.dumps(s)})'), (s, x, y, w, h)
    assert p.rect(BACK)[3] >= 32
    a1, a2 = p.rect('#alonebar'), p.rect('#sectionbar')
    assert a1[1] + a1[3] <= a2[1], ('the bars lie over each other', a1, a2)
    p.screenshot(ROOT / '.scratch' / 'e2e_alone_3.png')
    p.tap(BACK); settle()
    assert drawn() == before and camera() == cam and not bar()
    p.tap('#tree-toggle'); time.sleep(.4)
    p.tap(ALONE); time.sleep(.4); settle()
    p.tap('#tree-toggle'); time.sleep(.4)
    p.tap('#browser-actions [data-action="alone-off"]'); time.sleep(.4); settle()
    assert not bar() and not p.js('document.body.classList.contains("tree-open")'), 'from the drawer too'
    step('at 390 px: the drawer closes, both bars can be reached, and one tap goes back')

    errors = p.errors()
    assert not errors, errors
    print('ALL ALONE CHECKS PASSED')


if __name__ == '__main__':
    with Browser(size=(1400, 900)) as b:
        try:
            run(b.page)
        except Exception as e:
            b.page.screenshot(ROOT / '.scratch' / 'e2e_alone_failure.png')
            import traceback
            where = traceback.extract_tb(e.__traceback__)[-1]
            print(f'FAILED at line {where.lineno}: {type(e).__name__}: {e}')
            for k, t in b.page.console[-12:]:
                print(f'   [{k}] {t}')
            sys.exit(1)
