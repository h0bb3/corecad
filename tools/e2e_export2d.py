"""2D DXF (R12) and 1:1 mm SVG export of a planar face or sketch for laser cutting.

Run with: python tools/e2e_export2d.py [url]
Exercises UI (Export modal + sidebar actions + curved-face guidance), downloaded DXF/SVG
parsing at true 1:1 mm scale, MCP export command, and responsive desktop (1440x900),
phone (390x844), and landscape phone (844x390) layouts in light and dark themes.
"""
import json
import math
import shutil
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

SVG_NS = {'s': 'http://www.w3.org/2000/svg'}


def parse_dxf(text):
    lines = text.replace('\r\n', '\n').strip().split('\n')
    assert len(lines) % 2 == 0, 'DXF must have even code/value lines'
    pairs = [(int(lines[i].strip()), lines[i + 1].strip()) for i in range(0, len(lines), 2)]
    assert pairs[-1] == (0, 'EOF'), pairs[-1]
    header, layers, entities = {}, [], []
    section = cur_header = cur_table = cur = poly = None
    for code, val in pairs:
        if code == 0 and val == 'SECTION':
            section = 'WAIT'
            continue
        if section == 'WAIT' and code == 2:
            section = val
            continue
        if code == 0 and val == 'ENDSEC':
            if cur and section == 'ENTITIES':
                entities.append(cur)
            cur = section = cur_table = cur_header = None
            continue
        if section == 'HEADER':
            if code == 9:
                cur_header = val
                header[cur_header] = {}
            elif cur_header:
                header[cur_header][code] = val if code == 1 else float(val)
        elif section == 'TABLES':
            if code == 0 and val == 'TABLE':
                cur_table = 'WAIT'
            elif cur_table == 'WAIT' and code == 2:
                cur_table = val
            elif code == 0 and val == 'ENDTAB':
                cur_table = None
            elif cur_table == 'LAYER' and code == 0 and val == 'LAYER':
                layers.append({})
            elif cur_table == 'LAYER' and layers:
                if code == 2:
                    layers[-1]['name'] = val
                elif code == 62:
                    layers[-1]['color'] = int(val)
        elif section == 'ENTITIES':
            if code == 0:
                if val == 'VERTEX' and poly is not None:
                    cur = {'type': 'VERTEX'}
                    poly['vertices'].append(cur)
                elif val == 'SEQEND' and poly is not None:
                    entities.append(poly)
                    poly = cur = None
                else:
                    if cur:
                        entities.append(cur)
                    cur = {'type': val}
                    if val == 'POLYLINE':
                        poly = {'type': 'POLYLINE', 'vertices': []}
                        cur = poly
            elif cur is not None:
                cur[code] = val if code == 8 else float(val)
    return {'header': header, 'layers': layers, 'entities': entities}


def parse_svg(text):
    root = ET.fromstring(text)
    assert root.tag.endswith('svg'), root.tag
    w_attr = root.get('width', '')
    h_attr = root.get('height', '')
    assert w_attr.endswith('mm') and h_attr.endswith('mm'), (w_attr, h_attr)
    w = float(w_attr[:-2])
    h = float(h_attr[:-2])
    vb = [float(x) for x in root.get('viewBox', '').split()]
    assert len(vb) == 4 and abs(vb[0]) < 1e-6 and abs(vb[1]) < 1e-6, vb
    assert abs(vb[2] - w) < 1e-4 and abs(vb[3] - h) < 1e-4, (vb, w, h)
    assert not root.findall('.//s:rect', SVG_NS), 'no background rect'
    outer_g = root.find('s:g[@id="OUTER"]', SVG_NS)
    holes_g = root.find('s:g[@id="HOLES"]', SVG_NS)
    assert outer_g is not None and outer_g.get('fill') == 'none'
    return {
        'width': w,
        'height': h,
        'outer_paths': outer_g.findall('s:path', SVG_NS),
        'outer_circles': outer_g.findall('s:circle', SVG_NS),
        'hole_paths': holes_g.findall('s:path', SVG_NS) if holes_g is not None else [],
        'hole_circles': holes_g.findall('s:circle', SVG_NS) if holes_g is not None else [],
    }


def near(a, b, tol=1e-3, msg=''):
    assert abs(a - b) <= tol, f'{msg}: {a} != {b}'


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

    def step(text):
        print('PASS ' + text)

    dl_dir = ROOT / '.scratch' / 'e2e-export2d-downloads'
    if dl_dir.exists():
        shutil.rmtree(dl_dir)
    dl_dir.mkdir(parents=True, exist_ok=True)
    p.call('Browser.setDownloadBehavior', behavior='allow', downloadPath=str(dl_dir))

    def wait_file(name, timeout=20):
        target = dl_dir / name
        deadline = time.time() + timeout
        while time.time() < deadline:
            if target.exists() and target.stat().st_size > 0 and not (dl_dir / (name + '.crdownload')).exists():
                return target.read_text(encoding='utf-8')
            time.sleep(0.05)
        raise AssertionError(f'Download missing: {target} (dir has {[f.name for f in dl_dir.iterdir()]})')

    p.goto(url)
    wait('window.corecadReady && !corecad.busy', 60)

    # ---- Build an 80x50x10 laser-cut plate with two through-holes (Ø12, Ø8) and R5 corner fillets
    call('new_document', name='LaserPlate')
    pid = call('add_part')['part']['id']
    call('edit_part', part=pid, name='Plate')
    sk1 = call('add_sketch', plane='XY', part=pid)['id']
    call('add_to_sketch', sketch=sk1, shapes=[
        {'type': 'rectangle', 'center': [0, 0], 'width': 80, 'height': 50},
        {'type': 'circle', 'center': [-20, 0], 'diameter': 12},
        {'type': 'circle', 'center': [20, 10], 'diameter': 8},
    ])
    ex1 = call('extrude', sketch=sk1, distance=10)['id']
    call('fillet', edges={'parallel': 'z', 'part': pid}, radius=5)
    call('set_view', view='top')
    wait()

    # ---- 1. Export modal with nothing valid selected shows guidance and disabled 2D buttons
    p.click('[data-action="export-menu"]')
    p.wait('!!document.getElementById("export-2d-status")', timeout=10)
    assert 'Select a flat face' in p.js('document.getElementById("export-2d-status").textContent')
    assert p.js('document.querySelector(\'[data-modal="dxf"]\').disabled') is True
    assert p.js('document.querySelector(\'[data-modal="svg"]\').disabled') is True
    p.click('[data-modal="cancel"]')
    p.wait('!document.querySelector("#modal-root .modal")', timeout=10)
    step('Export modal shows clear guidance and disabled 2D buttons when no flat face or sketch is selected')

    # ---- 2. Selecting a planar face enables 2D DXF & SVG in sidebar actions and Export modal
    p.click(*page([0, 0, 10]))
    p.wait('!!document.querySelector(\'#browser-actions [data-action="export-2d-dxf"]\')', timeout=10)
    assert p.js('!!document.querySelector(\'#browser-actions [data-action="export-2d-svg"]\')')

    # Download DXF from sidebar action
    p.js('window.__lastExport = null')
    p.click('#browser-actions [data-action="export-2d-dxf"]')
    p.wait('window.__lastExport?.format === "dxf"', timeout=30)
    meta_dxf = p.js('window.__lastExport')
    assert meta_dxf['name'] == 'LaserPlate - Plate - top.dxf', meta_dxf
    near(meta_dxf['width'], 80, 1e-3, 'dxf width')
    near(meta_dxf['height'], 50, 1e-3, 'dxf height')
    assert meta_dxf['outer'] == 1 and meta_dxf['holes'] == 2, meta_dxf
    dxf_data = parse_dxf(wait_file(meta_dxf['name']))
    assert dxf_data['header']['$ACADVER'][1] == 'AC1009'
    assert dxf_data['header']['$INSUNITS'][70] == 4
    near(dxf_data['header']['$EXTMAX'][10], 80, 1e-3)
    near(dxf_data['header']['$EXTMAX'][20], 50, 1e-3)
    assert [l['name'] for l in dxf_data['layers']] == ['0', 'OUTER', 'HOLES']
    outer_lines = [e for e in dxf_data['entities'] if e['type'] == 'LINE' and e[8] == 'OUTER']
    outer_arcs = [e for e in dxf_data['entities'] if e['type'] == 'ARC' and e[8] == 'OUTER']
    hole_circles = [e for e in dxf_data['entities'] if e['type'] == 'CIRCLE' and e[8] == 'HOLES']
    assert len(outer_lines) == 4 and len(outer_arcs) == 4 and len(hole_circles) == 2, (len(outer_lines), len(outer_arcs), len(hole_circles))
    assert all(abs(a[40] - 5) < 1e-3 for a in outer_arcs), '4 R5 corner fillet arcs'
    radii = sorted(c[40] for c in hole_circles)
    near(radii[0], 4, 1e-3, 'Ø8 hole radius')
    near(radii[1], 6, 1e-3, 'Ø12 hole radius')

    # Download SVG from Export modal while flat face is selected
    p.click('[data-action="export-menu"]')
    p.wait('!!document.getElementById("export-2d-status")', timeout=10)
    assert 'Top face of Plate' in p.js('document.getElementById("export-2d-status").textContent')
    assert p.js('document.querySelector(\'[data-modal="dxf"]\').disabled') is False
    assert p.js('document.querySelector(\'[data-modal="svg"]\').disabled') is False
    p.screenshot(ROOT / '.scratch' / 'e2e-export2d-desktop-light.png')
    p.js('window.__lastExport = null')
    p.click('[data-modal="svg"]')
    p.wait('window.__lastExport?.format === "svg"', timeout=30)
    meta_svg = p.js('window.__lastExport')
    assert meta_svg['name'] == 'LaserPlate - Plate - top.svg', meta_svg
    svg_data = parse_svg(wait_file(meta_svg['name']))
    near(svg_data['width'], 80, 1e-3)
    near(svg_data['height'], 50, 1e-3)
    assert len(svg_data['outer_paths']) == 1 and len(svg_data['hole_circles']) == 2
    svg_radii = sorted(float(c.get('r')) for c in svg_data['hole_circles'])
    near(svg_radii[0], 4, 1e-3)
    near(svg_radii[1], 6, 1e-3)
    step('Planar face with 2 holes + 4 R5 fillets exports exact 80x50 mm DXF R12 and 1:1 mm SVG')

    # ---- 3. Curved face selected shows curved-face hint and disables 2D buttons
    call('set_view', view='home')
    p.key('Escape')
    p.wait('corecad.selection.length === 0', timeout=5)
    p.click(*page([40 - 5 + 5 / math.sqrt(2), -(25 - 5 + 5 / math.sqrt(2)), 5]))  # front-right R5 cylindrical fillet face
    p.wait('corecad.selection.length === 1', timeout=10)
    p.click('[data-action="export-menu"]')
    p.wait('!!document.getElementById("export-2d-status")', timeout=10)
    assert 'curved' in p.js('document.getElementById("export-2d-status").textContent').lower()
    assert p.js('document.querySelector(\'[data-modal="dxf"]\').disabled') is True
    p.click('[data-modal="cancel"]')
    p.wait('!document.querySelector("#modal-root .modal")', timeout=10)
    step('Curved face shows curved-face guidance and disables 2D buttons')

    # ---- 4. Selected sketch in tree AND open sketch in editor export exact 1:1 mm DXF & SVG
    p.click(f'[data-feature="{sk1}"]')
    p.wait('!!document.querySelector(\'#browser-actions [data-action="export-2d-dxf"]\')', timeout=10)
    p.js('window.__lastExport = null')
    p.click('#browser-actions [data-action="export-2d-svg"]')
    p.wait('window.__lastExport?.format === "svg"', timeout=30)
    sk_meta = p.js('window.__lastExport')
    assert sk_meta['name'] == 'LaserPlate - Sketch1.svg', sk_meta
    sk_svg = parse_svg(wait_file(sk_meta['name']))
    near(sk_svg['width'], 80, 1e-3)
    near(sk_svg['height'], 50, 1e-3)
    assert len(sk_svg['outer_paths']) == 1 and len(sk_svg['hole_circles']) == 2

    # Open sketch in editor and export DXF via Export modal
    p.click('#browser-actions [data-action="edit-feature"]')
    p.wait('corecad.editing === true', timeout=10)
    assert p.js('!!document.querySelector(\'#browser-actions [data-action="export-2d-dxf"]\')')
    p.click('[data-action="export-menu"]')
    p.wait('!!document.getElementById("export-2d-status")', timeout=10)
    assert 'Sketch1' in p.js('document.getElementById("export-2d-status").textContent')
    assert p.js('document.querySelector(\'[data-modal="dxf"]\').disabled') is False
    p.js('window.__lastExport = null')
    p.click('[data-modal="dxf"]')
    p.wait('window.__lastExport?.format === "dxf"', timeout=30)
    sk_dxf = parse_dxf(wait_file('LaserPlate - Sketch1.dxf'))
    near(sk_dxf['header']['$EXTMAX'][10], 80, 1e-3)
    near(sk_dxf['header']['$EXTMAX'][20], 50, 1e-3)
    assert len([e for e in sk_dxf['entities'] if e['type'] == 'CIRCLE' and e[8] == 'HOLES']) == 2
    call('cancel_edit')
    step('Selected sketch in tree and open sketch in editor export exact 1:1 mm DXF and SVG')

    # ---- 5. MCP export command (face, sketch, refusals)
    r_dxf = call('export', format='dxf', face='top')
    assert r_dxf['format'] == 'dxf' and r_dxf['holes'] == 2 and r_dxf['outer'] == 1
    near(r_dxf['width'], 80, 1e-3)
    near(r_dxf['height'], 50, 1e-3)
    assert parse_dxf(r_dxf['text'])['header']['$INSUNITS'][70] == 4
    r_svg = call('export', format='svg', sketch=sk1)
    assert r_svg['format'] == 'svg' and r_svg['holes'] == 2
    near(parse_svg(r_svg['text'])['width'], 80, 1e-3)
    cyl_face = next(f['face'] for f in call('list_faces', part=pid)[0]['faces'] if f['kind'] == 'cylinder')
    fails('export', 'not a flat face', format='dxf', face={'face': cyl_face})
    fails('export', 'not both', format='svg', face='top', sketch=sk1)
    fails('export', 'for 2d formats', format='stl', face='top')
    step('MCP export command handles dxf/svg for face & sketch and rejects invalid inputs')

    # ---- 5b. Rolled-back history (Roll here) exports the exact rolled-back face, never the post-fillet solid
    p.click(f'[data-feature="{ex1}"]')
    p.wait('!!document.querySelector(\'#browser-actions [data-action="rollback"]\')', timeout=10)
    p.click('#browser-actions [data-action="rollback"]')
    wait('!corecad.busy')
    call('set_view', view='top')
    p.click(*page([0, 0, 10]))
    p.wait('!!document.querySelector(\'#browser-actions [data-action="export-2d-dxf"]\')', timeout=10)
    p.js('window.__lastExport = null')
    (dl_dir / 'LaserPlate - Plate - top.dxf').unlink(missing_ok=True)
    p.click('#browser-actions [data-action="export-2d-dxf"]')
    p.wait('window.__lastExport?.format === "dxf"', timeout=30)
    rolled_meta = p.js('window.__lastExport')
    near(rolled_meta['width'], 80, 1e-3, 'rolled top width')
    near(rolled_meta['height'], 50, 1e-3, 'rolled top height')
    assert rolled_meta['holes'] == 2, rolled_meta
    rolled_dxf = parse_dxf(wait_file(rolled_meta['name']))
    assert len([e for e in rolled_dxf['entities'] if e['type'] == 'LINE' and e[8] == 'OUTER']) == 4
    assert len([e for e in rolled_dxf['entities'] if e['type'] == 'ARC' and e[8] == 'OUTER']) == 0, 'pre-fillet has sharp corners'
    rolled_front = call('export', format='dxf', face='front')
    near(rolled_front['width'], 80, 1e-3, 'rolled front width (pre-fillet 80 mm, not 70 mm)')
    near(rolled_front['height'], 10, 1e-3, 'rolled front height')
    p.click('[data-action="end-history"]')
    wait('!corecad.busy')
    step('Rolled-back history exports the exact pre-fillet top (80x50, 2 holes, 0 arcs) and front (80x10) faces')

    # ---- 6. Responsive desktop (1440x900), phone (390x844), landscape (844x390) in light & dark
    call('set_view', view='top')
    p.click(*page([0, 0, 10]))
    p.wait('corecad.selection.length === 1', timeout=10)
    for w_vp, h_vp, mobile in ((1440, 900, False), (390, 844, True), (844, 390, True)):
        for dark in (False, True):
            p.call('Emulation.setDeviceMetricsOverride', width=w_vp, height=h_vp, deviceScaleFactor=1, mobile=mobile)
            p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'dark' if dark else 'light'}])
            p.js('document.querySelector(\'[data-action="export-menu"]\').scrollIntoView({ inline: "center", block: "nearest" })')
            p.click('[data-action="export-menu"]')
            p.wait('!!document.querySelector("#modal-root .export-2d")', timeout=10)
            info = p.js("""(() => {
              const box = e => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height }; };
              const modal = box(document.querySelector('#modal-root .modal'));
              const sec = box(document.querySelector('#modal-root .export-2d'));
              const actions = box(document.querySelector('#modal-root .panel-actions'));
              const btns = [...document.querySelectorAll('#modal-root .panel-actions button')].map(b => ({ text: b.textContent.trim(), ...box(b) }));
              const btns2d = [...document.querySelectorAll('#modal-root .export-2d-actions button')].map(b => ({ text: b.textContent.trim(), ...box(b) }));
              return { vw: innerWidth, vh: innerHeight, modal, sec, actions, btns, btns2d };
            })()""")
            assert info['modal']['left'] >= 0 and info['modal']['right'] <= info['vw'] + 1, (w_vp, h_vp, dark, info)
            assert info['modal']['top'] >= 0 and info['modal']['bottom'] <= info['vh'] + 1, (w_vp, h_vp, dark, info)
            assert info['sec']['right'] <= info['modal']['right'] + 1, (w_vp, h_vp, dark, info)
            tops = [b['top'] for b in info['btns']]
            assert max(tops) - min(tops) <= 2, f'3D buttons wrapped at {w_vp}x{h_vp} dark={dark}: {info["btns"]}'
            for b in info['btns2d']:
                assert b['left'] >= info['sec']['left'] - 1 and b['right'] <= info['sec']['right'] + 1, (w_vp, h_vp, dark, b, info['sec'])
            if (w_vp, h_vp) in ((1440, 900), (390, 844)):
                p.screenshot(ROOT / '.scratch' / f'e2e-export2d-{w_vp}x{h_vp}-{"dark" if dark else "light"}.png')
            p.click('[data-modal="cancel"]')
            p.wait('!document.querySelector("#modal-root .modal")', timeout=10)
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'light'}])
    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=900, deviceScaleFactor=1, mobile=False)
    step('Responsive Export dialog with 2D DXF/SVG verified at 1440x900, 390x844, 844x390 (light & dark)')
    assert not p.errors(), p.errors()


if __name__ == '__main__':
    with Browser(size=(1440, 900)) as browser:
        try:
            run(browser.page, sys.argv[1] if len(sys.argv) > 1 else 'index.html?test=1')
        except Exception:
            p = browser.page
            print('State:', p.js('({parts:window.corecad?.parts,toast:document.getElementById("toast")?.textContent,last:window.__lastExport})'))
            print('Console:', p.errors())
            p.screenshot(ROOT / '.scratch' / 'e2e-export2d-failure.png')
            raise
    print('ALL 2D EXPORT E2E CHECKS PASSED')
