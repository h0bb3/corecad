"""The command set (window.corecad.run, src/api/commands.js) against the real kernel.

Run with: python tools/e2e_api.py. Every edit here goes through commands, the way a
script or an agent would drive the page; tools/e2e.py covers the mouse and the keys.

There is one way to do each thing, so what a test needs often takes several commands:
`sketch`, `block`, `rod` and `ball` below put them together, as an agent would.
"""
import base64
import json
import math
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402
from e2e_export import read_glb, volume as mesh_volume, box as mesh_box  # noqa: E402

COMMANDS = ('get_state get_selection measure check_interference check_clearance check_thickness check_draft recommend_orientation inspect_holes center_of_mass get_bom get_document load_document new_document edit_document set_number get_sketch list_faces list_edges '
            'add_sketch add_to_sketch set_dimension add_dimension add_constraint remove_from_sketch '
            'extrude revolve sweep loft import fillet chamfer shell mirror edit_feature '
            'add_part add_group combine move_part add_joint edit_joint follow_joint pin_part delete_joint copy_part set_color edit_part unlink_part delete_part delete_feature '
            'undo redo reload_app cancel_edit export screenshot set_view inspect_section set_section set_xray '
            'add_drawing edit_drawing edit_drawing_dimension delete_drawing add_view add_section_view add_detail_view add_revision add_surface_symbol move_view align_view add_drawing_dimension add_datum add_geometric_tolerance remove_from_drawing get_drawing '
            'list_notes add_note edit_note delete_note').split()
# Shared folders (src/api/shared.js): the page has them where it has a store, the one at vibedit.app or ?store=.
SHARED = 'add_shared_folder list_shared open_shared save_shared edit_shared share_link remove_link update_import'.split()
COMMANDS += SHARED
GONE = ['add_box', 'add_cylinder', 'add_sphere', 'hole', 'ungroup', 'list_dimensions']


def run(p, url='index.html?test=1'):
    p.goto(url)
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)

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

    def volume(result=None):
        bodies = (result or call('get_state'))['bodies']
        return sum(b['volume'] for b in bodies)

    def near(a, b, tol=0.02, what=''):
        assert abs(a - b) <= tol, f'{what}: {a} is not {b}'

    def step(text):
        print('PASS ' + text)

    # ---- what a solid takes: a part, a sketch, shapes in it, an extrusion or a turn
    def sketch(shapes, plane='XY', part=None):
        """A sketch with shapes in it: add_sketch makes it, add_to_sketch fills it."""
        s = call('add_sketch', plane=plane, **({'part': part} if part else {}))
        return call('add_to_sketch', sketch=s['id'], shapes=shapes)

    def part(name):
        pid = call('add_part')['part']['id']
        call('edit_part', part=pid, name=name)
        return pid

    def block(name, size, position=None):
        """A box that stands on the ground with its middle over the part's origin."""
        pid = part(name)
        s = sketch([{'type': 'rectangle', 'center': [0, 0], 'width': size[0], 'height': size[1]}], part=pid)
        call('extrude', sketch=s['id'], distance=size[2])
        if position:
            call('move_part', part=pid, position=position)
        return pid

    def rod(name, diameter, height, position=None):
        """A cylinder along Z, standing on the part's origin."""
        pid = part(name)
        s = sketch([{'type': 'circle', 'center': [0, 0], 'diameter': diameter}], part=pid)
        call('extrude', sketch=s['id'], distance=height)
        if position:
            call('move_part', part=pid, position=position)
        return pid

    def ball(name, diameter):
        """A sphere round the part's origin: a half disc on XZ, turned about its straight side."""
        r = diameter / 2
        pid = part(name)
        s = sketch([{'type': 'arc', 'center': [0, 0], 'from': [0, -r], 'to': [0, r]}, {'type': 'line', 'from': [0, r], 'to': [0, -r]}], plane='XZ', part=pid)
        call('revolve', sketch=s['id'], axis=next(e['id'] for e in s['sketch']['entities'] if e['type'] == 'line'))
        return pid

    def feature(fid):
        return next(f for f in call('get_state')['features'] if f['id'] == fid)

    content = lambda d: {k: v for k, v in d.items() if k not in ('seq', 'pseq', 'meta')}     # undo keeps the counters: ids are never used twice

    def undo_to(doc, most=80):
        for _ in range(most):
            if content(call('get_document')) == content(doc):
                return
            call('undo')
        assert content(call('get_document')) == content(doc), 'undo did not come back to where it started'

    call('new_document', name='Placement formulas')
    pid = part('Bracket')
    call('set_number', name='wall', value=4)
    placed = call('move_part', part=pid, position=['wall', 'wall + 1', '2*4'], rotation=[0, 'wall * 5', 0])['part']
    assert placed['formulas'] == {'x': 'wall', 'y': 'wall + 1', 'ry': 'wall * 5'}, placed
    copy = call('copy_part', part=pid)['part']
    assert copy['formulas'] == placed['formulas']
    call('move_part', part=pid, position=[4, 9, 8])
    changes = call('set_number', name='wall', value=6, rename='skin')['changed']
    assert [c['field'] for c in changes if c['part'] == pid] == ['x', 'ry'], changes
    doc = call('get_document')
    call('load_document', document=doc)
    a, b = call('get_state')['parts']
    assert a['position'] == [6, 9, 8] and a['rotation'] == [0, 30, 0] and a['formulas'] == {'x': 'skin', 'ry': 'skin * 5'}, a
    assert b['position'][1] == 7 and b['formulas']['y'] == 'skin + 1', b
    fails('move_part', 'no number named', part=pid, rotation=[0, 'wall', 0])
    fails('set_number', 'x of Bracket', name='skin', value=None)
    doc['parts'][0]['pos'][0] = 77
    fails('load_document', 'skin gives 6', document=doc)
    assert call('get_state')['parts'][0] == a
    step('position and rotation follow a renamed number across copies and reload, one axis released')

    # ---- a plate: a part, an empty sketch, a rectangle with its dimensions, an extrusion
    call('new_document', name='Command test')
    fails('add_sketch', 'make one with add_part')
    first = call('add_part')['part']
    assert first == {'id': 'o1', 'name': 'Part 1', 'kind': 'empty', 'parent': None, 'position': [0, 0, 0], 'rotation': [0, 0, 0], 'features': [], 'bodies': []}, first
    s = call('add_sketch', plane='XY')
    assert s['status'] == 'ok' and s['part'] == 'o1' and s['sketch']['entities'] == [] and s['sketch']['regions'] == [], s
    fails('extrude', 'no closed region', distance=5)
    s = call('add_to_sketch', shapes=[{'type': 'rectangle', 'corner': [0, 0], 'width': 60, 'height': 40}])
    assert s['sketch']['degrees_of_freedom'] == 0 and len(s['sketch']['regions']) == 1, s['sketch']
    sketch1 = s['id']
    r = call('extrude', distance=10)
    assert r['status'] == 'ok' and r['type'] == 'extrude', r
    near(volume(r), 24000, what='plate')
    body = r['bodies'][0]['id']
    assert r['bodies'][0]['box'] == [[0, 0, 0], [60, 40, 10]], r['bodies']
    step('a part, a sketch, a rectangle with its dimensions and a 10 mm extrusion: 24,000 mm3')

    glb = call('export', format='glb', part='o1')
    assert glb['filename'] == 'Command test - Part 1.glb' and glb['bytes'] < 65536
    model, = read_glb(base64.b64decode(glb['base64']))
    assert model['name'] == 'Part 1' and set(model['painted']) == {'#BAC8CA'}
    assert mesh_box(model['vertices']) == [[0, 0, -40], [60, 10, 0]]
    near(mesh_volume(model), 24000, 0.01, 'GLB in metres')
    step('GLB by part id, neutral material, Y up, closed and at scale')

    # ---- faces and edges by description
    faces = call('list_faces')[0]['faces']
    top = next(f for f in faces if f.get('side') == 'top')
    assert top['normal'] == [0, 0, 1] and top['center'] == [30, 20, 10] and len(faces) == 6, faces
    edges = call('list_edges', edges={'parallel': 'z'})[0]['edges']
    assert len(edges) == 4 and all(e['length'] == 10 for e in edges), edges
    assert len(call('list_edges')[0]['edges']) == 12
    step('faces and edges listed and chosen by description')

    # ---- a hole through: a circle sketched on the top face, cut
    s = sketch([{'type': 'circle', 'center': [20, 20], 'diameter': 8}], plane='top')
    assert s['sketch']['plane'] == {'face_of_body': body} and s['sketch']['degrees_of_freedom'] == 0, s['sketch']
    r = call('extrude', operation='cut', through_all=True)
    near(volume(r), 24000 - math.pi * 16 * 10, what='through cut')
    assert not r['problems'], r['problems']
    step('circle on the top face, cut through: %.2f mm3' % volume(r))

    # ---- four real fillets on the vertical edges
    r = call('fillet', edges={'parallel': 'z'}, radius=4)
    near(volume(r), (2400 - math.pi * 16 - 4 * (16 - 4 * math.pi)) * 10, what='fillets')   # 23,360
    fillet = r['id']
    step('four R4 fillets chosen as "parallel to z": %.2f mm3' % volume(r))
    for flipped in (False, True):
        cut = dict(plane='XY', at=5, flip=flipped)
        profile = call('inspect_section', **cut)
        assert not profile['approximate'] and profile['loops'] == 2, profile
        near(profile['area_mm2'], 2336, 1e-6, 'filleted plate with hole')
        near(profile['perimeter_mm'], 168 + 16 * math.pi, 1e-6, 'rounded corners and hole')
        dxf = call('export', format='dxf', section=cut)['text'].splitlines()
        assert (dxf.count('LINE'), dxf.count('ARC'), dxf.count('CIRCLE')) == (4, 4, 1)
        assert call('export', format='svg', section=cut)['text'].count('A4 4 0 0 ') == 4
    step('cross section of the fillets and bore as real arcs and a circle in both files')

    # ---- parametric: the width dimension drives everything after it
    sk = call('get_sketch', sketch=sketch1)
    width = next(d for d in sk['dimensions'] if d['value'] == 60)
    r = call('set_dimension', sketch=sketch1, dimension=width['id'], value=80)
    wide = (3200 - math.pi * 16 - 4 * (16 - 4 * math.pi)) * 10   # 31,360
    near(volume(r), wide, what='wider plate')
    assert not r['problems'], r['problems']
    step('width 60 -> 80 rebuilds hole and fillets with their references')

    # ---- a blind hole (a cut on a face goes into the body) and a chamfer
    sketch([{'type': 'circle', 'center': [60, 20], 'diameter': 6}], plane='top')
    r = call('extrude', operation='cut', distance=5)
    near(volume(r), wide - math.pi * 9 * 5, what='blind hole')
    before = volume(r)
    r = call('chamfer', edges={'on': 'bottom', 'kind': 'line'}, distance=1)
    assert r['status'] == 'ok' and volume(r) < before - 1, (r['status'], volume(r), before)
    step('a blind hole as a circle cut 5 deep, and a chamfer on the bottom edges')

    # ---- a command that cannot be built changes nothing
    doc_before = p.js('JSON.stringify(corecad.doc.features)')
    after_chamfer = volume()
    err = fails('edit_feature', '', id=fillet, radius=500)
    assert p.js('JSON.stringify(corecad.doc.features)') == doc_before
    near(volume(), after_chamfer, what='after the refused edit')
    loose = sketch([{'type': 'line', 'from': [100, 0], 'to': [120, 0]}])['id']
    fails('extrude', 'no closed region', sketch=loose, distance=5)
    call('undo')
    call('undo')
    fails('fillet', 'No edge', edges={'parallel': 'x', 'length': 123}, radius=1)
    fails('add_to_sketch', 'unknown type', shapes=[{'type': 'hexagon'}])
    fails('extrude', 'no argument "distanse"', distanse=5)
    fails('extrude', '"flip" reverses', sketch=sketch1, distance=-5)
    fails('nonsense', 'Unknown command')
    fails('delete_feature', 'built on', id=sketch1)
    fails('edit_feature', 'it has no radius', id=sketch1, radius=3)
    assert p.js('JSON.stringify(corecad.doc.features)') == doc_before
    step('refused commands leave the document as it was ("%s")' % err[:70])

    # ---- editing, undo and redo
    r = call('edit_feature', id=fillet, radius=2)
    assert volume(r) > after_chamfer, 'smaller fillets leave more material'
    u = call('undo')
    near(volume(u), after_chamfer, what='undo')
    d = call('redo')
    near(volume(d), volume(r), what='redo')
    r = call('edit_feature', id=fillet, suppressed=True)
    assert r['status'] == 'suppressed', r
    call('edit_feature', id=fillet, suppressed=False, name='Round corners')
    assert feature(fillet)['name'] == 'Round corners'
    step('edit, suppress, rename, undo and redo')

    # ---- a dialog open in the page: the commands wait their turn, and can close it
    p.key('e')
    p.wait('corecad.editing')
    assert call('get_state')['editing'] is True
    fails('fillet', 'is open in the page', edges='all', radius=1)
    assert call('cancel_edit') == {'cancelled': True}
    assert p.js('corecad.editing') is False and call('cancel_edit') == {'cancelled': False}
    step('an open dialog blocks changes until it is closed or cancel_edit is called')

    # ---- files and a picture
    final = volume()
    step_file = call('export', format='step')
    assert step_file['text'].startswith('ISO-10303-21') and step_file['bytes'] > 5000, step_file['text'][:40]
    stl = base64.b64decode(call('export', format='stl')['base64'])
    assert len(stl) == 84 + 50 * int.from_bytes(stl[80:84], 'little') and len(stl) > 5000
    dxf_face = call('export', format='dxf', face='top')
    assert dxf_face['format'] == 'dxf' and dxf_face['outer'] == 1 and dxf_face['holes'] == 2 and 'AC1009' in dxf_face['text'] and 'OUTER' in dxf_face['text'] and 'HOLES' in dxf_face['text'], dxf_face
    near(dxf_face['width'], 80, 0.01, 'dxf face width')
    near(dxf_face['height'], 40, 0.01, 'dxf face height')
    svg_sketch = call('export', format='svg', sketch=sketch1)
    assert svg_sketch['format'] == 'svg' and 'width="80mm"' in svg_sketch['text'] and 'height="40mm"' in svg_sketch['text'] and 'viewBox="0 0 80 40"' in svg_sketch['text']
    fails('export', 'not both', format='dxf', face='top', sketch=sketch1)
    fails('export', 'for 2d formats', format='step', face='top')
    project = call('get_document')
    assert project['format'] == 'corecad' and len(project['features']) == len(call('get_state')['features'])
    fails('export', 'get_document', format='corecad')
    assert call('set_view', view='home') == {'view': 'home', 'fitted': True} and call('set_view') == {'fitted': True}
    fails('set_view', 'nothing to do', fit=False)
    shot = call('screenshot', max=900)
    png = base64.b64decode(shot['png'].split(',', 1)[1])
    assert png[:8] == b'\x89PNG\r\n\x1a\n' and max(shot['width'], shot['height']) <= 900
    fails('screenshot', 'no argument "view"', view='home')
    out = ROOT / '.scratch' / 'e2e_api.png'
    out.parent.mkdir(exist_ok=True)
    out.write_bytes(png)
    step('STEP, STL, the project and a %dx%d picture of the view as set_view left it' % (shot['width'], shot['height']))

    # ---- the document round trip, and the page shows what the commands did
    call('new_document')
    assert call('get_state')['bodies'] == []
    back = call('load_document', document=project)
    near(volume(back), final, what='reloaded project')
    assert p.js('document.getElementById("metrics").textContent').startswith('1 body'), 'the page shows the body'
    tools = p.js('corecad.tools.map(t => t.name)')
    assert set(tools) == set(p.js('Object.keys(corecad.commands)')) and len(tools) >= 20
    assert p.js('corecad.tools.every(t => t.description.length > 20 && t.input.type === "object")')
    step('project reloaded to the same volume; %d tools described' % len(tools))

    # ---- parts: each with a history and a place of its own
    def vol(result, part):
        return sum(b['volume'] for b in result['bodies'] if b['part'] == part)

    def row(result_or_state, name):
        return next(x for x in result_or_state['parts'] if x['name'] == name)

    def stl_box():
        data = base64.b64decode(call('export', format='stl')['base64'])
        n = int.from_bytes(data[80:84], 'little')
        import struct
        pts = [struct.unpack_from('<3f', data, 84 + t * 50 + 12 + c * 12) for t in range(n) for c in range(3)]
        return [[round(min(q[i] for q in pts), 2) for i in range(3)], [round(max(q[i] for q in pts), 2) for i in range(3)]]

    call('new_document', name='Parts')
    assert block('Plate', [60, 40, 12]) == 'o1'
    st = call('get_state')
    assert row(st, 'Plate')['kind'] == 'part' and row(st, 'Plate')['box'] == [[-30, -20, 0], [30, 20, 12]], row(st, 'Plate')
    near(vol(st, 'o1'), 28800, what='the block')
    assert rod('Pin', 10, 30, position=[15, 0, -5]) == 'o2'
    st = call('get_state')
    assert row(st, 'Pin')['box'] == [[10, -5, -5], [20, 5, 25]] and row(st, 'Pin')['position'] == [15, 0, -5], row(st, 'Pin')
    assert st['current_part'] == 'o2' and [x['name'] for x in st['parts']] == ['Plate', 'Pin'] and [f['part'] for f in st['features']] == ['o1', 'o1', 'o2', 'o2'], st
    fails('add_part', 'no argument "name"', name='Plate')
    fails('add_part', 'no argument "position"', position=[1, 2, 3])
    step('a block and a rod as parts: each made empty, named, drawn, extruded and placed by a command of its own')

    # ---- combine: where the parts stand; the tool is kept under the part it changed
    cut = call('combine', part='Plate', operation='cut', **{'with': ['Pin']})
    near(vol(cut, 'o1'), 28800 - math.pi * 25 * 12, what='plate with a hole')
    saved = call('get_document')
    fails('inspect_section', 'no active section')
    profile = call('inspect_section', plane='xy')
    assert profile['section'] == dict(plane='XY', at=6, flip=False) and not profile['approximate'], profile
    assert (profile['loops'], profile['outer'], profile['holes']) == (2, 1, 1)
    assert [q['name'] for q in profile['parts']] == ['Plate']
    near(profile['area_mm2'], 2400 - 25 * math.pi, 1e-6)
    near(profile['perimeter_mm'], 200 + 10 * math.pi, 1e-6)
    assert call('get_selection')['looking']['section'] is None
    call('set_section', plane='XY', at=6)
    assert call('inspect_section') == profile
    outside = call('inspect_section', at=100)
    assert [outside[k] for k in ('loops', 'area_mm2', 'perimeter_mm', 'width_mm', 'height_mm')] == [0] * 5 and not outside['parts']
    assert call('inspect_section', plane='XZ', at=0)['area_mm2'] == 600
    dxf = call('export', format='dxf', section={})
    assert dxf['filename'] == 'Parts-section-XY-6mm.dxf' and 'CIRCLE' in dxf['text'] and dxf['holes'] == 1
    svg = call('export', format='svg', section=dict(plane='XY', at=3.25, flip=True))
    assert svg['filename'] == 'Parts-section-XY-3.25mm.svg' and 'width="60mm" height="40mm"' in svg['text']
    assert svg['text'].index('id="HOLES"') < svg['text'].index('id="OUTER"')
    fails('inspect_section', '"XY", "XZ" or "YZ"', plane='top')
    fails('inspect_section', 'number', plane='XY', at=None)
    fails('inspect_section', 'true or false', flip='false')
    fails('export', 'only one', format='svg', section={}, face='top')
    fails('export', 'only one', format='dxf', section={}, sketch='f1')
    fails('export', 'for 2d formats', format='stl', section={})
    fails('export', 'object', format='dxf', section='XY')
    fails('export', 'object', format='dxf', section={'offset': 2})
    fails('export', 'No cut', format='svg', section={'at': 100})
    assert call('inspect_section') == profile and call('get_document') == saved
    call('set_section', plane=None)
    step('inspect_section and DXF/SVG on a real cut, active and explicit, with no view or document change')
    assert row(cut, 'Pin')['tool_of'] == 'o1' and row(cut, 'Pin')['parent'] == 'o1' and cut['type'] == 'combine' and cut['part'] == 'o1', cut
    assert [b.get('shown', True) for b in cut['bodies']] == [True, False]
    assert [f['part'] for f in call('list_faces')] == ['o1'], 'a tool that was used up is not listed unless asked for'
    assert len(call('list_faces', part='Pin')[0]['faces']) == 3
    moved = call('move_part', part='Pin', position=[-5, 0, -5])
    assert moved['part']['position'] == [-5, 0, -5]
    near(vol(moved, 'o1'), 28800 - math.pi * 25 * 12, what='the hole moved')
    wall = next(f for f in call('list_faces', part='Plate')[0]['faces'] if f['kind'] == 'cylinder')
    near(wall['center'][0], -5, 1e-4, 'the hole is where the tool is')
    step('combine cuts one part out of another; moving the tool moves the hole')

    # ---- a part turned: its tools turn with it, and it is described where it stands
    turned = call('move_part', part='Plate', rotation=[0, 0, 90])
    assert turned['part']['rotation'] == [0, 0, 90] and turned['part']['position'] == [0, 0, 0] and turned['part']['box'] == [[-20, -30, 0], [20, 30, 12]], turned['part']
    near(vol(turned, 'o1'), 28800 - math.pi * 25 * 12, what='turned plate')
    faces = call('list_faces', part='Plate')[0]['faces']
    wall = next(f for f in faces if f['kind'] == 'cylinder')
    assert [round(v, 4) for v in wall['center']] == [0, -5, 6], wall
    right = next(f for f in faces if f.get('side') == 'right')
    assert right['center'] == [20, 0, 6] and right['normal'] == [1, 0, 0], right
    assert len(call('list_edges', part='Plate', edges={'parallel': 'x'})[0]['edges']) == 4, 'directions are those of space'
    # a sketch on its top face is drawn in the part's own coordinates: (20, -10) there is (10, 20) in space
    blind = sketch([{'type': 'circle', 'center': [20, -10], 'diameter': 4}], plane={'part': 'Plate', 'side': 'top'})
    assert blind['part'] == 'o1' and blind['sketch']['part'] == 'o1'
    hole = call('extrude', sketch=blind['id'], operation='cut', distance=5)
    near(vol(hole, 'o1'), 28800 - math.pi * 25 * 12 - math.pi * 4 * 5, what='blind hole on the turned plate')
    bore = next(f for f in call('list_faces', part='Plate')[0]['faces'] if f['kind'] == 'cylinder' and f.get('radius') == 2)
    assert [round(v, 4) for v in bore['center']] == [10, 20, 9.5], bore
    sk = sketch([{'type': 'circle', 'center': [-20, 10], 'diameter': 6}], plane={'part': 'Plate', 'side': 'top'})
    through = call('extrude', sketch=sk['id'], operation='cut', through_all=True)
    solid = 28800 - math.pi * 25 * 12 - math.pi * 4 * 5 - math.pi * 9 * 12
    near(vol(through, 'o1'), solid, what='a second hole from a sketch')
    step('a turned part: faces and edges in space, sketches on it in its own frame')

    # ---- a copy of its own and a linked copy: made where the original stands, then placed
    copy = call('copy_part', part='Plate')
    assert copy['part']['id'] == 'o3' and copy['part']['kind'] == 'part' and copy['copy_of'] == 'o1' and copy['part']['name'] == 'Plate copy' and copy['part']['box'] == [[-20, -30, 0], [20, 30, 12]], copy['part']
    copy = call('move_part', part='o3', position=[0, 80, 0])
    assert copy['part']['box'] == [[-20, 50, 0], [20, 110, 12]], copy['part']
    near(vol(copy, 'o3'), solid, what='the copy builds the same')
    twin = call('copy_part', part='Plate', linked=True)
    tid = twin['part']['id']
    assert twin['part']['kind'] == 'linked copy' and twin['part']['copy_of'] == 'o1' and twin['part']['bodies'] == [] and twin['part']['box'] == [[-20, -30, 0], [20, 30, 12]], twin['part']
    call('edit_part', part=tid, name='Twin')
    twin = call('move_part', part=tid, position=[0, 0, 40])
    assert twin['part']['name'] == 'Twin' and twin['part']['box'] == [[-20, -30, 40], [20, 30, 52]], twin['part']
    call('edit_feature', id='f2', distance=20)
    st = call('get_state')
    assert row(st, 'Twin')['box'][1][2] == 60 and row(st, 'Plate copy')['box'][1][2] == 12, (row(st, 'Twin'), row(st, 'Plate copy'))
    assert st['current_part'] == 'o1'
    fails('add_sketch', 'linked copy', part='Twin')
    fails('delete_part', 'with_dependents', part='Plate')
    fails('copy_part', 'no argument "position"', part='Plate', position=[0, 0, 1])
    step('a copy of its own keeps its shape; a linked copy follows the original')

    # ---- what is refused changes nothing
    block('Block', [10, 10, 10])
    ball('Ball', 20)
    assert row(call('get_state'), 'Ball')['box'] == [[-10, -10, -10], [10, 10, 10]], row(call('get_state'), 'Ball')
    both = call('combine', part='Block', operation='intersect', **{'with': ['Ball']})
    assert 0 < vol(both, row(both, 'Block')['id']) < 1000
    before = call('get_document')
    assert 'would break' in fails('move_part', 'Combine', part='Ball', position=[100, 0, 0])
    fails('combine', 'with itself', part='Block', operation='cut', **{'with': ['Block']})
    fails('combine', 'stands under', part='Ball', operation='cut', **{'with': ['Block']})
    fails('move_part', 'no part', part='Nobody', position=[1, 0, 0])
    fails('move_part', 'Say where', part='Block')
    fails('move_part', 'no argument "by"', part='Block', by=[1, 0, 0])
    fails('move_part', 'no argument "turn"', part='Block', turn={'axis': 'z', 'angle': 90})
    fails('move_part', 'under itself', part='Block', parent='Ball')
    assert call('get_document') == before
    step('a move that would empty an intersection, and other mistakes, are refused and change nothing')

    # ---- a group moves and hides what is in it; export has what is to be seen, where it stands
    group = call('add_group')['part']
    assert group['kind'] == 'group' and group['name'] == 'Group 1' and group['contains'] == [] and group['parent'] is None and 'box' not in group, group
    fails('add_group', 'no argument "parts"', parts=['Block'])
    call('edit_part', part=group['id'], name='Group')
    call('move_part', part='Block', parent='Group')
    lifted = call('move_part', part='Group', position=[0, 0, 100])
    assert lifted['part']['kind'] == 'group' and lifted['part']['contains'] == [row(lifted_state := call('get_state'), 'Block')['id']], lifted['part']
    assert row(lifted_state, 'Block')['box'] == [[-5, -5, 100], [5, 5, 110]] and lifted['part']['box'] == [[-5, -5, 100], [5, 5, 110]]
    assert stl_box() == [[-20, -30, 0], [20, 110, 110]]
    hidden = call('edit_part', part='Group', hidden=True)
    assert [b.get('shown', True) for b in hidden['bodies'] if b['part'] == row(call('get_state'), 'Block')['id']] == [False]
    assert stl_box() == [[-20, -30, 0], [20, 110, 60]], stl_box()
    gone = call('delete_part', part='Plate', with_dependents=True)
    assert set(gone['deleted']['parts']) == {'o1', 'o2', tid} and 'Twin' not in [x['name'] for x in gone['parts']], gone['deleted']
    call('undo')
    own = call('unlink_part', part='Twin')
    assert own['part']['kind'] == 'part' and own['part']['name'] == 'Twin' and len(own['part']['features']) == 7 and own['part']['box'] == [[-20, -30, 40], [20, 30, 60]], own['part']
    assert p.js('document.querySelectorAll("[data-part]").length') == len(call('get_state')['parts']), 'the page lists every part'
    step('a group, hiding, export in place, delete with dependents, undo, unlink')

    # ---- groups: parts are put in and taken out with move_part, and stay where they are; combine takes a group whole
    untouched = call('get_document')
    a = block('Foot A', [10, 10, 10], position=[200, 0, 0])
    b = block('Foot B', [10, 10, 10], position=[230, 0, 0])
    fid = call('add_group')['part']['id']
    call('edit_part', part=fid, name='Feet')
    call('move_part', part=fid, position=[200, 0, 0])
    call('move_part', part='Foot A', parent='Feet')
    inside = call('move_part', part='Foot B', parent='Feet')['part']
    assert inside['parent'] == fid and inside['position'] == [30, 0, 0] and inside['box'] == [[225, -5, 0], [235, 5, 10]], 'put into a group, a part stays where it is in space: %s' % inside
    state = call('get_state')
    feet = row(state, 'Feet')
    assert feet['kind'] == 'group' and feet['contains'] == [a, b] and feet['position'] == [200, 0, 0] and feet['box'] == [[195, -5, 0], [235, 5, 10]] and feet['features'] == [] and feet['bodies'] == [], feet
    assert state['current_part'] == b, 'the part that was moved is the current one, and it stands in the group'
    fresh = call('add_part')['part']
    assert fresh['parent'] is None and fresh['position'] == [0, 0, 0], 'a new part stands at the origin under nothing, whatever is current: %s' % fresh
    call('undo')
    c = block('Foot C', [10, 10, 10])
    third = call('move_part', part='Foot C', parent='Feet', position=[60, 0, 0])['part']
    assert third['parent'] == fid and third['box'] == [[255, -5, 0], [265, 5, 10]], 'with a parent and a position: there, in the parent\'s frame: %s' % third
    loose = block('Loose', [10, 10, 10], position=[0, 300, 0])
    fails('add_sketch', 'is a group', part='Feet')
    call('edit_part', part='Feet', hidden=False)        # the group is the current part now
    fails('add_sketch', 'current part is a group')
    assert len(call('list_faces', part='Feet')) == 3, 'a listing of a group is of everything in it'
    fails('combine', 'is a group', part='Feet', operation='join', **{'with': ['Loose']})
    fails('move_part', 'under itself', part='Feet', parent='Foot A')
    slab = block('Slab', [100, 20, 4], position=[230, 0, 3])
    cut = call('combine', part='Slab', operation='cut', **{'with': ['Feet']})
    near(vol(cut, slab), 100 * 20 * 4 - 3 * 10 * 10 * 4, 1e-6, 'a group as a tool: everything in it is cut out')
    assert row(cut, 'Feet')['tool_of'] == slab and row(cut, 'Feet')['parent'] == slab
    fails('delete_part', 'with_dependents', part='Feet')
    call('undo')
    blue = call('set_color', part='Feet', color='blue')
    assert blue['part']['color'] == '#2f6fd0' and 'color' not in row(call('get_state'), 'Foot A')
    assert set(p.js('corecad.scene.filter(b => ["Foot A", "Foot B", "Foot C"].includes(corecad.parts.find(x => x.id === b.part).name)).map(b => b.color)')) == {'#2f6fd0'}, 'the colour of the group is the colour of what is in it'
    turned = call('move_part', part='Feet', rotation=[0, 0, 90])
    assert turned['part']['rotation'] == [0, 0, 90] and turned['part']['box'] == [[195, -5, 0], [205, 65, 10]], turned['part']
    whole = call('copy_part', part='Feet')
    assert whole['part']['kind'] == 'group' and whole['part']['name'] == 'Feet copy' and len(whole['part']['contains']) == 3 and whole['part']['box'] == [[195, -5, 0], [205, 65, 10]], whole['part']
    call('undo')
    # a group is taken away by moving out what is in it and deleting what is left
    for child in row(call('get_state'), 'Feet')['contains']:
        call('move_part', part=child, parent=None)
    freed = row(call('get_state'), 'Foot B')
    assert freed['parent'] is None and freed['rotation'] == [0, 0, 90] and freed['box'] == [[195, 25, 0], [205, 35, 10]], freed
    gone = call('delete_part', part='Feet')
    assert gone['deleted'] == {'parts': [fid], 'features': []} and 'Feet' not in [x['name'] for x in gone['parts']], gone['deleted']
    assert {x['name'] for x in gone['parts']} >= {'Foot A', 'Foot B', 'Foot C'}, 'what was in it is still there'
    assert p.js('document.querySelectorAll("[data-part]").length') == len(gone['parts'])
    undo_to(untouched)
    step('add_group makes a container; move_part fills and empties it; a group as a tool; colour, turn, copy')

    # ---- "this": what the person has clicked, and what their mouse rests on
    def page(point):
        return p.js('corecad.screen(' + json.dumps(point) + ')')

    def close(a, b, tol=0.35):
        return len(a) == len(b) and all(abs(x - y) <= tol for x, y in zip(a, b))

    def rest(point):
        """Moves the mouse onto a point of the model and leaves it there: that is pointing."""
        p.move(*page(point), steps=4)
        time.sleep(.45)

    call('new_document', name='Pointing')
    block('Plate', [60, 40, 12])                             # o1: its sketch f1, its body f2
    rod('Pin', 10, 30, position=[15, 0, -5])
    call('combine', part='Plate', operation='cut', **{'with': ['Pin']})
    block('Block', [20, 20, 20], position=[60, 0, 0])        # o3
    twin = call('copy_part', part='Block', linked=True)['part']['id']
    call('edit_part', part=twin, name='Twin')
    call('move_part', part=twin, position=[60, 40, 0])
    call('set_view', view='top')
    none = call('get_selection')
    assert none['selected'] == [] and none['pointed'] is None and none['part']['id'] == twin, none
    assert 'click or point' in fails('add_sketch', 'No face is selected', plane='this')
    fails('fillet', 'No edge is selected', edges='selected', radius=1)
    fails('edit_feature', 'No feature is selected', id='this', name='x')
    fails('move_part', 'has not come to rest', part='pointed', position=[1, 0, 0])

    p.click(*page([-20, 10, 12]))
    sel = call('get_selection')
    face = sel['selected'][0]
    assert len(sel['selected']) == 1 and face['kind'] == 'face' and face['part'] == 'o1' and face['part_name'] == 'Plate' and face['body'] == 'f2', face
    assert face['surface'] == 'plane' and face['side'] == 'top' and face['normal'] == [0, 0, 1] and close(face['point'], [-20, 10, 12]) and close(face['at'], [-20, 10]), face
    assert [(m['id'], m['type'], m['as']) for m in face['made_by']] == [('f2', 'extrude', 'end')] and sel['part'] == {'id': 'o1', 'name': 'Plate'}, sel
    assert 'selection' not in call('get_state') and 'between' not in sel, 'what is selected is asked for in one place'
    here = call('add_sketch', plane='this')
    assert here['part'] == 'o1' and here['sketch']['plane'] == {'face_of_body': 'f2'}, here
    call('add_to_sketch', sketch=here['id'], shapes=[{'type': 'circle', 'center': face['at'], 'diameter': 4}])
    cut = call('extrude', sketch=here['id'], operation='cut', distance=5)
    made = feature(cut['id'])
    assert made['type'] == 'extrude' and made['sketch'] == here['id'] and made['distance'] == 5, made
    solid = 28800 - math.pi * 25 * 12 - math.pi * 4 * 5
    near(vol(cut, 'o1'), solid, what='a hole where the person clicked')
    assert call('get_selection')['selected'] == [], 'what was selected is used up by the change'
    step('"a hole here": a sketch on the face that was clicked, a circle at the point that was clicked, cut')

    # the mouse resting on something is pointing at it; the next "this" is that
    rest([20, -12, 12])
    at = call('get_selection')['pointed']
    assert at and at['kind'] == 'face' and at['side'] == 'top' and close(at['at'], [20, -12]) and at['mouse_in_view'] and at['seconds_ago'] < 5, at
    there = call('add_sketch', plane='pointed')
    call('add_to_sketch', sketch=there['id'], shapes=[{'type': 'circle', 'center': [25, 15], 'diameter': 3}])
    call('extrude', sketch=there['id'], operation='cut', distance=2)
    time.sleep(.45)
    still = call('get_selection')['pointed']
    assert still and still['side'] == 'top' and close(still['at'], [20, -12]), 'the mouse has not moved: it still points there, on the rebuilt body: %s' % still
    again = call('add_sketch', plane='this')        # nothing is selected: "this" is what is pointed at
    call('add_to_sketch', sketch=again['id'], shapes=[{'type': 'circle', 'center': still['at'], 'diameter': 3}])
    again = call('extrude', sketch=again['id'], operation='cut', distance=2)
    solid -= 2 * math.pi * 2.25 * 2
    near(vol(again, 'o1'), solid, what='holes by pointing')
    step('holding the mouse on a face is pointing at it, and it still is after the model is rebuilt')

    # "make this hole deeper, and wider": the feature that made the face, and the sketch behind it
    p.click(*page([-20, 10, 7]))
    floor = call('get_selection')['selected'][0]
    assert [(m['id'], m['type']) for m in floor['made_by']] == [(made['id'], 'extrude')] and abs(floor['center'][2] - 7) < 1e-6, floor
    drawn = call('get_sketch', sketch='this')
    assert drawn['id'] == here['id'], 'the sketch behind the cut that was clicked'
    deeper = call('edit_feature', id='this', distance=6)
    assert deeper['id'] == made['id'] and deeper['type'] == 'extrude'
    solid += math.pi * 4 * 5 - math.pi * 4 * 6
    near(vol(deeper, 'o1'), solid, what='the hole that was clicked, made deeper')
    across = next(d for d in drawn['dimensions'] if d['type'] == 'diameter')
    wider = call('set_dimension', sketch=drawn['id'], dimension=across['id'], value=6)
    solid += math.pi * 4 * 6 - math.pi * 9 * 6
    near(vol(wider, 'o1'), solid, what='and wider, by the dimension of its circle')
    step('"this" as a feature and as a sketch: the ones that made the face that was clicked')

    # edges that were clicked, and a part that was clicked
    call('set_view', view='home')
    picked = 0
    for edge in [[60, -10, 20], [70, 0, 20]]:
        xy = page(edge)
        hit = p.js('corecad.pick(' + json.dumps(xy) + ', "edge")')
        assert hit and hit['type'] == 'edge', (edge, hit)
        p.click(*xy, modifiers=8 if picked else 0)
        picked += 1
    edges = call('get_selection')['selected']
    assert [(e['kind'], e['curve'], e['length'], e['part']) for e in edges] == [('edge', 'line', 20, 'o3')] * 2, edges
    rounded = call('fillet', edges='this', radius=3)
    # two R3 fillets 20 long that meet at a corner: what both would remove there is removed once
    near(vol(rounded, 'o3'), 8000 - 2 * (1 - math.pi / 4) * 9 * 20 + 27 * (5 / 3 - math.pi / 2), what='the two edges that were clicked, rounded')
    call('set_view', view='top')
    p.click(*page([60, 45, 20]))
    chosen = call('get_selection')
    assert chosen['part'] == {'id': twin, 'name': 'Twin'} and chosen['selected'][0]['linked_copy'] and chosen['selected'][0]['part'] == twin, chosen
    assert close(chosen['selected'][0]['point'], [60, 45, 20]), chosen['selected'][0]
    fails('add_sketch', 'linked copy', plane='this')
    moved = call('move_part', part='this', position=[60, 50, 0])
    assert moved['part']['id'] == twin and moved['part']['position'] == [60, 50, 0], moved['part']
    time.sleep(.45)
    assert call('get_selection')['pointed']['part'] == twin, 'the mouse still rests on the copy, where it now stands'
    assert call('move_part', part='pointed', position=[60, 40, 0])['part']['position'] == [60, 40, 0]
    p.key('Escape')
    assert call('get_selection')['pointed'] is None and p.js('corecad.pointed') is None
    step('edges and parts that were clicked or pointed at; a linked copy says what it is; Escape lets go')

    # ---- measuring, and the numbers that drive the model
    call('new_document', name='Measuring')
    call('add_part')
    sketch([{'type': 'rectangle', 'corner': [0, 0], 'width': 60, 'height': 40},
            {'type': 'circle', 'center': [15, 20], 'diameter': 8},
            {'type': 'circle', 'center': [45, 20], 'diameter': 8}])                   # f1
    call('extrude', distance=12)                                                        # f2
    call('fillet', edges={'parallel': 'z', 'kind': 'line'}, radius=4)                   # f3
    sketch([{'type': 'circle', 'center': [30, 32], 'diameter': 5}], plane='top')        # f4
    call('extrude', operation='cut', distance=6)                                        # f5
    faces = call('list_faces')[0]['faces']
    walls = [f['face'] for f in faces if f.get('hole') and f.get('radius') == 4]
    assert len(walls) == 2 and sum(1 for f in faces if f.get('radius') == 4 and not f.get('hole')) == 4, 'holes and fillets are told apart'
    m = call('measure', **{'from': 'top', 'to': 'bottom'})
    assert m['between']['distance'] == 12 and m['between']['what'] == 'between parallel faces' and m['of'][0]['size'] == [60, 40], m
    m = call('measure', **{'from': {'face': walls[0]}, 'to': {'face': walls[1]}})
    assert m['between']['distance'] == 30 and m['between']['what'] == 'between centres' and m['of'][0]['measures'] == 'Hole ⌀ 8 × 12 mm', m
    m = call('measure', **{'from': {'face': walls[0]}, 'to': 'left'})
    assert m['between']['distance'] in (15, 45) and m['between']['what'] == 'hole axis to face', m
    one = call('measure', **{'from': 'front'})
    assert one['of'][0]['size'] == [52, 12] and 'between' not in one, one
    fails('measure', 'Nothing is selected')
    fails('measure', 'from', to='top')
    step('measure: thickness, hole spacing, a hole from a side, the size of a face')

    # what the person sees and clicks: the size where the mouse rests, the distance between two clicked things
    call('set_view', view='home')
    rest([30, 6, 12])
    shown = p.js('corecad.numbers')
    assert [n['text'] for n in shown if n['kind'] == 'pointed'] == ['60', '40'], 'each number along its own side of the face: %s' % shown
    p.click(*page([30, 0, 12]))
    edge = p.js('corecad.selection')
    assert [h['type'] for h in edge] == ['edge'] and [n['text'] for n in p.js('corecad.numbers') if n['kind'] == 'measure'] == ['52'], (edge, p.js('corecad.numbers'))
    p.key('Escape')
    p.click(*page([15, 24, 12]))
    p.click(*page([45, 24, 12]), modifiers=8)
    time.sleep(.2)
    sel = call('get_selection')
    assert [e['kind'] for e in sel['selected']] == ['edge', 'edge'] and sel['selected'][0]['diameter'] == 8 and 'between' not in sel, sel['selected']
    m = call('measure')
    assert m['between']['distance'] == 30 and m['between']['what'] == 'between centres' and [abs(v) for v in m['between']['delta']] == [30, 0, 0], m['between']
    assert p.js('corecad.measured').startswith('Between them: 30 mm (between centres)')
    shown = [n['text'] for n in p.js('corecad.numbers') if n['kind'] == 'measure']
    assert '30 mm' in shown and shown.count('⌀ 8 mm') == 2, shown
    p.key('Escape')
    step('the size where the mouse rests; 30 mm between two clicked holes, for the person and (measure) for the agent')

    # the driving numbers: those of the features in get_state, those of a sketch in get_sketch
    numbers = {f['id']: f for f in call('get_state')['features']}
    assert numbers['f2']['distance'] == 12 and numbers['f3']['radius'] == 4 and numbers['f5']['distance'] == 6, numbers
    drawn = call('get_sketch', sketch='f1')
    width = next(d for d in drawn['dimensions'] if d['type'] == 'horizontal distance' and d['value'] == 60)
    wider = call('set_dimension', sketch='f1', dimension=width['id'], value=80)
    assert wider['bodies'][0]['box'][1][0] == 80, wider['bodies']
    step('the driving numbers: read in get_state and get_sketch, changed with edit_feature and set_dimension')

    # the same numbers on the model: Dimensions (D), click one, type
    p.click('[data-part="o1"]')
    p.key('d')
    labels = p.js('corecad.dimensions')
    assert sorted(l['text'] for l in labels if l['feature'] != 'f1') == sorted(['12', 'R 4', 'Ø 5', '30', '32', '6']) and all(l['editable'] for l in labels), [l['text'] for l in labels]
    overall = [n['text'] for n in p.js('corecad.numbers') if n['kind'] == 'reference']
    assert overall == ['X 80', 'Y 40', 'Z 12'], overall
    thick = next(l for l in labels if l['feature'] == 'f2')
    p.move(thick['x'], thick['y'], steps=3)
    assert [n['text'] for n in p.js('corecad.numbers') if n['kind'] == 'caption'] == ['extrusion distance · Extrude1'], 'the number under the mouse says what it is'
    p.click(thick['x'], thick['y'])
    p.wait('!!document.getElementById("dim-input")')
    assert p.js('document.getElementById("dim-input").value') == '12' and p.js('!!document.getElementById("dim-input").title'), p.js('document.getElementById("dim-input").value')
    p.key('a', modifiers=2)
    p.type('10+5')
    p.key('Enter')
    p.wait('!corecad.busy && !document.getElementById("dim-input") && corecad.build.bodies[0].bbox[1][2] === 15', timeout=30)
    assert p.js('corecad.doc.features[1].extent.distance') == 15, p.js('corecad.doc.features[1].extent')
    # a number that cannot be built is refused, and the box stays open with the old model
    rad = next(l for l in p.js('corecad.dimensions') if l['text'] == 'R 4')
    p.click(rad['x'], rad['y'])
    p.wait('!!document.getElementById("dim-input")')
    p.key('a', modifiers=2)
    p.type('500')
    p.key('Enter')
    p.wait('!corecad.busy && document.getElementById("toast").textContent.includes("cannot be built")', timeout=30)
    assert p.js('!!document.getElementById("dim-input")') and p.js('corecad.doc.features[2].radius') == 4, 'the refused number changed nothing, and can be typed again'
    # the clicked number is "this" for the agent
    chosen = call('get_selection')['dimension']
    assert chosen['is'] == 'fillet radius' and chosen['change_with'] == 'edit_feature' and chosen['arguments'] == {'id': 'f3', 'radius': 4}, chosen
    fails('set_dimension', 'not a sketch dimension', dimension='this', value=2)
    assert call('edit_feature', id='this', radius=2)['id'] == 'f3', 'the feature of the number that was clicked'
    high = next(l for l in p.js('corecad.dimensions') if l['text'] == '40')
    p.click(high['x'], high['y'])
    p.wait('!!document.getElementById("dim-input")')
    assert call('get_selection')['dimension']['is'] == 'vertical distance', call('get_selection')
    taller = call('set_dimension', dimension='this', value=50)
    assert taller['bodies'][0]['box'][1][1] == 50, taller['bodies']
    p.key('Escape')
    shot = call('screenshot', dimensions=False, max=500)
    assert shot['width'] <= 500 and p.js('document.getElementById("dimensions").classList.contains("on")'), 'a picture without the numbers leaves the view as the person had it'
    p.key('d')
    assert not p.js('document.getElementById("dimensions").classList.contains("on")'), 'D turns Dimensions off, also straight after the click that left a number'
    assert p.js('corecad.dimensions') == [], 'a feature that a command selected does not put its numbers over the model'
    p.click('[data-feature="f2"]')
    assert {l['feature'] for l in p.js('corecad.dimensions')} == {'f1', 'f2'}, 'a feature clicked in the history shows its own numbers (an extrusion with its sketch)'
    p.click('[data-part="o1"]')
    assert p.js('corecad.dimensions') == [], p.js('corecad.dimensions')
    step('Dimensions: click a number and type; a number that cannot be built is refused; the clicked number is "this"')

    # ---- what a person makes with the page's own Box and Hole tools is changed with edit_feature
    def fill(selector, value):
        p.click(selector)
        p.key('a', modifiers=2)
        p.type(str(value))

    def accept():
        p.wait('!document.getElementById("apply-feature").disabled')
        p.click('#apply-feature')
        p.wait('!corecad.busy && !corecad.draft', timeout=30)

    call('new_document', name='By hand')
    p.key('b')
    p.wait('corecad.draft && corecad.draft.type === "box"')
    fill('#box-x', 60)
    fill('#box-y', 40)
    fill('#box-z', 12)
    accept()
    box = call('get_state')['features'][0]
    assert box['type'] == 'box' and box['size'] == [60, 40, 12] and box['part'] == 'o1', box
    taller = call('edit_feature', id=box['id'], size=[60, 40, 20])
    assert taller['bodies'][0]['box'] == [[-30, -20, 0], [30, 20, 20]], taller['bodies']
    call('set_view', view='top')
    p.click(*page([20, 10, 20]))
    p.key('h')
    p.wait('corecad.draft && corecad.draft.type === "hole"')
    fill('#hole-diameter', 6)
    accept()
    drilled = call('get_state')['features'][-1]
    assert drilled['type'] == 'hole' and drilled['through_all'] is True and drilled['diameter'] == 6 and close(drilled['at'], [20, 10]), drilled
    blind = call('edit_feature', id=drilled['id'], diameter=8, depth=5)
    near(volume(blind), 48000 - math.pi * 16 * 5, what='the hole a person drilled, made wider and blind by command')
    assert call('edit_feature', id=box['id'], origin='corner')['bodies'][0]['box'] == [[0, 0, 0], [60, 40, 20]]
    # an extrusion: the other way too, and not; half to each side is something a person chooses in the page
    pid = call('add_part')['part']['id']
    s = sketch([{'type': 'rectangle', 'corner': [100, 0], 'width': 10, 'height': 10}], part=pid)
    e = call('extrude', sketch=s['id'], distance=10)['id']
    zs = lambda result: [next(b for b in result['bodies'] if b['part'] == pid)['box'][i][2] for i in (0, 1)]
    assert zs(call('edit_feature', id=e, distance2=4)) == [-4, 10] and feature(e)['distance2'] == 4
    assert zs(call('edit_feature', id=e, distance2=0)) == [0, 10] and 'distance2' not in feature(e)
    fails('edit_feature', 'no argument "symmetric"', id=e, symmetric=True)
    fails('extrude', 'no argument "symmetric"', sketch=s['id'], distance=5, symmetric=True)
    by_hand = call('get_document')
    next(f for f in by_hand['features'] if f['id'] == e)['extent'] = {'type': 'symmetric', 'distance': 10}
    call('load_document', document=by_hand)
    assert feature(e).get('symmetric') is True
    assert zs(call('edit_feature', id=e, distance=20)) == [-10, 10], 'it stays half to each side when its distance is changed'
    assert zs(call('edit_feature', id=e, distance2=5)) == [-5, 20] and 'symmetric' not in feature(e), 'until it is given a second distance'
    step('a box and a hole made in the page are changed with edit_feature; an extrusion goes two ways, or one')

    # ---- revolve: closed regions of a sketch turned about one of its lines
    untouched = call('get_document')
    pid = call('add_part')['part']['id']
    s = sketch([{'type': 'rectangle', 'corner': [8, 0], 'width': 6, 'height': 10},
                {'type': 'line', 'from': [0, 0], 'to': [0, 5], 'construction': True}], plane='XZ', part=pid)
    lines = [e for e in s['sketch']['entities'] if e['type'] == 'line']
    axis = next(e['id'] for e in lines if e.get('construction'))
    ring = call('revolve', axis=axis)
    rid = ring['id']
    assert ring['type'] == 'revolve' and ring['status'] == 'ok' and ring['name'] == 'Revolve1' and ring['part'] == pid == s['part'], ring
    near(vol(ring, pid), math.pi * (14 ** 2 - 8 ** 2) * 10, 1e-2, 'a ring')
    assert next(b for b in ring['bodies'] if b['part'] == pid)['box'] == [[-14, -14, 0], [14, 14, 10]], 'drawn on XZ about its upright line: it stands on Z'
    assert {k: feature(rid)[k] for k in ('sketch', 'axis', 'angle', 'operation', 'profiles')} == {'sketch': s['id'], 'axis': axis, 'angle': 360, 'operation': 'new', 'profiles': 1}
    quarter = call('edit_feature', id=rid, angle=90)
    near(vol(quarter, pid), math.pi * 132 * 10 / 4, 1e-2, 'a quarter of it')
    assert next(b for b in quarter['bodies'] if b['part'] == pid)['box'] == [[0, -14, 0], [14, 0, 10]], 'XZ faces -Y: the turn goes that way'
    other = call('edit_feature', id=rid, flip=True)
    assert next(b for b in other['bodies'] if b['part'] == pid)['box'] == [[0, 0, 0], [14, 14, 10]]
    # about a side of its own outline: the line at x = 14
    side = next(e['id'] for e in lines if e['from'][0] == 14 and e['to'][0] == 14)
    solid = call('edit_feature', id=rid, axis=side, angle=360)
    near(vol(solid, pid), math.pi * 36 * 10, 1e-2, 'a cylinder of radius 6 about x = 14')
    # a groove cut into it, in the same part: the default is to join, a cut is said
    g = sketch([{'type': 'rectangle', 'corner': [18, 4], 'width': 4, 'height': 2},
                {'type': 'line', 'from': [14, 0], 'to': [14, 3], 'construction': True}], plane='XZ', part=pid)
    gaxis = next(e['id'] for e in g['sketch']['entities'] if e.get('construction'))
    cut = call('revolve', axis=gaxis, operation='cut')
    near(vol(cut, pid), math.pi * 36 * 10 - math.pi * (36 - 16) * 2, 1e-2, 'a groove 2 deep and 2 high')
    assert len([b for b in cut['bodies'] if b['part'] == pid]) == 1
    # what is refused, and why
    before = call('get_document')
    fails('revolve', 'is the id of a line', sketch=s['id'], axis='e1')
    fails('revolve', 'needs "axis"', sketch=s['id'])
    fails('revolve', 'at most 360', sketch=s['id'], axis=axis, angle=400)
    fails('revolve', 'more than 0', sketch=s['id'], axis=axis, angle=0)
    fails('revolve', 'no argument "name"', sketch=s['id'], axis=axis, name='Ring')
    fails('edit_feature', 'at most 360', id=rid, angle=-90)
    fails('edit_feature', 'it has no distance', id=rid, distance=5)
    assert call('get_document') == before
    # in the page: a row in the history, its number on the model, typed over there; no dialog
    p.click(f'[data-feature="{rid}"]')
    label = next(l for l in p.js('corecad.dimensions') if l['feature'] == rid)
    assert label['key'] == 'angle' and label['text'] == '360°' and label['editable'], label
    p.click(label['x'], label['y'])
    p.wait('!!document.querySelector(".dim-input")')
    p.key('a', modifiers=2)
    p.type('180')
    p.key('Enter')
    p.wait('!corecad.busy && corecad.doc.features.find(f => f.id === ' + json.dumps(rid) + ').angle === 180')
    near(vol(call('get_state'), pid), (math.pi * 36 * 10 - math.pi * 20 * 2) / 2, 1e-2, 'half of it, by the number on the model')
    p.js('document.querySelector(' + json.dumps(f'[data-feature="{rid}"]') + ').dispatchEvent(new MouseEvent("dblclick", {bubbles: true}))')
    assert 'has no dialog' in p.js('document.getElementById("toast").textContent') and not p.js('!!corecad.draft')
    p.screenshot(ROOT / '.scratch' / 'e2e_api_revolve.png')
    undo_to(untouched)
    step('revolve: a ring, part of a turn and the other way, about a side of the outline, a groove cut; its angle on the model')

    # ---- a shared size for a case and lid, using the dimension ids returned with the shapes
    call('new_document', name='Case')
    call('set_number', name='length', value=80)
    for name in ['Tray', 'Lid']:
        pid = part(name)
        start = call('add_sketch')['id']
        fails('add_to_sketch', 'set_dimension', shapes=[dict(type='rectangle', width='length', height=60)])
        s = call('add_to_sketch', shapes=[dict(type='rectangle', width=80, height=60)])
        width, height = s['sketch']['dimensions']
        assert [width['value'], height['value']] == [80, 60]
        call('set_dimension', sketch=start, dimension=width['id'], value='length')
        assert feature(start)['dimension_formulas'] == {width['id']: 'length'}
        call('extrude', distance=30 if name == 'Tray' else 2)
        if name == 'Tray':
            call('shell', faces='top', thickness=2)
        else:
            call('move_part', part=pid, position=[0, 70, 0])
    grown = call('set_number', name='length', value=100)
    assert not grown['problems'] and len(grown['changed']) == 2
    assert [b['volume'] for b in grown['bodies']] == [100 * 60 * 30 - 96 * 56 * 28, 100 * 60 * 2]
    assert [p['box'] for p in call('get_state')['parts']] == [[[0, 0, 0], [100, 60, 30]], [[0, 70, 0], [100, 130, 2]]]
    step('one number lengthens a case and its lid, checked by volume and world bounds')

    # A sketch on the front of a translated part. The plane axes and origin remain local.
    bracket = block('Holder', [180, 20, 12], position=[10, 160, 0])
    face = call('add_sketch', plane={'part': bracket, 'side': 'front'})
    assert face['sketch']['frame'] == dict(origin=[0, -10, 0], x=[1, 0, 0], y=[0, 0, 1], normal=[0, -1, 0])
    call('add_to_sketch', shapes=[dict(type='circle', center=[x, 6], diameter=4.5) for x in (-75, 75)])
    call('extrude', operation='cut', through_all=True)
    call('chamfer', edges=dict(part=bracket, kind='circle', on='front'), distance=2.25)
    holes = call('inspect_holes', part=bracket)
    assert holes['count'] == 2 and holes['groups'][0]['countersink']['diameter_mm'] == 9, holes
    step('front sketch local to a moved part and two 90 degree countersinks')

    # An off-centre sketch gives each direction a different removed volume.
    call('new_document', name='Cut directions')
    block('Plate', [20, 20, 10])
    call('add_sketch', plane='XY', offset=3)
    call('add_to_sketch', shapes=[dict(type='circle', diameter=4)])
    for args, depth in [({}, 10), ({'flip': False}, 7), ({'flip': True}, 3)]:
        cut = call('extrude', operation='cut', through_all=True, **args)
        assert feature(cut['id']).get('symmetric', False) == ('flip' not in args)
        near(volume(cut), 4000 - math.pi * 4 * depth)
        call('undo')
    step('through_all cuts both ways only when flip is omitted')

    cut_id = call('extrude', operation='cut', through_all=True)['id']
    for flip in [True, False]:
        near(volume(call('edit_feature', id=cut_id, flip=flip)), 4000 - math.pi * 4 * 10)
        assert feature(cut_id)['symmetric']
    # A total of 8 means 4 each way, clipped to 3 below the sketch.
    near(volume(call('edit_feature', id=cut_id, distance=8)), 4000 - math.pi * 4 * 7)
    assert feature(cut_id)['symmetric']
    near(volume(call('edit_feature', id=cut_id, distance=2, distance2=0, flip=True)), 4000 - math.pi * 4 * 2)
    assert not feature(cut_id).get('symmetric')
    near(volume(call('edit_feature', id=cut_id, through_all=True)), 4000 - math.pi * 4 * 3)
    step('edit a symmetric cut into a one-sided through cut')

    # ---- shell: a tray and a drawer hollowed out of blocks; the inside named and built on
    call('new_document', name='Trays')
    tray = block('Tray', [60, 40, 20])
    r = call('shell', faces={'part': tray, 'side': 'top'}, thickness=2)
    assert r['status'] == 'ok' and r['type'] == 'shell', r
    sid = r['id']
    near(vol(r, tray), 60 * 40 * 20 - 56 * 36 * 18, 1e-3, 'a tray with 2 mm walls, inside the block it was')
    # Exactly on the tray floor, Flip changes the side of the material being measured.
    floor_cut = call('inspect_section', plane='XY', at=2)
    assert (floor_cut['loops'], floor_cut['area_mm2'], floor_cut['perimeter_mm']) == (1, 2400, 200)
    walls = call('inspect_section', plane='XY', at=2, flip=True)
    assert (walls['outer'], walls['holes'], walls['area_mm2'], walls['perimeter_mm']) == (1, 1, 384, 384)
    faces = call('list_faces', part=tray)[0]['faces']
    assert len(faces) == 11, len(faces)
    floor = next(f for f in faces if f.get('normal') == [0, 0, 1] and abs(f['center'][2] - 2) < 1e-6)
    s2 = call('add_sketch', plane={'part': tray, 'face': floor['face']})
    assert s2['sketch']['frame'] == dict(origin=[0, 0, 2], x=[1, 0, 0], y=[0, 1, 0], normal=[0, 0, 1])
    call('add_to_sketch', sketch=s2['id'], shapes=[{'type': 'circle', 'center': [0, 0], 'diameter': 10}])
    post = call('extrude', sketch=s2['id'], distance=5)
    near(vol(post, tray), 11712 + math.pi * 25 * 5, 1e-2, 'a post that stands on the floor inside')
    island = call('inspect_section', plane='XY', at=4)
    assert (island['outer'], island['holes']) == (2, 1)
    near(island['area_mm2'], 384 + 25 * math.pi, 1e-6)
    # its wall as a formula; the post goes down with the floor
    call('set_number', name='wall', value=2)
    out = call('edit_feature', id=sid, thickness='wall * 1.5')
    assert out['status'] == 'ok', out
    near(vol(out, tray), 60 * 40 * 20 - 54 * 34 * 17 + math.pi * 25 * 5, 1e-2, 'walls of 3 mm')
    f = feature(sid)
    assert f['thickness'] == 3 and f['opened'] == 1 and f['formulas'] == {'thickness': 'wall * 1.5'}, f
    call('set_number', name='wall', value=1)
    near(vol(call('get_state'), tray), 60 * 40 * 20 - 57 * 37 * 18.5 + math.pi * 25 * 5, 1e-2, 'the wall follows its number')
    assert call('get_sketch', sketch=s2['id'])['frame']['origin'] == [0, 0, 1.5]
    # two faces opened: a drawer
    drawer = block('Drawer', [60, 40, 20], position=[100, 0, 0])
    d = call('shell', faces=[{'part': drawer, 'side': 'top'}, {'part': drawer, 'side': 'front'}], thickness=2)
    near(vol(d, drawer), 60 * 40 * 20 - 56 * 38 * 18, 1e-3, 'a drawer: its top and its front open')
    # what is refused, and why
    plate = block('Plate', [60, 40, 3], position=[0, 100, 0])
    before = call('get_document')
    fails('shell', 'leaves nothing to take out', faces={'part': plate, 'side': 'top'}, thickness=5)
    fails('shell', 'on 2 bodies', faces=[{'part': plate, 'side': 'top'}, {'part': drawer, 'side': 'bottom'}], thickness=1)
    fails('shell', 'includes an edge', faces={'part': plate, 'edge': 0}, thickness=1)
    fails('shell', 'positive number', faces={'part': plate, 'side': 'top'}, thickness=0)
    fails('shell', 'needs "faces"', thickness=1)
    fails('edit_feature', 'it has no radius', id=sid, radius=2)
    assert call('get_document') == before
    # in the page: a row in the history, its wall on the model, typed over there; no dialog
    p.click(f'[data-feature="{sid}"]')
    label = next(l for l in p.js('corecad.dimensions') if l['feature'] == sid)
    assert label['key'] == 'thickness' and label['text'] == '1.5 = wall * 1.5' and label['editable'], label
    p.click(label['x'], label['y'])
    p.wait('!!document.querySelector(".dim-input")')
    assert p.js('document.querySelector(".dim-input").value') == 'wall * 1.5'
    p.key('a', modifiers=2)
    p.type('2')
    p.key('Enter')
    p.wait('!corecad.busy && corecad.doc.features.find(f => f.id === ' + json.dumps(sid) + ').thickness === 2')
    assert 'formulas' not in feature(sid), 'a number typed over the formula takes its place'
    p.js('document.querySelector(' + json.dumps(f'[data-feature="{sid}"]') + ').dispatchEvent(new MouseEvent("dblclick", {bubbles: true}))')
    assert 'has no dialog' in p.js('document.getElementById("toast").textContent') and not p.js('!!corecad.draft')
    p.screenshot(ROOT / '.scratch' / 'e2e_api_shell.png')
    step('shell: a tray and a drawer, exact; a post on the floor inside; the wall from a named number, and typed over on the model; what is refused')

    # ---- sweep: a profile carried along a path drawn in another sketch
    call('new_document', name='Pipes')
    pipe = part('Pipe')
    prof = call('add_sketch', plane='XZ', part=pipe)['id']
    call('add_to_sketch', sketch=prof, shapes=[{'type': 'circle', 'center': [0, 0], 'diameter': 6}])
    route = call('add_sketch', plane='XY', part=pipe)['id']
    call('add_to_sketch', sketch=route, shapes=[{'type': 'line', 'from': [0, 0], 'to': [0, 30]},
                                                {'type': 'arc', 'center': [20, 30], 'from': [20, 50], 'to': [0, 30]},
                                                {'type': 'line', 'from': [20, 50], 'to': [60, 50]}])
    corner = call('add_sketch', plane='XY', part=pipe)['id']                  # another path, for later
    call('add_to_sketch', sketch=corner, shapes=[{'type': 'polyline', 'points': [[0, 0], [0, 30], [30, 30]]}])
    r = call('sweep', sketch=prof, path=route)
    assert r['status'] == 'ok' and r['type'] == 'sweep', r
    wid = r['id']
    near(vol(r, pipe), math.pi * 9 * (30 + 10 * math.pi + 40), 1e-2, 'a pipe with a bend of radius 20')
    assert row(call('get_state'), 'Pipe')['box'] == [[-3, 0, -3], [60, 53, 3]], row(call('get_state'), 'Pipe')['box']
    f = feature(wid)
    assert f['sketch'] == prof and f['path'] == route and f['operation'] == 'new' and f['profiles'] == 1, f
    # another path: a square corner, mitred
    near(vol(call('edit_feature', id=wid, path=corner), pipe), math.pi * 9 * 60, 1e-2, 'round a right angle: mitred')
    # a groove swept into a plate: a half round, cut along its top
    plate = block('Plate', [60, 40, 10], position=[0, 100, 0])
    groove = call('add_sketch', plane='XZ', part=plate)['id']
    call('add_to_sketch', sketch=groove, shapes=[{'type': 'circle', 'center': [0, 10], 'diameter': 6}])
    line_on_top = call('add_sketch', plane='top', part=plate)['id']
    call('add_to_sketch', sketch=line_on_top, shapes=[{'type': 'line', 'from': [0, 0], 'to': [0, 30]}])
    cut = call('sweep', sketch=groove, path=line_on_top, operation='cut')
    near(vol(cut, plate), 24000 - math.pi * 9 / 2 * 20, 1e-2, 'a half-round groove from the middle to the edge')
    # what is refused, and why
    branched = call('add_sketch', plane='XY', part=pipe)['id']
    call('add_to_sketch', sketch=branched, shapes=[{'type': 'line', 'from': [0, 0], 'to': [10, 0]}, {'type': 'line', 'from': [0, 0], 'to': [0, 10]}, {'type': 'line', 'from': [0, 0], 'to': [-10, 0]}])
    before = call('get_document')
    fails('sweep', 'branches at', sketch=prof, path=branched)
    fails('sweep', 'a sketch of its own', sketch=prof, path=prof)
    fails('sweep', 'the same part as its profile', sketch=prof, path=line_on_top)
    fails('sweep', 'needs "path"', sketch=prof)
    fails('edit_feature', 'branches at', id=wid, path=branched)
    later = call('add_sketch', plane='XY', part=pipe)['id']
    call('add_to_sketch', sketch=later, shapes=[{'type': 'line', 'from': [0, 0], 'to': [0, 10]}])
    fails('edit_feature', 'comes after', id=wid, path=later)
    call('undo')
    call('undo')
    assert content(call('get_document')) == content(before), 'refused, and the later sketch undone: as it was'
    # in the page: a row in the history; no dialog and no numbers
    p.js('document.querySelector(' + json.dumps(f'[data-feature="{wid}"]') + ').dispatchEvent(new MouseEvent("dblclick", {bubbles: true}))')
    assert 'no dialog and no numbers' in p.js('document.getElementById("toast").textContent') and not p.js('!!corecad.draft')
    call('set_view', view='home')
    p.screenshot(ROOT / '.scratch' / 'e2e_api_sweep.png')
    step('sweep: a bent pipe, exact; another path, mitred; a groove cut along a plate; what is refused')

    # ---- loft: outlines on sketches at different heights (an origin plane moved along its normal)
    call('new_document', name='Funnels')
    vase = part('Vase')
    call('set_number', name='height', value=30)
    levels = []
    for offset, shape in [(0, {'type': 'rectangle', 'center': [0, 0], 'width': 20, 'height': 20}),
                          ('height / 2', {'type': 'circle', 'center': [0, 0], 'diameter': 12}),
                          ('height', {'type': 'circle', 'center': [0, 0], 'diameter': 20})]:
        s = call('add_sketch', plane='XY', part=vase, **({'offset': offset} if offset else {}))
        call('add_to_sketch', sketch=s['id'], shapes=[shape])
        levels.append(s['id'])
    assert call('get_sketch', sketch=levels[2])['offset'] == 30
    r = call('loft', sketches=levels)
    assert r['status'] == 'ok' and r['type'] == 'loft', r
    lid = r['id']
    box = row(call('get_state'), 'Vase')['box']
    assert box[0][2] == 0 and box[1][2] == 30, box
    smooth = vol(r, vase)
    ruled = vol(call('edit_feature', id=lid, ruled=True), vase)
    assert abs(smooth - ruled) > 1 and min(smooth, ruled) > math.pi * 36 * 30, (smooth, ruled)
    f = feature(lid)
    assert f['sketches'] == levels and f['ruled'] is True and f['operation'] == 'new', f
    # two outlines only, ruled: a frustum, exact; the top raised by its number
    call('edit_feature', id=lid, sketches=[levels[0], levels[2]])
    square_to_disc = vol(call('get_state'), vase)
    call('set_number', name='height', value=60)
    assert row(call('get_state'), 'Vase')['box'][1][2] == 60
    near(vol(call('get_state'), vase), 2 * square_to_disc, 1e-2, 'twice as high, twice as much')
    call('edit_feature', id=levels[1], offset=10)
    assert 'formulas' not in next(f for f in call('get_state')['features'] if f['id'] == levels[1]), 'a number of its own: the formula let go of'
    # what is refused, and why
    holed = call('add_sketch', plane='XY', part=vase, offset=70)['id']
    call('add_to_sketch', sketch=holed, shapes=[{'type': 'circle', 'center': [0, 0], 'diameter': 20}, {'type': 'circle', 'center': [0, 0], 'diameter': 5}])
    two = call('add_sketch', plane='XY', part=vase, offset=80)['id']
    call('add_to_sketch', sketch=two, shapes=[{'type': 'circle', 'center': [-10, 0], 'diameter': 5}, {'type': 'circle', 'center': [10, 0], 'diameter': 5}])
    later = call('add_sketch', plane='XY', part=vase, offset=90)['id']
    call('add_to_sketch', sketch=later, shapes=[{'type': 'circle', 'center': [0, 0], 'diameter': 10}])
    before = call('get_document')
    fails('loft', 'has a hole', sketches=[levels[0], holed])
    fails('loft', 'has 2 outlines', sketches=[levels[0], two])
    fails('loft', 'two sketches or more', sketches=[levels[0]])
    fails('loft', 'a section once', sketches=[levels[0], levels[0]])
    fails('add_sketch', 'an offset is for an origin plane', plane={'part': vase, 'side': 'top'}, offset=5)
    fails('edit_feature', 'comes after', id=lid, sketches=[levels[0], later])
    assert call('get_document') == before
    p.js('document.querySelector(' + json.dumps(f'[data-feature="{lid}"]') + ').dispatchEvent(new MouseEvent("dblclick", {bubbles: true}))')
    assert 'no dialog and no numbers' in p.js('document.getElementById("toast").textContent') and not p.js('!!corecad.draft')
    call('set_view', view='home')
    p.screenshot(ROOT / '.scratch' / 'e2e_api_loft.png')
    step('loft: a square through a waist to a circle, smooth and ruled; sketches at offsets from a named number; what is refused')

    # ---- mirror: a half made whole, a left hand made from a right one, in a plane or in a face of the body
    call('new_document', name='Mirrors')
    bracket = part('Bracket')
    s = sketch([{'type': 'rectangle', 'corner': [0, 0], 'width': 30, 'height': 20}], part=bracket)
    call('extrude', sketch=s['id'], distance=10)
    hole = sketch([{'type': 'circle', 'center': [20, 10], 'diameter': 8}], plane='top', part=bracket)
    call('extrude', sketch=hole['id'], through_all=True, operation='cut')
    half_volume = 6000 - math.pi * 16 * 10
    r = call('mirror', part=bracket, plane='YZ')
    assert r['status'] == 'ok' and r['type'] == 'mirror', r
    mid = r['id']
    near(vol(r, bracket), 2 * half_volume, 1e-2, 'the whole, from its half')
    assert row(call('get_state'), 'Bracket')['box'] == [[-30, 0, 0], [30, 20, 10]]
    assert feature(mid)['plane'] == 'YZ' and 'replace' not in feature(mid)
    out = call('edit_feature', id=mid, replace=True)
    near(vol(out, bracket), half_volume, 1e-2, 'replace: only the image')
    assert row(call('get_state'), 'Bracket')['box'] == [[-30, 0, 0], [0, 20, 10]]
    call('edit_feature', id=mid, replace=False)
    # what comes before is mirrored with it: the half made longer
    call('set_dimension', sketch=s['id'], dimension=next(d['id'] for d in s['sketch']['dimensions'] if d['value'] == 30), value=40)
    near(volume(), 2 * (8000 - math.pi * 16 * 10), 1e-2, 'both halves longer')
    # in a face of the body: a block made twice as long
    block_id = block('Block', [30, 20, 10], position=[0, 60, 0])
    m2 = call('mirror', part=block_id, plane='right')
    near(vol(m2, block_id), 12000, 1e-2)
    assert row(call('get_state'), 'Block')['box'] == [[-15, 50, 0], [45, 70, 10]], row(call('get_state'), 'Block')['box']
    # what is refused, and why
    empty = part('Empty')
    round_one = rod('Rod', 10, 10, position=[0, -60, 0])
    before = call('get_document')
    fails('mirror', 'has no body to mirror', part=empty, plane='YZ')
    fails('mirror', 'a mirror is in a plane of its own part', part=bracket, plane={'part': block_id, 'side': 'top'})
    fails('mirror', 'that face is not flat', part=round_one, plane={'face': next(f['face'] for f in call('list_faces', part=round_one)[0]['faces'] if f['kind'] == 'cylinder')})
    fails('mirror', 'needs "plane"', part=bracket)
    fails('edit_feature', 'it has no thickness', id=mid, thickness=2)
    assert call('get_document') == before
    # in the page: a row in the history; no dialog and no numbers
    p.js('document.querySelector(' + json.dumps(f'[data-feature="{mid}"]') + ').dispatchEvent(new MouseEvent("dblclick", {bubbles: true}))')
    assert 'no dialog and no numbers' in p.js('document.getElementById("toast").textContent') and not p.js('!!corecad.draft')
    p.screenshot(ROOT / '.scratch' / 'e2e_api_mirror.png')
    step('mirror: a half made whole and changed with it, only the image, in a face of the body; what is refused')

    # ---- revolve with a rise: a thread is one feature, a tooth that climbs its axis as it turns
    call('new_document', name='Thread')

    def moment(pts):
        """The first moment of an outline about the line x = 0: times the angle it turns through, its volume."""
        return abs(sum((x0 + x1) * (x0 * y1 - x1 * y0) for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]))) / 6

    P, k0 = 3.5, 1.3 / 2.7                                                              # the rise in a turn; how a flank leans
    bolt = rod('Bolt', 25.2, 30)                                                        # radius 12.6, z 0..30
    tooth = [[12.3, 1.0], [15, 2.3], [15, 2.7], [12.3, 4.0]]                             # reaches 0.3 into the rod: its flanks cross the wall
    outside = [[12.6, 1.0 + 0.3 * k0], [15, 2.3], [15, 2.7], [12.6, 4.0 - 0.3 * k0]]
    t = sketch([{'type': 'polyline', 'points': tooth, 'closed': True},
                {'type': 'line', 'from': [0, 0], 'to': [0, 10], 'construction': True}], plane='XZ', part=bolt)
    axis = next(e['id'] for e in t['sketch']['entities'] if e.get('construction'))
    before = call('get_document')
    fails('revolve', 'More than a turn needs a rise', sketch=t['id'], axis=axis, angle=720)
    fails('revolve', 'Only a turn with a rise', sketch=t['id'], axis=axis, left_handed=True)
    fails('revolve', '36000', sketch=t['id'], axis=axis, rise=P, angle=36001)
    fails('revolve', 'one turn would run into the next', sketch=t['id'], axis=axis, rise=2.5, angle=720)
    assert call('get_document') == before, 'a thread that is refused leaves nothing behind'
    thread = call('revolve', sketch=t['id'], axis=axis, rise=P, angle=360 * 7)          # seven turns, joined: the part has a body
    tid = thread['id']
    assert thread['status'] == 'ok' and len([b for b in thread['bodies'] if b['part'] == bolt]) == 1, thread
    core = math.pi * 12.6 ** 2 * 30
    near(vol(thread, bolt), core + moment(outside) * 2 * math.pi * 7, 0.2, 'the rod and what of the tooth is outside it')
    box = next(b for b in thread['bodies'] if b['part'] == bolt)['box']
    assert [[round(v, 2) for v in c] for c in box] == [[-15, -15, 0], [15, 15, 30]], box
    assert {k: feature(tid).get(k) for k in ('angle', 'rise', 'left_handed', 'operation')} == {'angle': 2520, 'rise': 3.5, 'left_handed': None, 'operation': 'join'}, feature(tid)
    near(vol(call('edit_feature', id=tid, angle=1800), bolt), core + moment(outside) * 2 * math.pi * 5, 0.2, 'five turns')
    near(vol(call('edit_feature', id=tid, left_handed=True), bolt), core + moment(outside) * 2 * math.pi * 5, 0.2, 'left-handed: as much of it')
    assert feature(tid)['left_handed'] is True
    fails('edit_feature', 'More than a turn needs a rise', id=tid, rise=0)
    fails('edit_feature', 'one turn would run into the next', id=tid, rise=3)
    call('edit_feature', id=tid, left_handed=False, angle=360 * 7)
    # the numbers on the model: the angle, and the rise drawn on the axis; the rise is typed over there
    p.click(f'[data-feature="{tid}"]')
    labels = {l['key']: l for l in p.js('corecad.dimensions') if l['feature'] == tid}
    assert labels['angle']['text'] == '2520°' and labels['rise']['text'] == '3.5' and labels['rise']['editable'], labels
    p.click(labels['rise']['x'], labels['rise']['y'])
    p.wait('!!document.querySelector(".dim-input")')
    p.key('a', modifiers=2)
    p.type('3.6')
    p.key('Enter')
    p.wait('!corecad.busy && corecad.doc.features.find(f => f.id === ' + json.dumps(tid) + ').rise === 3.6')
    near(vol(call('get_state'), bolt), core + moment(outside) * 2 * math.pi * 7, 0.2, 'the same thread at another rise, by the number on the model')
    call('edit_feature', id=tid, rise=P)
    # the nut: a block with a hole as anyone makes one, and the same tooth 0.3 bigger cut out of it. The groove
    # runs out through both faces. (The kernel loses this cut made one way; the page then makes it the other way.)
    nut = block('Nut', [40, 40, 10])
    h = sketch([{'type': 'circle', 'center': [0, 0], 'diameter': 25.8}], part=nut)
    call('extrude', sketch=h['id'], operation='cut', through_all=True)
    groove = [[12.6, -4.65], [15.3, -3.35], [15.3, -2.65], [12.6, -1.35]]
    gout = [[12.9, -4.65 + 0.3 * k0], [15.3, -3.35], [15.3, -2.65], [12.9, -1.35 - 0.3 * k0]]
    g = sketch([{'type': 'polyline', 'points': groove, 'closed': True},
                {'type': 'line', 'from': [0, 0], 'to': [0, 10], 'construction': True}], plane='XZ', part=nut)
    gaxis = next(e['id'] for e in g['sketch']['entities'] if e.get('construction'))
    cut = call('revolve', sketch=g['id'], axis=gaxis, rise=P, angle=1620, operation='cut')
    assert cut['status'] == 'ok', cut
    near(vol(cut, nut), 16000 - 10 * (math.pi * 12.9 ** 2 + 2 * math.pi * moment(gout) / P), 1, 'the thread is the same in every slice of the nut')
    # a tooth that only stands on the rod is not joined, and the answer says what helps
    stand = sketch([{'type': 'polyline', 'points': [[12.6, 1.0], [15, 2.3], [15, 2.7], [12.6, 4.0]], 'closed': True},
                    {'type': 'line', 'from': [0, 0], 'to': [0, 10], 'construction': True}], plane='XZ', part=part('Stands'))
    rod_only = sketch([{'type': 'circle', 'center': [0, 0], 'diameter': 25.2}], part=stand['part'])
    call('extrude', sketch=rod_only['id'], distance=30)
    stood = call('revolve', sketch=stand['id'], axis=next(e['id'] for e in stand['sketch']['entities'] if e.get('construction')), rise=P, angle=720)
    assert 'must cross the surface of the body' in json.dumps(stood), stood
    call('delete_part', part=stand['part'])
    # the nut on the bolt, cut open: the picture a person looks at
    call('move_part', part=nut, position=[0, 0, 12.5])                                  # where its grooves lie round the bolt's teeth
    call('set_color', part=nut, color='orange')
    call('set_view', view='front')
    call('set_section', plane='XZ', flip=True)                                          # the front half away: the cut faces the eye
    time.sleep(.3)
    p.screenshot(ROOT / '.scratch' / 'e2e_api_thread_section.png')
    call('set_section', plane=None)
    call('set_view', view='home')
    p.screenshot(ROOT / '.scratch' / 'e2e_api_thread.png')
    step('revolve with a rise: a bolt and its nut, each thread one feature; turns, rise and hand changed; what is refused; the rise on the model')

    # ---- import: a STEP file as a part, the parts of another project
    call('new_document', name='Bracket')
    block('Plate', [60, 40, 10])                                                        # o1: x -30..30, y -20..20, z 0..10
    h = sketch([{'type': 'circle', 'center': [10, 5], 'diameter': 8}], plane='top')
    call('extrude', sketch=h['id'], operation='cut', through_all=True)
    rod('Peg', 6, 30, position=[-20, 0, 0])
    bracket = call('get_document')
    plate_volume = 24000 - math.pi * 16 * 10
    step_text = call('export', format='step', part='Plate')['text']
    # The same plate through STL has a polygonal bore. Its faceted volume is a little larger.
    mesh = call('export', format='stl', part='Plate')
    call('new_document', name='STL round trip')
    before = call('get_document')
    fails('import', 'ASCII', format='stl', content='not base64!')
    fails('import', 'open', format='stl', content='solid test\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 2 0 0\nvertex 0 2 0\nendloop\nendfacet\nendsolid test')
    fails('import', 'link', format='stl', link='example', content=mesh['base64'])
    assert call('get_document') == before
    faceted = call('import', format='stl', content=mesh['base64'])
    assert faceted['status'] == 'ok' and plate_volume < volume(faceted) < plate_volume + 2, faceted
    assert feature(faceted['id'])['format'] == 'stl' and feature(faceted['id'])['bytes'] == mesh['bytes']
    assert call('inspect_section', plane='XY', at=5)['holes'] == 1
    assert not call('undo')['bodies']
    near(volume(call('redo')), volume(faceted))
    step('STL import: exported plate with a through-hole, section, Undo, Redo and atomic refusal')
    # into another project, beside what is there
    call('new_document', name='Bench')
    block('Table', [100, 80, 5])
    table = call('get_state')['parts'][0]['id']
    before = call('get_document')
    fails('import', 'needs "format"', content=step_text)
    fails('import', 'not the text of a STEP file', format='step', content='solid ascii')
    fails('import', 'STEP file', format='step', content='ISO-10303-21;\nHEADER;\nnot much of a file')
    fails('import', 'not JSON', format='corecad', content='{ not json')
    fails('import', 'Not a valid CoreCAD project', format='corecad', content={'format': 'something else'})
    fails('import', 'nothing to bring in', format='corecad', content=json.dumps({**bracket, 'parts': [], 'features': [], 'bodies': {}}))
    assert call('get_document') == before, 'what is refused brings nothing in'
    fails('import', 'no argument "name"', format='step', content=step_text, name='Bought plate')
    got = call('import', format='step', content=step_text)
    fid = got['id']
    assert got['type'] == 'import' and got['status'] == 'ok' and got['name'] == 'Import1', got
    bought = got['part']
    row = next(r for r in call('get_state')['parts'] if r['id'] == bought)
    assert row['name'] == 'Imported 1' and bought != table, row
    call('edit_part', part=bought, name='Bought plate')                                 # a name is given where names are given
    near(vol(got, bought), plate_volume, 1e-2, 'the solid of the STEP file')
    assert next(b for b in got['bodies'] if b['part'] == bought)['box'] == [[-30, -20, 0], [30, 20, 10]], 'where it stood in its file'
    assert feature(fid)['format'] == 'step' and feature(fid)['bytes'] == len(step_text), feature(fid)
    assert 'gzip' in next(f for f in call('get_document')['features'] if f['id'] == fid)['data'] and len(json.dumps(call('get_document'))) < len(step_text) / 2 + len(json.dumps(before)), 'kept small in the project'
    # it is a part like any other: moved, built on, an edge of it rounded; it has no numbers to change
    call('move_part', part=bought, position=[0, 0, 5])
    top = sketch([{'type': 'rectangle', 'center': [-20, 0], 'width': 10, 'height': 10}], plane={'part': 'Bought plate', 'side': 'top'})
    boss = call('extrude', sketch=top['id'], distance=4)
    near(vol(boss, bought), plate_volume + 400, 1e-2, 'a boss on a face of what was imported')
    near(vol(call('fillet', edges={'part': 'Bought plate', 'parallel': 'z', 'kind': 'line', 'on': 'right'}, radius=3), bought), plate_volume + 400 - 2 * (9 - math.pi * 2.25) * 10, 0.05, 'two of its corners rounded')
    fails('edit_feature', 'it has no distance', id=fid, distance=5)
    assert call('edit_feature', id=fid, name='The bought plate')['name'] == 'The bought plate'
    stands = call('measure', **{'from': {'part': 'Bought plate', 'side': 'bottom'}, 'to': {'part': 'Table', 'side': 'top'}})
    assert abs(stands['between']['distance']) < 1e-6, stands
    # the parts of another project: with their histories, in a group, and still to be changed
    parts_before = len(call('get_state')['parts'])
    came = call('import', format='corecad', content=bracket)
    assert came['group'] and len(came['parts']) == 2 and came['part']['name'] == 'Bracket' and came['part']['id'] == came['group'], came
    state = call('get_state')
    assert len(state['parts']) == parts_before + 3, 'two parts and their group'
    names = {r['id']: r['name'] for r in state['parts']}
    plate2 = next(i for i in came['parts'] if names[i].startswith('Plate'))
    assert sorted(names[i] for i in came['parts']) == ['Peg', 'Plate'] and all(next(r for r in state['parts'] if r['id'] == i)['parent'] == came['group'] for i in came['parts']), names
    near(vol(came, plate2), plate_volume, 1e-2, 'the plate that came in')
    ext = next(f for f in state['features'] if f['part'] == plate2 and f['type'] == 'extrude' and f.get('distance') == 10)
    near(vol(call('edit_feature', id=ext['id'], distance=20), plate2), 2 * plate_volume, 1e-2, 'its history came with it: its height is changed')
    call('move_part', part=came['group'], position=[0, 60, 0])
    assert next(b for b in call('get_state')['bodies'] if b['part'] == plate2)['box'] == [[-30, 40, 0], [30, 80, 20]], 'the group moves what came in'
    again = call('import', format='corecad', content=json.dumps(bracket))
    assert again['part']['name'] == 'Bracket (2)' and {'Plate (2)', 'Peg (2)'} <= {r['name'] for r in call('get_state')['parts']}, again['part']
    one = call('import', format='corecad', content={**bracket, 'parts': bracket['parts'][:1], 'features': [f for f in bracket['features'] if f['part'] == bracket['parts'][0]['id']]})
    assert one['group'] is None and one['part']['name'] == 'Plate (3)', 'a project of one part comes without a group'
    call('undo')
    assert 'Plate (3)' not in {r['name'] for r in call('get_state')['parts']}, 'an import is one undo step'
    # the Import button: a STEP file and a project from the disk
    files = ROOT / '.scratch' / 'import-files'
    files.mkdir(parents=True, exist_ok=True)
    (files / 'bought.step').write_text(step_text, encoding='utf-8')
    (files / 'bracket.corecad').write_text(json.dumps(bracket), encoding='utf-8')
    (files / 'notes.step').write_text('just some notes', encoding='utf-8')
    root = p.call('DOM.getDocument')['root']['nodeId']
    node = p.call('DOM.querySelector', nodeId=root, selector='#import-input')['nodeId']
    count = len(call('get_state')['parts'])
    p.call('DOM.setFileInputFiles', nodeId=node, files=[str(files / 'bought.step')])
    p.wait(f'!corecad.busy && corecad.doc.parts.length === {count + 1} && corecad.doc.parts.at(-1).name === "bought"', timeout=30)
    assert 'Imported bought.step' in p.js('document.getElementById("toast").textContent')
    assert p.js('!!document.querySelector(\'[data-feature="\' + corecad.doc.features.at(-1).id + \'"]\')'), 'its row in the history'
    p.call('DOM.setFileInputFiles', nodeId=node, files=[str(files / 'bracket.corecad')])
    p.wait(f'!corecad.busy && corecad.doc.parts.length === {count + 4}', timeout=30)
    p.call('DOM.setFileInputFiles', nodeId=node, files=[str(files / 'notes.step')])
    p.wait('document.getElementById("toast").textContent.includes("could not be imported")', timeout=30)
    assert p.js('corecad.doc.parts.length') == count + 4
    p.screenshot(ROOT / '.scratch' / 'e2e_api_import.png')
    step('import: a STEP file as a part that is moved, built on and rounded; another project\'s parts with their histories, in a group; the Import button; what is refused')

    # ---- looking inside: the model cut open along a plane, and see-through
    call('new_document', name='Inside')
    block('Housing', [60, 40, 30])                                                      # o1: f1, f2; x -30..30, y -20..20, z 0..30
    sketch([{'type': 'rectangle', 'center': [0, 0], 'width': 40, 'height': 20}], plane='top')
    call('extrude', operation='cut', distance=20)                                       # a pocket: x -20..20, y -10..10, down to z = 10
    rod('Pin', 8, 22, position=[10, 0, 10])                                             # o2 stands in it
    call('set_color', part='Pin', color='orange')
    call('set_view', view='home')
    housing, pin = [b['id'] for b in call('get_state')['bodies']]
    look = call('get_selection')['looking']
    assert look == {'camera': {'view': 'home', 'towards': [-0.5774, 0.5774, -0.5774], 'up': [-0.4082, 0.4082, 0.8165], 'projection': 'orthographic'}, 'section': None, 'xray': False}, look
    assert p.js('document.getElementById("sectionbar").hidden')

    def colour_at(point):
        """The colour of the picture where a point of space is seen: [r, g, b]."""
        shot = call('screenshot', max=4000)
        return p.js("""(async () => {
            const img = new Image(); img.src = %s; await img.decode();
            const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
            const g = c.getContext('2d'); g.drawImage(img, 0, 0);
            const r = document.querySelector('canvas.overlay').getBoundingClientRect(), at = corecad.screen(%s), k = img.width / r.width;
            return [...g.getImageData(Math.round((at[0] - r.left) * k), Math.round((at[1] - r.top) * k), 1, 1).data].slice(0, 3);
        })()""" % (json.dumps(shot['png']), json.dumps(point)))

    # the person cuts it open: Section takes the upright plane across the view and takes away the half nearer the eye
    wall_whole = colour_at([-25, 0, 15])
    p.click('#section')
    time.sleep(.2)
    look = call('get_selection')['looking']
    assert look['section'] == {'plane': 'XZ', 'at': 0, 'flip': True, 'text': 'cut along XZ at y = 0 mm: everything with y below that is taken away'}, look
    assert not p.js('document.getElementById("sectionbar").hidden') and p.js('document.getElementById("section").classList.contains("on")')
    assert p.js('document.getElementById("section-at").value') == '0' and p.js('document.querySelector("#sectionbar .on").textContent') == 'XZ'
    # the cut through each solid is filled in, in its own colour, darker
    cut_wall, cut_pin, air = colour_at([-25, 0, 15]), colour_at([10, 0, 20]), colour_at([-10, 0, 20])
    assert all(105 < v < 180 for v in cut_wall) and max(cut_wall) - min(cut_wall) < 30 and cut_wall != wall_whole, 'the cut through the housing is its grey, darker: %s (whole: %s)' % (cut_wall, wall_whole)
    assert cut_pin[0] > cut_pin[1] + 40 > cut_pin[2] + 60, 'the cut through the pin is its orange, darker: %s' % cut_pin
    assert air != cut_wall and air != cut_pin, 'where the cut passes through the pocket nothing is filled in: %s' % air
    step('Section in the view bar: the model is cut open towards the eye, the cuts are filled in each part\'s colour, get_selection says how')

    # what the cut shows can be pointed at and measured; the cut itself is the part
    assert p.js('corecad.cutAt(%s)' % json.dumps(page([-25, 0, 15]))) == housing and p.js('corecad.cutAt(%s)' % json.dumps(page([10, 0, 20]))) == pin
    assert p.js('corecad.pick(%s)' % json.dumps(page([-25, 0, 15]))) is None, 'the cut is not a face'
    rest([-10, 10, 15])                                                                 # the far wall of the pocket, seen through the cut
    shown = [n['text'] for n in p.js('corecad.numbers') if n['kind'] == 'pointed']
    assert shown == ['40', '20'], 'the wall inside says how big it is: %s' % shown
    inside = call('get_selection')['pointed']
    assert inside['kind'] == 'face' and inside['part'] == 'o1' and close(inside['point'], [-10, 10, 15]), inside
    p.click(*page([-10, 5, 10]))                                                        # the floor of the pocket
    p.click(*page([-25, 15, 30]), modifiers=8)                                          # and the top of the housing
    time.sleep(.2)
    m = call('measure')
    assert m['between']['distance'] == 20 and m['between']['what'] == 'between parallel faces', m
    assert p.js('corecad.measured').startswith('Between them: 20 mm (between parallel faces)')
    p.click(*page([10, 0, 20]))                                                         # the cut through the pin
    assert p.js('corecad.selection') == [] and p.js('corecad.selectedPart') == 'o2', (p.js('corecad.selection'), p.js('corecad.selectedPart'))
    assert p.js('document.getElementById("context-note").textContent').startswith('The cut through Pin')
    step('inside: a wall seen through the cut says its size, the depth of the pocket is measured between two clicked faces, a click on a cut is the part')

    # the cut is moved by its arrow, by the number, and to another plane
    arrow = p.js('corecad.sectionArrow')
    along = [arrow['b'][0] - arrow['a'][0], arrow['b'][1] - arrow['a'][1]]
    grip = [arrow['a'][0] + along[0] * .7, arrow['a'][1] + along[1] * .7]
    p.drag(grip[0], grip[1], grip[0] + along[0] * .5, grip[1] + along[1] * .5, steps=8)
    at = call('get_selection')['looking']['section']['at']
    assert at < -2 and at == round(at), 'dragged along its arrow, the cut moves towards the eye in whole millimetres: %s' % at
    assert float(p.js('document.getElementById("section-slider").value')) == at and float(p.js('document.getElementById("section-at").value')) == at, 'the slider and the number follow the arrow'
    p.click('#section-at')
    p.key('a', modifiers=2)
    p.type('10/2')
    p.key('Enter')
    assert call('get_selection')['looking']['section']['at'] == 5 and float(p.js('document.getElementById("section-slider").value')) == 5, 'a typed place, arithmetic and all: %s' % call('get_selection')['looking']['section']
    p.click('[data-action="section-XY"]')
    look = call('get_selection')['looking']['section']
    assert look == {'plane': 'XY', 'at': 16, 'flip': False, 'text': 'cut along XY at z = 16 mm: everything with z above that is taken away'}, look
    rest([-10, 5, 10])                                                                  # the floor, from above now
    shown = [n['text'] for n in p.js('corecad.numbers') if n['kind'] == 'pointed']
    assert shown == ['40', '20'], 'the floor of the pocket, seen from above through the cut: %s' % shown
    p.click('[data-action="section-flip"]')
    assert call('get_selection')['looking']['section']['flip'] is True, 'Flip shows the other half'
    assert p.js('corecad.pick(%s).world[2]' % json.dumps(page([-10, 5, 10]))) > 15.9, 'the other half: the floor is gone, the top is what is met'
    p.click('[data-action="section-off"]')
    assert call('get_selection')['looking']['section'] is None and p.js('document.getElementById("sectionbar").hidden') and not p.js('document.getElementById("section").classList.contains("on")'), 'Whole puts the model back'
    assert colour_at([-25, 0, 15]) == wall_whole, 'whole again, the picture is what it was'
    step('the cut follows its arrow in whole millimetres, takes a typed place, changes plane and side, and is taken away again')

    # see-through: every edge shows, and a hidden one can be clicked
    rim = page([14, 0, 10])                                                             # the rim of the pin's foot, behind the right wall of the housing
    front = colour_at([-10, -20, 15])
    p.click(*rim)
    assert [h['type'] for h in p.js('corecad.selection')] == ['face'], 'solid, the click takes the face in front: %s' % p.js('corecad.selection')
    p.click('#xray')
    time.sleep(.2)
    assert call('get_selection')['looking']['xray'] is True and p.js('document.getElementById("xray").classList.contains("on")'), 'X-ray is on'
    p.click(*rim)
    sel = call('get_selection')['selected']
    assert [e['kind'] for e in sel] == ['edge'] and sel[0]['part'] == 'o2' and sel[0]['diameter'] == 8, 'see-through, the edge behind is taken: %s' % sel
    assert colour_at([-10, -20, 15]) != front, 'the front of the housing is drawn see-through'
    p.click('#xray')
    assert call('get_selection')['looking']['xray'] is False and colour_at([-10, -20, 15]) == front, 'solid again'
    p.key('Escape')
    step('X-ray: the solids are see-through and an edge that was hidden is clicked and measured')

    # the same for an agent: set_section and set_xray change the picture, not the model
    before = call('get_document')
    cut = call('set_section', plane='YZ', at=10)
    assert cut == {'section': {'plane': 'YZ', 'at': 10, 'flip': False, 'text': 'cut along YZ at x = 10 mm: everything with x above that is taken away'}}, cut
    assert call('get_selection')['looking']['section'] == cut['section'] and not p.js('document.getElementById("sectionbar").hidden')
    assert p.js('document.querySelector("#sectionbar .on").textContent') == 'YZ' and p.js('document.getElementById("section-at").value') == '10'
    orange = colour_at([10, 0, 20])
    assert orange[0] > orange[1] + 40, 'the picture an agent takes shows the cut through the pin: %s' % orange
    assert call('set_section', plane='xz')['section'] == {'plane': 'XZ', 'at': 0, 'flip': False, 'text': 'cut along XZ at y = 0 mm: everything with y above that is taken away'}, 'left out, "at" is the middle of the model'
    fails('set_section', '"XY", "XZ" or "YZ"', plane='top')
    fails('set_section', '"at" is a number', plane='XY', at='high')
    fails('set_section', 'needs "plane"')
    # A cut that lies exactly on a face, as a cut in whole millimetres often does: the face is all there with a solid
    # that stays and all gone with one that is taken away, in the picture and under the mouse. (It was speckled.)
    def colours_at(points):
        """The colours of the picture where points of space are seen."""
        shot = call('screenshot', max=4000)
        return p.js("""(async () => {
            const img = new Image(); img.src = %s; await img.decode();
            const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
            const g = c.getContext('2d'); g.drawImage(img, 0, 0);
            const r = document.querySelector('canvas.overlay').getBoundingClientRect(), k = img.width / r.width;
            return %s.map((q) => { const at = corecad.screen(q); return [...g.getImageData(Math.round((at[0] - r.left) * k), Math.round((at[1] - r.top) * k), 1, 1).data].slice(0, 3); });
        })()""" % (json.dumps(shot['png']), json.dumps(points)))

    def face_at(point):
        """The face that is met where a point of space is seen: [body, z], or None."""
        return p.js('(() => { const h = corecad.pick(%s); return h && h.type === "face" ? [h.body, +h.world[2].toFixed(3)] : null; })()' % json.dumps(page(point)))

    call('set_view', view='top')
    rim = [[-25.3, 3.1, 30], [25.2, 14.7, 30], [8.4, -16.3, 30], [-24.6, -15.7, 30], [26.8, -17.1, 30], [-12.3, 16.9, 30]]     # the top of the housing
    floor = [[-10.2, 5.3, 10], [-15.4, -6.1, 10], [3.3, 7.2, 10], [17.1, -7.6, 10]]                     # the floor of its pocket
    foot = [[11.7, 1.2, 10], [8.6, -1.1, 10], [10.4, 1.9, 10]]                                          # and where the pin stands on it
    rim_of_foot = [13.95, 0.4, 10]                                                                      # where the pin's lower edge is
    call('set_section', plane=None)
    lit = colours_at(rim)
    assert len({tuple(c) for c in lit}) == 1, lit
    call('set_section', plane='XY', at=200, flip=True)                                  # nothing is left: what is behind the model
    behind = colours_at(rim + floor)
    assert lit[0] not in behind, behind
    call('set_section', plane='XY', at=30)                                              # the top of the housing lies in the plane; the pin stands through it
    assert colours_at(rim) == lit, 'the top of the housing is as it is in the whole model: %s' % colours_at(rim)
    assert all(face_at(q) == [housing, 30] for q in rim) and not any(p.js('corecad.cutAt(%s)' % json.dumps(page(q))) for q in rim), 'and it is a face, not a cut'
    assert p.js('corecad.cutAt(%s)' % json.dumps(page([11.7, 1.2, 30]))) == pin, 'the pin is cut'
    call('set_section', plane='XY', at=30, flip=True)                                   # the other half: the housing is gone, top and all
    assert colours_at(rim) == behind[:len(rim)] and not any(face_at(q) for q in rim), 'nothing of the housing is left: %s' % colours_at(rim)
    assert face_at([11.7, 1.2, 32]) == [pin, 32], 'the end of the pin is'
    call('set_section', plane='XY', at=10)                                              # the floor of the pocket lies in the plane, and the pin stands on it
    assert colours_at(floor + foot) == [lit[0]] * 7, 'the floor is whole, where the pin stood too: %s' % colours_at(floor + foot)
    assert all(face_at(q) == [housing, 10] for q in floor + foot)
    assert face_at(rim_of_foot) == [housing, 10], 'the edge the pin stood on is gone with the pin: the floor is what is met there'
    assert p.js('corecad.cutAt(%s)' % json.dumps(page([-25.3, 3.1, 10]))) == housing, 'the walls are cut'
    call('set_section', plane='XY', at=10, flip=True)                                   # the other half: the floor is gone, and the pin stands
    assert colours_at(floor) == behind[len(rim):] and not any(face_at(q) for q in floor), 'nothing of the floor is left: %s' % colours_at(floor)
    assert all(face_at(q) == [pin, 32] for q in foot)
    assert p.js('(() => { const h = corecad.pick(%s); return h && [h.type, h.body]; })()' % json.dumps(page(rim_of_foot))) == ['edge', pin], 'the pin has its edges, the one in the plane too'
    call('set_view', view='home')
    # while a sketch is drawn the model is whole: there the plane of the sketch is what is looked at
    cut = call('set_section', plane='XY', at=16)['section']
    p.click('[data-plane="XY"]')
    p.wait('corecad.editing')
    assert call('get_selection')['looking']['section'] is None, 'no cut while a sketch is drawn'
    assert p.js('document.getElementById("sectionbar").hidden')
    fails('inspect_section', 'no active section')
    call('cancel_edit')
    assert call('get_selection')['looking']['section'] == cut, 'and cut open again when the sketch is closed'
    assert not p.js('document.getElementById("sectionbar").hidden')
    assert call('set_section', plane=None) == {'section': None}
    assert call('set_xray', on=True) == {'xray': True} and call('get_selection')['looking']['xray'] is True
    fails('set_xray', 'true or false', on='yes')
    assert call('set_xray', on=False) == {'xray': False}
    assert content(call('get_document')) == content(before), 'looking inside changes nothing in the model'
    step('set_section and set_xray: the cut and the see-through for an agent; a cut that lies on a face leaves it whole or takes it away; the model is untouched')

    # ---- interference check: free assembly vs overlapping parts (read-only)
    ic_before = call('get_document')
    call('new_document', name='Interference API')
    fails('center_of_mass', 'visible solids')
    assert call('get_bom')['total']['part_count'] == 0
    pa = block('Part A', [20, 20, 10])
    assert call('center_of_mass') == dict(x=0, y=0, z=5, total_mass_g=4.96, balanced=True, margin_mm=10, support_z=0)
    assert 'center_of_mass' not in call('get_selection')['looking']
    fails('center_of_mass', 'true or false', show='yes')
    pb = block('Part B', [20, 20, 10], position=[20, 0, 0])
    com_before = call('get_document')
    assembly = call('center_of_mass', show=True)
    assert assembly == dict(x=10, y=0, z=5, total_mass_g=9.92, balanced=True, margin_mm=10, support_z=0, shown=True), assembly
    assert call('get_selection')['looking']['center_of_mass'] is True
    assert call('center_of_mass', show=False)['shown'] is False
    assert 'center_of_mass' not in call('get_selection')['looking'] and content(call('get_document')) == content(com_before)
    step('center_of_mass: block, two parts, signed margin and read-only 3D toggle')
    bom = call('get_bom')
    assert bom['total'] == dict(part_count=2, volume_cm3=8, area_cm2=32, mass_g=9.92), bom
    assert [r['part'] for r in bom['parts']] == [pa, pb]
    assert bom['parts'][0]['size_mm'] == [20, 20, 10]
    assert content(call('get_document')) == content(com_before)
    fails('edit_part', 'preset', part=pb, material='unknown')
    assert call('edit_part', part=pb, material='steel')['part']['material'] == 'steel'
    assert [m['mass_g'] for m in call('get_bom')['materials']] == [4.96, 31.4]
    near(call('center_of_mass')['x'], 20 * 31.4 / 36.36, 1e-6)
    assert call('center_of_mass')['total_mass_g'] == 36.36
    call('edit_part', part=pb, material=None)
    assert call('get_bom') == bom
    step('get_bom: visible parts, local size, multiple materials and density-weighted center of mass')
    ic_free = call('check_interference')
    assert ic_free['count'] == 0 and ic_free['interferences'] == [] and ic_free['unchecked'] == [] and ic_free['checked_solids'] == 2, ic_free
    call('move_part', part=pb, position=[15, 0, 0])
    ic_hit = call('check_interference')
    assert ic_hit['count'] == 1 and len(ic_hit['interferences']) == 1 and ic_hit['unchecked'] == [], ic_hit
    near(ic_hit['total_volume'], 1000.0, 0.05, 'overlap volume')
    near(ic_hit['interferences'][0]['volume'], 1000.0, 0.05, 'pair volume')
    assert set(ic_hit['interferences'][0]['parts']) == {pa, pb}, ic_hit
    assert set(ic_hit['interferences'][0]['names']) == {'Part A', 'Part B'}, ic_hit
    cl_hit = call('check_clearance')
    assert [(x['status'], x['overlap_mm3'], x['distance_mm']) for x in cl_hit['pairs']] == [('overlap', 1000, 0)], cl_hit
    call('move_part', part=pb, position=[20.1, 0, 0])
    cl = call('check_clearance')
    assert (cl['min_mm'], cl['count'], cl['checked_solids'], cl['checked_pairs'], cl['unchecked']) == (0.2, 1, 2, 1, []), cl
    row = cl['pairs'][0]
    assert row['parts'] == [pa, pb] and row['names'] == ['Part A', 'Part B'] and row['status'] == 'tight' and row['distance_mm'] == 0.1, cl
    assert (row['point_a'][0], row['point_b'][0]) == (10, 10.1) and row['point_a'][1:] == row['point_b'][1:], cl
    assert call('check_clearance', min_mm=0.1)['pairs'] == []
    call('move_part', part=pb, position=[20, 0, 0])
    assert call('check_clearance')['pairs'][0]['status'] == 'touching'
    fails('check_clearance', 'min_mm', min_mm=0)
    fails('check_clearance', 'min_mm', min_mm=11)
    step('check_clearance: a 0.1 mm gap with its nearest points, contact, overlap and the limit')
    call('load_document', document=ic_before)
    step('check_interference: free touching parts give 0 hits, overlapping parts give exact volume and bounds')

    # ---- wall thickness check: thick block vs shelled enclosure (read-only)
    th_before = call('get_document')
    call('new_document', name='Thickness API')
    p_thick = block('Thick', [30, 30, 20])
    p_thin = block('Case', [40, 30, 20], position=[60, 0, 0])
    call('shell', faces={'side': 'top', 'part': p_thin}, thickness=0.9)
    th12 = call('check_thickness', min_mm=1.2)
    assert th12['min_mm'] == 1.2 and th12['has_thin_walls'] is True and th12['affected_parts'] == 1 and th12['checked_solids'] == 2, th12
    near(th12['thinnest_mm'], 0.9, 0.02, 'shelled wall thickness')
    assert th12['warning_area_mm2'] > 3000 and th12['critical_area_mm2'] == 0, th12
    by_name = {x['name']: x for x in th12['parts']}
    assert by_name['Case']['thin'] is True and by_name['Thick']['thin'] is False, by_name
    th20 = call('check_thickness', min_mm=2.0, show=True)
    assert th20['critical_area_mm2'] > 3000 and th20['shown'] is True, th20
    assert call('get_selection')['looking']['thickness']['min_mm'] == 2.0
    th08 = call('check_thickness', min_mm=0.8, show=False)
    assert th08['has_thin_walls'] is False and th08['shown'] is False and 'thickness' not in call('get_selection')['looking'], th08
    th10 = call('check_thickness', min_mm=10)
    assert th10['min_mm'] == 10 and th10['has_thin_walls'] is True, th10
    fails('check_thickness', '3D view supports', min_mm=10, show=True)
    fails('check_thickness', 'positive number', min_mm=0)
    call('load_document', document=th_before)
    step('check_thickness: thick block vs 0.9 mm shell across thresholds, per-part stats and show toggle')

    # ---- draft angles for a mould: upright walls, and a 45 degree chamfer that is an undercut pulled the other way
    dr_before = call('get_document')
    call('new_document', name='Draft API')
    p_plain = block('Plain', [30, 30, 20])
    p_edge = block('Edge', [30, 30, 20], position=[60, 0, 0])
    call('chamfer', edges={'on': 'top', 'kind': 'line', 'part': p_edge}, distance=2)
    dr = call('check_draft')
    assert dr['axis'] == '+Z' and dr['min_angle_deg'] == 2 and dr['checked_solids'] == 2 and not dr['has_undercuts'] and dr['has_insufficient_draft'], dr
    by_name = {x['name']: x for x in dr['parts']}
    assert by_name['Plain']['insufficient'] == {'area_mm2': 2400, 'share': 1} and by_name['Plain']['neutral_area_mm2'] == 1800, by_name
    near(by_name['Edge']['positive']['area_mm2'], 4 * 28 * 2 * math.sqrt(2), .01, 'the chamfers')
    down = call('check_draft', axis='-Z', min_angle_deg=5, show=True)
    near(down['lowest_draft_deg'], -45, 1e-3, 'the chamfers from below')
    assert down['has_undercuts'] and down['shown'] and call('get_selection')['looking']['draft'] == {'min_angle_deg': 5, 'axis': '-Z'}, down
    assert not call('check_draft', show=False)['shown'] and 'draft' not in call('get_selection')['looking']
    fails('check_draft', '3D view supports', min_angle_deg=30, show=True)
    fails('check_draft', 'positive number', min_angle_deg=0)
    fails('check_draft', '"axis" is one of', axis='-X')
    call('load_document', document=dr_before)
    step('check_draft: upright walls, chamfers from above and below, show and refusals')

    # ---- the best way to lay a part on the printer's plate: a T lies on its side
    or_before = call('get_document')
    call('new_document', name='Orientation API')
    assert call('recommend_orientation') == {'recommended': None, 'angle_deg': 45, 'basis': call('recommend_orientation')['basis'], 'checked_solids': 0, 'orientations': []}
    block('Stem', [10, 10, 10])
    block('Cap', [30, 10, 5], position=[0, 0, 10])
    was = call('get_document')
    rec = call('recommend_orientation')
    assert rec['recommended'] == '+Y' and rec['angle_deg'] == 45 and rec['checked_solids'] == 2 and 'shown' not in rec, rec
    assert [r['rank'] for r in rec['orientations']] == [1, 2, 3, 4, 5, 6] and {r['up'] for r in rec['orientations']} == {'+Z', '-Z', '+X', '-X', '+Y', '-Y'}, rec
    assert rec['orientations'][0] == {'rank': 1, 'up': '+Y', 'overhang_area_mm2': 0, 'overhang_share': 0, 'plate_contact_mm2': 250, 'height_mm': 10, 'footprint_mm': [30, 15]}, rec['orientations'][0]
    assert rec['orientations'][-1]['up'] == '+Z' and rec['orientations'][-1]['overhang_area_mm2'] == 300, rec['orientations'][-1]
    assert call('recommend_orientation', angle_deg=30, show=True)['shown'] and call('get_selection')['looking']['overhang'] == {'angle': 30, 'axis': '+Y'}
    assert not call('recommend_orientation', show=False)['shown'] and 'overhang' not in call('get_selection')['looking']
    assert call('recommend_orientation', angle_deg=45.5)['angle_deg'] == 45.5
    fails('recommend_orientation', 'from 30 to 70', angle_deg=80)
    fails('recommend_orientation', 'from 30 to 70', angle_deg='45')
    fails('recommend_orientation', 'whole degrees', angle_deg=45.5, show=True)
    fails('recommend_orientation', 'true or false', show='on')
    assert call('get_document') == was, 'nothing is changed or turned'
    call('load_document', document=or_before)
    step('recommend_orientation: a T is ranked on its side, with contact, height and footprint, show and refusals')

    # ---- the holes of a part: through, blind and with a counterbore
    ho_before = call('get_document')
    call('new_document', name='Holes API')
    plate = block('Plate', [60, 40, 10])
    box = call('get_state')['bodies'][0]
    lo, hi = box['box'] if 'box' in box else box['bbox']
    x, y, z = [(a + b) / 2 for a, b in zip(lo, hi)]

    def drill(d, at, z0, z1):
        s = call('add_sketch', plane='XY', part=plate, offset=z0)
        call('add_to_sketch', sketch=s['id'], shapes=[{'type': 'circle', 'center': at, 'diameter': d}])
        call('extrude', sketch=s['id'], distance=z1 - z0, operation='cut')

    if lo[2]:
        raise AssertionError(('the plate stands on the ground', lo, hi))
    drill(3.4, [x - 20, y], 0, 10)
    drill(3.4, [x + 20, y], 0, 10)
    drill(4.2, [x, y - 12], 4, 10)
    drill(5.5, [x, y + 8], 0, 10)
    drill(10, [x, y + 8], 4.5, 10)
    ho = call('inspect_holes')
    assert ho['count'] == 4 and ho['checked_solids'] == 1 and 'shown' not in ho, ho
    assert [(g['count'], g['type'], g['diameter_mm']) for g in ho['groups']] == [(2, 'through', 3.4), (1, 'blind', 4.2), (1, 'counterbore', 5.5)], ho['groups']
    one = ho['holes'][2]
    assert one['reference']['thread'] == 'M5' and one['reference']['use'] == 'tap' and one['depth_mm'] == 6 and one['center'] == [x, y - 12, 7], one
    assert [s['diameter_mm'] for s in ho['holes'][3]['steps']] == [10, 5.5] and ho['holes'][3]['through'], ho['holes'][3]
    assert call('inspect_holes', part='Plate', show=True)['shown'] and call('get_selection')['looking']['holes'] == {'count': 4, 'part': plate}
    assert not call('inspect_holes', show=False)['shown'] and 'holes' not in call('get_selection')['looking']
    fails('inspect_holes', 'no part', part='Nobody')
    fails('inspect_holes', 'true or false', show='on')
    call('load_document', document=ho_before)
    step('inspect_holes: through, blind and counterbore with sizes, places and references, one part, show and refusals')

    # ---- drawings: a sheet with views of a part, dimensions measured from the model, a PDF
    was = call('get_document')
    call('new_document', name='Shelf')
    block('Bracket', [60, 40, 10])                                                      # o1: x -30..30, y -20..20, z 0..10
    sketch([{'type': 'circle', 'center': [10, 5], 'diameter': 8}], plane='top')
    call('extrude', operation='cut', through_all=True)
    d = call('add_drawing', part='Bracket')
    assert d['id'] == 'd1' and d['paper'] == [297, 210] and d['scale'] == '1:1' and d['part_name'] == 'Bracket' and d['views'] == [], d
    assert d['frame'] == [20, 10, 287, 200] and d['title_block'] == [107, 10, 287, 53], d
    assert d['fields']['date'] == time.strftime('%Y-%m-%d') and d['fields']['number'] == '', d['fields']
    fails('add_drawing_dimension', 'There is no view', view='v9', **{'from': 'left'})
    assert call('edit_drawing', scale=2)['scale'] == '2:1'
    front = call('add_view', look='front', at=[110, 150])['view']
    assert front['size'] == [120, 20] and front['box'] == [50, 140, 170, 160], front
    top = call('add_view', look='top', at=[110, 80])['view']
    assert top['size'] == [120, 80], top
    right = call('add_view', drawing='Drawing 1', look='right', at=[225, 150])['view']
    assert right['size'] == [80, 20], right
    m = call('add_drawing_dimension', view=front['id'], **{'from': 'left', 'to': 'right'})['dimension']
    assert m['shows'] == '60' and m['value'] == 60, m
    rim = next(e['edge'] for e in call('list_edges', edges={'kind': 'circle'})[0]['edges'] if abs(e['center'][2] - 10) < 1e-6)
    assert call('add_drawing_dimension', view=top['id'], **{'from': {'edge': rim}})['dimension']['shows'] == 'Ø8'
    hole = next(f['face'] for f in call('list_faces')[0]['faces'] if f['kind'] == 'cylinder')
    assert call('add_drawing_dimension', view=top['id'], **{'from': 'left', 'to': {'face': hole}})['dimension']['shows'] == '40'
    assert call('add_drawing_dimension', view=right['id'], **{'from': 'top', 'to': 'bottom'})['dimension']['shows'] == '10'
    fails('add_drawing_dimension', 'does not lie flat in the right view', view=right['id'], **{'from': 'left', 'to': 'right'})
    fails('add_drawing_dimension', 'a size each way', view=top['id'], **{'from': 'top'})
    assert call('add_drawing_dimension', view=front['id'], **{'from': {'edge': rim}})['dimension']['shows'] == 'Ø8', 'a hole seen from its side: across it'
    # the drawing follows the model: a thicker plate is a taller front view and a new number
    call('edit_feature', id='f2', distance=12)
    g = call('get_drawing')
    assert [v['size'] for v in g['views']] == [[120, 24], [120, 80], [80, 24]], g['views']
    assert [x.get('shows') for x in g['dimensions']] == ['60', 'Ø8', '40', '12', 'Ø8'], g['dimensions']
    assert call('get_state')['drawings'] == [{'id': 'd1', 'name': 'Drawing 1', 'part': 'o1', 'sheet': 'A4', 'scale': '2:1', 'views': 3, 'dimensions': 5}]
    # the person sees it: a command that changes a drawing shows its sheet over the model, as it follows the model
    p.wait('!document.getElementById("sheet").hidden && [...document.querySelectorAll("#sheet svg text")].some(t => t.textContent === "12")', timeout=30)
    assert p.js('document.querySelector("#sheet .sheet-bar strong").textContent') == 'Drawing 1'
    p.screenshot(ROOT / '.scratch' / 'e2e_api_drawing_page.png')
    p.key('Escape')
    p.wait('document.getElementById("sheet").hidden', timeout=5)
    p.click('[data-drawing="d1"]')
    p.wait('!document.getElementById("sheet").hidden && document.querySelector("[data-drawing=d1]").classList.contains("selected")', timeout=10)
    p.click('[data-action="sheet-close"]')
    p.wait('document.getElementById("sheet").hidden', timeout=5)
    shot = call('screenshot', drawing='d1')
    assert shot['png'].startswith('data:image/png;base64,') and shot['width'] == 1600 and shot['height'] == round(210 * 1600 / 297), shot['width']
    with open(ROOT / '.scratch' / 'e2e_api_drawing.png', 'wb') as f:
        f.write(base64.b64decode(shot['png'].split(',', 1)[1]))
    pdf = call('export', format='pdf')
    raw = base64.b64decode(pdf['base64'])
    assert raw.startswith(b'%PDF-1.4') and raw.rstrip().endswith(b'%%EOF') and pdf['filename'] == 'Shelf - Drawing 1.pdf' and 'not_drawn' not in pdf, pdf['filename']
    assert b'/MediaBox [0 0 841.89 595.276]' in raw
    with open(ROOT / '.scratch' / 'e2e_api_drawing.pdf', 'wb') as f:
        f.write(raw)
    fails('export', 'give "drawing", not "part"', format='pdf', part='Bracket')
    fails('export', '"drawing" is for format "pdf"', format='step', drawing='d1')
    # moved, taken off, undone; a sheet of another size
    assert call('move_view', view=right['id'], at=[230, 150])['view']['at'] == [230, 150]
    left = call('remove_from_drawing', ids=[front['id']])
    assert [v['id'] for v in left['views']] == [top['id'], right['id']] and len(left['dimensions']) == 3, 'a view goes with its dimensions'
    call('undo')
    assert len(call('get_drawing')['views']) == 3
    assert call('edit_drawing', sheet='A3', name='Bracket, workshop')['paper'] == [420, 297]
    fails('edit_drawing', 'Say what to change', drawing='d1')
    f = call('edit_drawing', number='B-102', revision='A', material='PETG', tolerances='ISO 2768-m', notes='Break sharp edges')['fields']
    assert f['number'] == 'B-102' and f['material'] == 'PETG' and f['revision'] == 'A', f
    assert call('edit_drawing', revision='')['fields']['revision'] == ''
    tol = call('edit_drawing_dimension', dimension='m5', tolerance='+-0.1')['dimension']
    assert tol['shows'] == '60 ±0.1' and tol['tolerance'] == '±0.1', tol
    svg = call('export', format='svg', drawing='Bracket, workshop')
    assert (svg['drawing'], svg['sheet'], svg['width'], svg['height']) == ('d1', 1, 420, 297)
    assert '60 ±0.1' in svg['text'] and 'Ø8' in svg['text'] and 'B-102' in svg['text']
    assert len(svg['text'].encode()) == svg['bytes'] and 'outer' not in svg
    dxf = call('export', format='dxf', drawing='d1')
    assert dxf['text'].isascii() and all(t in dxf['text'].splitlines() for t in ('60 %%p0.1', '%%c8', 'ISO 2768-m', 'SOLID', 'B-102'))
    assert dxf['sheet'] == 1 and 'not_drawn' not in dxf
    for target in [dict(face='top'), dict(sketch='f1'), dict(section={})]:
        fails('export', 'without "face"', format='svg', drawing='d1', **target)
    fails('export', 'drawing id or name', format='svg', drawing=None)
    fails('export', 'drawing id or name', format='dxf', drawing='')
    fails('export', 'only with "drawing"', format='dxf', sheet=1)
    fails('export', 'there is no sheet 0', format='svg', drawing='d1', sheet=0)
    fails('export', 'there is no sheet 1.5', format='dxf', drawing='d1', sheet=1.5)
    assert call('edit_drawing_dimension', dimension='m5', tolerance=None)['dimension']['shows'] == '60'
    fails('edit_drawing_dimension', 'There is no dimension', dimension='m99', tolerance='H7')
    fails('get_drawing', 'There is no drawing "d7"', drawing='d7')
    # a drawing goes with its part
    second = call('add_drawing')['id']
    call('delete_drawing', drawing=second)
    call('delete_part', part='Bracket')
    assert call('get_state')['drawings'] == []
    fails('get_drawing', 'There is no drawing yet')
    call('load_document', document=was)
    step('drawings: views of a part at a scale, dimensions measured from the model that follow it, refused where they would be seen shortened; a picture and a PDF')

    # ---- drawings by hand: what an agent does with commands, a person does on the sheet
    def paper(x, y):
        """Where a point of the sheet (mm from its lower left corner) is on the screen."""
        return p.js(f'(() => {{ const svg = document.querySelector("#sheet .sheet-paper svg"), m = svg.getScreenCTM(), h = svg.viewBox.baseVal.height; const q = new DOMPoint({x}, h - {y}).matrixTransform(m); return [q.x, q.y]; }})()')

    def settle(expr, timeout=30):
        p.wait(f'!corecad.busy && ({expr})', timeout=timeout)
        p.wait('!corecad.busy && (document.getElementById("sheet").hidden || !!document.querySelector("#sheet .sheet-paper svg"))', timeout=timeout)

    was = call('get_document')
    call('new_document', name='By hand')
    block('Plate', [60, 40, 10])                                                        # x -30..30, y -20..20, z 0..10
    sketch([{'type': 'circle', 'center': [10, 5], 'diameter': 8}], plane='top')
    call('extrude', operation='cut', through_all=True)
    p.click('[data-part="o1"]')
    p.click('[data-action="new-drawing"]')
    settle('corecad.doc.drawings?.length === 1 && !document.getElementById("sheet").hidden')
    choose = '{ const s = document.getElementById("sheet-view"); s.value = "%s"; s.dispatchEvent(new Event("change", { bubbles: true })); }'
    p.js(choose % 'front')
    assert 'front view' in p.js('document.getElementById("sheet-help").textContent')
    p.click(*paper(110, 150))
    settle('corecad.doc.drawings[0].views.length === 1')
    p.js(choose % 'top')
    p.click(*paper(110, 80))
    settle('corecad.doc.drawings[0].views.length === 2')
    assert [v['at'] for v in call('get_drawing')['views']] == [[110, 150], [110, 80]]
    # a size: the two sides of the plate in the front view (x 80 and 140 on the paper at 1:1)
    p.click('[data-action="sheet-size"]')
    p.click(*paper(80.2, 150))
    p.wait('!!document.querySelector("#sheet-marks .mark")')
    p.click(*paper(139.8, 150))
    settle('corecad.doc.drawings[0].dims.length === 1')
    # the hole in the top view, alone: its rim, then Enter
    p.click(*paper(124, 85))
    p.key('Enter')
    settle('corecad.doc.drawings[0].dims.length === 2')
    assert [x['shows'] for x in call('get_drawing')['dimensions']] == ['60', 'Ø8'], call('get_drawing')['dimensions']
    p.key('Escape')
    # the 60, clicked, takes a tolerance
    p.click(*paper(110, 166.3))
    p.wait('!!document.getElementById("sheet-tolerance")')
    p.click('#sheet-tolerance')
    p.type('±0.05')
    p.key('Enter')
    settle('corecad.doc.drawings[0].dims[0].tolerance === "±0.05"')
    # the top view dragged down, then taken off with Delete
    x0, y0 = paper(100, 80)
    x1, y1 = paper(100, 70)
    p.drag(x0, y0, x1, y1)
    settle('Math.abs(corecad.doc.drawings[0].views[1].at[1] - 70) <= 3')
    moved = p.js('corecad.doc.drawings[0].views[1].at')
    p.click(*paper(moved[0] - 10, moved[1]))
    p.key('Delete')
    settle('corecad.doc.drawings[0].views.length === 1 && corecad.doc.drawings[0].dims.length === 1')
    # the Sheet dialog: paper, scale, title block
    p.click('[data-action="sheet-setup"]')
    p.wait('!!document.getElementById("sheet-number")')
    p.js('document.getElementById("sheet-number").value = "H-7"; document.getElementById("sheet-material").value = "Oak"; document.getElementById("sheet-notes").value = "Oil the faces\\nNo sharp edges"')
    p.click('[data-modal="apply"]')
    settle('corecad.doc.drawings[0].fields.number === "H-7"')
    p.js('{ const s = document.getElementById("sheet-scale-bar"); s.value = "2"; s.dispatchEvent(new Event("change", { bubbles: true })); }')
    settle('corecad.doc.drawings[0].scale === 2')
    g = call('get_drawing')
    assert g['fields']['material'] == 'Oak' and g['fields']['notes'] == 'Oil the faces\nNo sharp edges' and g['scale'] == '2:1', g['fields']
    texts = p.js('[...document.querySelectorAll("#sheet svg text")].map(t => t.textContent)')
    assert 'H-7' in texts and 'Oak' in texts and '1. Oil the faces' in texts and '60 ±0.05' in texts, texts
    p.screenshot(ROOT / '.scratch' / 'e2e_api_drawing_hand.png')
    p.click('[data-action="sheet-delete"]')
    settle('corecad.doc.drawings.length === 0 && document.getElementById("sheet").hidden')
    call('undo')
    assert call('get_state')['drawings'][0]['dimensions'] == 1
    call('load_document', document=was)
    step('drawings by hand: a drawing of the selected part, views placed with a click and dragged, sizes from one or two clicks on lines of a view, a tolerance, Delete, the Sheet dialog')

    # ---- sections: the part cut open on the drawing, by command and by hand
    was = call('get_document')
    call('new_document', name='Cut')
    block('Bush', [60, 40, 20])                                                         # x -30..30, y -20..20, z 0..20
    sketch([{'type': 'circle', 'center': [0, 0], 'diameter': 16}], plane='top')
    call('extrude', operation='cut', distance=12)                                       # a blind hole, 12 deep
    call('add_drawing')
    front = call('add_view', look='front', at=[100, 150])['view']
    a = call('add_section_view', view=front['id'], cut='vertical', at=[210, 150])
    assert a['view']['section'] == {'letter': 'A', 'of': front['id'], 'cut': 'vertical', 'through': 0} and a['plane'] == 'x = 0', a
    assert a['view']['size'] == [40, 20], a['view']
    fails('add_section_view', 'misses the part', view=front['id'], cut='horizontal', through=25, at=[100, 60])
    fails('add_section_view', 'not from another section', view=a['view']['id'], cut='horizontal', at=[100, 60])
    hole = next(f['face'] for f in call('list_faces')[0]['faces'] if f['kind'] == 'cylinder')
    floor = next(f['face'] for f in call('list_faces')[0]['faces'] if f['kind'] == 'plane' and abs(f['center'][2] - 8) < 1e-6)
    assert call('add_drawing_dimension', view=a['view']['id'], **{'from': {'face': hole}})['dimension']['shows'] == 'Ø16'
    assert call('add_drawing_dimension', view=a['view']['id'], **{'from': 'top', 'to': {'face': floor}})['dimension']['shows'] == '12', 'the depth of the hole, seen in the section'
    texts = p.js('[...document.querySelectorAll("#sheet svg text")].map(t => t.textContent)')
    assert 'SECTION A-A' in texts and texts.count('A') == 2, texts
    # by hand: Section, horizontal cut; a click on the front view near the middle of its height; a click below it
    def paper(x, y):
        return p.js(f'(() => {{ const svg = document.querySelector("#sheet .sheet-paper svg"), m = svg.getScreenCTM(), h = svg.viewBox.baseVal.height; const q = new DOMPoint({x}, h - {y}).matrixTransform(m); return [q.x, q.y]; }})()')
    p.js('{ const s = document.getElementById("sheet-view"); s.value = "section:horizontal"; s.dispatchEvent(new Event("change", { bubbles: true })); }')
    p.click(*paper(100, 146))                                                           # z = 6 (the front view stands 140..160)
    p.wait('!!document.querySelector("#sheet-marks .mark")')
    p.click(*paper(100, 85))
    p.wait('!corecad.busy && corecad.doc.drawings[0].views.length === 3', timeout=30)
    b = call('get_drawing')['views'][2]
    assert b['section']['letter'] == 'B' and abs(b['section']['through'] - 6) < 0.6 and b['size'] == [60, 40], b
    p.wait('[...document.querySelectorAll("#sheet svg text")].some(t => t.textContent === "SECTION B-B")', timeout=30)
    p.screenshot(ROOT / '.scratch' / 'e2e_api_section.png')
    left = call('remove_from_drawing', ids=[front['id']])
    assert left['views'] == [] and left['dimensions'] == [], 'the sections go with the view they are cut from'
    call('load_document', document=was)
    step('sections: cut through a view by command and by hand, hatched and named, with their sizes; refused where the plane misses or the view is a section')

    # ---- details, angles, revisions, surface symbols: by command, then by hand
    was = call('get_document')
    call('new_document', name='Wedge')
    block('Wedge', [60, 40, 20])                                                        # x -30..30, y -20..20, z 0..20
    call('chamfer', edges={'parallel': 'y', 'on': 'top'}, distance=6)                   # the two top edges along y, bevelled 45°
    sketch([{'type': 'circle', 'center': [0, 0], 'diameter': 4}], plane='top')
    call('extrude', operation='cut', distance=5)                                        # a small blind hole
    call('add_drawing')
    front = call('add_view', look='front', at=[90, 150])['view']
    top = call('add_view', look='top', at=[90, 80])['view']
    bevel = next(f['face'] for f in call('list_faces')[0]['faces'] if f['kind'] == 'plane' and f['normal'][0] > 0.5 and f['normal'][2] > 0.5)
    ang = call('add_drawing_dimension', view=front['id'], **{'from': 'top', 'to': {'face': bevel}})['dimension']
    assert ang['shows'] == '135°', ang
    assert call('add_drawing_dimension', view=front['id'], **{'from': 'right', 'to': {'face': bevel}})['dimension']['shows'] == '135°'
    fails('add_drawing_dimension', 'seen as lines in the top view', view=top['id'], **{'from': 'top', 'to': {'face': bevel}})
    det = call('add_detail_view', view=top['id'], around=[90, 80], radius=5, scale=5, at=[225, 145])['view']
    assert det['detail'] == {'letter': 'A', 'of': top['id'], 'scale': '5:1'} and det['size'] == [50, 50], det
    rim = next(e['edge'] for e in call('list_edges', edges={'kind': 'circle'})[0]['edges'] if abs(e['center'][2] - 20) < 1e-6)
    assert call('add_drawing_dimension', view=det['id'], **{'from': {'edge': rim}})['dimension']['shows'] == 'Ø4'
    fails('add_detail_view', 'is not on the top view', view=top['id'], around=[250, 190], radius=5, at=[220, 150])
    r = call('add_revision', description='First issue', by='TO')['revision']
    assert r['rev'] == 'A' and r['date'] == time.strftime('%Y-%m-%d'), r
    assert call('add_revision', description='Bevel 6 mm')['revision']['rev'] == 'B'
    sym = call('add_surface_symbol', view=front['id'], face='bottom', value='Ra 3.2', process='removal')['symbol']
    assert sym['value'] == 'Ra 3.2' and 'problem' not in sym, sym
    fails('add_surface_symbol', 'not seen from its side in the top view', view=top['id'], face='top', value='Ra 1.6')
    g = call('get_drawing')
    assert [x['rev'] for x in g['revisions']] == ['A', 'B'] and len(g['symbols']) == 1, g
    texts = p.js('[...document.querySelectorAll("#sheet svg text")].map(t => t.textContent)')
    for w in ['135°', 'DETAIL A (5:1)', 'Ø4', 'First issue', 'Bevel 6 mm', 'Ra 3.2', 'REV']:
        assert w in texts, (w, texts)
    p.screenshot(ROOT / '.scratch' / 'e2e_api_detail.png')
    # by hand: a surface symbol on the left side, a revision through the Sheet dialog, a detail of the front view
    def paper(x, y):
        return p.js(f'(() => {{ const svg = document.querySelector("#sheet .sheet-paper svg"), m = svg.getScreenCTM(), h = svg.viewBox.baseVal.height; const q = new DOMPoint({x}, h - {y}).matrixTransform(m); return [q.x, q.y]; }})()')
    p.click('[data-action="sheet-surface"]')
    p.click(*paper(60.2, 148))                                                          # the left side of the front view (x 60, y 140..160)
    p.wait('!!document.getElementById("sheet-surface-value")')
    p.click('#sheet-surface-value')
    p.type('Ra 6.3')
    p.key('Enter')
    p.wait('!corecad.busy && (corecad.doc.drawings[0].symbols ?? []).length === 2', timeout=30)
    p.key('Escape')
    p.click('[data-action="sheet-setup"]')
    p.wait('!!document.getElementById("sheet-rev-what")')
    p.js('document.getElementById("sheet-rev-what").value = "Ra on the side"; document.querySelector(".sheet-rev-off").checked = true')
    p.click('[data-modal="apply"]')
    p.wait('!corecad.busy && corecad.doc.drawings[0].revisions.map(r => r.rev).join() === "B,C"', timeout=30)
    p.js('{ const s = document.getElementById("sheet-view"); s.value = "detail"; s.dispatchEvent(new Event("change", { bubbles: true })); }')
    p.click(*paper(117, 157))
    p.click(*paper(123, 157))
    p.click(*paper(170, 190))
    p.wait('!corecad.busy && corecad.doc.drawings[0].views.length === 4', timeout=30)
    d2 = call('get_drawing')['views'][3]
    assert d2['detail']['letter'] == 'B' and d2['detail']['scale'] == '2:1', d2
    call('load_document', document=was)
    step('details, angles, revisions and surface symbols: by command and by hand; what cannot be drawn is refused')

    # ---- a thread on a drawing, as ISO 6410 draws it: the crests as an outline, the roots thin
    was = call('get_document')
    call('new_document', name='Bolt drawing')
    bolt = rod('Bolt', 25.2, 30)                                                        # radius 12.6, z 0..30
    t = sketch([{'type': 'polyline', 'points': [[12.3, 1.0], [15, 2.3], [15, 2.7], [12.3, 4.0]], 'closed': True},
                {'type': 'line', 'from': [0, 0], 'to': [0, 10], 'construction': True}], plane='XZ', part=bolt)
    axis = next(e['id'] for e in t['sketch']['entities'] if e.get('construction'))
    rv = call('revolve', sketch=t['id'], axis=axis, rise=3.5, angle=360 * 7)            # z 1 .. 28.5
    call('add_drawing', part='Bolt')
    started = time.time()
    front = call('add_view', look='front', at=[100, 150])['view']
    top = call('add_view', look='top', at=[100, 95])['view']
    took = time.time() - started
    assert all(abs(v - 30) < 0.05 for v in front['size'] + top['size']), (front, top)
    # the front view: the outline of the crests and two thin lines at the root (x = ±12.3), not the helix
    lines = p.js("""(() => {
      const svg = document.querySelector('#sheet .sheet-paper svg'), h = svg.viewBox.baseVal.height;
      return [...svg.querySelectorAll('path')].map(e => [e.getAttribute('stroke-width'), e.getAttribute('d')]);
    })()""")
    thin = [d for w, d in lines if w == '0.25' and d.count('L') == 1]
    xs = sorted({round(float(d[1:].split(' ')[0]) - 100, 1) for d in thin if d.split('L')[0][1:].split(' ')[0] == d.split('L')[1].split(' ')[0]})
    assert -12.3 in xs and 12.3 in xs, xs
    assert len(lines) < 60, f'{len(lines)} lines: the helix would be hundreds'
    # its size, as ISO 965 names it: from the side and along its axis; a class of tolerance after a hyphen
    m = call('add_drawing_dimension', view=front['id'], **{'from': {'thread': rv['id']}})['dimension']
    assert m['shows'] == 'M30×3.5' and m['value'] == 30, m
    assert call('add_drawing_dimension', view=top['id'], **{'from': {'thread': rv['id']}})['dimension']['shows'] == 'M30×3.5'
    assert call('edit_drawing_dimension', dimension=m['id'], tolerance='6g')['dimension']['shows'] == 'M30×3.5-6g'
    fails('add_drawing_dimension', 'is not a thread', view=front['id'], **{'from': {'thread': 'f1'}})
    fails('add_drawing_dimension', 'of the thread alone', view=front['id'], **{'from': {'thread': rv['id']}, 'to': 'top'})
    # by hand: Size, a click on the crest of the thread in the front view (x = 100 + 15), Enter
    p.click('[data-action="sheet-size"]')
    p.click(*paper(115, 150))
    p.wait('!!document.querySelector("#sheet-marks .mark")')
    p.key('Enter')
    p.wait('!corecad.busy && corecad.doc.drawings[0].dims.length === 3', timeout=30)
    assert call('get_drawing')['dimensions'][2]['shows'] == 'M30×3.5'
    p.key('Escape')
    p.wait('[...document.querySelectorAll("#sheet svg text")].filter(t => t.textContent.startsWith("M30×3.5")).length === 3', timeout=30)
    p.screenshot(ROOT / '.scratch' / 'e2e_api_thread_drawing.png')
    call('load_document', document=was)
    step(f'a thread on a drawing: the crests as its outline, thin lines at the root, three quarters of a circle from its end ({took:.1f} s for two views); sized M30×3.5 by command and by hand')

    # ---- a drawing starts at a scale its views fit; the bar resizes them; a view shows its outline before it is placed
    was = call('get_document')
    call('new_document', name='Beam')
    block('Beam', [300, 100, 50])                                                       # x -150..150, y -50..50, z 0..50
    d = call('add_drawing')
    assert d['scale'] == '1:2' and d['sheets'] == 1, (d['scale'], d['sheets'])
    p.wait('!!document.getElementById("sheet-scale-bar")', timeout=30)
    choose = '{ const s = document.getElementById("%s"); s.value = "%s"; s.dispatchEvent(new Event("change", { bubbles: true })); }'
    p.js(choose % ('sheet-view', 'front'))
    p.move(*paper(110, 150))
    p.wait('!!document.querySelector("#sheet-ghost rect")')
    ghost = '(() => { const r = document.querySelector("#sheet-ghost rect"); return r ? [+r.getAttribute("width"), +r.getAttribute("height"), r.classList.contains("bad")] : null; })()'
    g = p.js(ghost)
    assert abs(g[0] - 150) < 0.01 and abs(g[1] - 25) < 0.01 and not g[2], g
    assert '150 × 25 mm at 1:2' in p.js('document.getElementById("sheet-help").textContent')
    # 1:1 in the bar: the outline is 300 long, past the frame, and the help says so
    p.js(choose % ('sheet-scale-bar', '1'))
    settle('corecad.doc.drawings[0].scale === 1')
    p.wait('!!document.querySelector("#sheet-ghost rect.bad")', timeout=30)
    assert 'more than the frame holds' in p.js('document.getElementById("sheet-help").textContent')
    p.screenshot(ROOT / '.scratch' / 'e2e_api_fit_ghost.png')
    p.js(choose % ('sheet-scale-bar', '0.5'))
    settle('corecad.doc.drawings[0].scale === 0.5')
    p.wait('!document.querySelector("#sheet-ghost rect.bad")', timeout=30)
    p.click(*paper(110, 150))
    settle('corecad.doc.drawings[0].views.length === 1')
    v = call('get_drawing')['views'][0]
    assert v['size'] == [150, 25] and 'crosses' not in v and v['sheet'] == 1, v
    # pushed against the edge: it says what it reaches over, and the bar says it does not fit
    v = call('move_view', view=v['id'], at=[60, 150])['view']
    assert v['crosses'] == ['frame'], v
    p.wait('[...document.querySelectorAll("#sheet .sheet-note")].some(e => e.textContent.includes("not fit"))', timeout=30)
    p.js(choose % ('sheet-paper-bar', 'A3'))
    settle('corecad.doc.drawings[0].sheet === "A3"')
    assert call('get_drawing')['paper'] == [420, 297]
    call('load_document', document=was)
    step('a drawing starts at a scale at which its views fit (1:2 for a beam of 300); the scale and the paper are in the bar; a view shows its outline, red past the frame, before it is placed')

    # ---- several sheets: views on each, by command and by hand; one PDF of them all
    was = call('get_document')
    call('new_document', name='Sheets')
    block('Plate', [60, 40, 10])                                                        # x -30..30, y -20..20, z 0..10
    call('add_drawing')
    front = call('add_view', look='front', at=[110, 150])['view']
    assert front['sheet'] == 1
    fails('add_view', 'there is no sheet 2', look='top', at=[110, 80], sheet=2)
    assert call('edit_drawing', sheets=2)['sheets'] == 2
    top = call('add_view', look='top', at=[110, 120], sheet=2)['view']
    sec = call('add_section_view', view=front['id'], cut='horizontal', through=5, at=[200, 120], sheet=2)['view']
    assert top['sheet'] == 2 and sec['sheet'] == 2 and 'crosses' not in top, (top, sec)
    fails('edit_drawing', 'on sheet 2', sheets=1)
    raw = base64.b64decode(call('export', format='pdf')['base64'])
    assert b'/Count 2' in raw and raw.count(b'/Type /Page /') == 2, 'a page for each sheet'
    with open(ROOT / '.scratch' / 'e2e_api_sheets.pdf', 'wb') as f:
        f.write(raw)
    assert call('screenshot', drawing='d1', sheet=2)['sheet'] == 2
    fails('screenshot', 'there is no sheet 3', drawing='d1', sheet=3)
    assert call('get_state')['drawings'][0]['sheets'] == 2
    # by hand: the second sheet shown; a view placed on it; moved to the first
    p.js(choose % ('sheet-page', '2'))
    p.wait('[...document.querySelectorAll("#sheet svg text")].some(t => t.textContent === "2/2")', timeout=30)
    texts = p.js('[...document.querySelectorAll("#sheet svg text")].map(t => t.textContent)')
    for fmt in ('svg', 'dxf'):
        active = call('export', drawing='d1', format=fmt)
        assert active['sheet'] == 2 and 'SECTION A-A, CUT ON SHEET 1' in active['text']
        assert active['filename'] == f'Sheets - Drawing 1 - Sheet 2.{fmt}'
        assert active == call('export', drawing='d1', sheet=2, format=fmt)
        first = call('export', drawing='d1', sheet=1, format=fmt)
        assert first['sheet'] == 1 and 'SECTION A-A' not in first['text'] and '1/2' in first['text']
        fails('export', 'there is no sheet 3', drawing='d1', sheet=3, format=fmt)
    assert 'HATCH' in active['text'] and '2/2' in active['text']
    step('SVG and DXF follow the open sheet or the requested sheet, with dimensions, tolerances and section labels')
    assert 'SECTION A-A, CUT ON SHEET 1' in texts, texts
    p.js(choose % ('sheet-view', 'right'))
    p.click(*paper(230, 160))
    settle('corecad.doc.drawings[0].views.length === 4')
    r = call('get_drawing')['views'][3]
    assert r['sheet'] == 2 and r['look'] == 'right', r
    p.wait('!!document.getElementById("sheet-move-to")')
    p.js(choose % ('sheet-move-to', '1'))
    settle('!corecad.doc.drawings[0].views[3].sheet')
    p.wait('[...document.querySelectorAll("#sheet svg text")].some(t => t.textContent === "1/2")', timeout=30)
    texts = p.js('[...document.querySelectorAll("#sheet svg text")].map(t => t.textContent)')
    assert 'SHEET 2' in texts, 'the cutting line says where its section is'
    # a third sheet, added and taken off again
    p.js(choose % ('sheet-page', 'add'))
    settle('corecad.doc.drawings[0].sheets === 3')
    p.wait('[...document.querySelectorAll("#sheet svg text")].some(t => t.textContent === "3/3")', timeout=30)
    p.js(choose % ('sheet-page', 'drop'))
    settle('corecad.doc.drawings[0].sheets === 2')
    call('move_view', view=top['id'], at=[110, 80], sheet=1)
    call('move_view', view=sec['id'], at=[220, 80], sheet=1)
    assert call('edit_drawing', sheets=1)['sheets'] == 1
    call('load_document', document=was)
    step('several sheets: views on each by command and by hand, moved between them, SHEET 1/2 in the title block, a section on another sheet than its view says so; a PDF of two pages')

    # ---- datums and geometric tolerances: by command, then by hand
    was = call('get_document')
    call('new_document', name='Datums')
    block('Plate', [60, 40, 10])                                                        # x -30..30, y -20..20, z 0..10
    sketch([{'type': 'circle', 'center': [10, 5], 'diameter': 8}], plane='top')
    call('extrude', operation='cut', through_all=True)
    call('add_drawing')
    front = call('add_view', look='front', at=[110, 150])['view']                       # x 80..140, y 145..155
    top = call('add_view', look='top', at=[110, 80])['view']
    a = call('add_datum', view=front['id'], face='bottom')['datum']
    assert a['letter'] == 'A' and a['on'] == {'face': True} and 'problem' not in a and a['box'][3] < 145, a
    flat = call('add_geometric_tolerance', view=front['id'], face='top', characteristic='flatness', value='0.05')['tolerance']
    assert flat['datums'] == [] and 'problem' not in flat and flat['box'][1] > 155, flat
    call('add_geometric_tolerance', view=front['id'], face='top', characteristic='parallelism', value='0.1', datums=['a'])
    rim = next(e['edge'] for e in call('list_edges', edges={'kind': 'circle'})[0]['edges'] if abs(e['center'][2] - 10) < 1e-6)
    dia = call('add_drawing_dimension', view=top['id'], **{'from': {'edge': rim}})['dimension']
    b = call('add_datum', dimension=dia['id'])['datum']
    assert b['letter'] == 'B' and b['on'] == {'dimension': dia['id']}, b
    pos = call('add_geometric_tolerance', dimension=dia['id'], characteristic='position', value='dia 0.1', datums=['A'])['tolerance']
    assert pos['value'] == 'Ø0.1' and pos['on'] == {'dimension': dia['id']} and 'problem' not in pos, pos
    fails('add_geometric_tolerance', 'refers to no datum', view=front['id'], face='top', characteristic='flatness', value='0.05', datums=['A'])
    fails('add_geometric_tolerance', 'measured from a datum', view=front['id'], face='top', characteristic='perpendicularity', value='0.05')
    fails('add_geometric_tolerance', 'There is no datum C', view=front['id'], face='left', characteristic='perpendicularity', value='0.05', datums=['C'])
    fails('add_geometric_tolerance', 'characteristic', view=front['id'], face='left', characteristic='roundness', value='0.05')
    fails('add_datum', 'not I, O or Q', view=front['id'], face='left', letter='I')
    fails('add_datum', 'has a datum A already', view=front['id'], face='left', letter='a')
    fails('add_datum', 'not seen from its side', view=top['id'], face='top')
    fails('add_datum', 'one of them', view=front['id'])
    texts = p.js('[...document.querySelectorAll("#sheet svg text")].map(t => t.textContent)')
    for w in ['A', 'B', '0.05', '0.1', 'Ø0.1', 'Ø8']:
        assert w in texts, (w, texts)
    # by hand: Datum, a click on the left side of the front view; Tolerance, a click on its right side, parallel to C
    p.click('[data-action="sheet-datum"]')
    p.click(*paper(80.2, 150))
    settle('(corecad.doc.drawings[0].datums ?? []).length === 3')
    assert call('get_drawing')['datums'][2]['letter'] == 'C'
    p.key('Escape')
    p.click('[data-action="sheet-gdt"]')
    p.click(*paper(139.8, 150))
    p.wait('!!document.getElementById("sheet-gdt-kind")')
    p.js('document.getElementById("sheet-gdt-kind").value = "parallelism"')
    p.click('#sheet-gdt-value')
    p.type('0.02')
    p.click('#sheet-gdt-datums')
    p.type('C')
    p.key('Enter')
    settle('(corecad.doc.drawings[0].frames ?? []).length === 4')
    g = call('get_drawing')['tolerances'][3]
    assert g['characteristic'] == 'parallelism' and g['value'] == '0.02' and g['datums'] == ['C'] and g['box'][0] > 140, g
    p.key('Escape')
    p.screenshot(ROOT / '.scratch' / 'e2e_api_gdt.png')
    # a frame clicked is selected; Delete takes it off
    p.click(*paper((g['box'][0] + g['box'][2]) / 2, (g['box'][1] + g['box'][3]) / 2))
    p.wait('document.getElementById("sheet-help").textContent.includes("Parallelism 0.02")')
    p.key('Delete')
    settle('corecad.doc.drawings[0].frames.length === 3')
    # a dimension taken off takes its datum and its tolerance with it
    left = call('remove_from_drawing', ids=[dia['id']])
    assert [x['letter'] for x in left['datums']] == ['A', 'C'] and len(left['tolerances']) == 2, left
    call('load_document', document=was)
    step('datums and geometric tolerances (ISO 5459, ISO 1101): on faces and on sizes, by command and by hand; what a characteristic cannot refer to is refused')

    # ---- views lined up, sizes moved and taken off by hand, the sheet zoomed and moved
    was = call('get_document')
    call('new_document', name='Lined up')
    block('Plate', [60, 40, 10])                                                        # x -30..30, y -20..20, z 0..10
    call('add_drawing')
    front = call('add_view', look='front', at=[110, 150])['view']
    top = call('add_view', look='top', at=[100, 80])['view']
    t = call('align_view', view=top['id'], **{'with': front['id']})['view']
    assert t['at'] == [110, 80] and t['aligned'] == {'with': front['id'], 'same': 'x'}, t
    call('move_view', view=front['id'], at=[120, 150])
    assert call('get_drawing')['views'][1]['at'] == [120, 80], 'it goes with the view it is lined up with'
    assert call('move_view', view=top['id'], at=[0, 70])['view']['at'] == [120, 70], 'along its line only'
    iso = call('add_view', look='iso', at=[240, 120])['view']
    fails('align_view', 'share no direction', view=iso['id'], **{'with': front['id']})
    fails('align_view', 'already', view=front['id'], **{'with': top['id']})
    fails('align_view', 'needs "with"', view=top['id'])
    assert 'aligned' not in call('align_view', view=top['id'], **{'with': None})['view']
    # by hand: the view from the right placed near the height of the front view is lined up with it
    choose = '{ const s = document.getElementById("%s"); s.value = "%s"; s.dispatchEvent(new Event("change", { bubbles: true })); }'
    p.js(choose % ('sheet-view', 'right'))
    p.move(*paper(50, 153))
    p.wait('!!document.querySelector("#sheet-ghost .guide")')
    p.click(*paper(50, 153))
    settle('corecad.doc.drawings[0].views.length === 4 && corecad.doc.drawings[0].views[3].align === "%s"' % front['id'])
    r = call('get_drawing')['views'][3]
    assert r['at'] == [50, 150] and r['aligned']['same'] == 'y', r
    # the top view dragged near the line under the front view: lined up with it when dropped
    x0, y0 = paper(120, 75)
    x1, y1 = paper(117, 85)
    p.drag(x0, y0, x1, y1)
    settle('corecad.doc.drawings[0].views[1].align === "%s"' % front['id'])
    t = call('get_drawing')['views'][1]
    assert t['at'][0] == 120 and abs(t['at'][1] - 80) <= 1, t
    p.screenshot(ROOT / '.scratch' / 'e2e_api_aligned.png')
    # a size: moved by command and with its view; back; by hand dragged, then taken off with the button
    m = call('add_drawing_dimension', view=front['id'], **{'from': 'left', 'to': 'right'})['dimension']
    assert m['at'] == [120, 166], m
    moved = call('edit_drawing_dimension', dimension=m['id'], at=[130, 180])['dimension']
    assert moved['at'] == [130, 180] and moved['placed'] is True, moved
    call('move_view', view=front['id'], at=[110, 150])
    assert call('get_drawing')['dimensions'][0]['at'] == [120, 180], 'it goes with its view'
    assert 'placed' not in call('edit_drawing_dimension', dimension=m['id'], at=None)['dimension']
    fails('edit_drawing_dimension', 'Say what to change', dimension=m['id'])
    p.key('Escape')
    x0, y0 = paper(110, 166.3)
    x1, y1 = paper(110, 178.3)
    p.drag(x0, y0, x1, y1)
    settle('!!corecad.doc.drawings[0].dims[0].offset')
    g = call('get_drawing')['dimensions'][0]
    assert abs(g['at'][0] - 110) <= 1 and abs(g['at'][1] - 178) <= 1, g
    p.wait('!!document.querySelector("[data-action=sheet-put-back]")')
    p.click('[data-action="sheet-take-off"]')
    settle('corecad.doc.drawings[0].dims.length === 0')
    # zoomed with the wheel about the pointer; moved with the right button and by dragging the paper; a click still finds what is under it
    def paper_at(x, y):
        return p.js(f'(() => {{ const svg = document.querySelector("#sheet .sheet-paper svg"), q = new DOMPoint({x}, 210 - {y}).matrixTransform(svg.getScreenCTM()); return [q.x, q.y]; }})()')
    viewbox = lambda: [float(x) for x in p.js('document.querySelector("#sheet .sheet-paper svg").getAttribute("viewBox")').split()]
    assert viewbox() == [0, 0, 297, 210] and p.js('document.querySelector("[data-action=sheet-fit]").hidden') is True
    cx, cy = paper_at(110, 150)
    p.wheel(cx, cy, -500)
    z = viewbox()
    assert z[2] < 297 * 0.6, z
    nx, ny = paper_at(110, 150)
    assert abs(nx - cx) < 2 and abs(ny - cy) < 2, 'the point under the pointer stays under it'
    assert p.js('document.querySelector("[data-action=sheet-fit]").hidden') is False
    a = paper_at(110, 150)
    p.drag(a[0], a[1], a[0] + 120, a[1], button='right')
    z2 = viewbox()
    assert z2[0] < z[0] - 5 and z2[2] == z[2], (z, z2)
    b = paper_at(60, 120)                                                               # empty paper, in sight
    p.drag(b[0], b[1], b[0], b[1] - 80)
    z3 = viewbox()
    assert z3[1] > z2[1] + 5, (z2, z3)
    p.click(*paper_at(100, 150))
    p.wait('document.getElementById("sheet-help").textContent.includes("front view")')
    p.screenshot(ROOT / '.scratch' / 'e2e_api_zoomed.png')
    p.click('[data-action="sheet-fit"]')
    assert viewbox() == [0, 0, 297, 210]
    call('load_document', document=was)
    step('views lined up by command and by hand (placed or dragged near the line), going with each other; a size moved, put back, dragged and taken off; the sheet zoomed and moved')

    # ---- one way to do each thing: these commands and no others; making takes neither a name, a place nor contents
    names = p.js('corecad.tools.map(t => t.name)')
    assert names == COMMANDS, sorted(set(names) ^ set(COMMANDS))
    takes = p.js('Object.fromEntries(corecad.tools.map(t => [t.name, Object.keys(t.input.properties)]))')
    assert takes['add_part'] == [] and takes['add_group'] == [] and takes['copy_part'] == ['part', 'linked'] and takes['add_sketch'] == ['plane', 'part', 'offset'], takes
    assert takes['move_part'] == ['part', 'position', 'rotation', 'parent'] and takes['screenshot'] == ['max', 'dimensions', 'drawing', 'sheet'] and takes['export'] == ['format', 'drawing', 'sheet', 'part', 'per_part', 'face', 'sketch', 'section', 'download'], takes
    assert takes['inspect_section'] == ['plane', 'at', 'flip']
    assert [t for t in names if 'name' in takes[t] and t not in SHARED] == ['new_document', 'edit_document', 'set_number', 'edit_feature', 'edit_part', 'edit_drawing'], 'a name is given in one place (a named number is known by it)'
    assert [t for t in SHARED if 'name' in takes[t]] == ['add_shared_folder', 'save_shared', 'edit_shared'], 'a shared folder or file is named where it is made, and renamed'
    assert [t for t in names if 'description' in takes[t]] == ['edit_document', 'set_number', 'edit_feature', 'edit_part', 'add_revision'], "a description is given where the name is (a revision has one too: what changed)"
    assert takes['add_joint'] == ['part', 'type', 'axis', 'flip', 'min', 'max'] and takes['edit_joint'] == ['part', 'value', 'min', 'max'], 'a joint is moved in one place'
    assert takes['follow_joint'] == ['part', 'follows', 'ratio', 'offset'] and [t for t in names if 'ratio' in takes[t]] == ['follow_joint'], 'joints are linked in one place'
    assert takes['pin_part'] == ['part', 'axis', 'on'], 'a loop is closed in one place'
    assert takes['set_number'] == ['name', 'value', 'rename', 'description'] and [t for t in names if 'rename' in takes[t]] == ['set_number'], 'a named number is made, changed, renamed and deleted in one place'
    assert takes['add_drawing'] == ['part'] and takes['add_view'] == ['drawing', 'look', 'at', 'sheet'], 'a drawing is made of a part; a view takes where it looks from and where it stands'
    assert [t for t in names if 'position' in takes[t]] == ['move_part'] and [t for t in names if 'shapes' in takes[t]] == ['add_to_sketch']
    for gone in GONE:
        fails(gone, 'Unknown command "%s"' % gone)
    st = call('get_state')
    build = st['app']['build']
    assert re.fullmatch(r'[0-9a-f]{10}', build) and st['app'] == {'build': build, 'update_available': False} and p.js('corecad.version') == build, st['app']
    step('%d commands, each the only way to do what it does' % len(names))

    # ---- a tab older than what is published: it says so, and a command (or the person) reloads it
    update = 'document.getElementById("update-button")'
    assert p.js(update + '.hidden') is True and p.js(update + '.getClientRects().length') == 0
    newer = "export const BUILD = '0123456789';"
    assert p.js('corecad.checkUpdate(async () => ' + json.dumps(newer) + ')') == '0123456789'
    assert p.js(update + '.hidden') is False and p.js('!!' + update + '.title') and p.js(update + '.getClientRects().length') == 1
    assert call('get_state')['app'] == {'build': build, 'update_available': True, 'newest': '0123456789', 'how': 'reload_app loads it'}
    p.click('[data-part="o1"]')
    p.key('b')
    p.wait('corecad.draft && corecad.draft.type === "box"')
    fails('reload_app', 'reloading would lose it')
    p.click('#update-button')
    assert 'Finish or cancel' in p.js('document.getElementById("toast").textContent') and p.js('!!corecad.draft'), 'nor does the button reload over an open dialog'
    call('cancel_edit')
    doc = call('get_document')
    p.js('window.__old = true')
    out = call('reload_app')
    assert out['reloading'] is True and out['was'] == build and out['loading'] == '0123456789', out
    p.wait('!window.__old && window.corecadReady && window.corecad && !corecad.busy', timeout=60)
    assert call('get_document') == doc, 'the project is the same after the reload'
    assert call('get_state')['app'] == {'build': build, 'update_available': False} and p.js(update + '.hidden') is True
    p.js('corecad.checkUpdate(async () => ' + json.dumps(newer) + ')')
    p.js('window.__old = true')
    p.click('#update-button')
    p.wait('!window.__old && window.corecadReady && window.corecad && !corecad.busy', timeout=60)
    assert call('get_document') == doc and p.js(update + '.hidden') is True
    step('a newer build is seen and said; reload_app and the Update button reload the tab and keep the project')

    errors = p.errors()
    assert not errors, errors
    print('ALL COMMAND CHECKS PASSED')


if __name__ == '__main__':
    with Browser(size=(1400, 900)) as b:
        try:
            run(b.page, sys.argv[1] if len(sys.argv) > 1 else 'index.html?test=1')
        except Exception as e:
            b.page.screenshot(ROOT / '.scratch' / 'e2e_api_failure.png')
            import traceback
            where = traceback.extract_tb(e.__traceback__)[-1]
            print('FAILED:', str(e) or f'line {where.lineno}: {where.line}')
            for line in b.page.errors():
                print('  ', line)
            sys.exit(1)
