"""STL through the file picker and the existing import command, locally or at a page URL with ?test=1."""
import base64
import gzip
import json
import struct
import sys
import time
from pathlib import Path
from tempfile import TemporaryDirectory

from browser import Browser, ROOT
from e2e_export import closed, read_3mf, read_png, read_stl, volume


def brick():
    """20 × 10 × 4 mm. The binary header deliberately starts like an ASCII file."""
    points = [(x, y, z) for z in (0, 4) for x, y in ((0, 0), (20, 0), (20, 10), (0, 10))]
    sides = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    triangles = [[points[i] for i in t] for a, b, c, d in sides for t in ((a, b, c), (a, c, d))]
    text = 'solid test\n'
    data = struct.pack('<80sI', b'solid test\xff', len(triangles))
    for t in triangles:
        text += 'facet normal 0 0 0\nouter loop\n'
        text += ''.join('vertex %d %d %d\n' % p for p in t) + 'endloop\nendfacet\n'
        data += struct.pack('<12fH', 0, 0, 0, *t[0], *t[1], *t[2], 0)
    return text + 'endsolid test\n', data


def run(p, page, folder):
    p.goto(page)
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)

    def call(command, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        assert r['ok'], (command, str(r)[:300])
        return r['result']

    def text(selector):
        return p.js(f'document.querySelector({json.dumps(selector)}).textContent.trim()')

    def upload(name, data, error=None):
        path = folder / name
        path.write_bytes(data)
        root = p.call('DOM.getDocument')['root']['nodeId']
        node = p.call('DOM.querySelector', nodeId=root, selector='#import-input')['nodeId']
        p.call('DOM.setFileInputFiles', nodeId=node, files=[str(path)])
        p.wait('!corecad.busy && document.getElementById("toast").textContent.includes(' +
               json.dumps(name) + ') && !document.getElementById("toast").textContent.startsWith("Importing")')
        msg = text('#toast')
        if error:
            assert error in msg, msg
        else:
            assert msg.startswith('Imported '), msg

    def shot(name):
        time.sleep(.25)
        p.screenshot(ROOT / '.scratch' / f'stl-{name}.png')

    call('new_document', name='Mount')
    ascii_stl, binary = brick()
    assert '.stl' in p.js('document.getElementById("import-input").accept.split(",")')
    p.js('window.__picked=false; document.getElementById("import-input").addEventListener("click", e => { e.preventDefault(); window.__picked=true; }, {once:true})')
    p.click('[data-action="import"]')
    assert p.js('window.__picked')
    upload('Spacer.STL', binary)
    doc = call('get_document')
    part, feature = doc['parts'][0], doc['features'][0]
    pid = part['id']
    assert part['name'] == 'Spacer' and feature['type'] == 'import' and feature['format'] == 'stl'
    assert feature['bytes'] == len(binary) and gzip.decompress(base64.b64decode(feature['data']['gzip'])) == binary
    assert 'Spacer' in text(f'[data-part="{pid}"]') and 'Import1' in text('[data-feature="f1"]')
    assert call('undo')['bodies'] == [] and not call('get_document')['parts']
    assert call('redo')['bodies'][0]['volume'] == 800
    assert call('get_document')['parts'] == doc['parts']
    print('PASS Import, original binary file, part and history, one Undo and Redo')

    upload('Cap.stl', ascii_stl.encode())
    assert [r['name'] for r in call('get_state')['parts']] == ['Spacer', 'Cap']
    assert call('get_state')['bodies'][-1]['volume'] == 800
    call('undo')
    before = call('get_document')
    upload('Broken.stl', binary[:-1], 'incomplete')
    upload('Open.stl', ascii_stl.replace(ascii_stl[ascii_stl.index('facet'):ascii_stl.index('endfacet')+8], '').encode(), 'open')
    upload('Large.stl', bytes(2_000_001), '2 MB')
    assert call('get_document') == before
    for data in (ascii_stl, base64.b64encode(binary).decode()):
        result = call('import', format='stl', content=data)
        assert result['status'] == 'ok' and result['bodies'][-1]['volume'] == 800, result
        call('undo')
    print('PASS ASCII import and both command encodings, invalid files leave the document alone')

    call('set_color', part=pid, color='#2f6fd0')
    call('move_part', part=pid, position=[12, -3, 8])
    assert call('get_state')['bodies'][0]['box'] == [[12,-3,8], [32,7,12]]
    for linked in (False, True):
        cid = call('copy_part', part=pid, linked=linked)['part']['id']
        call('move_part', part=cid, position=[40, 0, 0])
        assert call('get_bom')['total']['part_count'] == 2
        call('edit_part', part=cid, hidden=True)
        assert call('get_bom')['total']['part_count'] == 1
        call('undo')
        call('undo')
        call('undo')
    call('edit_part', part=pid, hidden=True)
    assert not p.js('corecad.scene')
    call('edit_part', part=pid, hidden=False)
    saved = call('get_document')
    call('new_document')
    upload('Mount.corecad', json.dumps(saved).encode())
    assert call('get_bom')['parts'][0]['name'] == 'Spacer'
    call('load_document', document=saved)
    p.goto(page)
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    assert call('get_document') == saved
    assert p.js('corecad.scene[0].color') == '#2f6fd0'
    print('PASS move, colour, copies, hide/show, project import, restore and browser reload')

    call('set_view', view='home')
    p.click('#metrics')
    p.wait('!!document.querySelector("[data-prop=volume-mm3]")')
    assert text('[data-prop=volume-mm3]') == '800 mm³'
    assert text('[data-prop=area-mm2]') == '640 mm²'
    assert '20 × 10 × 4' in text('[data-prop=bbox]')
    shot('properties')
    p.click('[data-modal="close"]')
    total = call('get_bom')['total']
    assert total['volume_cm3'] == .8 and total['area_cm2'] == 6.4 and total['mass_g'] == .992, total
    c = call('center_of_mass', show=True)
    assert [c['x'], c['y'], c['z']] == [22, 2, 10] and c['balanced'] and c['total_mass_g'] == .992, c
    assert not p.js('document.getElementById("combar").hidden')
    shot('desktop')
    call('center_of_mass', show=False)
    faces = call('list_faces')[0]['faces']
    assert len(faces) == 12
    top, bottom = [next(f['face'] for f in faces if f['normal'][2] == z) for z in (1, -1)]
    measure = call('measure', **{'from': {'face': top}, 'to': {'face': bottom}})
    assert measure['between']['distance'] == 4, measure
    cut = call('inspect_section', plane='XY', at=10)
    assert (cut['area_mm2'], cut['perimeter_mm'], cut['loops']) == (200, 60, 1), cut
    call('set_section', plane='XY', at=10)
    assert call('inspect_section') == cut
    call('set_section', plane=None)
    print('PASS Properties & mass, BOM, Center of mass, Measure and Section in placed coordinates')

    p.click('#printbed')
    p.wait('corecad.printbed && corecad.looking.printbed.fits')
    assert text('#printbed-fit') == 'Fits'
    p.click('#printbed')
    check = call('recommend_orientation', show=True)
    assert check['shown'] and check['orientations'][0]['plate_contact_mm2'] == 200, check
    assert not p.js('document.getElementById("overhangbar").hidden')
    call('recommend_orientation', show=False)
    walls = call('check_thickness', min_mm=5)
    assert walls['checked_solids'] == 1 and walls['has_thin_walls'] and abs(walls['thinnest_mm'] - 4) < .01, walls
    assert call('check_thickness', min_mm=1, show=True)['shown']
    assert not p.js('document.getElementById("thicknessbar").hidden')
    call('check_thickness', show=False)
    print('PASS Print bed, Overhangs and Thin walls')

    def export(fmt):
        return base64.b64decode(call('export', format=fmt)['base64'])

    assert read_stl(export('stl')) == (12, [[12,-3,8],[32,7,12]])
    obj, = read_3mf(export('3mf'))
    assert obj['name'] == 'Spacer' and obj['color'].lower().startswith('#2f6fd0') and closed(obj['triangles'])
    assert abs(volume(obj) - 800) < .001
    w, h, count = read_png(base64.b64decode(call('screenshot')['png'].split(',', 1)[1]))
    assert w > 300 and h > 200 and count > 10
    print('PASS closed colour 3MF, binary STL and rendered PNG')

    p.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=1, mobile=True)
    p.call('Emulation.setTouchEmulationEnabled', enabled=True)
    p.wait('innerWidth === 390 && innerHeight === 844')
    time.sleep(.25)
    call('set_view', view='home')
    call('center_of_mass', show=True)
    shot('390')
    call('center_of_mass', show=False)
    p.tap('#tree-toggle')
    p.wait('document.getElementById("tree-toggle").ariaExpanded === "true"')
    shot('390-parts')
    assert p.js('document.documentElement.scrollWidth <= innerWidth')
    assert not p.errors(), p.errors()
    print('PASS desktop and 390 px, no console errors')


if __name__ == '__main__':
    with TemporaryDirectory() as folder, Browser(size=(1440, 900)) as browser:
        try:
            run(browser.page, sys.argv[1] if len(sys.argv) > 1 else 'index.html?test=1', Path(folder))
        except Exception:
            browser.page.screenshot(ROOT / '.scratch' / 'stl-failure.png')
            raise
