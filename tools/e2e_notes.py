"""Notes on the model, the whole way: marked and written by hand, read and answered by an agent's commands.

Run with: python tools/e2e_notes.py [--no-store]. A plate and a peg. By hand on a desktop (1440 px): Note,
a click on the plate's top, a few words, Save; the bubble is drawn there and the note is in the list. The
agent's side (the same commands an MCP client calls): list_notes gives the part, the face as list_faces
numbers it, the point in space and in the part's frame, in mm; the agent makes the plate thicker as the
note asks, and the note follows its face up; it replies and resolves. By hand again: the bubble opens the
note, a reply, reopened. Notes of the agent's own on an edge, a part and "this"; a face that is gone and a
part that is gone are said; undo, the autosave and a project file keep them. On a phone (390 px, touch):
a tap on Note, a tap on the model, the note written, the list in the drawer. With Node, a shared folder on a
store on this computer: a note saved there is read and answered in another tab. Pictures go to .scratch/.
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

SHOTS = ROOT / '.scratch'


def helpers(p):
    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        if not r['ok']:
            raise AssertionError(f'{command}{args}: {r["error"]}')
        return r['result']

    def fails(command, pattern, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        assert not r['ok'], f'{command}{args} should have failed, gave {str(r)[:300]}'
        assert pattern.lower() in r['error'].lower(), f'{command}: expected "{pattern}" in "{r["error"]}"'
        return r['error']

    return call, fails


def near(a, b, tol, what=''):
    assert len(a) == len(b) and all(abs(x - y) <= tol for x, y in zip(a, b)), f'{what}: {a} is not within {tol} of {b}'


def step(text):
    print('PASS ' + text)


def check_drafts(p, text=False, reply=False):
    labels = p.js('''[...document.querySelectorAll(".note-draft")].map(e => e.innerText)''')
    assert labels == ['Unsaved draft' if dirty else '' for dirty in (text, reply)], labels


def long_note(p):
    """A long note grows, then scrolls, and shrinks again when the text is restored."""
    field = 'document.getElementById("note-text")'
    original, height = p.js(f'[{field}.value, {field}.clientHeight]')
    p.js(f'{field}.select()')
    p.type('Measure the distance from the edge to the centre of the hole. ' * 20)
    if p.js('CSS.supports("field-sizing", "content")'):
        assert p.js(f'{field}.clientHeight > {height} && {field}.scrollHeight > {field}.clientHeight')
    else:
        assert p.js(f'getComputedStyle({field}).resize === "vertical"')
    assert p.js(f'{field}.scrollWidth <= {field}.clientWidth')
    check_drafts(p, text=True)
    p.js(f'{field}.select()')
    p.type(original)
    assert p.js(f'{field}.clientHeight') == height
    check_drafts(p)
    p.click('#note-reply')


def check_tab_loop(p):
    """From Note back to Save, then forwards again, without reaching the toolbar."""
    p.key('Tab', modifiers=8)
    assert p.js('document.activeElement.matches("#modal-root [data-modal=save]")')
    p.key('Tab')
    assert p.js('document.activeElement.id === "note-text"')


def show_drafts(p, call, other):
    """Show keeps both fields for this note only. Even the project id can be the same in another file."""
    def open_first():
        p.click('[data-note="n1"]')
        p.wait('document.activeElement.id === "note-reply"')
        return p.js('[document.getElementById("note-text").value, document.getElementById("note-reply").value]')

    def show():
        p.click('[data-modal="look"]')
        p.wait('!document.getElementById("note-reply")')

    def write_and_show():
        p.type('Unsent reply')
        check_drafts(p, reply=True)
        p.js('document.getElementById("note-text").select()')
        p.type('Unsaved text')
        check_drafts(p, text=True, reply=True)
        show()

    original = call('list_notes', id='n1')['note']
    open_first()
    p.key('Tab', modifiers=8)
    assert p.js('document.activeElement.id === "note-text"')
    check_tab_loop(p)
    p.key('Escape')
    assert p.js('document.activeElement.matches("[data-note=n1]")')
    step('Tab and Shift+Tab stay in the note, Escape returns to its row')
    open_first()
    check_drafts(p)
    long_note(p)
    p.type('   ')
    check_drafts(p)
    p.js('document.getElementById("note-reply").select()')
    write_and_show()
    call('delete_note', id='n2')
    call('undo')
    assert open_first() == ['Unsaved text', 'Unsent reply']
    check_drafts(p, text=True, reply=True)
    assert call('list_notes', id='n1')['note'] == original, 'Show must not save either field'
    p.js('document.getElementById("note-reply").select()')
    p.key('Backspace')
    check_drafts(p, text=True)
    show()
    assert open_first() == ['Unsaved text', '']
    check_drafts(p, text=True)
    p.js('document.getElementById("note-text").select()')
    p.type(original['text'])
    check_drafts(p)
    step('each field marks its own unsaved draft after Show, until its saved value is restored')
    p.click('#note-reply')
    write_and_show()
    call('load_document', document=other)
    fields = open_first()
    assert fields == [other['notes'][0]['text'], ''], fields
    check_drafts(p)
    p.click('[data-modal="save"]')
    p.wait('!document.getElementById("note-reply")')
    saved = call('list_notes', id='n1')['note']
    assert saved['text'] == other['notes'][0]['text'] and saved['replies'] == [], saved
    step('Show keeps text and reply in A, and neither reaches n1 in B on load_document and Save')

    open_first()
    write_and_show()
    call('new_document', name='New project')
    at = {'part': call('add_part')['part']['id'], 'point': [0, 0, 0]}
    assert call('add_note', at=at, text='New note')['note']['id'] == 'n1'
    assert open_first() == ['New note', '']
    check_drafts(p)
    write_and_show()
    call('undo')
    assert call('list_notes')['notes'] == []
    assert call('add_note', at=at, text='Replacement')['note']['id'] == 'n1'
    assert open_first() == ['Replacement', '']
    check_drafts(p)
    p.click('[data-modal="cancel"]')
    step('a new project and a new note after undo can reuse n1 without inheriting a draft')


def desktop(p, url):
    p.goto(url)
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    call, fails = helpers(p)

    # ---- a plate 40 x 20 x 5 at the origin, and a peg standing beside it
    call('new_document', name='Shelf bracket')
    plate = call('add_part')['part']['id']
    call('edit_part', part=plate, name='Plate')
    s = call('add_sketch', plane='XY', part=plate)['id']
    call('add_to_sketch', sketch=s, shapes=[{'type': 'rectangle', 'center': [20, 10], 'width': 40, 'height': 20}])
    slab = call('extrude', sketch=s, distance=5)['id']
    peg = call('add_part')['part']['id']
    call('edit_part', part=peg, name='Peg')
    call('move_part', part=peg, position=[60, 10, 0])
    c = call('add_sketch', plane='XY', part=peg)['id']
    call('add_to_sketch', sketch=c, shapes=[{'type': 'circle', 'center': [0, 0], 'radius': 5}])
    rod = call('extrude', sketch=c, distance=12)['id']
    call('set_view', view='home')
    fails('list_notes', 'No note is selected', id='this')
    assert call('list_notes') == {'notes': [], 'open': 0, 'resolved': 0, 'model': call('list_notes')['model'], 'units': 'mm'}
    assert 'notes' not in call('get_state') and p.js('!document.querySelector(".note-row") && !document.getElementById("browser-content").textContent.includes("NOTES")'), 'no NOTES in the list until there is a note'
    step('a plate and a peg; no notes yet')

    # ---- by hand: Note, a click on the plate's top, a few words, Save
    p.click(*p.centre('[data-action="note"]'))
    assert p.js('corecad.noting') is True and 'where the note goes' in p.js('document.getElementById("context-note").textContent')
    mark = [30, 5, 5]
    p.click(*p.js(f'corecad.screen({json.dumps(mark)})'))
    p.wait('!!document.getElementById("note-text")')
    p.wait('document.activeElement.id === "note-text"')
    check_tab_loop(p)
    assert p.js('[...document.querySelectorAll("#note-marks option")].map(o => o.value)') == ['face', 'point', 'part']
    p.type('Make the plate 3 mm thicker here: it flexes.')
    p.click(*p.centre('[data-modal="save"]'))
    p.wait('corecad.doc.notes?.length === 1 && !document.getElementById("note-text")')
    assert p.js('corecad.noting') is False and p.js('corecad.selectedNote') == 'n1'
    p.wait('corecad.bubbles.some(b => b.id === "n1")')
    assert p.js('!!document.querySelector(\'[data-note="n1"]\')'), 'the note is in the list'
    p.screenshot(SHOTS / 'notes_desktop.png')
    step('by hand: Note, a click on the face, the text, Save; its bubble in the view and its row under NOTES')

    # ---- the agent reads it: the part, the face as list_faces numbers it, the point, in mm
    assert call('get_state')['notes'] == {'open': 1, 'resolved': 0, 'read_with': 'list_notes'}
    got = call('list_notes')
    assert got['open'] == 1 and got['units'] == 'mm' and got['selected'] == 'n1', got
    n = got['notes'][0]
    top = next(f['face'] for f in call('list_faces', part=plate)[0]['faces'] if 'top' in f.get('side', ''))
    assert (n['id'], n['marks'], n['part'], n['part_name'], n['where'], n['face'], n['body']) == ('n1', 'face', plate, 'Plate', 'ok', top, slab), n
    assert n['use'] == {'face': top, 'body': slab}, n['use']
    near(n['world'], mark, 0.8, 'where it was clicked, in space')
    assert abs(n['world'][2] - 5) < 1e-6, 'on the top face exactly'
    assert n['local'] == n['world'], 'the plate stands at the origin: its frame is space'
    assert n['author'] == {'kind': 'person', 'name': 'person'} and n['status'] == 'open' and n['replies'] == []
    assert n['model']['changed_since'] is False and n['model']['features'] == 4 and set(n['camera']) == {'target', 'quat', 'dist', 'projection'}
    assert call('list_notes', id='this')['note']['id'] == 'n1', '"this": the note selected'
    sel = call('get_selection')
    assert sel['note']['id'] == 'n1'
    step('list_notes: what is marked (face %d of Plate, body %s), where in space and in the part, the model it was made on' % (top, slab))

    # ---- it does what the note asks: the plate made 8 mm thick (the face the note gives was made by its extrusion)
    call('edit_feature', id=slab, distance=8)
    n = call('list_notes', id='n1')['note']
    assert n['where'] == 'ok' and n['face'] == top and abs(n['world'][2] - 8) < 1e-6 and abs(n['local'][2] - 8) < 1e-6, n
    assert abs(n['world_then'][2] - 5) < 1e-6 and n['model']['changed_since'] is True
    p.wait('corecad.bubbles.some(b => b.id === "n1")')
    done = call('edit_note', id='n1', reply='Made the plate 8 mm thick (it was 5).', resolved=True, author='Claude')['note']
    assert done['status'] == 'resolved' and done['resolved']['by'] == {'kind': 'agent', 'name': 'Claude'}
    assert [r['text'] for r in done['replies']] == ['Made the plate 8 mm thick (it was 5).'] and done['replies'][0]['author'] == {'kind': 'agent', 'name': 'Claude'}
    assert call('get_state')['notes'] == {'open': 0, 'resolved': 1, 'read_with': 'list_notes'}
    assert call('list_notes', status='open')['notes'] == [] and len(call('list_notes', status='resolved')['notes']) == 1
    step('the agent made the plate thicker: the note followed its face up to z = 8; it replied and resolved it')

    # ---- by hand: the bubble opens the note, with its thread; a reply, and opened again
    b = p.js('corecad.bubbles.find(b => b.id === "n1")')
    p.click(b['x'] + b['w'] / 2, b['y'] + b['h'] / 2)
    p.wait('!!document.getElementById("note-reply")')
    body = p.js('document.querySelector("#modal-root .panel-body").textContent')
    assert 'Made the plate 8 mm thick' in body and 'Claude' in body and 'Resolved' in body and 'face %d of Plate' % top in body, body
    assert 'model changed since' in body
    p.screenshot(SHOTS / 'notes_thread.png')
    p.type('Better. Round the corner too?')
    p.click(*p.centre('[data-modal="resolve"]'))
    p.wait('!document.getElementById("note-reply")')
    n = call('list_notes', id='n1')['note']
    assert n['status'] == 'open' and 'resolved' not in n and [r['author']['kind'] for r in n['replies']] == ['agent', 'person'], n
    step('by hand: its bubble opens it with its thread; a reply, and Reopen')

    # ---- notes of the agent's own: an edge, a part, a point, "this"; and what it refuses
    edge = next(e for e in call('list_edges', part=plate)[0]['edges'] if e['kind'] == 'line' and abs(e['middle'][2] - 8) < 1e-6)
    e = call('add_note', text='This edge gets a 2 mm fillet.', at={'edge': edge['edge'], 'part': 'Plate'}, author='Claude')['note']
    assert (e['marks'], e['edge'], e['where']) == ('edge', edge['edge'], 'ok') and e['use'] == {'edges': {'body': slab, 'indices': [edge['edge']]}}
    near(e['world'], edge['middle'], 1e-6, 'at the middle of the edge')
    whole = call('add_note', text='Print this one in TPU.', at={'part': 'Peg'})['note']
    assert (whole['marks'], whole['part'], whole['use']) == ('part', peg, {'part': peg})
    near(whole['world'], [60, 10, 6], 1e-6, 'at the middle of the peg')
    near(whole['local'], [0, 0, 6], 1e-6, 'in the peg\'s own frame')
    dot = call('add_note', text='A hole here?', at={'point': [10, 15, 8], 'part': plate})['note']
    assert dot['marks'] == 'point' and dot['world'] == [10, 15, 8]
    peg_top = call('screenshot')  # the picture an agent sees has the bubbles
    assert peg_top['width'] > 0
    call('set_view', view='top')
    p.click(*p.js('corecad.screen([60.5, 10.5, 12])'))                # the person clicks the peg's top
    picked = call('get_selection')
    assert picked['selected'] and picked['selected'][0]['kind'] == 'face', (picked, p.js('corecad.bubbles'), p.js('corecad.screen([60.5, 10.5, 12])'))
    this = call('add_note', text='Chamfer the top.', at='this', marks='face')['note']
    assert (this['marks'], this['part'], this['where']) == ('face', peg, 'ok'), this
    near(this['local'][2:], [12], 1e-6)
    pt = call('add_note', text='Just here.', at={'side': 'top', 'part': 'Plate'}, marks='point')['note']
    assert pt['marks'] == 'point' and pt['face'] == top, pt
    fails('add_note', 'needs some text', text='  ', at='top')
    fails('add_note', 'names no edge', text='x', at={'part': 'Peg'}, marks='edge')
    fails('edit_note', 'no note "n99"', id='n99', reply='x')
    fails('edit_note', 'Give a reply', id='n1')
    assert [x['id'] for x in call('list_notes')['notes']] == ['n1', 'n2', 'n3', 'n4', 'n5', 'n6']
    p.wait('corecad.bubbles.length === 6')
    p.screenshot(SHOTS / 'notes_many.png')
    step('add_note on an edge, a part, a point, "this" and a face\'s very point, each where it should be; refusals said')

    # ---- undo, a face that is gone, a part that is gone
    call('undo')
    assert len(call('list_notes')['notes']) == 5, 'a note is an undo step'
    call('redo')
    call('delete_feature', id=rod, with_dependents=True)
    gone = {x['id']: x for x in call('list_notes')['notes']}
    assert gone['n5']['where'] == 'lost' and 'use' not in gone['n5'] and gone['n3']['where'] == 'ok', gone['n5']
    call('delete_part', part=peg)
    gone = {x['id']: x for x in call('list_notes')['notes']}
    assert gone['n5']['where'] == 'part_gone' and gone['n3']['where'] == 'part_gone' and gone['n3']['part_name'] == 'Peg'
    near(gone['n3']['world'], [60, 10, 6], 1e-6, 'where it was')
    p.wait('corecad.bubbles.length === 6')
    assert p.js('document.querySelectorAll(".note-row.gone").length') == 2
    p.screenshot(SHOTS / 'notes_gone.png')
    call('undo')
    call('undo')
    assert all(x['where'] == 'ok' for x in call('list_notes')['notes'])
    step('a face that is gone and a part that is gone are said; undo brings them back, and the notes find them')

    # ---- kept: in the project file, in the autosave
    doc = call('get_document')
    assert len(doc['notes']) == 6 and doc['nseq'] == 6
    call('new_document', name='Empty')
    assert call('list_notes')['notes'] == []
    call('load_document', document=doc)
    assert len(call('list_notes')['notes']) == 6
    call('delete_note', id='n6')
    p.goto(url)
    p.wait('window.corecadReady && window.corecad && !corecad.busy && corecad.build?.bodies?.length === 2', timeout=120)
    assert [x['id'] for x in call('list_notes')['notes']] == ['n1', 'n2', 'n3', 'n4', 'n5']
    step('kept in the project file (get_document, load_document) and in the autosave of the page; delete_note')

    # ---- another project opened while a note is open: the dialog goes, and no note of the last one is chosen
    kept = call('get_document')               # as the page keeps it now: the phone goes on from it
    p.click('[data-note="n1"]')
    p.wait('!!document.getElementById("note-reply") && corecad.selectedNote === "n1"')
    p.js('document.getElementById("note-reply").value = "Reply for the first project"')
    other = call('get_document')
    other['notes'] = [dict(other['notes'][0], text='Another project, its own n1', replies=[])]
    call('load_document', document=other)
    p.wait('!document.getElementById("note-reply") && corecad.selectedNote === null')
    assert call('list_notes')['notes'][0]['replies'] == [], 'nothing typed in the last project lands in this one'
    fails('list_notes', 'No note is selected', id='this')
    call('load_document', document=kept)
    step('another project opened: the open note closes, nothing typed lands in it, and no note is chosen')

    show_drafts(p, call, other)
    call('load_document', document=kept)

    # ---- a linked copy: its note says the face is the original's; unlink_part keeps the note on the copy
    twin = call('copy_part', part=plate, linked=True)['part']['id']
    call('move_part', part=twin, position=[0, 40, 0])
    call('set_view', view='top')
    p.wait('!corecad.busy')
    n_before = p.js('corecad.doc.notes.length')
    p.click(*p.centre('[data-action="note"]'))
    p.click(*p.js('corecad.screen([6, 44, 8])'))                  # a corner of the copy's top, clear of bubbles
    p.wait('!!document.getElementById("note-text")')
    p.wait('document.activeElement.id === "note-text"')
    p.type('Thicker here too.')
    p.click(*p.centre('[data-modal="save"]'))
    p.wait(f'corecad.doc.notes.length === {n_before + 1} && !document.getElementById("note-text")')
    on_twin = p.js('corecad.doc.notes.at(-1).id')
    row = call('list_notes', id=on_twin)['note']
    assert row['part'] == twin and row['marks'] == 'face' and row['linked_copy_of'] == plate and row['use'] == {'part': twin}, row
    near(row['world'], [6, 44, 8], 0.5)
    own = call('unlink_part', part=twin)['part']['id']
    row = call('list_notes', id=on_twin)['note']
    assert row['where'] == 'ok' and row['part'] == own and 'linked_copy_of' not in row, row
    assert row['use']['body'] != slab and 'face' in row['use'], row
    near(row['world'], [6, 44, 8], 0.5)
    step('a linked copy: its note says so and is used through the copy; unlink_part keeps the note on what is now its own')
    call('load_document', document=kept)
    p.wait('!corecad.busy')
    errors = p.errors()
    assert not errors, errors
    return doc


def rotate_note(p):
    """Keep the open note and its actions within the visible area, including above a keyboard."""
    fits = """(() => {
        const v = visualViewport, d = document.querySelector('.modal').getBoundingClientRect();
        return d.top >= v.offsetTop && d.bottom <= v.offsetTop + v.height &&
            [...document.querySelectorAll('.modal .panel-actions button')].every(b => {
                const r = b.getBoundingClientRect();
                return r.left >= 0 && r.right <= v.width && r.top >= d.top && r.bottom <= d.bottom &&
                    document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b;
            });
    })()"""
    p.type(' Keep this edge clear of the bracket.' * 30)
    for w, h in [(844, 390), (640, 360), (390, 844)]:
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=2, mobile=True)
        p.wait(f'innerWidth === {w} && innerHeight === {h} && ' + fits)
        if w == 390:
            break
        # Headless Chrome has no soft keyboard. Shrink and pan just the visual viewport.
        p.js("""for (const [key, value] of Object.entries({height: 190, offsetTop: 24}))
                    Object.defineProperty(visualViewport, key, {value, configurable: true});
                visualViewport.dispatchEvent(new Event('resize'))""")
        p.wait(fits)
        assert p.js("""(() => {
            const body = document.querySelector('.modal .panel-body');
            body.scrollTop = body.scrollHeight;
            return body.scrollTop > 0;
        })()""")
        assert p.js(fits)
        p.js("""delete visualViewport.height; delete visualViewport.offsetTop;
                visualViewport.dispatchEvent(new Event('resize'))""")
    assert p.js('document.getElementById("note-reply").value.startsWith("Check this edge.")')
    step('landscape and portrait: a scrolling note with all actions visible, also above a simulated keyboard')


def phone(p, url):
    """On a phone: taps, the list in the drawer."""
    p.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=2, mobile=True)
    p.call('Emulation.setTouchEmulationEnabled', enabled=True, maxTouchPoints=5)
    p.goto(url)
    p.wait('window.corecadReady && window.corecad && !corecad.busy && corecad.build?.bodies?.length === 2', timeout=120)
    call, fails = helpers(p)
    assert p.js('document.documentElement.scrollWidth') == 390
    touch = lambda kind, pts: p.call('Input.dispatchTouchEvent', type=kind, touchPoints=[{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)])

    def tap(x, y):
        touch('touchStart', [(x, y)])
        touch('touchEnd', [])

    call('set_view', view='top')
    p.js('document.querySelector(\'[data-action="note"]\').scrollIntoView({inline: "center"})')
    tap(*p.centre('[data-action="note"]'))
    p.wait('corecad.noting')
    tap(*p.js('corecad.screen([60, 10, 12])'))
    p.wait('!!document.getElementById("note-text")')
    p.type('Thicker peg, 12 mm across.')
    p.js('document.getElementById("note-marks").value = "part"')
    tap(*p.centre('[data-modal="save"]'))
    p.wait('corecad.doc.notes?.length === 6 && !document.getElementById("note-text")')
    n = call('list_notes', id='n7')['note']
    assert n['marks'] == 'part' and n['part_name'] == 'Peg', n
    p.wait('corecad.bubbles.some(b => b.id === "n7")')
    for b in p.js('corecad.bubbles'):
        assert b['x'] >= 0 and b['x'] + b['w'] <= 390, b
    p.screenshot(SHOTS / 'notes_phone.png')
    bubble = p.js('corecad.bubbles.find(b => b.id === "n7")')
    p.js('window.noteClicks = 0; document.getElementById("modal-root").addEventListener("click", () => noteClicks++, {once: true})')
    tap(bubble['x'] + bubble['w'] / 2, bubble['y'] + bubble['h'] / 2)
    p.wait('document.activeElement.id === "note-reply"')
    assert p.js('noteClicks === 0'), 'the opening tap must not click through to a note control'
    tap(*p.centre('[data-modal="cancel"]'))
    p.wait('!document.getElementById("note-reply")')
    tree = 'document.querySelector(".browser").getBoundingClientRect()'
    tap(*p.centre('#tree-toggle'))
    p.wait(tree + '.left >= 0')
    p.js('document.querySelector(\'[data-note="n2"]\').scrollIntoView({block: "center"})')
    p.screenshot(SHOTS / 'notes_phone_list.png')
    tap(*p.centre('[data-note="n2"]'))
    p.wait('!!document.getElementById("note-reply")')
    p.wait(tree + '.right <= 0')
    assert p.js('corecad.selectedNote') == 'n2'
    check_drafts(p)
    long_note(p)
    p.type('Check this edge.')
    check_drafts(p, reply=True)
    p.screenshot(SHOTS / 'notes_phone_open.png')
    rotate_note(p)
    tap(*p.centre('[data-modal="cancel"]'))
    p.wait('!document.getElementById("note-reply")')
    assert p.js('document.activeElement.id === "tree-toggle"'), 'the drawer is closed'
    assert p.js('document.documentElement.scrollWidth') == 390
    errors = p.errors()
    assert not errors, errors
    step('on a phone (390 px, touch): a tap on Note and one on the model, the note written; the list in the drawer opens one')


def node_path():
    for c in (os.environ.get('NODE'), shutil.which('node')):
        if c and Path(c).exists():
            return c
    return None


def shared(b, port):
    """A note in a shared folder: saved from one tab, read, answered and saved in another, seen back in the first."""
    base = f'http://127.0.0.1:{port}/CoreCAD/store'
    req = urllib.request.Request(f'{base}/ticket', data=b'{}', method='POST', headers={'Content-Type': 'application/json', 'Authorization': 'Bearer dev'})
    with urllib.request.urlopen(req, timeout=10) as r:
        ticket = json.loads(r.read())['ticket']
    url = f'index.html?test=1&store={base}'
    a, other = b.page, b.new_page()
    call, _ = helpers(a)
    a.goto(url)
    a.wait('window.corecadReady && window.corecad && !corecad.busy && corecad.build?.bodies?.length === 2', timeout=120)
    folder = call('add_shared_folder', **{'in': ticket, 'name': 'Workshop'})['link']
    link = call('save_shared', to=folder, name='Bracket')['saved']['link']
    there, _ = helpers(other)
    other.goto(url)
    other.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    there('open_shared', link=link)
    notes = there('list_notes')['notes']
    assert len(notes) == 5 and notes[0]['text'] == 'Make the plate 3 mm thicker here: it flexes.' and notes[0]['where'] == 'ok'
    assert notes[0]['model']['changed_since'] is True     # it was made on the 5 mm plate
    made = there('add_note', text='Seen from the other tab.', at={'part': 'Plate'})['note']
    assert made['model']['shared'] == {'name': 'Bracket', 'version': 1}, made['model']
    there('edit_note', id='n1', reply='Answered in the shared file.', author='Claude')
    assert there('save_shared', to=link)['saved']['version'] == 2
    call('open_shared', link=link)
    back = {x['id']: x for x in call('list_notes')['notes']}
    assert back['n1']['replies'][-1]['text'] == 'Answered in the shared file.' and back['n7']['text'] == 'Seen from the other tab.', back
    errors = [e for e in a.errors() + other.errors() if 'status of 4' not in e]
    assert not errors, errors
    step('in a shared folder: saved from one tab, read and answered in another, seen back in the first')


def main():
    SHOTS.mkdir(exist_ok=True)
    url = 'index.html?test=1'
    with Browser(size=(1440, 900)) as b:
        try:
            desktop(b.page, url)
            phone(b.new_page(), url)
        except Exception as e:
            b.page.screenshot(SHOTS / 'e2e_notes_failure.png')
            import traceback
            traceback.print_exc()
            print('FAILED:', e)
            for line in b.page.errors():
                print('  ', line)
            return 1
    node = node_path()
    if '--no-store' in sys.argv or not node:
        print('Shared folders not tried' + ('' if node else ': this needs Node for the store (on the PATH, or NODE)'))
    else:
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            port = s.getsockname()[1]
        store_dir = tempfile.mkdtemp(prefix='corecad-store-')
        server = subprocess.Popen([node, str(ROOT / 'bridge' / 'server.js')],
                                  env={**os.environ, 'PORT': str(port), 'ALLOW_LOCAL': '1', 'STORE_DIR': store_dir, 'STORE_DEV': '1'},
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        try:
            line = server.stdout.readline()
            assert 'with a store' in line, 'the store did not start: ' + line
            with Browser(size=(1440, 900)) as b:
                try:
                    desktop(b.page, 'index.html?test=1')
                    shared(b, port)
                except Exception as e:
                    b.page.screenshot(SHOTS / 'e2e_notes_failure.png')
                    import traceback
                    traceback.print_exc()
                    print('FAILED:', e)
                    return 1
        finally:
            server.terminate()
            shutil.rmtree(store_dir, ignore_errors=True)
    print('ALL NOTE CHECKS PASSED')
    return 0


if __name__ == '__main__':
    sys.exit(main())
