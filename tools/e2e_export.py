"""Coloured GLB for viewers, 3MF with an object for each part, STL for each part, STEP.

Run with: python tools/e2e_export.py. Colours are given with the mouse and through commands; the
exported files are read back with Python's own zip and XML readers, not with the page's.
"""
import base64
import io
import json
import math
import shutil
import struct
import sys
import time
import xml.etree.ElementTree as ET
import zipfile
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

NS = {'m': 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02'}
# Export's formats: whether each button has its words beside it, in the same row and inside the dialog (t1515)
FORMATS = """[...document.querySelectorAll('#modal-root .export-format')].map((row) => {
  const b = row.querySelector('button').getBoundingClientRect(), w = row.querySelector('p').getBoundingClientRect(),
    m = document.querySelector('#modal-root .modal').getBoundingClientRect();
  return { text: row.querySelector('button').textContent.trim(), beside: b.right <= w.left && Math.abs(b.top - w.top) < 10 && w.width > 120, inside: b.left >= m.left && w.right <= m.right + 1 };
})"""


def read_3mf(data):
    """The objects of a 3MF: name, colour, vertices, triangles and the colour of each painted triangle."""
    z = zipfile.ZipFile(io.BytesIO(data))
    assert z.testzip() is None, 'every file of the package has the checksum it says'
    assert z.namelist() == ['[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model'], z.namelist()
    assert '3D/3dmodel.model' in z.read('_rels/.rels').decode() and 'Extension="model"' in z.read('[Content_Types].xml').decode()
    root = ET.fromstring(z.read('3D/3dmodel.model'))
    assert root.get('unit') == 'millimeter'
    colors = [b.get('displaycolor') for b in root.findall('m:resources/m:basematerials/m:base', NS)]
    objects = []
    for o in root.findall('m:resources/m:object', NS):
        tris = o.findall('m:mesh/m:triangles/m:triangle', NS)
        objects.append({
            'id': o.get('id'), 'name': o.get('name'),
            'color': colors[int(o.get('pindex'))] if o.get('pindex') is not None else None,
            'vertices': [(float(v.get('x')), float(v.get('y')), float(v.get('z'))) for v in o.findall('m:mesh/m:vertices/m:vertex', NS)],
            'triangles': [(int(t.get('v1')), int(t.get('v2')), int(t.get('v3'))) for t in tris],
            'painted': [colors[int(t.get('p1'))] if t.get('p1') is not None else None for t in tris],
        })
    items = [i.get('objectid') for i in root.findall('m:build/m:item', NS)]
    assert items == [o['id'] for o in objects], 'every object is put on the plate once'
    return objects


def closed(triangles):
    """Every edge used by exactly two triangles, once each way."""
    edges = {}
    for t in triangles:
        for k in range(3):
            e = (t[k], t[(k + 1) % 3])
            edges[e] = edges.get(e, 0) + 1
    return all(n == 1 and edges.get((b, a)) == 1 for (a, b), n in edges.items())


def volume(o):
    v = 0
    for a, b, c in o['triangles']:
        p, q, r = o['vertices'][a], o['vertices'][b], o['vertices'][c]
        v += (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6
    return v


def box(points):
    return [[round(min(p[i] for p in points), 2) for i in range(3)], [round(max(p[i] for p in points), 2) for i in range(3)]]


def read_glb(data):
    """Read GLB 2.0 independently. Keep Y up, scale metres to mm for box and volume."""
    magic, version, size, n, kind = struct.unpack_from('<4sIII4s', data)
    assert (magic, version, size, kind) == (b'glTF', 2, len(data), b'JSON') and n % 4 == 0
    doc = json.loads(data[20:20+n])
    length, kind = struct.unpack_from('<I4s', data, 20+n)
    binary = memoryview(data)[28+n:]
    assert kind == b'BIN\0' and length == len(binary) and length % 4 == 0
    assert doc['asset']['version'] == '2.0' and doc['buffers'] == [{'byteLength': length}]

    def read(index, vector):
        acc = doc['accessors'][index]
        view = doc['bufferViews'][acc['bufferView']]
        assert view['buffer'] == 0 and view['byteOffset'] % 4 == 0
        assert acc['type'] == ('VEC3' if vector else 'SCALAR')
        fmt = ({5126: '<3f'} if vector else {5123: '<H', 5125: '<I'})[acc['componentType']]
        start = view['byteOffset'] + acc.get('byteOffset', 0)
        end = start + acc['count'] * struct.calcsize(fmt)
        assert end <= view['byteOffset'] + view['byteLength'] <= length
        return list(struct.iter_unpack(fmt, binary[start:end]))

    def srgb(v):
        assert 0 <= v <= 1
        return round(255 * (12.92 * v if v <= .0031308 else 1.055 * v**(1/2.4) - .055))

    result = []
    for node_id in doc['scenes'][doc['scene']]['nodes']:
        node = doc['nodes'][node_id]
        vertices, triangles, painted = {}, [], []
        for prim in doc['meshes'][node['mesh']]['primitives']:
            assert prim.get('mode', 4) == 4
            attr = prim['attributes']
            points = read(attr['POSITION'], True)
            pos = doc['accessors'][attr['POSITION']]
            assert pos['min'] == list(map(min, zip(*points))) and pos['max'] == list(map(max, zip(*points)))
            normals = read(attr['NORMAL'], True)
            assert len(normals) == len(points) and all(abs(math.hypot(*v) - 1) < 1e-6 for v in normals)
            pbr = doc['materials'][prim['material']]['pbrMetallicRoughness']
            r, g, b, a = pbr['baseColorFactor']
            assert a == 1 and pbr['metallicFactor'] == 0 and 0 <= pbr['roughnessFactor'] <= 1
            color = '#%02X%02X%02X' % (srgb(r), srgb(g), srgb(b))
            # Merge the two sides of each sharp edge by position to test closure.
            indices = [vertices.setdefault(tuple(round(x * 1000, 5) for x in points[i]), len(vertices))
                       for i, in read(prim['indices'], False)]
            assert indices and len(indices) % 3 == 0
            triangles.extend(zip(indices[::3], indices[1::3], indices[2::3]))
            painted.extend([color] * (len(indices) // 3))
        assert triangles and closed(triangles), node['name']
        result.append(dict(name=node['name'], vertices=list(vertices), triangles=triangles, painted=painted))
    assert result
    return result


def read_stl(data):
    n = struct.unpack_from('<I', data, 80)[0]
    assert len(data) == 84 + 50 * n, 'a whole binary STL'
    return n, box([struct.unpack_from('<3f', data, 84 + t * 50 + 12 + c * 12) for t in range(n) for c in range(3)])


def read_png(data):
    """Validates a PNG file and returns (width, height, distinct_pixel_samples)."""
    assert data.startswith(b'\x89PNG\r\n\x1a\n'), 'valid PNG signature'
    pos, idat = 8, bytearray()
    width = height = 0
    while pos + 8 <= len(data):
        length, kind = struct.unpack_from('>I4s', data, pos)
        chunk = data[pos + 8:pos + 8 + length]
        crc = struct.unpack_from('>I', data, pos + 8 + length)[0]
        assert (zlib.crc32(kind + chunk) & 0xffffffff) == crc, f'bad PNG CRC for {kind}'
        if kind == b'IHDR':
            width, height = struct.unpack_from('>II', chunk, 0)
        elif kind == b'IDAT':
            idat.extend(chunk)
        elif kind == b'IEND':
            break
        pos += 12 + length
    assert width > 0 and height > 0 and len(idat) > 0, (width, height, len(idat))
    raw = zlib.decompress(bytes(idat))
    step = max(1, len(raw) // 2000)
    samples = len(set(raw[::step]))
    assert samples >= 4, f'PNG looks blank ({samples} distinct sample bytes)'
    return width, height, samples


def run(p, url='index.html?test=1'):
    def wait(expr='!corecad.busy', timeout=30):
        return p.wait('window.corecad && (' + expr + ')', timeout=timeout)

    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        if not r['ok']:
            raise AssertionError(f'{command}{args}: {r["error"]}')
        return r['result']

    def fails(command, pattern, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        assert not r['ok'] and pattern.lower() in r['error'].lower(), f'{command}: expected "{pattern}", got {str(r)[:200]}'

    def page(point):
        return p.js('corecad.screen(' + json.dumps(point) + ')')

    def part(name):
        return next(x for x in p.js('corecad.parts') if x['name'] == name)

    def looks(pid):
        """How the bodies of a part are drawn: its colour and its painted faces."""
        return p.js('corecad.scene.filter(b => b.part === ' + json.dumps(pid) + ').map(b => ({ color: b.color, faces: b.colors }))')

    def step(text):
        print('PASS ' + text)

    p.goto(url)
    wait('window.corecadReady && !corecad.busy', 60)
    # ---- the fixture, by commands: each solid is a part, a sketch, shapes in it, and an extrusion or a turn
    def solid(name, shapes, plane='XY', position=None, **how):
        pid = call('add_part')['part']['id']
        call('edit_part', part=pid, name=name)
        s = call('add_to_sketch', sketch=call('add_sketch', plane=plane, part=pid)['id'], shapes=shapes)
        if 'distance' in how:
            call('extrude', sketch=s['id'], **how)
        else:
            call('revolve', sketch=s['id'], axis=next(e['id'] for e in s['sketch']['entities'] if e['type'] == 'line'))
        if position:
            call('move_part', part=pid, position=position)
        return pid

    call('new_document', name='Fixture')
    solid('Plate', [{'type': 'rectangle', 'center': [0, 0], 'width': 60, 'height': 40}], distance=12)
    solid('Bore', [{'type': 'circle', 'center': [0, 0], 'diameter': 10}], distance=30, position=[15, 0, -5])
    call('combine', part='Plate', operation='cut', **{'with': ['Bore']})
    solid('Post', [{'type': 'rectangle', 'center': [0, 0], 'width': 20, 'height': 20}], distance=30, position=[60, 0, 0])
    twin = call('copy_part', part='Post', linked=True)['part']['id']
    call('edit_part', part=twin, name='Post')
    call('move_part', part=twin, position=[60, 40, 0])
    ball = solid('Ball', [{'type': 'arc', 'center': [0, 10], 'from': [0, 0], 'to': [0, 20]}, {'type': 'line', 'from': [0, 20], 'to': [0, 0]}], plane='XZ', position=[0, 100, 0])
    call('edit_part', part='Ball', hidden=True)
    call('set_view', view='home')

    # ---- a colour for a part: the tool, a swatch
    p.click('[data-part="o3"]')
    p.click('[data-action="colour"]')
    p.wait('!!document.getElementById("colour-target")')
    assert 'the whole of Post' in p.js('document.getElementById("colour-target").textContent')
    p.click('[data-colour="#d43f3a"]')
    wait('!corecad.busy && corecad.parts[2].color === "#d43f3a"')
    assert looks('o3') == [{'color': '#d43f3a', 'faces': []}] and looks(twin) == [{'color': '#d43f3a', 'faces': []}], 'the linked copy shows the colour of its original'
    assert p.js('document.querySelector(\'[data-colour="#d43f3a"]\').classList.contains("on")') and p.js('getComputedStyle(document.querySelector(\'[data-part-colour="o3"]\')).backgroundColor') == 'rgb(212, 63, 58)'
    # a face of its own colour: click it, then a swatch
    p.click(*page([-20, 10, 12]))
    assert 'the selected face of Plate' in p.js('document.getElementById("colour-target").textContent')
    p.click('[data-colour="#2f6fd0"]')
    wait('!corecad.busy && (corecad.parts[0].paint ?? []).length === 1')
    top = looks('o1')[0]
    assert top['color'] is None and len(top['faces']) == 1 and top['faces'][0][1] == '#2f6fd0', top
    assert p.js('corecad.selection.length') == 1, 'the face stays selected, to try another colour'
    p.click('[data-colour=""]')
    wait('!corecad.busy && !corecad.parts[0].paint')
    p.key('z', modifiers=2)
    wait('!corecad.busy && (corecad.parts[0].paint ?? []).length === 1')
    # the dot in the list opens the same panel for that part
    p.click('[data-action="close-panel"]')
    p.js(f'document.querySelector(\'[data-part-colour="{twin}"]\').scrollIntoView({{ block: "nearest" }})')
    p.click(f'[data-part-colour="{twin}"]')
    p.wait('!!document.getElementById("colour-target")')
    assert p.js('corecad.selectedPart') == twin and 'the whole of Post' in p.js('document.getElementById("colour-target").textContent')
    p.click('[data-colour="#58a84a"]')
    wait(f'!corecad.busy && corecad.parts.find(x => x.id === {json.dumps(twin)}).color === "#58a84a"')
    assert looks(twin)[0]['color'] == '#58a84a' and looks('o3')[0]['color'] == '#d43f3a', 'a linked copy can have a colour of its own'
    missing = p.js('[...document.querySelectorAll("button,input,select,a")].filter(e=>e.getClientRects().length&&!e.closest("[title]")).map(e=>e.outerHTML)')
    assert not missing, missing
    p.click('[data-action="close-panel"]')
    p.screenshot(ROOT / '.scratch' / 'e2e-export-colours.png')
    step('Colour: a part by a swatch, a clicked face, a linked copy of its own colour, undo')

    # ---- the same through commands
    green = call('set_color', part='Plate', color='yellow')
    assert green['part']['color'] == '#f2c230' and green['part']['painted_faces'] == 1, green['part']
    faces = call('list_faces', part='Plate')[0]
    wall = next(f['face'] for f in faces['faces'] if f['kind'] == 'cylinder')
    assert faces['color'] == '#f2c230' and [f.get('color') for f in faces['faces'] if f.get('side') == 'top'] == ['#2f6fd0'], faces
    done = call('set_color', faces=[{'face': wall}, 'bottom'], part='Plate', color='#2B2B2B')
    assert done['color'] == '#2b2b2b' and len(done['painted']) == 2 and done['part']['painted_faces'] == 3, done
    p.click(*page([60, 0, 30]))        # the top of the post
    this = call('set_color', faces='this', color='white')
    assert this['painted'][0]['part'] == 'o3' and this['part']['painted_faces'] == 1, this
    fails('set_color', 'not a colour', part='Plate', color='plaid')
    fails('set_color', 'no part', part='Nobody', color='red')
    assert call('set_color', part='Ball', color=None)['part'].get('color') is None
    step('set_color: a part, faces by description and "this", names and #rrggbb, refusals')

    # ---- 3MF: what a slicer gets
    out = call('export', format='3mf')
    assert out['filename'] == 'Fixture.3mf' and out['bytes'] > 2000
    objects = read_3mf(base64.b64decode(out['base64']))
    assert [o['name'] for o in objects] == ['Plate', 'Post', 'Post 2'], 'an object for each part that is to be seen; the tool and the hidden part are not: %s' % [o['name'] for o in objects]
    assert [o['color'] for o in objects] == ['#F2C230', '#D43F3A', '#58A84A'], [o['color'] for o in objects]
    for o in objects:
        assert closed(o['triangles']), o['name'] + ' is a closed surface'
    plate, post, post2 = objects
    assert abs(volume(plate) - (28800 - math.pi * 25 * 12)) < 2 and abs(volume(post) - 12000) < 1e-3 and abs(volume(post2) - 12000) < 1e-3
    assert box(plate['vertices']) == [[-30, -20, 0], [30, 20, 12]] and box(post['vertices']) == [[50, -10, 0], [70, 10, 30]] and box(post2['vertices']) == [[50, 30, 0], [70, 50, 30]]
    paint = lambda o: {c: o['painted'].count(c) for c in set(o['painted']) if c}
    assert set(paint(plate)) == {'#2F6FD0', '#2B2B2B'} and paint(plate)['#2B2B2B'] > paint(plate)['#2F6FD0'] >= 2, paint(plate)
    assert paint(post) == {'#F2F2EE': 2} and paint(post2) == {'#F2F2EE': 2}, 'the painted top of the post, on the original and on its linked copy: %s %s' % (paint(post), paint(post2))
    step('3MF: %d objects, named and coloured, closed, where they stand; %d painted triangles' % (len(objects), sum(sum(paint(o).values()) for o in objects)))

    # Compare every material count and signed volume with the independent 3MF reader.
    glb = call('export', format='glb')
    raw_glb = base64.b64decode(glb['base64'])
    assert glb['filename'] == 'Fixture.glb' and glb['bytes'] == len(raw_glb)
    models = read_glb(raw_glb)
    assert [o['name'] for o in models] == ['Plate', 'Post', 'Post 2']
    for model, original in zip(models, objects):
        assert sorted(model['painted']) == sorted(c or original['color'] for c in original['painted'])
        assert abs(volume(model) - volume(original)) < 0.1
    assert box(models[2]['vertices']) == [[50, 0, -50], [70, 30, -30]]
    fails('export', 'shows no solid', format='glb', part='Ball')
    step('GLB matches 3MF names, colours and volumes, with Y up')

    # ---- STL: one file for each part; STEP
    z = call('export', format='stl', per_part=True)
    assert z['zip'] and z['filename'] == 'Fixture STL.zip'
    archive = zipfile.ZipFile(io.BytesIO(base64.b64decode(z['base64'])))
    assert archive.testzip() is None and archive.namelist() == ['Plate.stl', 'Post.stl', 'Post 2.stl'], archive.namelist()
    meshes = [read_stl(archive.read(n)) for n in archive.namelist()]
    assert [m[1] for m in meshes] == [[[-30, -20, 0], [30, 20, 12]], [[50, -10, 0], [70, 10, 30]], [[50, 30, 0], [70, 50, 30]]], meshes
    whole = call('export', format='stl')
    assert 'zip' not in whole and read_stl(base64.b64decode(whole['base64']))[0] == sum(m[0] for m in meshes), 'without per_part: one mesh of everything'
    text = call('export', format='step')['text']
    assert "'Plate'" in text and "'Post'" in text and "'Post 2'" in text and text.count('COLOUR_RGB') >= 3
    step('STL: a zip of one file for each part, or one mesh; STEP with names and colours')

    # ---- only the selected part
    one = call('export', format='3mf', part='Plate')
    assert one['filename'] == 'Fixture - Plate.3mf' and [o['name'] for o in read_3mf(base64.b64decode(one['base64']))] == ['Plate']
    p.js(f'document.querySelector(\'[data-part="{twin}"]\').scrollIntoView({{ block: "nearest" }})')
    p.click(f'[data-part="{twin}"]')
    this = read_3mf(base64.b64decode(call('export', format='3mf', part='this')['base64']))
    assert [(o['name'], o['color'], box(o['vertices'])) for o in this] == [('Post', '#58A84A', [[50, 30, 0], [70, 50, 30]])], this
    fails('export', 'use the id', format='stl', part='Post')      # two parts have that name
    solo = call('export', format='stl', part='o3', per_part=True)
    assert 'zip' not in solo and solo['filename'] == 'Fixture - Post.stl' and read_stl(base64.b64decode(solo['base64']))[1] == [[50, -10, 0], [70, 10, 30]]
    fails('export', 'shows no solid', format='stl', part='Bore')
    fails('export', 'shows no solid', format='3mf', part='Ball')
    # in the dialog: a tick for the selected part; the part's own Export button comes with it ticked
    p.click('[data-part="o3"]')
    p.js('window.__lastExport = null')
    p.click('[data-action="export-menu"]')
    assert p.js('document.getElementById("export-only").checked') is False and 'Only the selected part: Post' in p.js('document.querySelector("#modal-root .panel-body").textContent')
    p.click('#export-only')
    p.click('[data-modal="3mf"]')
    p.wait('window.__lastExport?.format === "3mf"', timeout=60)
    assert p.js('window.__lastExport.name') == 'Fixture - Post.3mf', p.js('window.__lastExport')
    p.js('window.__lastExport = null')
    p.click('[data-action="export-part"]')
    assert p.js('document.getElementById("export-only").checked') is True
    assert all(p.js('[...document.querySelectorAll("#modal-root button, #modal-root input")].map(e => !!e.closest("[title]"))'))
    p.click('[data-modal="stl"]')
    p.wait('window.__lastExport?.format === "stl"', timeout=60)
    assert p.js('window.__lastExport.name') == 'Fixture - Post.stl', p.js('window.__lastExport')
    step('only the selected part: by command, by the tick in the dialog, by the part\'s own Export button')

    # ---- a group goes out as the parts in it, each an object of its own; its colour is theirs where they have none
    untouched = call('get_document')
    gid = call('add_group')['part']['id']
    call('edit_part', part=gid, name='Posts')
    call('move_part', part='o3', parent=gid)
    call('move_part', part=twin, parent=gid)
    posts = next(x for x in call('get_state')['parts'] if x['id'] == gid)
    assert posts['kind'] == 'group' and posts['contains'] == ['o3', twin] and posts['box'] == [[50, -10, 0], [70, 50, 30]], posts
    grouped = call('export', format='3mf', part='Posts')
    assert grouped['filename'] == 'Fixture - Posts.3mf'
    assert [(o['name'], o['color'], box(o['vertices'])) for o in read_3mf(base64.b64decode(grouped['base64']))] == [
        ('Post', '#D43F3A', [[50, -10, 0], [70, 10, 30]]), ('Post 2', '#58A84A', [[50, 30, 0], [70, 50, 30]])]
    assert [o['name'] for o in read_3mf(base64.b64decode(call('export', format='3mf')['base64']))] == ['Plate', 'Post', 'Post 2'], 'the group itself is no object'
    call('set_color', part='o3', color=None)
    call('set_color', part='Posts', color='blue')
    call('move_part', part='Posts', position=[0, 0, 5])
    again = read_3mf(base64.b64decode(call('export', format='3mf', part=posts['id'])['base64']))
    assert [(o['color'], box(o['vertices'])) for o in again] == [('#2F6FD0', [[50, -10, 5], [70, 10, 35]]), ('#58A84A', [[50, 30, 5], [70, 50, 35]])], \
        'a part without a colour takes the colour of its group, one with its own keeps it; both moved with the group: %s' % [(o['color'], box(o['vertices'])) for o in again]
    assert looks('o3')[0]['color'] == '#2f6fd0' and looks(twin)[0]['color'] == '#58a84a'
    archive = zipfile.ZipFile(io.BytesIO(base64.b64decode(call('export', format='stl', part='Posts', per_part=True)['base64'])))
    assert archive.namelist() == ['Post.stl', 'Post 2.stl'], archive.namelist()
    assert call('export', format='step', part='Posts')['text'].count('COLOUR_RGB') >= 2
    content = lambda d: {k: v for k, v in d.items() if k not in ('seq', 'pseq', 'meta')}     # undo keeps the counters: ids are never used twice
    for _ in range(10):
        if content(call('get_document')) == content(untouched):
            break
        call('undo')
    assert content(call('get_document')) == content(untouched)
    step('a group exports as its parts: named objects where they stand, with the group\'s colour where they have none')

    # ---- the Export dialog
    dl_dir = ROOT / '.scratch' / 'e2e-export-downloads'
    if dl_dir.exists():
        shutil.rmtree(dl_dir)
    dl_dir.mkdir(parents=True, exist_ok=True)
    p.call('Browser.setDownloadBehavior', behavior='allow', downloadPath=str(dl_dir))

    def wait_file(name, timeout=20):
        target = dl_dir / name
        deadline = time.time() + timeout
        while time.time() < deadline:
            if target.exists() and target.stat().st_size > 0 and not (dl_dir / (name + '.crdownload')).exists():
                return target.read_bytes()
            time.sleep(0.05)
        raise AssertionError(f'Download missing: {target} (dir has {[f.name for f in dl_dir.iterdir()]})')

    def export(kind):
        p.js('window.__lastExport = null')
        p.js('document.querySelector(\'[data-action="export-menu"]\').scrollIntoView({ inline: "center", block: "nearest" })')
        p.click('[data-action="export-menu"]')
        assert all(p.js('[...document.querySelectorAll("#modal-root button")].map(e => !!e.title)'))
        # each format's button stands with what is said of it (t1515); the foot has only Cancel
        assert p.js('[...document.querySelectorAll("#modal-root .panel-actions button")].map(e => e.textContent.trim())') == ['Cancel']
        assert p.js('[...document.querySelectorAll("#modal-root .export-format button")].map(e => e.textContent.trim())') == ['3MF', 'STL', 'STEP', 'GLB', 'PNG']
        p.click(f'[data-modal="{kind}"]')
        p.wait(f'window.__lastExport?.format === {json.dumps(kind)}', timeout=60)
        return p.js('window.__lastExport')

    assert export('glb')['name'] == 'Fixture.glb'
    assert wait_file('Fixture.glb') == raw_glb
    p.click('[data-part="o3"]')
    p.click('[data-action="export-part"]')
    p.click('[data-modal="glb"]')
    chosen, = read_glb(wait_file('Fixture - Post.glb'))
    assert chosen['name'] == 'Post' and box(chosen['vertices']) == [[50, 0, -10], [70, 30, 10]]
    saved = call('export', format='glb', part='Plate', download=True)
    assert saved['downloaded'] and saved['filename'] == 'Fixture - Plate.glb'
    assert read_glb(wait_file(saved['filename'])) == [models[0]]
    assert export('3mf')['name'] == 'Fixture.3mf'
    assert export('stl')['name'] == 'Fixture STL.zip'
    assert export('step')['name'] == 'Fixture.step'

    # PNG of the current 3D view (with dimensions on, verifying actual downloaded PNG bytes)
    p.click('#dimensions')
    shot_meta = export('png')
    assert shot_meta['name'] == 'Fixture.png' and shot_meta['size'] > 2000, shot_meta
    assert 'PNG image saved' in p.js('document.getElementById("toast").textContent')
    w, h, _ = read_png(wait_file('Fixture.png'))
    assert (w, h) == (shot_meta['width'], shot_meta['height']), (w, h, shot_meta)
    p.click('#dimensions')

    # PNG with Only the selected part ticked still saves the current view as <project>.png
    (dl_dir / 'Fixture.png').unlink(missing_ok=True)
    p.click('[data-part="o3"]')
    p.js('window.__lastExport = null')
    p.click('[data-action="export-part"]')
    assert p.js('document.getElementById("export-only").checked') is True
    assert '(3MF, GLB, STL, STEP)' in p.js('document.querySelector("#modal-root .panel-body").textContent')
    p.click('[data-modal="png"]')
    p.wait('window.__lastExport?.format === "png"', timeout=30)
    assert p.js('window.__lastExport.name') == 'Fixture.png', p.js('window.__lastExport')
    read_png(wait_file('Fixture.png'))

    # PNG of an open drawing sheet (add_drawing opens it in the page)
    drw = call('add_drawing', part='Plate')
    call('add_view', drawing=drw['id'], look='front', at=[100, 120])
    p.wait('!document.getElementById("sheet").hidden && !!document.querySelector("#sheet .sheet-paper svg")', timeout=30)
    p.js('window.__lastExport = null')
    p.click('[data-action="export-menu"]')
    body_text = p.js('document.querySelector("#modal-root .panel-body").textContent')
    assert f'The whole sheet of the open drawing ({drw["name"]})' in body_text, body_text
    p.click('[data-modal="png"]')
    p.wait('window.__lastExport?.format === "png"', timeout=30)
    drw_meta = p.js('window.__lastExport')
    expected_drw_png = f'Fixture - {drw["name"]}.png'
    assert drw_meta['name'] == expected_drw_png and drw_meta['size'] > 2000 and drw_meta['width'] == 2376, drw_meta
    dw, dh, _ = read_png(wait_file(expected_drw_png))
    assert (dw, dh) == (drw_meta['width'], drw_meta['height']), (dw, dh, drw_meta)
    assert 'Drawing PNG saved' in p.js('document.getElementById("toast").textContent')
    # Large paper (A2) scales up to screenshot's 4000 px cap for legible title block
    (dl_dir / expected_drw_png).unlink(missing_ok=True)
    call('edit_drawing', drawing=drw['id'], sheet='A2')
    p.js('window.__lastExport = null')
    p.click('[data-action="export-menu"]')
    p.click('[data-modal="png"]')
    p.wait('window.__lastExport?.format === "png"', timeout=30)
    a2_meta = p.js('window.__lastExport')
    assert a2_meta['width'] == 4000, a2_meta
    assert read_png(wait_file(expected_drw_png))[:2] == (a2_meta['width'], a2_meta['height'])
    # All sheets as PDF, just the active one as SVG and DXF. Check the actual files.
    call('edit_drawing', drawing=drw['id'], sheet='A4', sheets=2, number='P-24')
    view = call('add_view', drawing=drw['id'], look='front', at=[120, 130], sheet=2)['view']
    dim = call('add_drawing_dimension', view=view['id'], **{'from': 'left', 'to': 'right'})['dimension']
    call('edit_drawing_dimension', dimension=dim['id'], tolerance='+-0.1')
    p.js("const select = document.querySelector('#sheet-page'); select.value = '2'; select.dispatchEvent(new Event('change', {bubbles:true}))")
    p.wait('[...document.querySelectorAll("#sheet svg text")].some(t => t.textContent === "2/2")')
    for w, h, kind in [(1440, 900, 'pdf'), (390, 844, 'svg'), (844, 390, 'dxf')]:
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=w == 390)
        p.js("document.querySelector('[data-action=export-menu]').scrollIntoView({inline:'center', block:'nearest'})")
        p.click('[data-action="export-menu"]')
        p.wait('!!document.querySelector(".export-drawing")')
        assert 'sheet 2' in p.js('document.querySelector(".export-drawing").textContent')
        assert p.js('document.querySelector(".export-drawing").getBoundingClientRect().bottom <= document.querySelector("#export-only").getBoundingClientRect().top')
        for row in ['.export-drawing', '#modal-root .panel-actions']:
            boxes = p.js(f'[...document.querySelectorAll("{row} button")].map(b => b.getBoundingClientRect().toJSON())')
            assert len(boxes) == (3 if row == '.export-drawing' else 1)
            assert all(0 <= b['left'] < b['right'] <= w and 0 <= b['top'] < b['bottom'] <= h and abs(b['top'] - boxes[0]['top']) < 2 for b in boxes), boxes
        formats = p.js(FORMATS)
        assert len(formats) == 5 and all(f['beside'] and f['inside'] for f in formats), formats
        p.screenshot(ROOT / '.scratch' / f'e2e-drawing-export-{w}x{h}.png')
        p.click(f'[data-modal="sheet-{kind}"]')
        p.wait(f'window.__lastExport?.format === "{kind}"')
        stem = f'Fixture - {drw["name"]}'
        raw = wait_file(stem + ('.pdf' if kind == 'pdf' else f' - Sheet 2.{kind}'))
        if kind == 'pdf':
            assert raw.startswith(b'%PDF') and b'/Count 2' in raw
        elif kind == 'svg':
            svg = ET.fromstring(raw)
            assert svg.get('width') == '297mm' and svg.get('height') == '210mm'
            assert {'2/2', 'P-24', '60 ±0.1'} <= set(svg.itertext())
        else:
            assert {'AC1009', '2/2', 'P-24', '60 %%p0.1', 'SOLID', 'DIMENSIONS'} <= set(raw.decode('ascii').splitlines())
    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=960, deviceScaleFactor=1, mobile=False)
    step('Export downloads both sheets as PDF and sheet two with its tolerance as SVG and DXF')
    p.click('[data-action="sheet-close"]')
    p.wait('document.getElementById("sheet").hidden', timeout=10)
    call('delete_drawing', drawing=drw['id'])

    # Responsive Export dialog layout check: 1440x900, 390x844, 844x390 in light & dark themes
    def check_export_layout(width, height, dark):
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=width <= 420)
        p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'dark' if dark else 'light'}])
        p.js('document.querySelector(\'[data-action="export-menu"]\').scrollIntoView({ inline: "center", block: "nearest" })')
        p.click('[data-action="export-menu"]')
        p.wait('!!document.querySelector("#modal-root .modal")', timeout=10)
        info = p.js("""(() => {
          const box = e => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height }; };
          const el = document.querySelector('#modal-root .modal');
          const modal = box(el);
          const bg = getComputedStyle(el).backgroundColor;
          const actions = box(document.querySelector('#modal-root .panel-actions'));
          const btns = [...document.querySelectorAll('#modal-root .panel-actions button')].map(b => ({ text: b.textContent.trim(), ...box(b) }));
          return { vw: innerWidth, vh: innerHeight, bg, modal, actions, btns };
        })()""")
        assert info['bg'] == ('rgb(26, 32, 28)' if dark else 'rgb(251, 254, 252)'), (width, height, dark, info['bg'])
        assert info['modal']['left'] >= 0 and info['modal']['right'] <= info['vw'] + 1, (width, height, dark, info)
        assert info['modal']['top'] >= 0 and info['modal']['bottom'] <= info['vh'] + 1, (width, height, dark, info)
        tops = [b['top'] for b in info['btns']]
        assert max(tops) - min(tops) <= 2, f'Export buttons wrapped at {width}x{height} dark={dark}: {info["btns"]}'
        formats = p.js(FORMATS)
        assert len(formats) == 5 and all(f['beside'] and f['inside'] for f in formats), (width, height, dark, formats)
        for b in info['btns']:
            assert b['left'] >= info['actions']['left'] - 1 and b['right'] <= info['actions']['right'] + 1, (width, height, dark, b, info['actions'])
            assert b['bottom'] <= info['vh'] + 1, (width, height, dark, b)
        p.screenshot(ROOT / '.scratch' / f'e2e-export-dialog-{width}x{height}-{"dark" if dark else "light"}.png')
        p.click('[data-modal="cancel"]')
        p.wait('!document.querySelector("#modal-root .modal")', timeout=10)

    for w_vp, h_vp in [(1440, 900), (390, 844), (844, 390)]:
        for dark in (False, True):
            check_export_layout(w_vp, h_vp, dark)
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'light'}])
    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=960, deviceScaleFactor=1, mobile=False)

    for name in ('Post', ):
        call('edit_part', part='o3', hidden=True)
        call('edit_part', part=twin, hidden=True)
    assert export('stl')['name'] == 'Fixture.stl', 'a single part is a plain STL file'
    step('Export: GLB, 3MF, STL for each part in a zip, a plain STL for one part, STEP, PNG (3D view & drawing), responsive dialog')

    # ---- colours are part of the project
    p.goto(url)
    wait('window.corecadReady && !corecad.busy', 60)
    assert part('Plate')['color'] == '#f2c230' and len(part('Plate')['paint']) == 3 and looks('o1')[0]['color'] == '#f2c230' and len(looks('o1')[0]['faces']) == 3
    step('colours come back with the project after a reload')
    assert not p.errors(), p.errors()


if __name__ == '__main__':
    with Browser(size=(1440, 960)) as browser:
        try:
            run(browser.page, sys.argv[1] if len(sys.argv) > 1 else 'index.html?test=1')
        except Exception:
            p = browser.page
            print('State:', p.js('({parts:window.corecad?.parts,toast:document.getElementById("toast")?.textContent,last:window.__lastExport})'))
            print('Console:', p.errors())
            p.screenshot('.scratch/e2e-export-failure.png')
            raise
    print('ALL EXPORT E2E CHECKS PASSED')
