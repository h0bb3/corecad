"""The example a browser that kept no project opens with (assets/engine.corecad; src/app.js, openExample).

Run with: python tools/e2e_example.py. The page is opened as a visitor opens it (without ?test: a test starts
from the empty project): the engine comes, cut open, with its note, and is not kept in the browser; New leaves
it without asking, for the empty project and its start screen, and offers it again from there; changed, it is
the person's project like any other; an agent's new_document leaves it too; and without the file (offline) the
page starts as it did.
"""
import json
import struct
import sys
import time
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

KEY = 'corecad.autosave.v1'
BUILT = '!corecad.busy && corecad.build && corecad.build.bodies.length === 8'


def run(p):
    visits = [0]

    def visit(more='', mark=''):
        """Opens the page as a new load; an address of its own each time, so that it is known to be this one."""
        visits[0] += 1
        v = f'visit={visits[0]}'
        p.goto(f'index.html?{v}{more}{mark}')
        p.wait(f'location.search.includes("{v}") && window.corecadReady && window.corecad && !corecad.busy', timeout=120)

    def forget():
        p.js(f'localStorage.removeItem("{KEY}")')

    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        if not r['ok']:
            raise AssertionError(f'{command}{args}: {r["error"]}')
        return r['result']

    def shown(selector):
        return p.js(f'!document.querySelector({json.dumps(selector)}).hidden')

    def text(selector):
        return p.js(f'document.querySelector({json.dumps(selector)}).textContent.trim()')

    def step(text):
        print('PASS ' + text)

    def settle(seconds=1.2):
        time.sleep(seconds)
        p.wait('!corecad.busy', timeout=60)

    def new(choice):
        """New, and one of the buttons of its dialog: 'new', 'example', 'cancel'."""
        p.click('[data-action="new"]')
        p.wait(f'!!document.querySelector("#modal-root [data-modal={choice}]")', timeout=5)
        p.key('Tab', modifiers=8)
        assert p.js('document.activeElement.matches("[data-modal=new]")')
        p.key('Tab')
        assert p.js('document.activeElement.matches("[data-modal=cancel]")')
        p.click(f'[data-modal="{choice}"]')
        p.wait('!document.querySelector("#modal-root .modal")', timeout=5)
        assert p.js('document.activeElement.matches("[data-action=new]")')

    def as_it_comes():
        p.wait(BUILT + ' && document.querySelector("#save-state").textContent.trim() === "An example"', timeout=120)
        assert p.js('corecad.doc.meta.name') == 'Engine'
        cut = p.js('corecad.looking.section')
        assert cut and (cut['plane'], cut['at'], cut['flip']) == ('XZ', 0, True), cut
        assert shown('#example-note') and not shown('#welcome'), 'the note of the example shows, the start screen does not'
        assert text('#save-state') == 'An example', text('#save-state')
        assert p.js(f'localStorage.getItem("{KEY}")') is None, 'the browser keeps no project while the example is as it came'
        crank = next(x for x in p.js('corecad.doc.parts') if x['name'] == 'Crankshaft')
        assert crank['joint']['value'] == 50, crank['joint']

    # ---- a browser that kept nothing: the engine, cut open, and what it is
    visit()
    forget()
    visit()
    as_it_comes()
    doc = p.js('corecad.doc')
    assert len(doc['parts']) == 8, doc['meta']
    assert p.js('document.title').startswith('CoreCAD'), p.js('document.title')          # the page's own title, for a search engine
    state = call('get_state')
    assert not state.get('problems'), state.get('problems')
    assert 'new_document' in state['description'], 'an agent reads how to start the user\'s own project'
    p.screenshot(ROOT / '.scratch' / 'e2e_example.png')
    step('a browser that kept no project opens with the engine, cut open, and does not keep it')

    # ---- the long tree does not press its heading flat, and every control of the cut is on the screen of a phone
    assert p.js('document.querySelector(".browser-heading").offsetHeight') == 51
    for width, height, mobile in ((320, 844, True), (390, 844, True), (700, 844, True), (568, 320, True), (844, 390, True)):
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
        p.wait(f'innerWidth === {width} && innerHeight === {height}')
        time.sleep(.2)
        out = p.js('''[...document.querySelectorAll('#sectionbar button, #sectionbar input')].filter((e) => {
          const r = e.getBoundingClientRect(), on = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return r.left < 0 || r.right > innerWidth || on !== e;
        }).map((e) => e.id || e.textContent)''')
        assert not out, f'out of reach at {width}x{height}: {out}'
        assert p.js('document.documentElement.scrollWidth <= innerWidth'), f'horizontal overflow at {width}x{height}'
        # the bar of the cut must sit clearly above the example note, leaving its first line and × uncovered (t1051)
        overlap = p.js('''(() => {
          const s = document.getElementById('sectionbar').getBoundingClientRect(),
                n = document.getElementById('example-note').getBoundingClientRect(),
                p = document.querySelector('#example-note p').getBoundingClientRect(),
                x = document.querySelector('#example-note .start-close').getBoundingClientRect(),
                v = document.getElementById('viewport').getBoundingClientRect(),
                onP = document.elementFromPoint(p.left + 8, p.top + 6),
                onX = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
          return {
            sectionOverNote: s.bottom > n.top,
            noteOut: n.bottom > v.bottom + 1 || n.top < v.top,
            firstLineCovered: !onP || !onP.closest('#example-note'),
            closeCovered: onX !== document.querySelector('#example-note .start-close'),
            sBottom: Math.round(s.bottom), nTop: Math.round(n.top),
          };
        })()''')
        assert not any(overlap[k] for k in ('sectionOverNote', 'noteOut', 'firstLineCovered', 'closeCovered')), f'example note clash at {width}x{height}: {overlap}'
    for width in (761, 768, 844, 1000):
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=844, deviceScaleFactor=1, mobile=False)
        p.wait(f'innerWidth === {width} && innerHeight === 844')
        time.sleep(.2)
        out = p.js('''[...document.querySelectorAll('.app-actions button')].filter((e) => !e.hidden).filter((e) => {
          const r = e.getBoundingClientRect(), on = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return r.left < 0 || r.right > innerWidth || !on || !e.contains(on);
        }).map((e) => e.dataset.action || e.textContent.trim())''')
        assert not out, f'top bar button clipped at {width} px: {out}'
        assert p.js('document.documentElement.scrollWidth <= innerWidth'), f'horizontal overflow at {width} px'
        assert p.js('document.querySelector(".viewbar").getBoundingClientRect().right <= innerWidth'), f'viewbar clipped at {width} px'
    p.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=1, mobile=True)
    flip = p.js('corecad.looking.section.flip')
    p.click('[data-action="section-flip"]')
    p.wait(f'corecad.looking.section.flip === {json.dumps(not flip)}', timeout=5)
    p.click('[data-action="section-flip"]')
    p.wait(f'corecad.looking.section.flip === {json.dumps(flip)}', timeout=5)
    p.call('Emulation.clearDeviceMetricsOverride')
    step('the heading of the tree keeps its height; the top bar fits at 761–1000 px and the cut bar clears the example note')

    # ---- one button folds every part away, so that the whole list is seen at once, and opens them again (t1119)
    fold_all = '[data-twist-all]'
    tree = lambda: p.js('''(() => {
      const box = document.querySelector('#browser-content'), b = document.querySelector('[data-twist-all]');
      return { parts: document.querySelectorAll('.part-row').length, steps: box.querySelectorAll('[data-feature]').length,
        open: document.querySelectorAll('[data-twist][aria-expanded="true"]').length, fits: box.scrollHeight <= box.clientHeight,
        says: b.title === b.ariaLabel ? b.title : null, focused: document.activeElement === b };
    })()''')
    kept = p.js('JSON.stringify(corecad.doc)')
    for width, height, mobile in ((1440, 900, False), (390, 844, True)):
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
        p.call('Emulation.setTouchEmulationEnabled', enabled=mobile)
        p.wait(f'innerWidth === {width}')
        if mobile:
            p.tap('#tree-toggle')
            p.wait('document.querySelector(".browser").getBoundingClientRect().left >= 0')
            time.sleep(.3)
            x, y, w, h = p.rect(fold_all)
            assert w >= 32 and h >= 32 and x + w <= p.rect('.group-title [data-action="new-part"]')[0], 'large enough for a finger, and clear of +'
        press = p.tap if mobile else p.click
        now = tree()
        assert (now['parts'], now['steps'], now['open'], now['fits'], now['says']) == (8, 48, 8, False, 'Fold away all parts'), now
        press(fold_all)
        now = tree()
        assert (now['parts'], now['steps'], now['open'], now['fits'], now['says']) == (8, 0, 0, True, 'Open all parts'), now
        p.screenshot(ROOT / '.scratch' / f'e2e_example_folded_{width}.png')
        p.click('[data-twist]')     # one opened by itself: the button folds the rest of them too
        assert tree()['open'] == 1 and tree()['says'] == 'Fold away all parts', tree()
        press(fold_all)
        assert tree()['open'] == 0, tree()
        press(fold_all)
        assert tree()['open'] == 8 and tree()['steps'] == 48, tree()
        if mobile:
            p.tap('#tree-toggle')
            p.wait('!document.body.classList.contains("tree-open")')
        else:                       # by the keys: the button keeps the focus
            p.js(f'document.querySelector("{fold_all}").focus()')
            p.key('Enter')
            assert tree()['open'] == 0 and tree()['focused'], tree()
            p.key('Enter')
            assert tree()['open'] == 8 and tree()['focused'], tree()
            p.js('document.activeElement.blur()')
    # the actions of a selected part take room under the list: heading and parts are all seen even so
    p.tap('#tree-toggle')
    p.wait('document.querySelector(".browser").getBoundingClientRect().left >= 0')
    time.sleep(.3)
    p.tap('.part-row .tree-name')
    p.wait('!!document.querySelector("#browser-actions button")')
    for width, height, mobile in ((390, 844, True), (1440, 900, False)):
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
        p.call('Emulation.setTouchEmulationEnabled', enabled=mobile)
        p.wait(f'innerWidth === {width}')
        time.sleep(.3)
        press = p.tap if mobile else p.click
        press(fold_all)
        seen = p.js('''(() => {
          const box = document.querySelector('#browser-content').getBoundingClientRect(), all = [...document.querySelectorAll('.part-row')];
          return [document.querySelector('[data-twist-all]').getBoundingClientRect().top >= box.top, all.at(-1).getBoundingClientRect().bottom <= box.bottom];
        })()''')
        assert seen == [True, True] and tree()['open'] == 0, (width, seen)
        p.screenshot(ROOT / '.scratch' / f'e2e_example_folded_selected_{width}.png')
        press(fold_all)
        assert tree()['open'] == 8, tree()
    p.js('document.body.classList.contains("tree-open") && document.querySelector("#tree-toggle").click()')
    p.call('Emulation.setTouchEmulationEnabled', enabled=False)
    p.call('Emulation.clearDeviceMetricsOverride')
    p.wait('innerWidth === 1400')
    assert p.js('JSON.stringify(corecad.doc)') == kept and not call('get_state').get('can_undo'), 'a way of looking, not a change'
    assert p.js(f'localStorage.getItem("{KEY}")') is None
    step('one button folds all eight parts away so that the list needs no scrolling, and opens them again, at 1440 and 390 px')

    # ---- between two edges: Shift+click with the mouse, a button in the note with a finger (t1082)
    note = lambda: text('#context-note')
    chosen = lambda: len(call('get_selection')['selected'])
    corners = lambda: [p.js(f'corecad.screen([75, 10, {z}])') for z in (-47, -55)]  # the base plate's right end
    top, bottom = corners()
    p.click(*top)
    assert 'Shift-click' in note() and p.js('!document.querySelector("#context-note button")'), note()
    p.click(*bottom, modifiers=8)
    by_mouse = note()
    assert by_mouse.startswith('Between them: 8 mm'), by_mouse
    p.key('Escape')

    p.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=2, mobile=True)
    p.call('Emulation.setTouchEmulationEnabled', enabled=True, maxTouchPoints=5)
    p.wait('innerWidth === 390')
    time.sleep(.3)
    p.tap('[data-action="fit"]')
    time.sleep(.3)

    def tap(at):
        p.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=[dict(x=at[0], y=at[1])])
        p.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])

    button = '#context-note [data-action="measure-to"]'
    top, bottom = corners()
    tap(top)
    p.wait(f'!!document.querySelector({json.dumps(button)})', timeout=5)
    assert note() == 'Edge · 70 mm · Dimensions changes sizes.' + 'Measure to another', note()
    x, y, w, h = p.rect(button)
    assert h >= 40 and x >= 0 and x + w <= 390, (x, y, w, h)
    assert p.js(f'document.elementFromPoint({x + w / 2}, {y + h / 2}).dataset.action') == 'measure-to', 'nothing lies over it'
    p.screenshot(ROOT / '.scratch' / 'e2e_example_measure_1.png')
    p.tap(button)
    assert 'Tap another face or edge' in note() and text(button) == 'Cancel', note()
    p.screenshot(ROOT / '.scratch' / 'e2e_example_measure_2.png')
    tap((375, 640))                                      # beside the model: the first edge stays chosen
    tap(top)                                             # and the same edge again is no second one
    assert chosen() == 1 and text(button) == 'Cancel', note()
    # the model can be turned before the second tap
    p.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=[dict(x=200, y=640)])
    for i in range(1, 5):
        p.call('Input.dispatchTouchEvent', type='touchMove', touchPoints=[dict(x=200 + 5 * i, y=640)])
    p.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
    assert corners()[1] != bottom and text(button) == 'Cancel', 'turned, and still asking for the second'
    top, bottom = corners()
    tap(bottom)
    p.wait('document.querySelector("#context-note").textContent.startsWith("Between them")', timeout=5)
    assert note() == by_mouse and chosen() == 2, (note(), by_mouse)
    assert '8 mm' in [n['text'] for n in p.js('corecad.numbers')], 'the thickness stands on the model too'
    p.screenshot(ROOT / '.scratch' / 'e2e_example_measure_3.png')
    p.key('Escape')
    assert not note() and not chosen(), 'the distance goes with what it was between'
    # on a phone an open panel leaves the button room: it is a sheet under it (t1499); and a mouse can press what a finger brought up
    tap(top)
    p.tap('[data-action="sketch"]')
    p.wait('!document.querySelector("#panel").hidden', timeout=5)
    x, y, w, h = p.rect(button)
    assert y + h <= p.rect('#panel')[1], 'the panel lies over the button'
    p.screenshot(ROOT / '.scratch' / 'e2e_example_measure_4.png')
    p.key('Escape')
    tap(top)
    p.call('Emulation.setTouchEmulationEnabled', enabled=False)
    p.click(button)
    assert text(button) == 'Cancel' and 'Tap another' in note(), note()
    p.click(*bottom)
    assert note() == by_mouse and chosen() == 2, note()
    p.call('Emulation.setTouchEmulationEnabled', enabled=True, maxTouchPoints=5)
    # a tap by itself chooses one thing, as before; Cancel takes the question back; the button goes with its edge
    tap(bottom)
    assert chosen() == 1 and text(button) == 'Measure to another'
    p.tap(button)
    p.tap(button)
    assert text(button) == 'Measure to another'
    tap(top)
    assert chosen() == 1 and text(button) == 'Measure to another'
    p.tap(button)
    p.key('Escape')
    p.wait(f'!document.querySelector({json.dumps(button)})', timeout=5)
    assert not note() and not chosen()
    tap(bottom)
    assert chosen() == 1 and text(button) == 'Measure to another', 'nothing is left of the question that was put away'
    p.key('Escape')
    p.call('Emulation.setTouchEmulationEnabled', enabled=False)
    p.call('Emulation.clearDeviceMetricsOverride')
    p.wait('innerWidth === 1400')
    p.click('[data-action="fit"]')
    step('the thickness of a plate between two edges: with Shift+click, and with a finger at 390 px')

    # ---- Tab and Shift+Tab pass the tree while it is put away, and reach it when it is shown (t1056)
    in_tree = '!!document.activeElement.closest(".browser")'
    in_sight = '''(() => { const e = document.activeElement, r = e.getBoundingClientRect();
      return e === document.body || (r.right > 0 && r.left < innerWidth && getComputedStyle(e).visibility === 'visible'); })()'''

    def size(width, height=820, mobile=False):
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
        p.wait(f'innerWidth === {width}')
        # the page hears of its new width with the next frame it draws, which takes a while without a graphics card
        p.wait('document.querySelector(".browser").inert === (innerWidth <= 760 && !document.body.classList.contains("tree-open"))')
        time.sleep(.3)  # the drawer slides for 0.18 s

    def reaches(back=False):
        """Whether the tree gets the focus on the way between the bar above it and the model."""
        p.js('document.querySelector("%s").focus()' % ('#viewport canvas[tabindex]' if back else '#tree-toggle'))
        assert not p.js(in_tree)
        for _ in range(80):
            p.key('Tab', modifiers=8 if back else 0)
            assert p.js(in_sight), p.js('document.activeElement.outerHTML.slice(0, 200)')
            if p.js(in_tree):
                return True
            if p.js('document.activeElement.matches("%s")' % ('#tree-toggle' if back else '#viewport canvas[tabindex]')):
                return False
        raise AssertionError('Tab came neither to the tree nor past it')

    for width, height, mobile in ((700, 820, False), (390, 844, True)):
        size(width, height, mobile)
        assert not reaches() and not reaches(back=True), f'the closed tree takes the focus at {width} px'
        p.click('#tree-toggle')
        p.wait('document.querySelector(".browser").getBoundingClientRect().left >= 0')
        assert reaches() and reaches(back=True), f'the open tree cannot be reached at {width} px'
        p.js('document.querySelector("#tree-toggle").click()')  # closed with the focus still in it
        assert p.js('document.activeElement.id') == 'tree-toggle', p.js('document.activeElement.outerHTML.slice(0, 200)')
        p.js('document.querySelector("#viewport canvas[tabindex]").focus()')
        p.key('Tab', modifiers=8)  # before it has slid out
        assert not p.js(in_tree), 'the tree takes the focus while it slides out'
        time.sleep(.3)
        assert not reaches()
    size(1000)
    # No button for the drawer here: start from the canvas and come back.
    p.js('document.querySelector("#viewport canvas[tabindex]").focus()')
    for _ in range(80):
        p.key('Tab', modifiers=8)
        if p.js(in_tree):
            break
    assert p.js(in_tree), 'the tree beside the model can be reached in a wide window'
    size(700)
    assert p.js('document.activeElement.id') == 'tree-toggle', 'the window became narrow round the focus'
    p.js('document.activeElement.blur()')
    p.call('Emulation.clearDeviceMetricsOverride')
    p.wait('innerWidth > 1000')
    settle(.3)
    step('Tab passes the closed tree and reaches the open one; the focus is not lost when it is put away')

    first = doc['meta']['id']
    p.click('[data-action="close-example"]')
    assert not shown('#example-note')
    visit()
    p.wait(BUILT, timeout=120)
    assert shown('#example-note') and p.js('corecad.doc.meta.id') != first, 'the next visit has it again, as a project of its own'
    step('its note is put away by its ×; the next visit has the example again')

    # ---- New leaves it without asking: the empty project, whole, with the start screen
    p.click(fold_all)
    assert tree()['open'] == 0
    doc_first = p.js('corecad.doc.parts[0].id')
    p.click('[data-action="new"]')
    settle(0.3)
    assert p.js('!document.querySelector("#modal-root .modal")'), 'New asks nothing: there is nothing of the person\'s in the example'
    doc = p.js('corecad.doc')
    assert doc['meta']['name'] == 'Untitled' and not doc['parts'] and not doc['features'], doc['meta']
    assert shown('#welcome') and not shown('#example-note')
    assert p.js('corecad.looking.section') is None, 'the project after the example is not cut'
    p.click('[data-action="box"]')          # its part has the id of the engine's first
    p.wait('!!corecad.draft && !corecad.busy && !document.querySelector("#apply-feature").disabled', timeout=60)
    p.click('#apply-feature')
    settle(0.3)
    assert p.js('corecad.doc.parts[0].id') == doc_first, 'the same id'
    p.wait('!!document.querySelector("[data-twist]")')
    assert p.js('document.querySelector("[data-twist]").ariaExpanded') == 'true', 'what was folded in the last project is not folded in this one'
    call('undo')
    settle(0.3)
    assert p.js(f'localStorage.getItem("{KEY}")'), 'the empty project is the person\'s own, and kept'
    visit()
    settle()
    assert not p.js('corecad.doc.features.length') and shown('#welcome'), 'a browser that keeps a project does not get the example'
    step('New leaves the example without asking; the empty project is kept, and the example does not come back over it')

    # ---- New offers the example: it takes the place of the open project, and of what the browser kept of it
    new('example')
    as_it_comes()
    visit()
    as_it_comes()
    step('New offers the example: it opens as it does at a first visit, and the browser keeps no project then')

    # ---- changed, it is the person's project: kept, named, and asked about
    forget()
    visit()
    p.wait(BUILT, timeout=120)
    call('edit_joint', part='Crankshaft', value=120)
    settle(0.3)
    assert not shown('#example-note') and text('#save-state') == 'Saved in this browser', text('#save-state')
    assert p.js('document.title') == 'Engine — CoreCAD', p.js('document.title')
    assert p.js('corecad.looking.section'), 'it stays cut while it is looked at'
    visit()
    p.wait(BUILT, timeout=120)
    crank = next(x for x in p.js('corecad.doc.parts') if x['name'] == 'Crankshaft')
    assert crank['joint']['value'] == 120 and not shown('#example-note'), crank['joint']
    settle(0.5)
    box = [p.js(f'corecad.screen({json.dumps(c)})') for c in ([-75, -45, -55], [75, 45, -47], [0, 0, 151])]     # the base's corners, the plug's tip
    x0, y0, w, h = p.rect('#viewport')
    assert all(x0 < x < x0 + w and y0 < y < y0 + h for x, y in box), ('the kept project is seen whole when the page opens', box)
    new('cancel')
    assert next(x for x in p.js('corecad.doc.parts') if x['name'] == 'Crankshaft')['joint']['value'] == 120
    new('example')
    as_it_comes()
    step('the example changed is the person\'s project: kept in the browser; New asks before it is replaced, and has the example as it came')

    # ---- an agent that starts the user's own project
    forget()
    visit()
    p.wait(BUILT, timeout=120)
    got = call('new_document', name='Hook')
    assert got['project'] == 'Hook' and not got['parts'], got
    settle(0.3)
    assert p.js('corecad.looking.section') is None and not shown('#example-note')
    step('an agent\'s new_document leaves the example for an empty project, whole')

    # ---- where it does not come: a test, a link to a shared file, a browser without the file
    forget()
    visit('&test=1')
    settle()
    assert not p.js('corecad.doc.features.length') and shown('#welcome'), 'a test starts from the empty project'
    visit(mark='#shared=nothing')
    settle()
    assert not p.js('corecad.doc.features.length'), 'a link to a shared file is not opened over the example'
    p.console.clear()                                    # the link leads nowhere, and the page says so
    p.call('Network.enable')
    p.call('Network.setBlockedURLs', urls=['*engine.corecad*'])
    visit()
    settle()
    assert not p.js('corecad.doc.features.length') and shown('#welcome') and text('#save-state') == 'Local project'
    new('example')
    p.wait('document.querySelector("#toast").textContent.includes("could not be opened")', timeout=10)
    assert not p.js('corecad.doc.features.length') and shown('#welcome'), 'the project stays where the example cannot be had'
    p.call('Network.setBlockedURLs', urls=[])
    p.console.clear()                                    # the file that was kept from it
    step('no example in a test, with a link to a shared file, or without the file: the page starts on the empty project')

    forget()
    visit()
    p.wait(BUILT, timeout=120)

    # ---- show all hidden parts with one click in PARTS heading (t1134), at 1440 and 390 px
    show_all = '[data-action="show-all"]'
    parts = {x['name']: x['id'] for x in p.js('corecad.doc.parts')}
    assert not p.js(f'!!document.querySelector({json.dumps(show_all)})'), 'hidden when nothing is hidden'
    for width, height, mobile in ((1440, 900, False), (390, 844, True)):
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
        p.call('Emulation.setTouchEmulationEnabled', enabled=mobile)
        p.wait(f'innerWidth === {width}')
        if mobile:
            p.tap('#tree-toggle')
            p.wait('document.querySelector(".browser").getBoundingClientRect().left >= 0')
            time.sleep(.3)
        press = p.tap if mobile else p.click
        for name in ('Crankcase', 'Cylinder'):
            eye = f'[data-part-eye="{parts[name]}"]'
            p.js(f'document.querySelector({json.dumps(eye)}).scrollIntoView({{block: "center"}})')
            press(eye)
            settle(.3)
        p.wait(f'!!document.querySelector({json.dumps(show_all)}) && corecad.scene.length === 6')
        p.js(f'document.querySelector({json.dumps(show_all)}).scrollIntoView({{block: "nearest"}})')
        assert p.js(f'(() => {{ const b = document.querySelector({json.dumps(show_all)}); return b.title === "Show all hidden parts" && b.ariaLabel === b.title; }})()')
        if mobile:
            sx, sy, sw, sh = p.rect(show_all)
            fx, _, fw, _ = p.rect(fold_all)
            nx = p.rect('.group-title [data-action="new-part"]')[0]
            assert sw >= 32 and sh >= 32 and sx + sw <= fx and fx + fw <= nx, (sx, sw, fx, fw, nx)
        p.screenshot(ROOT / '.scratch' / f'e2e_example_show_all_{width}.png')
        press(show_all)
        p.wait(f'!document.querySelector({json.dumps(show_all)}) && corecad.scene.length === 8')
        p.key('z', modifiers=2)
        p.wait(f'!!document.querySelector({json.dumps(show_all)}) && corecad.scene.length === 6')
        assert all(p.js(f'corecad.doc.parts.find(x => x.id === {json.dumps(parts[n])}).hidden') for n in ('Crankcase', 'Cylinder'))
        if mobile:
            press(show_all)
            p.wait(f'!document.querySelector({json.dumps(show_all)}) && corecad.scene.length === 8')
            p.tap('#tree-toggle')
            p.wait('!document.body.classList.contains("tree-open")')
        else:
            p.js(f'document.querySelector({json.dumps(show_all)}).focus()')
            p.key('Enter')
            p.wait(f'!document.querySelector({json.dumps(show_all)}) && corecad.scene.length === 8')
            assert p.js('document.activeElement.matches("[data-twist-all]")'), 'focus stays in PARTS heading'
            p.js('document.activeElement.blur()')
    p.call('Emulation.setTouchEmulationEnabled', enabled=False)
    p.call('Emulation.clearDeviceMetricsOverride')
    p.wait('innerWidth === 1400')
    step('one click in PARTS heading shows all hidden parts in one undoable step, at 1440 and 390 px')

    # ---- scroll shadows and Tab focus clearance on .app-actions and .viewbar at 390 px (t1145)
    def png_pixels(path):
        data = Path(path).read_bytes()
        assert data[:8] == b'\x89PNG\r\n\x1a\n'
        pos, w = 8, 0
        h = bpp = 0
        idat = bytearray()
        while pos < len(data):
            n = struct.unpack('>I', data[pos:pos + 4])[0]
            kind = data[pos + 4:pos + 8]
            chunk = data[pos + 8:pos + 8 + n]
            pos += 12 + n
            if kind == b'IHDR':
                w, h, depth, ctype = struct.unpack('>IIBB', chunk[:10])
                assert depth == 8 and ctype in (2, 6), (depth, ctype)
                bpp = 3 if ctype == 2 else 4
            elif kind == b'IDAT':
                idat.extend(chunk)
        raw = zlib.decompress(bytes(idat))
        stride = w * bpp
        rows = []
        prev = bytearray(stride)
        for y in range(h):
            off = y * (stride + 1)
            flt, line = raw[off], bytearray(raw[off + 1:off + 1 + stride])
            if flt == 1:
                for i in range(bpp, stride):
                    line[i] = (line[i] + line[i - bpp]) & 255
            elif flt == 2:
                for i in range(stride):
                    line[i] = (line[i] + prev[i]) & 255
            elif flt == 3:
                for i in range(stride):
                    a = line[i - bpp] if i >= bpp else 0
                    line[i] = (line[i] + ((a + prev[i]) >> 1)) & 255
            elif flt == 4:
                for i in range(stride):
                    a = line[i - bpp] if i >= bpp else 0
                    b = prev[i]
                    c = prev[i - bpp] if i >= bpp else 0
                    p0 = a + b - c
                    pa, pb, pc = abs(p0 - a), abs(p0 - b), abs(p0 - c)
                    pr = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
                    line[i] = (line[i] + pr) & 255
            rows.append(line)
            prev = line
        return lambda x, y: (0.299 * rows[y][x * bpp] + 0.587 * rows[y][x * bpp + 1] + 0.114 * rows[y][x * bpp + 2])

    p.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=1, mobile=True)
    p.wait('innerWidth === 390 && innerHeight === 844')
    time.sleep(.2)
    assert p.js('document.documentElement.scrollWidth <= innerWidth')
    for sel in ('.app-actions', '.viewbar'):
        meta = p.js(f'''(() => {{
          const e = document.querySelector({json.dumps(sel)}), cs = getComputedStyle(e);
          return {{ overflow: e.scrollWidth - e.clientWidth, attach: cs.backgroundAttachment }};
        }})()''')
        assert meta['overflow'] > 50 and meta['attach'].startswith('local, local, scroll, scroll'), (sel, meta)

    for theme in ('light', 'dark'):
        p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': theme}])
        time.sleep(.15)
        samples = {}
        for pos, frac in (('start', 0.0), ('end', 1.0)):
            p.js(f'''(() => {{
              for (const s of ['.app-actions', '.viewbar']) {{
                const e = document.querySelector(s);
                e.scrollLeft = Math.round((e.scrollWidth - e.clientWidth) * {frac});
              }}
            }})()''')
            time.sleep(.1)
            shot = ROOT / '.scratch' / f'e2e_example_shadows_{theme}_{pos}.png'
            p.screenshot(shot)
            luma = png_pixels(shot)
            for sel, dy in (('.app-actions', 4), ('.viewbar', 3)):
                x, y, w, h = p.rect(sel)
                sy = int(y) + dy
                samples[(sel, pos)] = (luma(int(x) + 4, sy), luma(int(x + w / 2), sy), luma(int(x + w) - 5, sy))
        for sel in ('.app-actions', '.viewbar'):
            sl_l, sl_m, sl_r = samples[(sel, 'start')]
            el_l, el_m, el_r = samples[(sel, 'end')]
            assert el_r - sl_r >= 10, (theme, sel, 'right shadow missing at start or stuck at end', samples[(sel, 'start')], samples[(sel, 'end')])
            assert sl_l - el_l >= 10, (theme, sel, 'left shadow missing at end or stuck at start', samples[(sel, 'start')], samples[(sel, 'end')])
            assert abs(el_m - el_r) <= 4, (theme, sel, 'right shadow did not clear at end', samples[(sel, 'end')])
            assert abs(sl_m - sl_l) <= 5, (theme, sel, 'left shadow did not clear at start', samples[(sel, 'start')])
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'light'}])
    time.sleep(.1)

    for sel, start_sel, backwards in (
        ('.app-actions', '#tree-toggle', False),
        ('.app-actions', '#tools button', True),
        ('.viewbar', '.viewbar button[data-view="home"]', False),
        ('.viewbar', '#sectionbar button', True),
    ):
        p.js(f'document.querySelector({json.dumps(sel)}).scrollLeft = {0 if not backwards else 9999};'
             f'document.querySelector({json.dumps(start_sel)}).focus();')
        seen = 0
        for _ in range(25):
            p.key('Tab', modifiers=8 if backwards else 0)
            info = p.js(f'''(() => {{
              const c = document.querySelector({json.dumps(sel)}), e = document.activeElement;
              if (!c.contains(e)) return null;
              const cr = c.getBoundingClientRect(), r = e.getBoundingClientRect();
              return {{
                sl: Math.round(c.scrollLeft), max: Math.round(c.scrollWidth - c.clientWidth),
                leftGap: Math.round(r.left - cr.left), rightGap: Math.round(cr.right - r.right),
                docOverflow: document.documentElement.scrollWidth - innerWidth,
              }};
            }})()''')
            if info:
                seen += 1
                assert info['docOverflow'] <= 0, (sel, info)
                assert info['leftGap'] >= (20 if info['sl'] > 1 else 0), (sel, backwards, info)
                assert info['rightGap'] >= (20 if info['sl'] < info['max'] - 1 else 0), (sel, backwards, info)
            elif seen:
                break
        assert seen >= 8, (sel, backwards, seen)

    # Scrolled-to buttons at the far end stay clickable without horizontal page scroll
    p.js('for (const s of [".app-actions", ".viewbar"]) { const e = document.querySelector(s); e.scrollLeft = e.scrollWidth; }')
    p.click('#joints')
    p.wait('document.querySelector("#joints").classList.contains("on")', timeout=5)
    p.click('#joints')
    p.wait('!document.querySelector("#joints").classList.contains("on")', timeout=5)
    p.click('[data-action="help"]')
    p.wait('!!document.querySelector("#modal-root .modal")', timeout=5)
    p.key('Escape')
    p.wait('!document.querySelector("#modal-root .modal")', timeout=5)
    assert p.js('document.documentElement.scrollWidth <= innerWidth')
    p.call('Emulation.clearDeviceMetricsOverride')
    p.wait('innerWidth === 1400')
    step('scroll shadows on .app-actions and .viewbar show in light and dark at 390 px, vanish at ends, and Tab keeps focus clear')

    # ---- left sidebar scrolls cleanly above the status bar on short screens when a part is selected (t1125)
    p.js('[...document.querySelectorAll(".part-row")].find(r => r.textContent.includes("Crankshaft")).querySelector(".tree-name").click()')
    p.wait('!!document.querySelector("#browser-actions [data-action=export-part]")', timeout=5)
    for width, height, mobile, drawer, min_tree in (
        (844, 390, True, False, 90),
        (568, 320, True, True, 70),
        (844, 500, False, False, 90),
    ):
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
        p.wait(f'innerWidth === {width} && innerHeight === {height}')
        if drawer:
            p.click('#tree-toggle')
            p.wait('document.querySelector(".browser").getBoundingClientRect().left >= 0')
            time.sleep(.25)
        else:
            time.sleep(.15)
        p.js('document.querySelector(".browser").scrollTop = 0')
        top_info = p.js('''(() => {
          const b = document.querySelector('.browser'),
                c = document.getElementById('browser-content'),
                s = document.querySelector('.statusbar'),
                st = document.getElementById('status');
          const br = b.getBoundingClientRect(), cr = c.getBoundingClientRect(),
                sr = s.getBoundingClientRect(), str = st.getBoundingClientRect();
          const onStatus = document.elementFromPoint(str.left + 8, str.top + str.height / 2);
          return {
            browserBottom: Math.round(br.bottom), statusTop: Math.round(sr.top),
            contentHeight: Math.round(cr.height),
            scrolls: b.scrollHeight > b.clientHeight,
            hOverflow: b.scrollWidth - b.clientWidth,
            docOverflow: document.documentElement.scrollWidth - innerWidth,
            statusClear: !!(onStatus && s.contains(onStatus)),
          };
        })()''')
        assert top_info['browserBottom'] <= top_info['statusTop'] + 1, (width, height, top_info)
        assert top_info['contentHeight'] >= min_tree, (width, height, top_info)
        assert top_info['scrolls'] and top_info['hOverflow'] <= 0 and top_info['docOverflow'] <= 0, (width, height, top_info)
        assert top_info['statusClear'], (width, height, top_info)
        p.js('(() => { const b = document.querySelector(".browser"); b.scrollTop = b.scrollHeight; })()')
        time.sleep(.1)
        bot_info = p.js('''(() => {
          const b = document.querySelector('.browser'),
                s = document.querySelector('.statusbar'),
                st = document.getElementById('status'),
                br = b.getBoundingClientRect(),
                sr = s.getBoundingClientRect(),
                str = st.getBoundingClientRect();
          const onStatus = document.elementFromPoint(str.left + 8, str.top + str.height / 2);
          const check = (sel) => {
            const e = document.querySelector(sel), r = e.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return { inside: r.top >= br.top - 1 && r.bottom <= br.bottom + 1 && r.bottom <= sr.top + 1, hit: hit === e };
          };
          return {
            statusClear: !!(onStatus && s.contains(onStatus)),
            exportBtn: check('#browser-actions [data-action="export-part"]'),
            deleteBtn: check('#browser-actions [data-action="delete-part"]'),
          };
        })()''')
        assert bot_info['statusClear'] and bot_info['exportBtn'] == {'inside': True, 'hit': True} and bot_info['deleteBtn'] == {'inside': True, 'hit': True}, (width, height, bot_info)
        if width == 844 and height == 390:
            # Keyboard Tab scrolls Export and Delete into sight inside .browser without hitting .statusbar
            p.js('document.querySelector(".browser").scrollTop = 0; document.querySelector("#browser-actions button").focus();')
            reached = False
            for _ in range(15):
                p.key('Tab')
                if p.js('document.activeElement.matches("#browser-actions [data-action=delete-part]")'):
                    reached = True
                    break
            assert reached, 'Tab did not reach Delete in #browser-actions at 844x390'
            tab_hit = p.js('''(() => {
              const e = document.activeElement, r = e.getBoundingClientRect(),
                    b = document.querySelector('.browser').getBoundingClientRect(),
                    s = document.querySelector('.statusbar').getBoundingClientRect();
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              return r.top >= b.top - 1 && r.bottom <= Math.min(b.bottom, s.top) + 1 && hit === e;
            })()''')
            assert tab_hit, 'focused Delete button not cleanly inside .browser above .statusbar'
            p.js('document.activeElement.blur()')
        if drawer:
            p.click('#tree-toggle')
            p.wait('!document.body.classList.contains("tree-open")')
    # Double-clicking a part with shorter actions while .browser is scrolled down must still hit that part (t1125)
    p.js('document.querySelector(".browser").scrollTop = 0; document.querySelector("[data-twist-all]").scrollIntoView({block: "center"});')
    p.click(fold_all)
    assert tree()['open'] == 0
    for width, height, outer_scroll in ((844, 500, 110), (844, 390, 70)):
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=False)
        p.wait(f'innerWidth === {width} && innerHeight === {height}')
        time.sleep(.15)
        p.js('[...document.querySelectorAll(".part-row")].find(r => r.textContent.includes("Crankshaft")).querySelector(".tree-name").click()')
        p.wait('!!document.querySelector("#browser-actions .joint-row")', timeout=5)
        p.js(f'''(() => {{
          const b = document.querySelector('.browser'),
                c = document.getElementById('browser-content'),
                sp = [...document.querySelectorAll('.part-row')].find(r => r.textContent.includes('Spark plug'));
          b.scrollTop = {outer_scroll};
          c.scrollTop += sp.getBoundingClientRect().bottom - c.getBoundingClientRect().bottom;
        }})()''')
        time.sleep(.1)
        hit = p.js('''(() => {
          const sp = [...document.querySelectorAll('.part-row')].find(r => r.textContent.includes('Spark plug')),
                r = sp.querySelector('.tree-name').getBoundingClientRect(),
                x = r.left + r.width / 2, y = r.top + r.height / 2,
                on = document.elementFromPoint(x, y);
          return { x, y, ok: !!(on && sp.contains(on)) };
        })()''')
        assert hit['ok'], (width, height, hit)
        p.click(hit['x'], hit['y'], count=2)
        p.wait('!document.getElementById("panel").hidden', timeout=5)
        moved = p.js('document.querySelector("#panel h2").textContent.trim()')
        assert moved == 'Spark plug', (width, height, moved)
        assert p.js('!!document.querySelector(".browser > .browser-room")'), 'temporary room held outer scroll steady'
        p.key('Escape')
        p.wait('document.getElementById("panel").hidden', timeout=5)
        # Scrolling .browser back to top removes the temporary room cleanly
        p.js('document.querySelector(".browser").scrollTop = 0')
        p.wait('!document.querySelector(".browser > .browser-room")', timeout=5)
    p.js('document.querySelector(".browser").scrollTop = 0; document.querySelector("[data-twist-all]").scrollIntoView({block: "center"});')
    p.click(fold_all)
    assert tree()['open'] == 8
    p.key('Escape')
    p.call('Emulation.clearDeviceMetricsOverride')
    p.wait('innerWidth === 1400')
    step('left sidebar scrolls cleanly above the status bar with a selected part at 844×390, 568×320 and 844×500, and double-click holds steady while scrolled')

    # ---- selected part/group outer dimensions (X × Y × Z mm) in #browser-actions (t1177)
    def pick_part(name):
        p.js(f'''(() => {{
          const row = [...document.querySelectorAll('.part-row')].find(r => r.querySelector('.tree-name')?.textContent.trim() === {json.dumps(name)});
          row.scrollIntoView({{block: 'center'}});
          row.querySelector('.tree-name').click();
        }})()''')
        p.wait('!!document.querySelector("#browser-actions [data-action=move-part]")', timeout=5)

    def size_info():
        return p.js('''(() => {
          const el = document.querySelector('#browser-actions .part-size');
          if (!el) return null;
          const r = el.getBoundingClientRect(),
                btn = document.querySelector('#browser-actions button')?.getBoundingClientRect(),
                b = document.querySelector('.browser');
          return {
            text: el.textContent.trim(),
            height: Math.round(r.height),
            aboveButtons: !btn || r.bottom <= btn.top + 1,
            hOverflow: b.scrollWidth - b.clientWidth,
            singleLine: el.scrollWidth <= el.clientWidth + 1 && r.height <= 22,
          };
        })()''')

    pick_part('Base')
    base_sz = size_info()
    assert base_sz == {'text': '150 × 90 × 8 mm', 'height': base_sz['height'], 'aboveButtons': True, 'hOverflow': 0, 'singleLine': True}, base_sz
    # Selecting a feature hides the part size line
    p.js('document.querySelector("[data-feature]").click()')
    p.wait('!!document.querySelector("#browser-actions [data-action=edit-feature]")', timeout=5)
    assert size_info() is None, 'feature actions must not show .part-size'

    # Rotated parts keep exact local dimensions (not an inflated box-of-a-rotated-box),
    # tilted children use tight mesh bounds, and Show alone measures only the part itself.
    pick_part('Flywheel')
    assert size_info()['text'] == '100 × 14 × 100 mm', size_info()
    pick_part('Rod')
    assert size_info()['text'] == '28 × 10 × 93 mm', size_info()
    pick_part('Piston')
    piston_with = size_info()
    assert piston_with['text'] == '47.38 × 39.2 × 106.6 mm', piston_with
    p.click('#browser-actions [data-action="alone"]')
    p.wait('!!document.querySelector("#browser-actions [data-action=alone-off]")', timeout=5)
    piston_alone = size_info()
    assert piston_alone['text'] != piston_with['text'] and piston_alone['singleLine'], (piston_with, piston_alone)
    p.click('#browser-actions [data-action="alone-off"]')
    p.wait('!!document.querySelector("#browser-actions [data-action=alone]")', timeout=5)
    assert size_info()['text'] == piston_with['text']

    pick_part('Crankshaft')
    crank_with = size_info()
    assert crank_with['text'] == '100 × 104 × 100 mm' and crank_with['aboveButtons'] and crank_with['singleLine'], crank_with
    call('edit_joint', part='Crankshaft', value=80)
    settle(.2)
    assert size_info()['text'] == '100 × 104 × 100 mm', 'turning Crankshaft must not inflate its outer dimensions'
    pick_part('Flywheel')
    assert size_info()['text'] == '100 × 14 × 100 mm', 'turning Crankshaft must not inflate Flywheel dimensions'
    call('undo')
    settle(.2)
    pick_part('Crankshaft')
    p.click('#browser-actions [data-action="alone"]')
    p.wait('!!document.querySelector("#browser-actions [data-action=alone-off]")', timeout=5)
    crank_alone = size_info()
    assert crank_alone and crank_alone['text'] != crank_with['text'] and crank_alone['singleLine'], (crank_with, crank_alone)
    p.click('#browser-actions [data-action="alone-off"]')
    p.wait('!!document.querySelector("#browser-actions [data-action=alone]")', timeout=5)
    assert size_info()['text'] == crank_with['text']

    # Light & dark visual/layout check at desktop, 390×844 drawer and 844×390 short landscape
    pick_part('Base')
    for theme in ('light', 'dark'):
        p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': theme}])
        for width, height, mobile, drawer in ((1400, 900, False, False), (390, 844, True, True), (844, 390, True, False)):
            p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
            p.wait(f'innerWidth === {width} && innerHeight === {height}')
            if drawer:
                p.click('#tree-toggle')
                p.wait('document.querySelector(".browser").getBoundingClientRect().left >= 0')
                time.sleep(.2)
            else:
                time.sleep(.15)
            info = size_info()
            assert info and info['text'] == '150 × 90 × 8 mm' and info['singleLine'] and info['aboveButtons'] and info['hOverflow'] <= 0, (theme, width, height, info)
            p.screenshot(ROOT / '.scratch' / f'e2e_example_size_{theme}_{width}x{height}.png')
            if drawer:
                p.click('#tree-toggle')
                p.wait('!document.body.classList.contains("tree-open")')
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'light'}])
    p.call('Emulation.clearDeviceMetricsOverride')
    p.wait('innerWidth === 1400')

    # Empty part/group hidden; updates on dimension change, named number change, and grouped parts
    call('new_document', name='Sizes')
    settle(.2)
    empty_part = call('add_part')['part']
    empty_group = call('add_group')['part']
    settle(.2)
    pick_part(empty_part['name'])
    assert size_info() is None, 'empty part has no solid so .part-size is hidden'
    pick_part(empty_group['name'])
    assert size_info() is None, 'empty group has no solid so .part-size is hidden'

    call('set_number', name='w', value=40)
    sk = call('add_sketch', plane='XY', part=empty_part['id'])
    call('add_to_sketch', sketch=sk['id'], shapes=[{'type': 'rectangle', 'corner': [0, 0], 'width': 40, 'height': 30}])
    w_dim = next(d['id'] for d in call('get_sketch', sketch=sk['id'])['dimensions'] if d['type'] == 'horizontal distance')
    call('set_dimension', sketch=sk['id'], dimension=w_dim, value='w')
    ex = call('extrude', sketch=sk['id'], distance=12)
    settle(.3)
    pick_part(empty_part['name'])
    p.wait('document.querySelector("#browser-actions .part-size")?.textContent.trim() === "40 × 30 × 12 mm"', timeout=10)
    call('edit_feature', id=ex['id'], distance=28.5)
    settle(.3)
    pick_part(empty_part['name'])
    p.wait('document.querySelector("#browser-actions .part-size")?.textContent.trim() === "40 × 30 × 28.5 mm"', timeout=10)
    # Named number edit keeps the part selected and updates .part-size in place
    call('set_number', name='w', value=84)
    settle(.3)
    p.wait('document.querySelector("#browser-actions .part-size")?.textContent.trim() === "84 × 30 × 28.5 mm"', timeout=10)
    # Inline edit in NUMBERS also updates .part-size in place while the part stays selected
    p.click('[data-number="w"]')
    p.wait('!!document.querySelector(".number-input")', timeout=5)
    p.key('a', modifiers=2)
    p.type('92')
    p.key('Enter')
    settle(.3)
    p.wait('document.querySelector("#browser-actions .part-size")?.textContent.trim() === "92 × 30 × 28.5 mm"', timeout=10)

    second = call('add_part')['part']
    sk2 = call('add_sketch', plane='XY', part=second['id'])
    call('add_to_sketch', sketch=sk2['id'], shapes=[{'type': 'rectangle', 'corner': [0, 0], 'width': 20, 'height': 62}])
    call('extrude', sketch=sk2['id'], distance=10)
    call('move_part', part=second['id'], position=[80, 0, 0])
    call('move_part', part=empty_part['id'], parent=empty_group['id'])
    call('move_part', part=second['id'], parent=empty_group['id'])
    settle(.3)
    pick_part(empty_group['name'])
    p.wait('document.querySelector("#browser-actions .part-size")?.textContent.trim() === "100 × 62 × 28.5 mm"', timeout=10)
    grp_sz = size_info()
    assert grp_sz and grp_sz['singleLine'] and grp_sz['aboveButtons'] and grp_sz['hOverflow'] <= 0, grp_sz

    # A cylinder rotated 45° keeps exact local dimensions; wide sizes fit at 844×390 without clipping
    cyl = call('add_part')['part']
    skc = call('add_sketch', plane='XY', part=cyl['id'])
    call('add_to_sketch', sketch=skc['id'], shapes=[{'type': 'circle', 'center': [0, 0], 'diameter': 40}])
    call('extrude', sketch=skc['id'], distance=10)
    call('move_part', part=cyl['id'], rotation=[0, 0, 45])
    settle(.3)
    pick_part(cyl['name'])
    p.wait('document.querySelector("#browser-actions .part-size")?.textContent.trim() === "40 × 40 × 10 mm"', timeout=10)
    p.call('Emulation.setDeviceMetricsOverride', width=844, height=390, deviceScaleFactor=1, mobile=True)
    p.wait('innerWidth === 844 && innerHeight === 390')
    time.sleep(.15)
    wide_fits = p.js('''(() => {
      const el = document.querySelector('#browser-actions .part-size'), orig = el.textContent;
      el.textContent = '1234.5 × 1234.5 × 1234.5 mm';
      const ok = el.scrollWidth <= el.clientWidth + 1;
      el.textContent = orig;
      return ok;
    })()''')
    assert wide_fits, '27-char outer dimensions clipped at 844×390'
    p.call('Emulation.clearDeviceMetricsOverride')
    p.wait('innerWidth === 1400')
    step('selected part and group outer dimensions (X × Y × Z mm) display cleanly, hide when empty, stay exact when rotated, and update with dimensions, named numbers and Show alone')

    # ---- Properties & mass dialog, clickable #metrics, per-part breakdown and .part-mass (t1198)
    call('new_document', name='MassCheck')
    settle(.2)
    # Empty project shows 0 bodies and opens clean empty-state dialog
    p.wait('document.getElementById("metrics")?.textContent.trim() === "0 bodies · 0 cm³"', timeout=5)
    p.click('#metrics')
    p.wait('document.querySelector("#modal-root .modal h2")?.textContent === "Properties & mass"', timeout=5)
    assert p.js('!!document.querySelector("#modal-root .props-empty")'), 'empty project must show empty state in Properties & mass'
    p.key('Escape')
    p.wait('!document.querySelector("#modal-root .modal")', timeout=5)

    # Known geometry: 20×10×10 (2 cm³, 10 cm²) + 10×10×10 (1 cm³, 6 cm²) in a group, plus hidden 50×50×50
    part_a = call('add_part')['part']
    call('edit_part', part=part_a['id'], name='Block A')
    sk_a = call('add_sketch', plane='XY', part=part_a['id'])
    call('add_to_sketch', sketch=sk_a['id'], shapes=[{'type': 'rectangle', 'corner': [0, 0], 'width': 20, 'height': 10}])
    call('extrude', sketch=sk_a['id'], distance=10)
    part_b = call('add_part')['part']
    call('edit_part', part=part_b['id'], name='Block B')
    sk_b = call('add_sketch', plane='XY', part=part_b['id'])
    call('add_to_sketch', sketch=sk_b['id'], shapes=[{'type': 'rectangle', 'corner': [0, 0], 'width': 10, 'height': 10}])
    call('extrude', sketch=sk_b['id'], distance=10)
    call('move_part', part=part_b['id'], position=[30, 0, 0])
    part_h = call('add_part')['part']
    call('edit_part', part=part_h['id'], name='Hidden Block')
    sk_h = call('add_sketch', plane='XY', part=part_h['id'])
    call('add_to_sketch', sketch=sk_h['id'], shapes=[{'type': 'rectangle', 'corner': [0, 0], 'width': 50, 'height': 50}])
    call('extrude', sketch=sk_h['id'], distance=50)
    call('edit_part', part=part_h['id'], hidden=True)
    grp_m = call('add_group')['part']
    call('edit_part', part=grp_m['id'], name='Assembly')
    call('move_part', part=part_a['id'], parent=grp_m['id'])
    call('move_part', part=part_b['id'], parent=grp_m['id'])
    call('move_part', part=part_h['id'], parent=grp_m['id'])
    settle(.4)

    # Status bar shows visible solids in cm³ and default PLA mass (3 cm³ * 1.24 = 3.72 g)
    # Group with hidden child excludes the hidden child in both sidebar .part-mass and dialog
    p.wait('document.getElementById("metrics")?.textContent.trim() === "2 bodies · 3 cm³ · 3.72 g"', timeout=10)
    pick_part('Block A')
    assert p.js('document.querySelector("#browser-actions .part-mass")?.textContent.trim()') == '2 cm³ · 2.48 g (PLA)'
    pick_part('Hidden Block')
    assert p.js('document.querySelector("#browser-actions .part-mass") === null'), 'hidden part must omit .part-mass'
    pick_part('Assembly')
    assert p.js('document.querySelector("#browser-actions .part-mass")?.textContent.trim()') == '3 cm³ · 3.72 g (PLA)'

    # Open Properties & mass via #metrics button
    p.click('#metrics')
    p.wait('document.querySelector("#modal-root .modal h2")?.textContent === "Properties & mass"', timeout=5)
    props_pla = p.js('''(() => ({
      volCm3: document.querySelector('[data-prop="volume-cm3"]')?.textContent.trim(),
      volMm3: document.querySelector('[data-prop="volume-mm3"]')?.textContent.trim(),
      areaCm2: document.querySelector('[data-prop="area-cm2"]')?.textContent.trim(),
      mass: document.querySelector('[data-prop="mass"]')?.textContent.trim(),
      bbox: document.querySelector('[data-prop="bbox"]')?.textContent.trim(),
      densityHidden: document.getElementById('prop-density-wrap')?.hidden,
      rows: [...document.querySelectorAll('.props-table tbody tr')].map(tr => ({
        part: tr.querySelector('.props-part-name')?.textContent.trim(),
        group: tr.classList.contains('props-group-row'),
        cells: [...tr.querySelectorAll('.props-num')].map(td => td.textContent.trim()),
      })),
    }))()''')
    assert props_pla == {
        'volCm3': '3 cm³',
        'volMm3': '3000 mm³',
        'areaCm2': '16 cm²',
        'mass': '3.72 g',
        'bbox': '40 × 10 × 10 mm',
        'densityHidden': True,
        'rows': [
            {'part': 'Assembly', 'group': True, 'cells': ['3 cm³', '16 cm²', '3.72 g']},
            {'part': 'Block A', 'group': False, 'cells': ['2 cm³', '10 cm²', '2.48 g']},
            {'part': 'Block B', 'group': False, 'cells': ['1 cm³', '6 cm²', '1.24 g']},
        ],
    }, props_pla

    # Switch material to Aluminium (2.70) and Brass (8.50); mass updates in dialog, statusbar and sidebar
    p.js('''(() => {
      const s = document.getElementById('prop-material');
      s.value = 'aluminium';
      s.dispatchEvent(new Event('change', { bubbles: true }));
    })()''')
    assert p.js('document.querySelector("[data-prop=mass]")?.textContent.trim()') == '8.1 g'
    assert p.js('document.getElementById("metrics")?.textContent.trim()') == '2 bodies · 3 cm³ · 8.1 g'
    assert p.js('document.querySelector("#browser-actions .part-mass")?.textContent.trim()') == '3 cm³ · 8.1 g (Aluminium)'

    # Switch to Custom density, test range validation (0.0004 and 5000) and 3-decimal display (1.245)
    p.js('''(() => {
      const s = document.getElementById('prop-material');
      s.value = 'custom';
      s.dispatchEvent(new Event('change', { bubbles: true }));
    })()''')
    assert p.js('!document.getElementById("prop-density-wrap").hidden'), 'custom density field must show for custom material'
    for bad in ('-2', '0.0004', '5000'):
        p.js(f'''(() => {{
          const i = document.getElementById('prop-density');
          i.value = {json.dumps(bad)};
          i.dispatchEvent(new Event('input', {{ bubbles: true }}));
        }})()''')
        assert p.js('!document.getElementById("prop-density-error").hidden && document.getElementById("prop-density-error").textContent.includes("0.001") && document.getElementById("prop-density-error").textContent.includes("1000")'), bad
    p.js('''(() => {
      const i = document.getElementById('prop-density');
      i.value = '1.246';
      i.dispatchEvent(new Event('input', { bubbles: true }));
    })()''')
    assert p.js('document.getElementById("prop-density-error").hidden')
    assert p.js('document.querySelector("[data-prop=mass-note]")?.textContent.includes("1.246 g/cm³")')
    assert p.js('document.querySelector("[data-prop=mass]")?.textContent.trim()') == '3.74 g'
    assert p.js('document.querySelector("#browser-actions .part-mass")?.textContent.trim()') == '3 cm³ · 3.74 g (Custom)'

    # Unrelated store update (description edit) keeps focused part button node & focus intact
    p.js(f'window.__btnBefore = document.querySelector("[data-modal=pick-{part_b["id"]}]"); window.__btnBefore.focus();')
    call('edit_part', part=part_a['id'], description='Only metadata changed')
    settle(.15)
    assert p.js('document.activeElement === window.__btnBefore && document.querySelector("[data-modal=pick-' + part_b['id'] + ']") === window.__btnBefore'), 'unrelated store update must not replace DOM or drop focus'

    # Switch to Steel (7.85 g/cm³ -> 23.55 g), click Block B in breakdown to select it in tree & update #context-note
    p.js('''(() => {
      const s = document.getElementById('prop-material');
      s.value = 'steel';
      s.dispatchEvent(new Event('change', { bubbles: true }));
    })()''')
    assert p.js('document.querySelector("[data-prop=mass]")?.textContent.trim()') == '23.55 g'
    p.js('document.getElementById("context-note").textContent = "stale note"')
    p.click(f'[data-modal="pick-{part_b["id"]}"]')
    p.wait('!document.querySelector("#modal-root .modal")', timeout=5)
    assert p.js('document.querySelector(".part-row.selected .tree-name")?.textContent.trim()') == 'Block B'
    assert p.js('document.getElementById("context-note")?.textContent.includes("Part selected")'), 'picking part in dialog must update #context-note'
    assert p.js('document.querySelector("#browser-actions .part-mass")?.textContent.trim()') == '1 cm³ · 7.85 g (Steel)'

    # Reload persists chosen material in localStorage
    p.call('Page.reload')
    p.wait('window.corecad && document.getElementById("status")?.textContent === "Ready"', timeout=30)
    p.wait('document.getElementById("metrics")?.textContent.trim() === "2 bodies · 3 cm³ · 23.55 g"', timeout=10)
    # Reset material back to default PLA before engine visual/responsive checks
    p.click('#metrics')
    p.wait('!!document.getElementById("prop-material")', timeout=5)
    assert p.js('document.getElementById("prop-material").value') == 'steel'
    p.js('''(() => {
      const s = document.getElementById('prop-material');
      s.value = 'pla';
      s.dispatchEvent(new Event('change', { bubbles: true }));
    })()''')
    p.key('Escape')
    p.wait('!document.querySelector("#modal-root .modal")', timeout=5)

    # Re-open example engine to check 8-part breakdown, Show alone, and desktop/mobile light & dark layouts
    p.click('[data-action="new"]')
    p.wait('!!document.querySelector("[data-modal=example]")', timeout=5)
    p.click('[data-modal="example"]')
    p.wait('document.querySelectorAll(".part-row").length === 8 && document.getElementById("status")?.textContent === "Ready"', timeout=30)
    settle(.3)
    if p.js('!document.getElementById("example-note").hidden'):
        p.click('[data-action="close-example"]')

    # Show alone scopes Properties & mass to the single shown part (no multi-part table)
    pick_part('Base')
    p.click('#browser-actions [data-action="alone"]')
    p.wait('!!document.querySelector("#browser-actions [data-action=alone-off]")', timeout=5)
    p.click('#metrics')
    p.wait('document.querySelector("#modal-root .modal h2")?.textContent === "Properties & mass"', timeout=5)
    assert p.js('document.querySelector(".props-note")?.textContent.includes("Base")')
    assert p.js('!document.querySelector(".props-table")'), 'single visible part must not show breakdown table'
    p.key('Escape')
    p.wait('!document.querySelector("#modal-root .modal")', timeout=5)
    p.click('#browser-actions [data-action="alone-off"]')
    p.wait('!!document.querySelector("#browser-actions [data-action=alone]")', timeout=5)

    # Responsive & theme layout verification: desktop 1440×900, mobile 390×844, landscape 844×390
    for theme in ('light', 'dark'):
        p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': theme}])
        for width, height, mobile in ((1440, 900, False), (390, 844, True), (844, 390, True)):
            p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
            p.wait(f'innerWidth === {width} && innerHeight === {height}')
            time.sleep(.15)
            bar_ok = p.js('''(() => {
              const bar = document.querySelector('.statusbar'),
                    st = document.getElementById('status'),
                    met = document.getElementById('metrics'),
                    mm = document.querySelector('.status-mm');
              const br = bar.getBoundingClientRect(),
                    sr = st.getBoundingClientRect(),
                    mr = met.getBoundingClientRect(),
                    ur = mm.getBoundingClientRect();
              return {
                visible: !met.hidden && mr.width > 30 && mr.height > 10,
                noOverlap: sr.right <= mr.left + 1 && mr.right <= ur.left + 1,
                inBar: mr.top >= br.top - 1 && mr.bottom <= br.bottom + 1 && ur.right <= br.right + 1,
                barOverflow: bar.scrollWidth - bar.clientWidth,
              };
            })()''')
            assert bar_ok['visible'] and bar_ok['noOverlap'] and bar_ok['inBar'] and bar_ok['barOverflow'] <= 1, (theme, width, height, bar_ok)
            p.click('#metrics')
            p.wait('document.querySelector("#modal-root .modal h2")?.textContent === "Properties & mass"', timeout=5)
            time.sleep(.1)
            dlg_ok = p.js('''(() => {
              const m = document.querySelector('#modal-root .modal'),
                    body = m.querySelector('.panel-body'),
                    act = m.querySelector('.panel-actions'),
                    rows = m.querySelectorAll('.props-table tbody tr').length;
              const mr = m.getBoundingClientRect(), ar = act.getBoundingClientRect();
              return {
                rows,
                inView: mr.left >= 0 && mr.right <= innerWidth + 1 && mr.top >= 0 && mr.bottom <= innerHeight + 1,
                actionsInModal: ar.bottom <= mr.bottom + 1 && ar.height > 20,
                bodyHOverflow: body.scrollWidth - body.clientWidth,
              };
            })()''')
            assert dlg_ok['rows'] == 8 and dlg_ok['inView'] and dlg_ok['actionsInModal'] and dlg_ok['bodyHOverflow'] <= 1, (theme, width, height, dlg_ok)
            p.screenshot(ROOT / '.scratch' / f'e2e_props_{theme}_{width}x{height}.png')
            if width == 390 and theme == 'light':
                # Clicking a part on mobile closes dialog and opens tree drawer with that part selected
                p.js('''(() => {
                  const btn = [...document.querySelectorAll('.props-part-btn')].find(b => b.textContent.includes('Flywheel'));
                  btn.click();
                })()''')
                p.wait('!document.querySelector("#modal-root .modal") && document.body.classList.contains("tree-open")', timeout=5)
                assert p.js('document.querySelector(".part-row.selected .tree-name")?.textContent.trim()') == 'Flywheel'
                assert p.js('document.querySelector("#browser-actions .part-mass")?.textContent.includes("cm³")')
                p.click('#tree-toggle')
                p.wait('!document.body.classList.contains("tree-open")', timeout=5)
            else:
                p.key('Escape')
                p.wait('!document.querySelector("#modal-root .modal")', timeout=5)
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'light'}])
    p.call('Emulation.clearDeviceMetricsOverride')
    p.wait('innerWidth === 1400')
    step('clickable #metrics, Properties & mass dialog (volume, area, mass, bbox, material presets & custom density, per-part breakdown) and sidebar .part-mass pass across desktop and mobile light/dark')

    errors = p.errors()
    assert not errors, errors
    print('ALL EXAMPLE CHECKS PASSED')


if __name__ == '__main__':
    with Browser(size=(1400, 900)) as b:
        try:
            run(b.page)
        except Exception as e:
            b.page.screenshot(ROOT / '.scratch' / 'e2e_example_failure.png')
            import traceback
            where = traceback.extract_tb(e.__traceback__)[-1]
            print(f'FAILED at line {where.lineno}: {type(e).__name__}: {e}')
            for k, t in b.page.console[-12:]:
                print(f'   [{k}] {t}')
            sys.exit(1)
