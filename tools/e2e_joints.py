"""Joints and descriptions, the whole way: by command against the real kernel, and by hand in the page.

Run with: python tools/e2e_joints.py [address]. A cabinet whose door turns on the line of its edge,
a button that is pressed into it, a pin that slides out of the hole it cuts (a combine that follows
it), and what each is and why, as get_state gives it. Then the same door by hand: its slider in the
part's actions, its ring dragged in the view, and the Describe dialog; the frame chosen, the handles
and sliders of the joints in it, and Joints, which shows every handle. Last, joints that move
together: a gear, a pinion in it and a rack under it, by command and by hand. Pictures go to .scratch/.
"""
import json
import math
import sys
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

    def near(a, b, tol=0.02, what=''):
        if isinstance(a, list):
            assert len(a) == len(b), f'{what}: {a} is not {b}'
            for x, y in zip(a, b):
                near(x, y, tol, what)
            return
        assert abs(a - b) <= tol, f'{what}: {a} is not {b}'

    def step(text):
        print('PASS ' + text)

    def part(name):
        pid = call('add_part')['part']['id']
        call('edit_part', part=pid, name=name)
        return pid

    def block(name, size, position=None):
        pid = part(name)
        s = call('add_sketch', plane='XY', part=pid)
        call('add_to_sketch', sketch=s['id'], shapes=[{'type': 'rectangle', 'center': [0, 0], 'width': size[0], 'height': size[1]}])
        call('extrude', sketch=s['id'], distance=size[2])
        if position:
            call('move_part', part=pid, position=position)
        return pid

    def row(pid):
        return next(x for x in call('get_state')['parts'] if x['id'] == pid)

    def volume(pid):
        return sum(b['volume'] for b in call('get_state')['bodies'] if b['part'] == pid)

    # ---- a cabinet, and a door hung on the line of its left front edge
    frame = block('Frame', [60, 40, 80])
    door = block('Door', [60, 4, 80], position=[0, -22, 0])
    call('move_part', part=door, parent=frame)                       # it moves on what it hangs on
    edges = call('list_edges', part=door, edges={'parallel': 'z'})[0]['edges']
    hinge = min(edges, key=lambda e: e['middle'][0] + e['middle'][1])  # left and front
    made = call('add_joint', part=door, type='revolute', axis={'edge': hinge['edge']}, min=0, max=110)
    j = made['part']['joint']
    assert made['axis_from'] == 'the line of a straight edge', made['axis_from']
    if j['along'][2] > 0:                                             # a positive turn is to open it outwards: about -z
        call('delete_joint', part=door)
        j = call('add_joint', part=door, type='revolute', axis={'edge': hinge['edge']}, min=0, max=110, flip=True)['part']['joint']
    near(j['through'][:2], [-30, -24], what='the hinge line')
    near(j['along'], [0, 0, -1], what='positive opens it outwards')
    assert (j['type'], j['value'], j['unit'], j['min'], j['max']) == ('revolute', 0, '°', 0, 110), j
    shut = row(door)['box']
    near(shut, [[-30, -24, 0], [30, -20, 80]], what='shut')
    out = call('edit_joint', part=door, value=90)['part']
    near(out['box'], [[-30, -84, 0], [-26, -24, 80]], what='open at 90°: swung out round its hinge')
    assert out['position'] == [0, -22, 0] and out['joint']['value'] == 90, 'its position is where it stands shut'
    fails('edit_joint', 'from 0° to 110°: 120° is outside', part=door, value=120)
    fails('add_joint', 'has a joint already', part=door, type='slider', axis='z')
    fails('add_joint', 'limits must take it in', part=frame, type='slider', axis='z', min=5)
    fails('add_joint', '"revolute"', part=frame, type='hinge', axis='z')
    fails('edit_joint', 'has no joint', part=frame, value=1)
    fails('edit_joint', 'give a value inside the new limits', part=door, max=45)
    assert row(door)['joint']['max'] == 110, 'a refused change changes nothing'
    call('move_part', part=frame, position=[100, 0, 0])
    near(row(door)['box'], [[70, -84, 0], [74, -24, 80]], what='the frame moved: the door with it, still open')
    call('move_part', part=frame, position=[0, 0, 0])
    p.js('document.querySelector(\'[data-part="%s"]\').click()' % door)
    call('set_view', view='home')
    p.screenshot(shots / 'joints_door.png')
    step('a door turns on the line of its edge: 0 where it was made, 90° swung out, refused past its limits; it goes with its frame')

    # ---- a button pressed into the top of the frame, along the normal of its own top face
    button = block('Button', [10, 10, 5], position=[0, 0, 80])
    call('move_part', part=button, parent=frame)
    b = call('add_joint', part=button, type='slider', axis='top', min=-3, max=0)
    assert b['axis_from'].startswith('the normal of a flat face'), b['axis_from']
    near(b['part']['joint']['along'], [0, 0, 1], what='the top face looks up')
    pressed = call('edit_joint', part=button, value=-3)['part']
    near(pressed['box'], [[-5, -5, 77], [5, 5, 82]], what='pressed 3 mm in')
    assert pressed['joint']['moves'].startswith('slides along'), pressed['joint']
    step('a button slides along the normal of its top face, pressed 3 mm in')

    # ---- a pin that slides out of the hole it cuts: the combine follows it
    plate = block('Plate', [40, 40, 20], position=[200, 0, 0])
    pin = part('Pin')
    s = call('add_sketch', plane='XY', part=pin)
    call('add_to_sketch', sketch=s['id'], shapes=[{'type': 'circle', 'center': [0, 0], 'diameter': 10}])
    call('extrude', sketch=s['id'], distance=30)
    call('move_part', part=pin, position=[200, 0, -5])
    call('combine', part=plate, **{'with': [pin]}, operation='cut', keep=True)
    near(volume(plate), 32000 - math.pi * 25 * 20, 0.5, 'the pin cuts through the plate')
    call('add_joint', part=pin, type='slider', axis='z', min=0, max=40)
    call('edit_joint', part=pin, value=10)
    near(volume(plate), 32000 - math.pi * 25 * 15, 0.5, '10 up: it cuts the top 15 mm only')
    call('edit_joint', part=pin, value=40)
    near(volume(plate), 32000, 0.5, 'out of the plate: no hole')
    step('a combine follows a part that slides: the hole a pin cuts is as deep as the pin still reaches')

    # ---- taken off: it stays where it stands; undo puts it back
    gone = call('delete_joint', part=door)['part']
    assert 'joint' not in gone, gone
    near(gone['box'], [[-30, -84, 0], [-26, -24, 80]], what='taken off: it stays open')
    near(gone['rotation'], [0, 0, -90], what='its rotation is the turn it had')
    call('undo')
    assert row(door)['joint']['value'] == 90
    step('a joint taken off leaves the part where it stands; undo gives it back')

    # ---- descriptions: what the project, a part and a step are, and why
    said = call('edit_document', description='A small cabinet with a door and a button, to try joints.')
    assert said == {'project': call('get_state')['project'], 'description': 'A small cabinet with a door and a button, to try joints.'}, said
    call('edit_part', part=frame, description='The body of the cabinet: everything hangs on it.')
    door_extrude = row(door)['features'][-1]
    out = call('edit_feature', id=door_extrude, description='4 mm: as thick as the hinge pins are long.')
    assert out['description'] == '4 mm: as thick as the hinge pins are long.' and out['status'] == 'ok', out
    st = call('get_state')
    assert st['description'] == 'A small cabinet with a door and a button, to try joints.'
    assert next(x for x in st['parts'] if x['id'] == frame)['description'] == 'The body of the cabinet: everything hangs on it.'
    assert next(f for f in st['features'] if f['id'] == door_extrude)['description'].startswith('4 mm')
    fails('edit_part', 'at most 4000 characters', part=frame, description='x' * 4001)
    call('edit_feature', id=door_extrude, description='')
    assert 'description' not in next(f for f in call('get_state')['features'] if f['id'] == door_extrude)
    p.js('document.querySelector(\'[data-part="%s"]\').click()' % frame)
    assert call('get_selection')['part']['description'] == 'The body of the cabinet: everything hangs on it.'
    assert 'everything hangs on it' in p.js('document.querySelector("#browser-actions .described").textContent')
    step('descriptions of the project, a part and a feature: given, read in get_state and get_selection, shown, taken away')

    # ---- by hand: the door's slider, its ring in the view, the Describe dialog
    p.js('document.querySelector(\'[data-part="%s"]\').click()' % door)
    p.wait('!!document.querySelector(`.joint-row[data-joint="%s"] .joint-range`)' % door)
    p.js('''(() => { const r = document.querySelector(".joint-row[data-joint='%s'] .joint-range"); r.value = 45;
              r.dispatchEvent(new Event("input", { bubbles: true })); r.dispatchEvent(new Event("change", { bubbles: true })); })()''' % door)
    p.wait('corecad.doc.parts.find(x => x.id === "%s").joint.value === 45' % door)
    undone = call('undo')
    assert undone['undone'] == 'Turn Door to 45°', undone['undone']
    call('redo')
    p.js('document.querySelector(\'[data-part="%s"]\').click()' % door)
    call('set_view', view='top')
    h = p.js('corecad.jointHandle')
    assert h and h['part'] == door and h['kind'] == 'ring' and h['value'] == 45, h
    p.move(h['x'], h['y'])
    p.drag(h['x'], h['y'], *h['ahead'], steps=20)                   # 40° round the ring, the way a positive turn goes
    p.wait('!corecad.busy')
    after = p.js('corecad.doc.parts.find(x => x.id === "%s").joint.value' % door)
    assert after == 85, f'45° and 40° more by the ring: {after}'
    assert call('undo')['undone'] == 'Turn Door to 85°', 'a drag is one undo step'
    assert p.js('corecad.doc.parts.find(x => x.id === "%s").joint.value' % door) == 45
    call('redo')
    c, s_ = math.cos(math.radians(85)), math.sin(math.radians(85))   # the door's corners round the hinge at (-30, -24)
    near(row(door)['box'], [[-30, -24 - 60 * s_, 0], [-30 + 60 * c + 4 * s_, -24 + 4 * c, 80]], 0.01, 'open at 85°')
    p.screenshot(shots / 'joints_drag.png')
    # the button's arrow, dragged back out by 2 mm: it slides along its axis, and stops at its limit
    p.js('document.querySelector(\'[data-part="%s"]\').click()' % button)
    call('set_view', view='front')
    h = p.js('corecad.jointHandle')
    assert h and h['kind'] == 'arrow' and h['value'] == -3, h
    p.move(h['x'], h['y'])
    p.drag(h['x'], h['y'], h['x'] + (h['ahead'][0] - h['x']) * 0.2, h['y'] + (h['ahead'][1] - h['y']) * 0.2, steps=10)
    p.wait('!corecad.busy')
    up = p.js('corecad.doc.parts.find(x => x.id === "%s").joint.value' % button)
    assert abs(up - -1) <= 0.15, f'up 2 mm: {up}'
    p.move(h['x'], h['y'] - 30)
    h = p.js('corecad.jointHandle')
    p.drag(h['x'], h['y'], *h['ahead'], steps=10)
    p.wait('!corecad.busy')
    assert p.js('corecad.doc.parts.find(x => x.id === "%s").joint.value' % button) == 0, 'and no further out than its limit'
    p.js('document.querySelector(\'[data-part="%s"]\').click()' % door)
    p.click('[data-action="rename-part"]')
    p.wait('!!document.getElementById("description-value")')
    p.js('document.getElementById("description-value").value = "The front door. It opens outwards, up to 110°."')
    p.click('[data-modal="save"]')
    p.wait('corecad.doc.parts.find(x => x.id === "%s").description === "The front door. It opens outwards, up to 110°."' % door)
    assert row(door)['name'] == 'Door'
    assert 'opens outwards' in p.js('document.querySelector("#browser-actions .described").textContent')
    p.screenshot(shots / 'joints_described.png')
    step(f'by hand: the slider in the actions, the ring dragged in the view (to {after}°), each one undo step; the Describe dialog')

    # ---- the frame chosen: the handles of the joints in it, and their sliders in its actions
    p.js('document.querySelector(\'[data-part="%s"]\').click()' % frame)
    call('set_view', view='top')
    hs = p.js('corecad.jointHandles')
    assert sorted(h['part'] for h in hs) == sorted([door, button]) and not any(h['own'] for h in hs), hs
    assert p.js('corecad.jointHandle') is None, 'the frame has no joint of its own'
    rows = p.js('[...document.querySelectorAll("#browser-actions .joints-under .joint-row")].map(r => r.dataset.joint)')
    assert sorted(rows) == sorted([door, button]), rows
    h = next(h for h in hs if h['part'] == door)
    p.move(h['x'], h['y'])
    p.drag(h['x'], h['y'], *h['ahead'], steps=20)
    p.wait('!corecad.busy')
    assert p.js('corecad.doc.parts.find(x => x.id === "%s").joint.value' % door) == 110, 'the door from 85°, 40° more, stops at its limit of 110°'
    assert p.js('corecad.selectedPart') == frame, 'the frame stays chosen'
    assert call('undo')['undone'] == 'Turn Door to 110°'
    p.js('''(() => { const r = document.querySelector(".joints-under .joint-row[data-joint='%s'] .joint-value"); r.value = "60";
              r.dispatchEvent(new Event("change", { bubbles: true })); })()''' % door)
    p.wait('corecad.doc.parts.find(x => x.id === "%s").joint.value === 60' % door)
    assert call('undo')['undone'] == 'Turn Door to 60°'
    p.screenshot(shots / 'joints_frame.png')
    # a part with no joint in it chosen: no handles; Joints: every one, and dragged as well
    lid = block('Lid', [10, 10, 2], position=[200, 0, 0])
    p.js('document.querySelector(`[data-part="%s"]`).click()' % lid)
    p.wait('corecad.selectedPart === "%s"' % lid)
    assert p.js('corecad.jointHandles.length') == 0
    assert p.js('!document.getElementById("joints").hidden'), 'Joints is there, as there are joints'
    p.click('#joints')
    hs = p.js('corecad.jointHandles')
    assert {door, button} <= {h['part'] for h in hs}, hs
    h = next(h for h in hs if h['part'] == door)
    p.move(h['x'], h['y'])
    p.drag(h['x'], h['y'], *h['ahead'], steps=20)
    p.wait('!corecad.busy')
    assert p.js('corecad.doc.parts.find(x => x.id === "%s").joint.value' % door) == 110, 'the door moved, with the lid chosen'
    assert call('undo')['undone'] == 'Turn Door to 110°'
    p.click('#joints')
    assert p.js('corecad.jointHandles.length') == 0 and not p.js('document.getElementById("joints").classList.contains("on")')
    call('delete_part', part=lid)
    step('the frame chosen: the handles of the door and the button, dragged; their sliders in its actions; Joints shows every handle')

    # ---- joints that move together: a gear of 40 teeth, a pinion of 20 in it, and a rack under the pinion
    def disc(name, diameter, at):
        pid = part(name)
        s = call('add_sketch', plane='XY', part=pid)
        call('add_to_sketch', sketch=s['id'], shapes=[{'type': 'circle', 'center': [0, 0], 'diameter': diameter}])
        call('extrude', sketch=s['id'], distance=5)
        call('move_part', part=pid, position=at)
        return pid
    gear = disc('Gear', 40, [300, 0, 0])
    pinion = disc('Pinion', 20, [330, 0, 0])
    rack = block('Rack', [80, 5, 5], position=[330, -12.5, 0])
    call('add_joint', part=gear, type='revolute', axis='z')
    call('add_joint', part=pinion, type='revolute', axis='z')
    call('add_joint', part=rack, type='slider', axis='x', min=-30, max=30)
    mm_per_degree = 20 * math.pi / 360                                # the pinion's pitch circumference over a turn
    linked = call('follow_joint', part=pinion, follows=gear, ratio=-2)['part']['joint']
    assert linked['follows'] == {'part': gear, 'ratio': -2, 'offset': 0} and linked['value'] == 0, linked
    call('follow_joint', part=rack, follows=pinion, ratio=mm_per_degree)
    out = call('edit_joint', part=gear, value=30)
    assert [x['part'] for x in out['moved_with']] == [pinion, rack], out['moved_with']
    near([x['value'] for x in out['moved_with']], [-60, -60 * mm_per_degree], 1e-3, 'the pinion turns twice as far the other way; the rack slides with it')
    near(row(rack)['box'][0][0], 330 - 40 - 60 * mm_per_degree, 1e-3, 'the rack itself')
    out = call('edit_joint', part=rack, value=90 * mm_per_degree)        # moved from the rack: the pinion and the gear go with it
    near([x['value'] for x in out['moved_with']], [-45, 90], 1e-3, 'the gear and the pinion, moved by the rack')
    st = {x['id']: x for x in call('get_state')['parts']}
    assert st[gear]['joint']['followed_by'] == [pinion] and st[rack]['joint']['follows']['part'] == pinion, st[gear]['joint']
    assert 'moves with Gear' in st[pinion]['joint']['moves'] and 'Rack (%s) moves with it' % rack in st[pinion]['joint']['moves'], st[pinion]['joint']['moves']
    limit = 30 / mm_per_degree / 2                                     # the rack's end, as far as the gear goes
    err = fails('edit_joint', 'Rack moves with Gear and slides from -30 mm to 30 mm', part=gear, value=-100)
    assert f'from -{limit:.4f}° to {limit:.4f}°' in err, err
    fails('follow_joint', 'two joints cannot each follow the other', part=gear, follows=rack, ratio=1)
    fails('follow_joint', 'has no joint', part=gear, follows=frame, ratio=1)
    fails('follow_joint', '"ratio" is how far Gear moves for each mm', part=gear, follows=button, ratio=0)
    call('delete_joint', part=gear)
    assert 'follows' not in row(pinion)['joint'], 'what followed it moves on its own'
    call('undo')
    assert row(pinion)['joint']['follows']['part'] == gear
    call('follow_joint', part=rack, follows=None)
    assert 'follows' not in row(rack)['joint']
    call('undo')
    step('gears, a pinion and a rack move together from any of them, each as far as its ratio says, inside every one\'s limits')

    # by hand: the pinion's ring, 40° round; the gear and the rack go with it, in one undo step
    p.js('document.querySelector(\'[data-part="%s"]\').click()' % pinion)
    p.wait('!!document.querySelector("#browser-actions .joint-together")')
    together = p.js('document.querySelector("#browser-actions .joint-together").textContent')
    assert together == 'Moves with Gear, -2 × as far. Rack moves with it.', together
    near(float(p.js('document.querySelector("#browser-actions .joint-range").max')), 30 / mm_per_degree, 1e-3, 'the slider stops where the rack does')
    call('set_view', view='top')
    h = p.js('corecad.jointHandle')
    assert h and h['part'] == pinion and h['value'] == 90, h
    p.move(h['x'], h['y'])
    p.drag(h['x'], h['y'], *h['ahead'], steps=20)
    p.wait('!corecad.busy')
    near([row(x)['joint']['value'] for x in (gear, pinion, rack)], [-65, 130, 130 * mm_per_degree], 1e-3, 'the pinion turned 40° by hand, the others with it')
    assert call('undo')['undone'] == 'Turn Pinion to 130°'
    near([row(x)['joint']['value'] for x in (gear, pinion, rack)], [-45, 90, 90 * mm_per_degree], 1e-3, 'undone together')
    call('redo')
    p.screenshot(shots / 'joints_gears.png')
    step('by hand: the pinion\'s ring dragged 40°; the gear and the rack move with it, one undo step; the slider stops at the rack\'s end')

    # ---- a loop that closes: an engine's crank, its piston, and the rod between them, pinned to the crank
    Y, throw, rod_length = 150, 10, 40
    crank = part('Crank')
    s = call('add_sketch', plane='XY', part=crank)
    call('add_to_sketch', sketch=s['id'], shapes=[{'type': 'rectangle', 'center': [5, 0], 'width': 20, 'height': 10},
                                                   {'type': 'circle', 'center': [throw, 0], 'diameter': 6}])
    call('extrude', sketch=s['id'], distance=5)
    call('move_part', part=crank, position=[0, Y, 0])
    piston = block('Piston', [16, 16, 16], position=[throw + rod_length, Y, 0])
    rod = part('Rod')
    s = call('add_sketch', plane='XY', part=rod)
    call('add_to_sketch', sketch=s['id'], shapes=[{'type': 'rectangle', 'center': [-rod_length / 2, 0], 'width': rod_length + 12, 'height': 10},
                                                   {'type': 'circle', 'center': [0, 0], 'diameter': 6},
                                                   {'type': 'circle', 'center': [-rod_length, 0], 'diameter': 6}])
    call('extrude', sketch=s['id'], distance=4)
    call('move_part', part=rod, position=[throw + rod_length, Y, 6])
    call('move_part', part=rod, parent=piston)                         # it hangs on the piston, by its wrist pin
    call('add_joint', part=crank, type='revolute', axis='z')
    call('add_joint', part=piston, type='slider', axis='x', min=-15, max=0)
    call('add_joint', part=rod, type='revolute', axis='z')

    def hole_at(pid, x):
        edges = call('list_edges', part=pid, edges={'kind': 'circle'})[0]['edges']
        return min(edges, key=lambda e: abs(e['center'][0] - x) + abs(e['center'][1] - Y))['edge']
    pinned = call('pin_part', part=rod, axis={'edge': hole_at(rod, throw)}, on={'part': crank, 'edge': hole_at(crank, throw)})
    pin = pinned['part']['pin']
    assert pin['on'] == crank and pin['holds'] is True and pin['loop'] == [rod, piston, crank] and 'moved_with' not in pinned, pinned
    near(pin['through'][:2], [throw, Y], 1e-3, 'the pin is at the end of the rod, on the crank\'s')

    def piston_at(deg):                                               # where the rod reaches from the crank's pin
        t = math.radians(deg)
        return throw * math.cos(t) + math.sqrt(rod_length ** 2 - (throw * math.sin(t)) ** 2) - (throw + rod_length)
    out = call('edit_joint', part=crank, value=90)
    moved = {x['part']: x['value'] for x in out['moved_with']}
    near([moved[piston], moved[rod]], [piston_at(90), -math.degrees(math.asin(throw / rod_length))], 1e-3, 'the crank a quarter round: the piston drawn in, the rod leaning')
    assert row(rod)['pin']['holds'] is True
    assert 'in the loop that the pin of Rod (%s) closes: moving it moves Rod, Piston' % rod in row(crank)['joint']['moves'], row(crank)['joint']['moves']
    err = fails('edit_joint', 'Piston would slide to', part=crank, value=180)   # the piston may go 15 mm in, and would go 20
    assert 'past its limits (from -15 mm to 0 mm). Crank goes as far as' in err, err
    assert row(crank)['joint']['value'] == 90, 'a refused move moves nothing'
    call('set_number', name='stop', value=90)
    call('edit_joint', part=crank, max='stop')
    call('set_number', name='stop', value=45)
    assert row(crank)['joint']['value'] == 45 and row(rod)['pin']['holds']
    near(row(piston)['joint']['value'], piston_at(45), 1e-3)
    call('undo')
    call('edit_joint', part=crank, max=None)
    call('edit_joint', part=piston, min=-25)
    call('edit_joint', part=crank, value=180)
    near(row(piston)['joint']['value'], -20, 1e-3, 'the crank half round: the piston drawn in by twice its throw')
    call('edit_joint', part=crank, value=200)                         # past the dead centre, where the piston cannot say which way
    call('edit_joint', part=piston, value=piston_at(250))               # moved from the piston: the crank goes on round
    near(row(crank)['joint']['value'], 250, 1e-3, 'pushed from the piston, the crank goes on the way it was going')
    call('edit_joint', part=crank, value=90)
    out = call('move_part', part=crank, position=[0, Y + 2, 0])         # the crank's bearing moved: the loop closes again
    assert row(rod)['pin']['holds'] is True and out.get('moved_with'), out.get('moved_with')
    call('undo')
    fails('pin_part', 'cannot be brought onto Plate\'s line', part=gear, axis='z', on={'part': plate, 'axis': 'z'})
    fails('pin_part', 'cannot be pinned to itself', part=rod, axis='z', on={'part': rod, 'axis': 'x'})
    call('pin_part', part=rod, on=None)
    assert 'pin' not in row(rod)
    call('undo')
    step('a rod pinned to a crank closes a loop: the crank turned, the piston and the rod follow; refused at the piston\'s limit; pushed from the piston; closed again when the crank is moved')

    # by hand: the crank's ring, 40° round; the piston and the rod go with it, in one undo step
    p.js('document.querySelector(\'[data-part="%s"]\').click()' % rod)
    p.wait('!!document.querySelector("#browser-actions .joint-together")')
    said = p.js('document.querySelector("#browser-actions .joint-together").textContent')
    assert said == "In the loop Rod's pin closes: Piston, Crank move with it. Pinned to Crank.", said
    p.js('document.querySelector(\'[data-part="%s"]\').click()' % crank)
    call('set_view', view='top')
    h = p.js('corecad.jointHandle')
    assert h and h['part'] == crank and h['value'] == 90, h
    p.move(h['x'], h['y'])
    p.drag(h['x'], h['y'], *h['ahead'], steps=20)
    p.wait('!corecad.busy')
    near([row(crank)['joint']['value'], row(piston)['joint']['value']], [130, piston_at(130)], 1e-3, 'turned 40° by hand, the piston with it')
    assert row(rod)['pin']['holds'] is True
    assert call('undo')['undone'] == 'Turn Crank to 130°'
    near(row(piston)['joint']['value'], piston_at(90), 1e-3, 'undone together')
    call('redo')
    p.screenshot(shots / 'joints_engine.png')
    step('by hand: the crank\'s ring dragged 40°; the piston and the rod keep to it, one undo step')

    # ---- saved and opened again, joints and descriptions are there
    doc = call('get_document')
    call('new_document')
    call('load_document', document=doc)
    st = call('get_state')
    assert st['description'].startswith('A small cabinet') and next(x for x in st['parts'] if x['id'] == door)['joint']['value'] == after
    assert next(x for x in st['parts'] if x['id'] == rack)['joint']['follows']['part'] == pinion
    assert next(x for x in st['parts'] if x['id'] == rod)['pin']['holds'] is True
    step('a project keeps its joints, where they stand and what they follow, its pins, and its descriptions')

    driver = part('Test wheel')
    call('add_joint', part=driver, type='revolute', axis='z')
    call('follow_joint', part=crank, follows=driver, ratio=1, offset='stop / 2')
    assert row(crank)['joint']['value'] == 45 and row(driver)['joint']['value'] == 0 and row(rod)['pin']['holds']
    call('follow_joint', part=crank, follows=None)
    lid = part('Test lid')
    call('move_part', part=crank, position=[0, Y + 500, 0])
    assert not row(rod)['pin']['holds']
    call('move_part', part=lid, position=[0, 'stop', 0])
    call('set_number', name='stop', value=60)
    assert row(lid)['position'][1] == 60 and not row(rod)['pin']['holds']
    step('clamping and coupling a crank preserve the loop, a previously open loop does not block a change')

    call('new_document', name='Linked slides')
    lead = part('Driver')
    slide = part('Slide')
    call('set_number', name='span', value=4)
    call('add_joint', part=lead, type='slider', axis='x', min=0, max='span')
    call('add_joint', part=slide, type='slider', axis='y', min='-span * 5', max=8)
    call('edit_joint', part=lead, value=3)
    link = call('follow_joint', part=slide, follows=lead, ratio='-span', offset='span / 2')['part']['joint']
    assert link['value'] == -10 and link['follows']['formulas'] == {'ratio': '-span', 'offset': 'span / 2'}, link
    call('edit_joint', part=slide, min='-span * 4')
    call('set_number', name='span', value=2, rename='travel')
    assert row(lead)['joint']['value'] == 2 and row(slide)['joint']['value'] == -3
    assert row(slide)['joint']['formulas'] == {'min': '-travel * 4'}
    assert row(slide)['joint']['follows']['formulas']['offset'] == 'travel / 2'
    call('undo')
    assert row(slide)['joint']['value'] == -10
    call('redo')
    doc = call('get_document')
    fails('set_number', 'ratio', name='travel', value=0)
    fails('edit_joint', 'more than max', part=slide, min='travel * 5')
    fails('follow_joint', 'other than 0', part=slide, follows=lead, ratio='travel - 2')
    assert call('get_document') == doc
    call('load_document', document=doc)
    assert row(slide)['joint']['follows']['formulas']['ratio'] == '-travel'
    call('follow_joint', part=slide, follows=None)
    call('edit_joint', part=slide, min=None)
    assert 'formulas' not in row(slide)['joint']
    assert call('get_state')['numbers'][0]['used_by'] == ['joint max of Driver']
    step('joint limits, ratio and offset follow a number together, errors leave everything intact')

    errors = p.errors()
    assert not errors, errors
    print('ALL JOINT CHECKS PASSED')


if __name__ == '__main__':
    with Browser(size=(1400, 900)) as b:
        try:
            run(b.page, sys.argv[1] if len(sys.argv) > 1 else 'index.html?test=1')
        except Exception as e:
            b.page.screenshot(ROOT / '.scratch' / 'e2e_joints_failure.png')
            import traceback
            where = traceback.extract_tb(e.__traceback__)[-1]
            print('FAILED:', e or f'line {where.lineno}: {where.line}')
            for line in b.page.errors():
                print('  ', line)
            sys.exit(1)
