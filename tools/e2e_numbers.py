"""Named numbers, the whole way: by command against the real kernel, and by hand in the page.

Run with: python tools/e2e_numbers.py [address]. A tablet's tail and the holder it stands in: the
holder's socket is the tail with a clearance on each side (socket = tail + 2 * clearance), its walls
are `wall` thick, and both parts are `depth` deep. Changing the tail changes both parts; a number
the model cannot take is refused with the reason; renaming changes every formula; a size given a
number of its own lets go of its formula. Then by hand: the numbers in the list typed over, a
number on the model given a formula, a sketch's dimension given one in its dialog. Pictures go to .scratch/.
"""
import json
import math
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402


def run(p, url='index.html?test=1'):
    p.goto(url)
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    shots = ROOT / '.scratch'
    shots.mkdir(exist_ok=True)

    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        if not r['ok']:
            raise AssertionError(f'{command}{args}: {r["error"]}')
        return r['result']

    def fails(command, pattern, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        assert not r['ok'], f'{command}{args} should have failed, gave {str(r)[:200]}'
        assert pattern.lower() in r['error'].lower(), f'{command}: expected "{pattern}" in "{r["error"]}"'
        return r['error']

    def near(a, b, tol=0.01, what=''):
        assert abs(a - b) <= tol, f'{what}: {a} is not {b}'

    def step(text):
        print('PASS ' + text)

    def volume(pid):
        return sum(b['volume'] for b in call('get_state')['bodies'] if b['part'] == pid)

    def numbers():
        return {n['name']: n for n in call('get_state').get('numbers', [])}

    def aligned_names():
        left = p.js('''[...document.querySelectorAll('.number-row .tree-name')].map(e => e.getBoundingClientRect().left)''')
        assert len(set(left)) == 1, left

    def editing(name, value, uses):
        p.wait(f'document.activeElement.matches(\'[data-number="{name}"] #number-input\')')
        shown = p.js('''(() => {
            const input = document.activeElement, info = document.getElementById(input.getAttribute('aria-describedby'));
            return [input.value, info.querySelector('strong')?.innerText ?? info.innerText,
                    [...info.querySelectorAll('li')].map(e => e.innerText),
                    info.getBoundingClientRect().top >= input.getBoundingClientRect().bottom,
                    info.scrollWidth <= info.clientWidth && info.clientWidth > 0];
        })()''')
        assert shown == [value, 'Used by' if uses else 'Not used yet.', uses, True, True], shown

    def closed(focus):
        p.wait('!document.querySelector("#number-input, #number-uses")')
        assert p.js('document.activeElement.dataset.number') == focus

    def dim(sketch, kind, value):
        return next(d for d in call('get_sketch', sketch=sketch)['dimensions'] if d['type'] == kind and abs(d['value'] - value) < 1e-6)

    def holder_volume(tail, clearance=0.2, wall=3, depth=12, r=0):
        # the block, less its socket, less what the fillets of radius r take off its four upright edges
        socket = tail + 2 * clearance
        return (socket + 2 * wall) * 20 * (depth + wall) - socket * (8 + 2 * clearance) * depth - 4 * r * r * (1 - math.pi / 4) * (depth + wall)

    # ---- by hand from an empty project: create, reference, rename, invalid names, undo/redo, desktop/mobile/landscape (t1278)
    call('new_document', name='Hand params')
    p.wait('!!document.querySelector(\'#browser-content [data-action="new-number"]\')')
    assert p.js('''(() => {
        const b = document.querySelector('.browser'),
              h = document.querySelector('#browser-content [data-action="new-number"]').closest('.group-title');
        return [h.classList.contains('numbers-empty'), h.querySelector('b').textContent.trim(), b.scrollWidth <= b.clientWidth];
    })()''') == [True, '0', True]
    p.screenshot(shots / 'numbers_empty_desktop.png')

    # Open create form, verify Esc cancels cleanly without adding an undo step
    p.click('#browser-content [data-action="new-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    # Holding mouse down on the form's own label or button gap must not blur and discard the draft
    p.type('draft_name')
    for pos_js in (
        '(() => { const r = document.querySelectorAll(".number-field span")[1].getBoundingClientRect(); return [r.left + 8, r.top + r.height / 2]; })()',
        '(() => { const a = document.querySelector("[data-action=save-number]").getBoundingClientRect(), b = document.querySelector("[data-action=cancel-number]").getBoundingClientRect(); return [(a.right + b.left) / 2, (a.top + a.bottom) / 2]; })()',
    ):
        x, y = p.js(pos_js)
        p.move(x, y)
        p.down()
        time.sleep(.16)
        p.up()
        assert p.js('!!document.querySelector(".number-form") && document.getElementById("number-name-input").value === "draft_name"')
    p.key('Escape')
    p.wait('!document.querySelector(".number-form")')
    assert p.js('document.activeElement.matches(\'#browser-content [data-action="new-number"]\')')
    assert not call('get_state')['can_undo']

    # Create first parameter by hand: validate bad names and empty value, then create wall = 2.4
    p.click('#browser-content [data-action="new-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    p.key('Enter')
    p.wait('document.getElementById("toast").textContent.includes("Type a name")')
    assert p.js('document.activeElement.id === "number-name-input"')
    p.type('2nd')
    p.key('Enter')
    p.wait('document.getElementById("toast").textContent.includes("cannot be a name")')
    assert p.js('document.activeElement.id === "number-name-input"')
    p.key('a', modifiers=2)
    p.type('mm')
    p.key('Enter')
    p.wait('document.getElementById("toast").textContent.includes("read as a unit")')
    assert p.js('document.activeElement.id === "number-name-input"')
    p.key('a', modifiers=2)
    p.type('wall')
    p.key('Enter')
    p.wait('document.getElementById("toast").textContent.includes("Type a number")')
    assert p.js('document.activeElement.id === "number-input"')
    p.type('2.4')
    p.key('Tab')
    p.wait('document.activeElement.id === "number-desc-input"')
    p.type('Shell wall thickness')
    p.screenshot(shots / 'numbers_create_desktop.png')
    p.click('[data-action="save-number"]')
    p.wait('!document.querySelector(".number-form") && !!document.querySelector(\'[data-number="wall"]\')')
    assert p.js('document.activeElement.dataset.number') == 'wall'
    assert numbers()['wall'] == {'name': 'wall', 'value': 2.4, 'description': 'Shell wall thickness', 'used_by': []}
    assert 'Shell wall thickness' in p.js('document.querySelector(\'[data-number="wall"]\').title')

    # Create second parameter referencing wall, test duplicate/case-clash rejection and Undo/Redo
    p.click('#browser-content [data-action="new-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    p.type('Wall')
    p.key('Tab')
    p.type('5')
    p.key('Enter')
    p.wait('document.getElementById("toast").textContent.includes("differs only in capitals")')
    assert p.js('document.activeElement.id === "number-name-input"')
    p.key('a', modifiers=2)
    p.type('span')
    p.click('#number-input')
    p.key('a', modifiers=2)
    p.type('wall * 10')
    p.key('Enter')
    p.wait('!document.querySelector(".number-form") && !!document.querySelector(\'[data-number="span"]\')')
    assert p.js('document.activeElement.dataset.number') == 'span'
    assert numbers()['span']['value'] == 24 and numbers()['span']['formula'] == 'wall * 10'
    assert call('undo')['undone'] == 'New number span'
    assert 'span' not in numbers()
    call('redo')
    assert 'span' in numbers()

    # Reference wall and span in a real sketch dimension and extrusion, then rename wall in the sidebar
    demo_part = call('add_part')['part']['id']
    demo_sk = call('add_sketch', plane='XY', part=demo_part)['id']
    call('add_to_sketch', sketch=demo_sk, shapes=[{'type': 'rectangle', 'center': [0, 0], 'width': 24, 'height': 10}])
    demo_w = dim(demo_sk, 'horizontal distance', 24)['id']
    call('set_dimension', sketch=demo_sk, dimension=demo_w, value='span')
    demo_ex = call('extrude', sketch=demo_sk, distance='wall')['id']
    near(volume(demo_part), 24 * 10 * 2.4, what='part built from hand-created numbers')

    # Rename wall -> thickness and update value -> 3 in one undoable step; verify all formulas follow
    p.click('[data-number="wall"]')
    editing('wall', '2.4', numbers()['wall']['used_by'])
    p.click('[data-action="rename-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    p.screenshot(shots / 'numbers_rename_desktop.png')
    # Invalid rename keeps form open and focused on name
    p.type('9bad')
    p.key('Enter')
    p.wait('document.getElementById("toast").textContent.includes("cannot be a name")')
    assert p.js('document.activeElement.id === "number-name-input"')
    p.key('a', modifiers=2)
    p.type('SPAN')
    p.key('Enter')
    p.wait('document.getElementById("toast").textContent.includes("differs only in capitals")')
    assert p.js('document.activeElement.id === "number-name-input"')
    # Valid rename + new value
    p.key('a', modifiers=2)
    p.type('thickness')
    p.key('Tab')
    p.wait('document.activeElement.id === "number-input"')
    p.key('a', modifiers=2)
    p.type('3')
    p.key('Enter')
    p.wait('!corecad.busy && !document.querySelector(".number-form") && !!document.querySelector(\'[data-number="thickness"]\')', timeout=60)
    assert p.js('document.activeElement.dataset.number') == 'thickness'
    assert 'wall' not in numbers() and numbers()['thickness']['value'] == 3
    assert numbers()['span']['formula'] == 'thickness * 10' and numbers()['span']['value'] == 30
    assert next(f for f in call('get_state')['features'] if f['id'] == demo_ex)['formulas'] == {'distance': 'thickness'}
    near(volume(demo_part), 30 * 10 * 3, what='formulas and solid follow rename + value edit')
    assert call('undo')['undone'] == 'Rename wall to thickness = 3'
    assert 'wall' in numbers() and 'thickness' not in numbers() and numbers()['span']['formula'] == 'wall * 10'
    near(volume(demo_part), 24 * 10 * 2.4, what='single undo reverts rename + value edit')
    call('redo')
    assert 'thickness' in numbers() and numbers()['span']['formula'] == 'thickness * 10'

    # Renaming a repeating-decimal number with a multi-line description preserves exact precision and newlines
    call('set_number', name='third', value=1 / 3, description='Line one\nLine two')
    p.click('[data-number="third"]')
    p.wait('document.activeElement.id === "number-input"')
    p.key('Enter')
    closed('third')
    assert call('undo')['undone'] == 'New number third'  # Enter with no change created no extra Undo step
    call('redo')
    p.click('[data-number="third"]')
    p.click('[data-action="rename-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    assert p.js('document.getElementById("number-desc-input").rows === 2')
    p.type('tredje')
    p.key('Enter')
    p.wait('!document.querySelector(".number-form") && !!document.querySelector(\'[data-number="tredje"]\')')
    doc_tredje = next(n for n in call('get_document')['numbers'] if n['name'] == 'tredje')
    assert abs(doc_tredje['value'] - 1 / 3) < 1e-12, doc_tredje
    assert doc_tredje['description'] == 'Line one\nLine two', doc_tredje
    assert call('undo')['undone'] == 'Rename third to tredje'
    call('set_number', name='third', value=None)

    # Slow press, fast click, and drag-drop on draggable part rows while create form is open
    other_part = call('add_part')['part']['id']
    # (1) Slow press on unselected part selects it and closes the form
    p.click('#browser-content [data-action="new-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    p.js(f'document.querySelector(\'[data-part="{demo_part}"]\').scrollIntoView({{ block: "center" }})')
    px, py = p.centre(f'[data-part="{demo_part}"] .tree-name')
    p.move(px, py)
    p.down()
    time.sleep(.16)
    p.up()
    p.wait(f'!document.querySelector(".number-form") && document.querySelector(\'[data-part="{demo_part}"]\').classList.contains("selected")')
    # (2) Fast click on unselected part selects it and closes the form (does not re-focus Name)
    p.click('#browser-content [data-action="new-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    p.js(f'document.querySelector(\'[data-part="{other_part}"]\').scrollIntoView({{ block: "center" }})')
    p.click(f'[data-part="{other_part}"] .tree-name')
    p.wait(f'!document.querySelector(".number-form") && document.querySelector(\'[data-part="{other_part}"]\').classList.contains("selected")')
    # (3) Dragging one part onto another while create form is open closes the form and leaves clicking 3D view working
    p.click('#browser-content [data-action="new-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    p.type('drag_draft')
    p.js(f'document.querySelector(\'[data-part="{other_part}"]\').scrollIntoView({{ block: "center" }})')
    p.js(f'''(() => {{
        const src = document.querySelector('[data-part="{other_part}"]'),
              dst = document.querySelector('[data-part="{demo_part}"]'),
              dt = new DataTransfer();
        src.dispatchEvent(new MouseEvent('mousedown', {{ bubbles: true, cancelable: true, button: 0 }}));
        src.dispatchEvent(new DragEvent('dragstart', {{ bubbles: true, cancelable: true, dataTransfer: dt }}));
        dst.dispatchEvent(new DragEvent('dragover', {{ bubbles: true, cancelable: true, dataTransfer: dt }}));
        dst.dispatchEvent(new DragEvent('drop', {{ bubbles: true, cancelable: true, dataTransfer: dt }}));
    }})()''')
    p.wait(f'!document.querySelector(".number-form") && corecad.parts.find(x => x.id === "{other_part}").parent === "{demo_part}"')
    # Reopen + and verify clicking 3D viewport still closes cleanly (no stuck lock)
    p.click('#browser-content [data-action="new-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    p.click('#viewport canvas')
    p.wait('!document.querySelector(".number-form")')
    call('undo')
    call('delete_part', part=other_part)

    # Rename-only keeps dedicated Undo label, and narrowing window while typing in name field opens the drawer
    p.click('[data-number="thickness"]')
    p.click('[data-action="rename-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    p.type('wall_t')
    p.call('Emulation.setDeviceMetricsOverride', width=700, height=900, deviceScaleFactor=1, mobile=False)
    p.wait('innerWidth === 700 && document.body.classList.contains("tree-open")')
    time.sleep(.2)
    assert p.js('document.activeElement.id === "number-name-input" && document.activeElement.value === "wall_t"')
    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=900, deviceScaleFactor=1, mobile=False)
    p.wait('innerWidth === 1440')
    p.key('Enter')
    p.wait('!corecad.busy && !document.querySelector(".number-form") && !!document.querySelector(\'[data-number="wall_t"]\')', timeout=60)
    p.js('document.body.classList.contains("tree-open") && document.querySelector("#tree-toggle").click()')
    assert call('undo')['undone'] == 'Rename thickness to wall_t'
    call('redo')

    # Mousedown protection while create form is open: clicking an existing row switches directly to it
    p.click('#browser-content [data-action="new-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    p.move(*p.centre('[data-number="span"]'))
    p.down()
    p.js('new Promise(resolve => setTimeout(resolve, 0))')
    p.up()
    editing('span', 'wall_t * 10', numbers()['span']['used_by'])
    p.key('Escape')
    closed('span')

    # Short landscape screen (844x390): create and rename stay scrollable above statusbar with no horizontal overflow
    p.call('Emulation.setDeviceMetricsOverride', width=844, height=390, deviceScaleFactor=1, mobile=True)
    p.wait('innerWidth === 844 && innerHeight === 390')
    time.sleep(.2)
    p.js('document.querySelector(\'#browser-content [data-action="new-number"]\').scrollIntoView({ block: "center" })')
    p.click('#browser-content [data-action="new-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    assert p.js('''(() => {
        const b = document.querySelector('.browser'),
              s = document.querySelector('.statusbar');
        return [b.scrollWidth <= b.clientWidth, document.documentElement.scrollWidth <= innerWidth,
                b.getBoundingClientRect().bottom <= s.getBoundingClientRect().top + 1];
    })()''') == [True, True, True]
    p.type('clearance')
    p.key('Tab')
    p.type('0.2')
    p.key('Enter')
    p.wait('!document.querySelector(".number-form") && !!document.querySelector(\'[data-number="clearance"]\')')
    p.js('document.querySelector(\'[data-number="clearance"]\').scrollIntoView({ block: "center" })')
    p.click('[data-number="clearance"]')
    p.js('document.querySelector(\'[data-action="rename-number"]\').scrollIntoView({ block: "center" })')
    p.click('[data-action="rename-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    p.screenshot(shots / 'numbers_rename_landscape.png')
    p.type('gap')
    p.key('Enter')
    p.wait('!document.querySelector(".number-form") && !!document.querySelector(\'[data-number="gap"]\')')
    assert 'gap' in numbers() and 'clearance' not in numbers()

    # Phone portrait drawer (390x844, dark theme, touch): create & rename without overflow
    p.click('#theme-button')
    p.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=1, mobile=True)
    p.call('Emulation.setTouchEmulationEnabled', enabled=True)
    p.wait('innerWidth === 390 && innerHeight === 844')
    p.tap('#tree-toggle')
    p.wait('document.querySelector(".browser").getBoundingClientRect().left >= 0')
    time.sleep(.25)
    p.tap('#browser-content [data-action="new-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    assert p.js('''(() => {
        const b = document.querySelector(".browser"),
              hs = [...document.querySelectorAll(".number-form-actions button")].map(e => e.getBoundingClientRect().height);
        return b.scrollWidth <= b.clientWidth && document.documentElement.scrollWidth <= innerWidth && hs.every(h => h >= 32);
    })()''')
    p.screenshot(shots / 'numbers_create_phone_dark.png')
    p.type('margin')
    p.tap('#number-input')
    p.type('gap * 2')
    p.tap('[data-action="save-number"]')
    p.wait('!document.querySelector(".number-form") && !!document.querySelector(\'[data-number="margin"]\')')
    assert numbers()['margin']['value'] == 0.4 and numbers()['margin']['formula'] == 'gap * 2'
    p.tap('[data-number="gap"]')
    p.wait('!!document.querySelector(\'[data-action="rename-number"]\')')
    p.tap('[data-action="rename-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    p.type('play')
    p.tap('[data-action="save-number"]')
    p.wait('!document.querySelector(".number-form") && !!document.querySelector(\'[data-number="play"]\')')
    assert numbers()['margin']['formula'] == 'play * 2'
    # Tapping an unselected part row in the phone drawer closes the open create form and selects the part
    tap_part = call('add_part')['part']['id']
    p.tap('#browser-content [data-action="new-number"]')
    p.wait('document.activeElement.id === "number-name-input"')
    p.js(f'document.querySelector(\'[data-part="{tap_part}"]\').scrollIntoView({{ block: "center" }})')
    p.tap(f'[data-part="{tap_part}"] .tree-name')
    p.wait(f'!document.querySelector(".number-form") && document.querySelector(\'[data-part="{tap_part}"]\').classList.contains("selected")')
    p.tap('#browser-actions [data-action="move-part"]')
    p.wait('corecad.moving && !document.body.classList.contains("tree-open")')
    p.wait('document.getElementById("panel").scrollWidth <= document.getElementById("panel").clientWidth')
    time.sleep(0.35)
    p.tap('#move-x')
    p.key('a', modifiers=2)
    p.type('play + 12')
    p.js('document.getElementById("apply-move").scrollIntoView({block:"nearest"})')
    p.tap('#apply-move')
    p.wait('!corecad.moving && !corecad.busy')
    assert next(x for x in call('get_state')['parts'] if x['id'] == tap_part)['formulas'] == {'x': 'play + 12'}
    call('delete_part', part=tap_part)
    p.call('Emulation.setTouchEmulationEnabled', enabled=False)
    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=900, deviceScaleFactor=1, mobile=False)
    p.click('#theme-button')
    step('by hand from an empty project: create and rename named numbers (with formulas, invalid names, Undo/Redo) at 1440×900, 844×390 and 390×844')

    # ---- the numbers, and two parts made from them
    call('new_document', name='Tablet holder')                      # from nothing, whatever the page held
    call('edit_document', name='Tablet holder', description='A holder for a tablet: its socket takes the tail with a clearance all round.')
    for name, value in [('tail', 20), ('clearance', 0.2), ('wall', 3), ('depth', 12), ('socket', 'tail + 2 * clearance')]:
        call('set_number', name=name, value=value)
    made = call('set_number', name='clearance', description='Room for the tail on each side, as a 0.4 mm nozzle prints it.')
    assert made['number'] == {'name': 'clearance', 'value': 0.2, 'description': 'Room for the tail on each side, as a 0.4 mm nozzle prints it.', 'used_by': ['the number socket']}, made['number']
    assert numbers()['socket']['value'] == 20.4 and numbers()['socket']['formula'] == 'tail + 2 * clearance'

    tail = call('add_part')['part']['id']
    call('edit_part', part=tail, name='Tail')
    s = call('add_sketch', plane='XY', part=tail)['id']
    call('add_to_sketch', sketch=s, shapes=[{'type': 'rectangle', 'center': [0, 0], 'width': 20, 'height': 8}])
    w = dim(s, 'horizontal distance', 20)['id']
    call('set_dimension', sketch=s, dimension=w, value='tail')
    call('extrude', sketch=s, distance='depth')
    near(volume(tail), 20 * 8 * 12, what='the tail')

    holder = call('add_part')['part']['id']
    call('edit_part', part=holder, name='Holder')
    call('move_part', part=holder, position=[0, 40, 0])
    h = call('add_sketch', plane='XY', part=holder)['id']
    call('add_to_sketch', sketch=h, shapes=[{'type': 'rectangle', 'center': [0, 0], 'width': 30, 'height': 20}])
    call('set_dimension', sketch=h, dimension=dim(h, 'horizontal distance', 30)['id'], value='socket + 2 * wall')
    block = call('extrude', sketch=h, distance='depth + wall')
    assert block['status'] == 'ok', block
    top = call('add_sketch', plane='top', part=holder)['id']
    call('add_to_sketch', sketch=top, shapes=[{'type': 'rectangle', 'center': [0, 0], 'width': 20, 'height': 8.4}])
    call('set_dimension', sketch=top, dimension=dim(top, 'horizontal distance', 20)['id'], value='socket')
    call('set_dimension', sketch=top, dimension=dim(top, 'vertical distance', 8.4)['id'], value='8 + 2 * clearance')
    cut = call('extrude', sketch=top, distance='depth', operation='cut')
    assert cut['status'] == 'ok', cut
    near(volume(holder), holder_volume(20), what='the holder with its socket')
    rounded = call('fillet', edges={'part': holder, 'parallel': 'z', 'length': 15}, radius='wall / 2')
    assert rounded['status'] == 'ok', rounded
    fillet = rounded['id']

    st = call('get_state')
    name = {f['id']: f['name'] for f in st['features']}
    holder_block = next(f['id'] for f in st['features'] if f['part'] == holder and f['type'] == 'extrude')
    by = {n['name']: n for n in st['numbers']}
    assert by['socket']['used_by'] == [f'dimension {dim(h, "horizontal distance", 26.4)["id"]} of {name[h]}', f'dimension {dim(top, "horizontal distance", 20.4)["id"]} of {name[top]}'], by['socket']
    assert sorted(by['wall']['used_by']) == sorted([f'dimension {dim(h, "horizontal distance", 26.4)["id"]} of {name[h]}', f'the distance of {name[holder_block]}', f'the radius of {name[fillet]}']), by['wall']
    assert next(f for f in st['features'] if f['id'] == fillet)['formulas'] == {'radius': 'wall / 2'}
    assert dim(top, 'horizontal distance', 20.4)['formula'] == 'socket'
    step('named numbers made and described; two parts with sizes worked out from them; get_state says what uses each')

    # ---- the tail grows: both parts follow, in one undo step
    before = volume(holder)
    out = call('set_number', name='tail', value=30)
    assert {(c['feature'], c.get('dimension') or c.get('size')) for c in out['changed']} == {(s, w), (h, dim(h, 'horizontal distance', 36.4)['id']), (top, dim(top, 'horizontal distance', 30.4)['id'])}, out['changed']
    assert out['number']['value'] == 30 and not out['problems'], out
    near(volume(tail), 30 * 8 * 12, what='the tail, longer')
    near(volume(holder), holder_volume(30, r=1.5), 0.5, what='the holder, wider, its socket with it')
    assert call('undo')['undone'] == 'Set tail = 30'
    near(volume(holder), before, 0.5, what='undone: as it was')
    call('redo')
    # what the model cannot take is refused, and nothing changes
    fails('set_number', 'a size is more than 0', name='wall', value=-20)
    fails('set_number', f'That would break {name[fillet]}', name='wall', value=30)
    fails('set_number', 'socket uses socket', name='socket', value='socket + 1')
    fails('set_number', 'There is no number named "nothing"', name='socket', value='nothing * 2')
    fails('set_number', 'differs only in capitals', name='Wall', value=1)
    fails('set_number', 'cannot be a name', name='2nd', value=1)
    assert numbers()['wall']['value'] == 3 and numbers()['socket']['formula'] == 'tail + 2 * clearance'
    near(volume(holder), holder_volume(30, r=1.5), 0.5, what='refused: as it was')
    call('set_number', name='wall', value=4)
    near(volume(holder), holder_volume(30, wall=4, r=2), 0.5, what='thicker walls, and rounder corners')
    call('undo')
    step('the tail made longer: both parts follow, one undo step; a number the model cannot take is refused with the reason')

    # ---- read the direct uses without changing the model or losing the redo step
    before = call('get_document')
    assert 'the number socket' in by['clearance']['used_by']
    p.click('[data-number="clearance"]')
    editing('clearance', '0.2', by['clearance']['used_by'])
    p.screenshot(shots / 'numbers_clearance.png')
    p.key('Tab')
    closed('wall')
    p.key('Enter')
    editing('wall', '3', by['wall']['used_by'])
    p.screenshot(shots / 'numbers_wall.png')
    p.type('depth / 4')
    editing('wall', 'depth / 4', by['wall']['used_by'])
    p.key('Escape')
    closed('wall')
    assert call('get_document') == before and call('get_state')['can_redo']

    # While the person types, an agent renames a formula that uses this number.
    p.click('[data-number="clearance"]')
    p.type('0.25')
    p.key('ArrowLeft')
    long_name = 'socket_with_clearance_on_both_long_sides'
    call('set_number', name='socket', rename=long_name)
    editing('clearance', '0.25', numbers()['clearance']['used_by'])
    aligned_names()
    assert p.js('document.activeElement.selectionStart === 3 && document.activeElement.selectionEnd === 3')
    assert long_name in p.js('document.getElementById("number-uses").textContent')
    # Folding the parts away in the middle of typing leaves what is typed, and the click lands (t1119).
    for left_open in (0, 2):
        p.js('document.querySelector("[data-twist-all]").scrollIntoView({ block: "nearest" })')
        p.click('[data-twist-all]')
        assert p.js('document.querySelectorAll(\'[data-twist][aria-expanded="true"]\').length') == left_open
        editing('clearance', '0.25', numbers()['clearance']['used_by'])
    # Show all hidden in the middle of typing also lands without shifting the heading or losing the draft (t1134).
    call('edit_part', part=tail, hidden=True)
    p.wait('!!document.querySelector(\'[data-action="show-all"]\')')
    p.js('document.querySelector(\'[data-action="show-all"]\').scrollIntoView({ block: "nearest" })')
    p.click('[data-action="show-all"]')
    p.wait('!document.querySelector(\'[data-action="show-all"]\') && !corecad.busy')
    editing('clearance', '0.25', numbers()['clearance']['used_by'])
    assert p.js('document.activeElement.selectionStart === 3 && document.activeElement.selectionEnd === 3')
    call('undo')
    call('undo')
    # The next row must stay under the pointer until the button is released.
    p.move(*p.centre('[data-number="wall"]'))
    p.down()
    p.js('new Promise(resolve => setTimeout(resolve, 0))')
    p.up()
    editing('wall', '3', by['wall']['used_by'])
    p.key('Escape')
    closed('wall')
    step('direct uses under the field, Tab, Enter, Esc, a long renamed formula, caret and history kept')

    # ---- the window becomes narrow and wide again round a half typed number
    p.click('[data-number="wall"]')
    editing('wall', '3', by['wall']['used_by'])
    p.type('2.5 + 0.3')
    for width in (700, 1440):
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=900, deviceScaleFactor=1, mobile=False)
        p.wait(f'innerWidth === {width} && document.body.classList.contains("tree-open")')
        time.sleep(.3)
        editing('wall', '2.5 + 0.3', by['wall']['used_by'])
        assert p.rect('#number-input')[0] >= 0, 'the number being typed is in sight'
    p.key('Escape')
    closed('wall')
    p.js('document.body.classList.contains("tree-open") && document.querySelector("#tree-toggle").click()')

    # ---- the same list by touch in the dark drawer
    p.click('#theme-button')
    p.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=1, mobile=True)
    p.call('Emulation.setTouchEmulationEnabled', enabled=True)
    p.tap('#tree-toggle')
    p.wait('document.querySelector(".browser").getBoundingClientRect().left >= 0')
    p.tap('[data-number="wall"]')
    editing('wall', '3', by['wall']['used_by'])
    aligned_names()
    p.screenshot(shots / 'numbers_wall_phone.png')
    p.type('unknown + 1')
    p.key('Enter')
    p.wait('document.getElementById("toast").textContent.includes(\'There is no number named "unknown"\')')
    editing('wall', 'unknown + 1', by['wall']['used_by'])
    p.key('Escape')
    closed('wall')
    p.tap('#tree-toggle')
    p.wait('!document.body.classList.contains("tree-open")')
    p.call('Emulation.setTouchEmulationEnabled', enabled=False)
    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=900, deviceScaleFactor=1, mobile=False)
    p.click('#theme-button')
    assert call('undo')['undone'] == f'Rename socket to {long_name}'
    assert call('get_document') == before
    step('phone drawer: a tap shows every use, a refused formula keeps its text and focus')

    # ---- renamed: every formula with it; deleted only when nothing uses it
    call('set_number', name='wall', rename='skin')
    st = call('get_state')
    assert next(f for f in st['features'] if f['id'] == fillet)['formulas'] == {'radius': 'skin / 2'}
    assert dim(h, 'horizontal distance', 36.4)['formula'] == 'socket + 2 * skin'
    assert 'wall' not in numbers() and numbers()['skin']['value'] == 3
    p.click('[data-number="skin"]')
    editing('skin', '3', by['wall']['used_by'])
    p.key('Escape')
    closed('skin')
    fails('set_number', 'skin is used by', name='skin', value=None)
    call('set_number', name='spare', value=1)
    p.click('[data-number="spare"]')
    editing('spare', '1', [])
    p.key('Enter')
    closed('spare')
    assert call('undo')['undone'] == 'New number spare'
    call('redo')
    assert call('set_number', name='spare', value=None)['deleted'] == 'spare' and 'spare' not in numbers()
    # sizes given as formulas wherever a size is given; a formula of unknown names is refused
    call('edit_feature', id=fillet, radius='skin / 3')
    assert next(f for f in call('get_state')['features'] if f['id'] == fillet)['formulas'] == {'radius': 'skin / 3'}
    fails('extrude', 'There is no number named "dpth"', sketch=s, distance='dpth')
    # a size given a number of its own lets go of its formula
    call('set_dimension', sketch=s, dimension=w, value=25)
    assert 'formula' not in next(d for d in call('get_sketch', sketch=s)['dimensions'] if d['id'] == w)
    out = call('set_number', name='tail', value=31)
    assert s not in {c['feature'] for c in out['changed']}, 'the tail stands alone now'
    call('undo')
    call('undo')
    assert next(d for d in call('get_sketch', sketch=s)['dimensions'] if d['id'] == w)['formula'] == 'tail'
    step('renamed, every formula with it; deleted only when unused; a size given a number of its own lets go of its formula')

    # ---- by hand: the list of numbers, typed over
    p.wait('!!document.querySelector(\'[data-number="tail"]\')')
    assert p.js('document.querySelector(\'[data-number="socket"] .part-note\').textContent') == '= tail + 2 * clearance'
    assert p.js('document.querySelector(\'[data-number="socket"] .number-value\').textContent') == '30.4'
    assert 'Room for the tail' in p.js('document.querySelector(\'[data-number="clearance"]\').title')
    p.js('document.querySelector(\'[data-number="tail"]\').scrollIntoView()')
    p.click('[data-number="tail"]')
    p.wait('!!document.getElementById("number-input")')
    assert p.js('document.getElementById("number-input").value') == '30'
    p.key('a', modifiers=2)
    p.type('tail + nothing')
    p.key('Enter')
    p.wait('document.getElementById("toast").textContent.includes(\'There is no number named "nothing"\')')
    editing('tail', 'tail + nothing', numbers()['tail']['used_by'])
    p.key('a', modifiers=2)
    p.type('25')
    p.key('Enter')
    p.wait('!corecad.busy && !document.getElementById("number-input") && corecad.doc.numbers.find(n => n.name === "tail").value === 25', timeout=60)
    closed('tail')
    near(volume(holder), holder_volume(25, r=1), 0.5, what='typed in the list')
    assert call('undo')['undone'] == 'Set tail = 25'
    call('redo')
    p.screenshot(shots / 'numbers_list.png')
    step('by hand: a number in the list typed over (a wrong formula refused, it stays open); the model follows, one undo step')

    # ---- by hand: a number on the model given a formula
    p.click(f'[data-part="{tail}"]')
    call('set_view', view='home')
    p.key('d')
    labels = p.js('corecad.dimensions')
    deep = next(l for l in labels if l['feature'] != s and l['text'] == '12 = depth')
    p.click(deep['x'], deep['y'])
    p.wait('!!document.getElementById("dim-input")')
    assert p.js('document.getElementById("dim-input").value') == 'depth'
    p.key('a', modifiers=2)
    p.type('depth + skin')
    p.key('Enter')
    p.wait('!corecad.busy && !document.getElementById("dim-input")', timeout=60)
    ex = next(f for f in call('get_state')['features'] if f['part'] == tail and f['type'] == 'extrude')
    assert ex['formulas'] == {'distance': 'depth + skin'} and ex['distance'] == 15, ex
    assert any(l['text'] == '15 = depth + skin' for l in p.js('corecad.dimensions'))
    assert call('get_selection')['dimension']['formula'] == 'depth + skin'
    p.screenshot(shots / 'numbers_on_model.png')
    p.key('d')
    step('by hand: a number on the model shows its formula, and takes a new one')

    # ---- by hand: a sketch's dimension given a formula in its dialog
    p.js(f'document.querySelector(\'[data-feature="{s}"]\').scrollIntoView()')
    p.click(f'[data-feature="{s}"]', count=2)
    p.wait('!!corecad.sketch')
    p.js(f'document.querySelector(\'[data-cid="{w}"]\').scrollIntoView()')
    p.click(f'[data-cid="{w}"]', count=2)
    p.wait('!!document.getElementById("dim-value")')
    assert p.js('document.getElementById("dim-value").value') == 'tail'
    p.click('#dim-value')
    p.key('a', modifiers=2)
    p.type('tail - 2 * clearance')
    p.click('[data-modal="save"]')
    p.wait('!document.getElementById("dim-value")')
    assert p.js(f'document.querySelector(\'[data-cid="{w}"] .c-value\').textContent') == '24.6 = tail - 2 * clearance'
    p.key('Enter', modifiers=2)
    p.wait('!corecad.busy && !corecad.editing', timeout=60)
    assert next(d for d in call('get_sketch', sketch=s)['dimensions'] if d['id'] == w)['formula'] == 'tail - 2 * clearance'
    near(volume(tail), 24.6 * 8 * 15, what='the tail, from its new formula')
    call('set_number', name='clearance', value=0.3)
    near(volume(tail), 24.4 * 8 * 15, what='and it follows the clearance')
    step('by hand: a sketch dimension given a formula in its dialog; it follows the numbers')

    # ---- moving the holder via NUMBERS, then editing one component by hand
    before = call('get_document')
    call('set_number', name='travel', value=20)
    call('move_part', part=holder, position=['travel / 3', '2 * travel', 0], rotation=[0, 0, 'travel'])
    call('add_joint', part=holder, type='slider', axis='z', min=0, max='travel')
    call('edit_joint', part=holder, value=18)
    call('set_view', view='home')
    p.js('document.querySelector(\'[data-number="travel"]\').scrollIntoView()')
    p.click('[data-number="travel"]')
    editing('travel', '20', ['x of Holder', 'y of Holder', 'rz of Holder', 'joint max of Holder'])
    p.key('a', modifiers=2)
    p.type('15')
    p.key('Enter')
    p.wait('!corecad.busy && !document.getElementById("number-input")')
    matrix = p.js(f'corecad.scene.find(b => b.part === "{holder}").matrix')
    near(matrix[3], 5)
    near(matrix[7], 30)
    near(matrix[11], 15)
    near(matrix[0], math.cos(math.radians(15)))
    call('undo')
    p.js(f'document.querySelector(\'[data-part="{holder}"]\').click()')
    p.click('#browser-actions [data-action="move-part"]')
    p.wait('!!corecad.moving')
    assert p.js('document.getElementById("move-x").value') == 'travel / 3'
    p.click('#move-y')
    p.key('a', modifiers=2)
    p.type('badName')
    assert p.js('document.getElementById("apply-move").disabled && document.getElementById("move-y").ariaInvalid === "true"')
    assert 'badName' in p.js('document.getElementById("move-error").innerText')
    p.key('a', modifiers=2)
    p.type('32')
    p.click('#apply-move')
    p.wait('!corecad.busy && !corecad.moving')
    placed = next(x for x in call('get_document')['parts'] if x['id'] == holder)
    assert placed['formulas'] == {'x': 'travel / 3', 'rz': 'travel'} and placed['pos'] == [20/3, 32, 0], placed
    call('undo')
    call('set_view', view='top')
    p.js(f'document.querySelector(\'[data-part="{holder}"]\').click()')
    p.click('#browser-actions [data-action="move-part"]')
    p.wait('!!corecad.moving')
    arrow = next(a for a in p.js('corecad.arrows') if a['axis'] == 0)
    x, y = [a + 0.7 * (b - a) for a, b in zip(arrow['a'], arrow['b'])]
    p.drag(x, y, x + 36, y, steps=12)
    p.click('#apply-move')
    p.wait('!corecad.busy && !corecad.moving')
    placed = next(x for x in call('get_document')['parts'] if x['id'] == holder)
    assert placed['formulas'] == {'y': '2 * travel', 'rz': 'travel'} and placed['pos'][0] != 20/3, placed
    call('load_document', document=before)
    step('NUMBERS moves and turns the solid and limits its joint, Move preserves untouched axes at full precision')

    # ---- saved and opened again; brought into another project
    doc = call('get_document')
    assert [n['name'] for n in doc['numbers']] == ['tail', 'clearance', 'skin', 'depth', 'socket'], doc['numbers']
    call('new_document')
    call('load_document', document=doc)
    assert numbers()['socket']['value'] == 25.6 and not call('get_state')['features'][0].get('message')
    call('new_document', name='Desk')
    call('set_number', name='depth', value=12)
    call('set_number', name='tail', value=99)
    got = call('import', format='corecad', content=doc)
    assert sorted(numbers()) == sorted(['depth', 'tail', 'tail_2', 'clearance', 'skin', 'socket']), sorted(numbers())
    assert numbers()['socket']['formula'] == 'tail_2 + 2 * clearance', numbers()['socket']
    assert not got['problems'], got['problems']
    step('a project keeps its numbers; brought into another, the same number is shared and another renamed')

    errors = p.errors()
    assert not errors, errors
    print('ALL NUMBER CHECKS PASSED')


if __name__ == '__main__':
    with Browser(size=(1440, 900)) as b:
        try:
            run(b.page, sys.argv[1] if len(sys.argv) > 1 else 'index.html?test=1')
        except Exception as e:
            b.page.screenshot(ROOT / '.scratch' / 'e2e_numbers_failure.png')
            import traceback
            where = traceback.extract_tb(e.__traceback__)[-1]
            print('FAILED:', e or f'line {where.lineno}: {where.line}')
            for line in b.page.errors():
                print('  ', line)
            sys.exit(1)
