"""Secondary mouse/keyboard flows: dragging, arcs, holes, chamfers and files."""
import json
import math
import sys
import time
from pathlib import Path
from browser import Browser, ROOT


def run(p, url='index.html?test=1'):
    def wait(expr='!corecad.busy', timeout=25):
        return p.wait('window.corecad && (' + expr + ')', timeout=timeout)

    def at(point, **kwargs):
        p.click(*p.js('corecad.screen(' + json.dumps(point) + ')'), **kwargs)

    def fill(selector, value):
        p.click(selector); p.key('a', modifiers=2); p.type(str(value))

    def apply():
        wait('!document.getElementById("apply-feature").disabled')
        p.click('#apply-feature'); wait('!corecad.busy && !corecad.editing')

    def fresh():
        p.click('[data-action="new"]'); p.click('[data-modal="new"]'); wait()

    p.goto(url)
    wait('window.corecadReady && !corecad.busy', 40)
    fresh()
    p.click('[data-plane="XZ"]')
    p.key('l'); at([0, 0]); at([20, 0]); p.key('Escape'); p.key('Escape')
    start = p.js('corecad.screen([20,0])'); end = p.js('corecad.screen([30,8])')
    p.drag(*start, *end, steps=20)
    points = p.js('corecad.sketch.points')
    assert abs(points[1]['x'] - 30) < .001 and abs(points[1]['y']) < 1e-6
    at([15, 0]); p.key('d'); fill('#dim-value', 30); p.key('Enter')
    assert p.js('corecad.dof') == 0
    p.key('h')
    assert 'Already' in p.js('document.getElementById("toast").textContent')
    p.key('z', modifiers=2); assert p.js('corecad.dof') == 1
    p.key('y', modifiers=2); assert p.js('corecad.dof') == 0
    p.key('a'); at([40, 10]); at([50, 10]); at([40, 20]); p.key('Escape')
    at([47.0710678, 17.0710678]); p.click('[data-constraint="fix"]')
    assert p.js('corecad.dof') == 0, 'Fixed arc must not be reported redundant'
    p.key('p'); at([60, 10]); p.key('Escape'); at([60, 10]); p.click('[data-constraint="fix"]')
    assert p.js('corecad.dof') == 0
    p.key('Enter', modifiers=2); wait('!corecad.busy && !corecad.editing')
    # Double-click should edit history even though selection changes on first click.
    p.click('[data-feature="f1"]', count=2)
    wait('!!corecad.sketch')
    p.click('[data-action="discard-sketch"]'); wait('!corecad.busy && !corecad.editing')
    print('PASS XZ sketch, constrained drag, redundancy, arc/point fix, undo, history double-click')
    fresh()

    p.click('[data-plane="XY"]'); p.key('r'); at([0, 0])
    p.move(*p.js('corecad.screen([60,40])'))
    fill('#draw-a', '120/2'); fill('#draw-b', '40'); p.key('Enter'); p.key('Escape')
    assert p.js('corecad.dof') == 0
    # A dimension label opens with a double click and changes the constrained sketch.
    at([30, -8], count=2)
    p.wait('!!document.getElementById("dim-value")')
    fill('#dim-value', 65); p.key('Enter'); assert p.js('corecad.sketch.points[1].x') == 65
    p.key('z', modifiers=2); assert p.js('corecad.sketch.points[1].x') == 60
    p.key('Enter', modifiers=2); wait('!corecad.busy && !corecad.editing')
    p.key('e'); apply()
    p.click('[data-view="top"]'); at([20, 20, 10]); p.key('h')
    fill('#hole-diameter', '6'); p.click('#hole-all'); fill('#hole-depth', '6'); apply()
    expected = 24000 - 54 * math.pi
    assert abs(p.js('corecad.build.bodies[0].volume') - expected) < .02
    p.click('[data-view="top"]'); at([23, 20, 10])
    assert p.js('corecad.selection[0]?.type') == 'edge'
    p.key('f', modifiers=8); apply()
    expected -= 10 * math.pi / 3
    assert abs(p.js('corecad.build.bodies[0].volume') - expected) < .02
    p.screenshot('.scratch/e2e-more-hole-chamfer.png')
    print('PASS typed rectangle, editable dimensions, blind hole and rim chamfer')

    # A folded part still shows its children. The linked sibling has no history of its own.
    def call(command, **args):
        result = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        assert result['ok'], result.get('error')
        return result['result']

    def hidden(part=None, label='1 hidden error'):
        found = p.js('''[...document.querySelectorAll('.hidden-errors')].map(e => {
            const row = e.closest('[data-part]'), twist = row.querySelector('[data-twist]');
            return [row.dataset.part, e.innerText, twist.ariaExpanded, twist.getAttribute('aria-describedby') === e.id];
        })''')
        assert found == ([[part, label, 'false', True]] if part else []), found

    def status(text, error):
        shown = p.js('''[document.getElementById('status').textContent, !!document.querySelector('#status-dot.error')]''')
        assert shown == [text, error], shown

    def tap_twist(selector):
        x, y, w, h = p.rect(selector)
        assert w >= 24 and h >= 24, (selector, w, h)
        # A tap near the corner, outside the old arrow, must not select the row.
        p.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=[dict(x=x + 2, y=y + 2)])
        p.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])

    plate = call('get_document')
    parent = call('copy_part', part='o1')['part']['id']
    group = call('add_group')['part']['id']
    call('move_part', part=group, parent=parent)
    call('move_part', part='o1', parent=group)
    sibling = call('copy_part', part='o1', linked=True)['part']['id']
    fold_part = '[data-twist="o1"]'
    fold_group = f'[data-twist="{group}"]'
    p.click(f'[data-twist="{parent}"]')
    p.click('[data-feature="f3"]'); p.click('[data-action="suppress"]'); wait()
    assert p.js('corecad.build.features[3].status') == 'error'
    status('1 feature needs attention', True)
    hidden()
    p.click(fold_part)
    hidden('o1')
    assert p.js(f'!!document.querySelector(\'[data-part="{sibling}"]\') && !document.querySelector(\'[data-feature="f4"]\')')
    p.screenshot('.scratch/e2e-more-part-error.png')
    p.click(fold_group)
    hidden(group)
    assert not p.js('!!document.querySelector(\'[data-part="o1"]\')')
    p.screenshot('.scratch/e2e-more-group-error.png')

    # Follow the same error through the drawer, in the other theme.
    p.click('#theme-button')
    p.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=1, mobile=True)
    p.call('Emulation.setTouchEmulationEnabled', enabled=True)
    p.tap('#tree-toggle')
    p.wait('document.querySelector(".browser").getBoundingClientRect().left >= 0')
    hidden(group)
    p.screenshot('.scratch/e2e-more-group-phone.png')
    tap_twist(fold_group)
    p.wait('!!document.querySelector(\'[data-part="o1"]\')')
    hidden('o1')
    # The larger button takes no more room than the spacer on the linked copy.
    assert p.rect('[data-part="o1"] .feature-symbol')[0] == p.rect(f'[data-part="{sibling}"] .feature-symbol')[0]
    tap_twist(fold_part)
    p.wait('!!document.querySelector(\'[data-feature="f4"].error\')')
    hidden()
    assert p.js('!!document.querySelector(\'[data-feature="f3"].selected\')')
    p.tap('#tree-toggle')
    p.wait('!document.body.classList.contains("tree-open")')
    p.call('Emulation.setTouchEmulationEnabled', enabled=False)
    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=960, deviceScaleFactor=1, mobile=False)
    p.click('#theme-button')
    p.click('[data-action="suppress"]'); wait()
    assert p.js('corecad.build.features.every(f=>f.status==="ok")')
    status('Ready', False)
    p.click(fold_group)
    hidden()
    p.key('z', modifiers=2); wait()
    hidden(group)
    p.key('y', modifiers=2); wait()
    hidden()
    p.click(fold_group)
    # Without the plate both the hole and its rim fail, each just once.
    p.click('[data-feature="f2"]'); p.click('[data-action="suppress"]'); wait()
    p.click(fold_group)
    hidden(group, '2 hidden errors')
    status('2 features need attention', True)
    # All folded at once: the errors are still counted once, at the outermost folded group.
    before = call('get_document')
    p.click('[data-twist-all]')
    assert p.js('document.querySelectorAll(\'[data-twist][aria-expanded="true"]\').length') == 0
    hidden(group, '2 hidden errors')
    status('2 features need attention', True)
    p.click('[data-twist-all]')
    hidden()
    assert p.js('document.querySelectorAll("[data-feature].error").length') == 2
    assert call('get_document') == before
    p.click(fold_group)
    hidden(group, '2 hidden errors')
    p.key('z', modifiers=2); wait()
    hidden()
    p.click(fold_group)
    print('PASS folded histories, group, linked sibling, phone drawer, selection, repair and undo/redo')

    p.click('[data-feature="f4"]'); p.click(fold_part); p.click('[data-action="edit-feature"]')
    fill('#blend-size', 30)
    wait('!corecad.busy && corecad.build.tag===JSON.stringify(corecad.draft)')
    assert p.js('document.getElementById("apply-feature").disabled')
    assert p.js('!document.getElementById("preview-error").hidden')
    hidden('o1')
    p.key('Escape'); wait('!corecad.busy && !corecad.editing')
    hidden()
    p.click(fold_part)
    assert abs(p.js('corecad.build.bodies[0].volume') - expected) < .02
    call('load_document', document=plate)
    print('PASS lost-reference warnings and failed blend cancellation')

    # Actual download and file-input reopen, separate from autosave.
    directory = ROOT / '.scratch' / 'e2e-downloads'
    directory.mkdir(exist_ok=True)
    p.call('Browser.setDownloadBehavior', behavior='allow', downloadPath=str(directory))
    name = 'CoreCAD-file-test-' + str(time.time_ns())
    p.click('[data-action="rename-project"]'); fill('#name-value', name); p.key('Enter'); wait()
    p.key('s', modifiers=2)
    file = directory / (name + '.corecad')
    deadline = time.monotonic() + 10
    while not file.exists() and time.monotonic() < deadline:
        time.sleep(.1)
    assert file.exists(), 'Project download missing'
    saved = json.loads(file.read_text(encoding='utf-8'))
    assert len(saved['features']) == 4
    fresh()
    root = p.call('DOM.getDocument')['root']['nodeId']
    node = p.call('DOM.querySelector', nodeId=root, selector='#file-input')['nodeId']
    p.call('DOM.setFileInputFiles', nodeId=node, files=[str(file)])
    wait('!corecad.busy && corecad.doc.features.length===4')
    assert abs(p.js('corecad.build.bodies[0].volume') - expected) < .02
    print('PASS .corecad download and file-input reopen')

    p.click('[data-feature="f1"]'); p.click('[data-action="replane"]'); wait()
    p.click('#panel [data-plane="YZ"]'); wait()
    assert p.js('corecad.build.features.every(f=>f.status==="ok")')
    bounds = p.js('corecad.build.bodies[0].bbox')
    assert abs(bounds[1][0]-10) < .001 and abs(bounds[1][1]-60) < .001 and abs(bounds[1][2]-40) < .001
    assert abs(p.js('corecad.build.bodies[0].volume') - expected) < .02
    p.key('z', modifiers=2); wait()
    p.click('[data-part-eye="o1"]'); wait()
    assert p.js('corecad.doc.parts[0].hidden') and p.js('corecad.scene.length') == 0
    assert p.js('document.querySelector(\'[data-action="show-all"]\')?.title') == 'Show all hidden parts'
    # Blocked while an edit (move) is open; leaves hidden state untouched.
    p.click('[data-part="o1"] .tree-name'); p.key('m'); wait('!document.getElementById("panel").hidden')
    p.click('[data-action="show-all"]')
    assert 'Apply or cancel' in p.js('document.getElementById("toast").textContent') and p.js('corecad.doc.parts[0].hidden')
    p.key('Escape'); wait('document.getElementById("panel").hidden')
    # Single-part project: keyboard activation moves focus to + when fold-all is absent.
    p.js('document.querySelector(\'[data-action="show-all"]\').focus()')
    p.key('Enter'); wait()
    assert p.js('!document.querySelector(\'[data-action="show-all"]\') && corecad.scene.length === 1')
    assert p.js('document.activeElement.matches(\'.group-title [data-action="new-part"]\')')
    p.js('document.activeElement.blur()')
    # Multi-body part + second part: hide one renamed body and one part, show both in one undoable step.
    extra = call('add_part')['part']['id']
    es = call('add_sketch', plane='XY', part=extra)['id']
    call('add_to_sketch', sketch=es, shapes=[dict(type='rectangle', center=[90, 0], width=10, height=10)])
    call('extrude', sketch=es, distance=10)
    s2 = call('add_sketch', plane='XY', part='o1')['id']
    call('add_to_sketch', sketch=s2, shapes=[dict(type='rectangle', center=[-30, 0], width=10, height=10)])
    b2 = call('extrude', sketch=s2, distance=10, operation='new')['id']
    wait()
    p.click(f'[data-body="{b2}"]'); fill('#name-value', 'Tab'); p.key('Enter'); wait()
    p.click(f'[data-visible="{b2}"]'); wait()
    assert p.js('document.querySelector(\'[data-action="show-all"]\')?.title') == 'Show all hidden bodies'
    p.click(f'[data-part-eye="{extra}"]'); wait()
    assert p.js('document.querySelector(\'[data-action="show-all"]\')?.title') == 'Show all hidden parts and bodies'
    assert p.js('corecad.scene.length') == 1
    p.click('[data-action="show-all"]'); wait()
    assert p.js('!document.querySelector(\'[data-action="show-all"]\') && corecad.scene.length === 3')
    assert p.js(f'corecad.doc.bodies[{json.dumps(b2)}]?.name') == 'Tab', 'body name kept when hidden cleared'
    p.key('z', modifiers=2); wait()
    assert p.js(f'corecad.doc.parts.find(x=>x.id==={json.dumps(extra)}).hidden && corecad.doc.bodies[{json.dumps(b2)}]?.hidden && corecad.scene.length === 1')
    p.key('y', modifiers=2); wait()
    assert p.js('!document.querySelector(\'[data-action="show-all"]\') && corecad.scene.length === 3')
    call('load_document', document=plate); wait()
    p.click('[data-feature="f2"]'); p.click('[data-action="rollback"]'); wait()
    assert abs(p.js('corecad.build.bodies[0].volume')-24000) < .01
    p.click('[data-action="end-history"]'); wait()
    assert abs(p.js('corecad.build.bodies[0].volume') - expected) < .02
    print('PASS plane redefinition, part visibility and history rollback')

    # UI commands share the queue with scripts. Only explicitly marked calls join a batch.
    undo = 'document.getElementById("undo-agent")'
    assert p.js(undo + '.hidden')
    def rename_pair(prefix):
        assert p.js(f"""Promise.all(['A','B'].map(suffix =>
            corecad.run('edit_document', {{name: '{prefix}' + suffix}}, {{source: 'agent'}})
        )).then(results => results.every(r => r.ok))""")
        assert p.js(f'!{undo}.hidden && {undo}.textContent === "Undo agent (2)"')

    rename_pair('First')
    p.click('#tools [data-action="new-part"]'); wait()
    assert p.js(undo + '.hidden')
    rename_pair('Second')
    p.click('#undo-agent'); wait()
    assert p.js('corecad.doc.meta.name === "FirstB" && corecad.parts.length === 2')
    p.key('z', modifiers=2); wait()
    assert p.js(f'!{undo}.hidden && corecad.parts.length === 1')
    p.click('#undo-agent'); wait()
    assert p.js('corecad.doc.meta.name') == plate['meta']['name']
    rename_pair('Third')
    # Advance only the wall clock, without making the test sleep for the activity timeout.
    p.js('window.realNow = Date.now; Date.now = () => realNow() + 21000')
    try:
        rename_pair('Fourth')
    finally:
        p.js('Date.now = realNow')
    p.click('#undo-agent'); wait()
    assert p.js('corecad.doc.meta.name') == 'ThirdB'
    # Even if the first rebuild has already finished, the second click of
    # a double-click must not take the previous group too.
    p.move(*p.centre('#undo-agent'))
    p.down(count=2); p.up(count=2); wait()
    assert p.js('corecad.doc.meta.name') == 'ThirdB'
    call('edit_document', name='By hand')
    assert p.js(undo + '.hidden')
    call('new_document')
    rename_pair('Empty')
    assert p.js('document.getElementById("welcome").hidden')
    call('load_document', document=plate)
    assert p.js(undo + '.hidden')
    print('PASS agent history stops at user changes, quiet periods and project loads')

    # Hover help is attached to every visible, enabled control in the final shell.
    missing = p.js('[...document.querySelectorAll("button,input,select,a")].filter(e=>e.getClientRects().length&&!e.closest("[title]")).map(e=>e.outerHTML)')
    assert not missing, missing
    assert not p.errors(), p.errors()


if __name__ == '__main__':
    with Browser(size=(1440, 960)) as browser:
        try:
            run(browser.page, sys.argv[1] if len(sys.argv) > 1 else 'index.html?test=1')
        except Exception:
            p = browser.page
            print('State:', p.js('({doc:window.corecad?.doc,sketch:window.corecad?.sketch,draft:window.corecad?.draft,build:window.corecad?.build?.features,toast:document.getElementById("toast")?.textContent})'))
            print('Console:', p.errors())
            p.screenshot('.scratch/e2e-more-failure.png')
            raise
    print('ALL SECONDARY E2E CHECKS PASSED')
