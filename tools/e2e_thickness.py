"""3D printing wall thickness analysis (Thin walls) in the 3D view and via check_thickness (t1301).

Run with: python tools/e2e_thickness.py ["https://corecad.vibedit.app/"].
Exercises Thin walls on the example engine and real OpenCascade solids (thin-walled shell vs thick block):
viewbar toggle, #thicknessbar presets (0.8 / 1.2 / 1.6 / 2.0 mm) & slider (0.4-5.0 mm), critical vs warning
two-tier 3D highlighting, live hover local mm readout, check_thickness MCP command with show toggle,
Export PNG vs unchanged STL/doc/Undo, light & dark themes, responsive layout at 1440x900, 844x390 and 390x844,
and clean resets on Off, Sketch, Drawing and project switch.
"""
import base64
import json
import struct
import sys
import time
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

BUILT = '!corecad.busy && corecad.build && corecad.build.bodies.length === 8'
SHOTS = ROOT / '.scratch'


def decode_png_rgb(data_url):
    raw = base64.b64decode(data_url.split(',', 1)[1])
    assert raw[:8] == b'\x89PNG\r\n\x1a\n', 'valid PNG signature'
    pos = 8
    w = h = color_type = 0
    idat = bytearray()
    while pos < len(raw):
        length = struct.unpack('>I', raw[pos : pos + 4])[0]
        ctype = raw[pos + 4 : pos + 8]
        chunk = raw[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b'IHDR':
            w, h, bit_depth, color_type = struct.unpack('>IIBB', chunk[:10])
            assert bit_depth == 8 and color_type in (2, 6), (bit_depth, color_type)
        elif ctype == b'IDAT':
            idat.extend(chunk)
        elif ctype == b'IEND':
            break
    bpp = 4 if color_type == 6 else 3
    stride = w * bpp
    decomp = zlib.decompress(bytes(idat))
    prev = bytearray(stride)
    pixels = []
    idx = 0
    for _ in range(h):
        ftype = decomp[idx]
        idx += 1
        row = bytearray(decomp[idx : idx + stride])
        idx += stride
        if ftype == 1:
            for i in range(bpp, stride):
                row[i] = (row[i] + row[i - bpp]) & 0xFF
        elif ftype == 2:
            for i in range(stride):
                row[i] = (row[i] + prev[i]) & 0xFF
        elif ftype == 3:
            for i in range(stride):
                a = row[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + ((a + prev[i]) >> 1)) & 0xFF
        elif ftype == 4:
            for i in range(stride):
                a = row[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                pr = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
                row[i] = (row[i] + pr) & 0xFF
        prev = row
        for x in range(0, stride, bpp):
            pixels.append((row[x], row[x + 1], row[x + 2]))
    return w, h, pixels


def count_amber_pixels(data_url):
    """Counts pixels clearly shaded in the amber warning hue."""
    _, _, px = decode_png_rgb(data_url)
    return sum(1 for r, g, b in px if r >= 145 and g >= 85 and r - b >= 60 and r > g > b)


def count_crimson_pixels(data_url):
    """Counts pixels clearly shaded in the crimson critical hue."""
    _, _, px = decode_png_rgb(data_url)
    return sum(1 for r, g, b in px if r >= 135 and r - g >= 60 and b >= g and r - b >= 20)


def run(p, base=None):
    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        if not r['ok']:
            raise AssertionError(f'{command}{args}: {r["error"]}')
        return r['result']

    def step(text):
        print('PASS ' + text)

    def settle(delay=0.25):
        time.sleep(delay)
        p.wait('corecad.settled', timeout=60)

    def set_slider(val):
        p.js(f'''(() => {{
          const s = document.getElementById('thickness-slider');
          s.value = String({val});
          s.dispatchEvent(new Event('input', {{ bubbles: true }}));
        }})()''')
        time.sleep(0.15)

    def size(w, h, mobile=False):
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=mobile)
        p.wait(f'innerWidth === {w} && innerHeight === {h}')
        time.sleep(0.2)

    kept = lambda: p.js('JSON.stringify([corecad.doc.parts, corecad.doc.features, corecad.doc.bodies])')
    shown = lambda s: p.js(f'!document.querySelector({json.dumps(s)}).hidden')
    text = lambda s: p.js(f'document.querySelector({json.dumps(s)}).textContent.trim()')

    # ---- Open example engine
    p.goto(f'{base}?thickness=1' if base else 'index.html?thickness=1')
    p.wait('window.corecadReady && window.corecad && ' + BUILT, timeout=120)
    settle()

    size(1440, 900)
    assert shown('#thickness'), 'Thin walls button visible when solids exist'
    assert not p.js('document.getElementById("thickness").classList.contains("on")')
    assert not shown('#thicknessbar')
    assert 'thickness' not in p.js('corecad.looking')

    doc0 = kept()
    stl_off = call('export', format='stl')['base64']

    # Turn Thin walls ON
    p.click('#thickness')
    p.wait('!document.getElementById("thicknessbar").hidden', timeout=5)
    time.sleep(0.2)
    assert p.js('document.getElementById("thickness").classList.contains("on")')
    assert p.js('document.getElementById("thickness-slider").value') == '1.2'
    assert text('#thickness-mm') == '1.2 mm'
    assert p.js('document.querySelector("#thicknessbar [data-thickness-preset=\\"1.2\\"]").classList.contains("on")')
    assert p.js('corecad.looking.thickness') == {'min_mm': 1.2}
    t12 = p.js('corecad.thickness')
    assert t12 and t12['thinnestMm'] is not None and t12['thinnestMm'] > 0 and t12['coarse'] is False, t12
    assert text('#thickness-text').startswith('OK · min '), text('#thickness-text')
    assert kept() == doc0 and p.js('document.getElementById("undo").disabled')

    # Preset buttons (0.8, 1.2, 1.6, 2.0) and slider (0.4 -> 5.0)
    p.click('#thicknessbar [data-thickness-preset="0.8"]')
    time.sleep(0.15)
    assert text('#thickness-mm') == '0.8 mm' and p.js('corecad.looking.thickness.min_mm') == 0.8
    t08 = p.js('corecad.thickness')
    p.click('#thicknessbar [data-thickness-preset="2.0"]')
    time.sleep(0.15)
    assert text('#thickness-mm') == '2 mm' and p.js('corecad.looking.thickness.min_mm') == 2
    t20 = p.js('corecad.thickness')
    set_slider(4.0)
    assert text('#thickness-mm') == '4 mm'
    t40 = p.js('corecad.thickness')
    assert t08['thinAreaMm2'] <= t12['thinAreaMm2'] <= t20['thinAreaMm2'] <= t40['thinAreaMm2'], (
        t08['thinAreaMm2'], t12['thinAreaMm2'], t20['thinAreaMm2'], t40['thinAreaMm2']
    )
    assert t40['thinAreaMm2'] > 0, ('4 mm threshold flags thin walls on the engine', t40)

    # Light & dark theme screenshots on the engine
    p.screenshot(SHOTS / 'e2e_thickness_engine_light.png')
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'dark'}])
    time.sleep(0.25)
    p.screenshot(SHOTS / 'e2e_thickness_engine_dark.png')
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'light'}])
    time.sleep(0.2)
    step('Engine Thin walls toggle, presets, slider monotonic area, light/dark, doc & Undo untouched')

    # ---- Responsive layout with Section + Overhangs + Thin walls + example-note at 1440x900, 844x390 and 390x844
    p.click('#overhangs')
    p.wait('!document.getElementById("overhangbar").hidden', timeout=5)
    for w, h, mobile, tag in (
        (1440, 900, False, '1440x900'),
        (844, 390, True, '844x390'),
        (390, 844, True, '390x844'),
    ):
        size(w, h, mobile)
        check = p.js('''(() => {
          const s = document.getElementById('sectionbar').getBoundingClientRect();
          const o = document.getElementById('overhangbar').getBoundingClientRect();
          const t = document.getElementById('thicknessbar').getBoundingClientRect();
          const n = document.getElementById('example-note');
          const nr = n && n.offsetHeight ? n.getBoundingClientRect() : null;
          const v = document.getElementById('viewport').getBoundingClientRect();
          const bad = [...document.querySelectorAll('#thicknessbar button, #thicknessbar input')].filter((el) => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return r.left < 0 || r.right > innerWidth || r.bottom > innerHeight || hit !== el;
          }).map((el) => el.id || el.textContent.trim());
          return {
            bad,
            wide: document.documentElement.scrollWidth > innerWidth,
            sectionOverOverhang: s.bottom > o.top + 0.5,
            overhangOverThickness: o.bottom > t.top + 0.5,
            thicknessOverNote: nr ? t.bottom > nr.top + 0.5 : false,
            thicknessOut: t.right > innerWidth + 0.5 || t.bottom > v.bottom + 0.5,
            oBottom: Math.round(o.bottom), tTop: Math.round(t.top), tBottom: Math.round(t.bottom),
            nTop: nr ? Math.round(nr.top) : null,
          };
        })()''')
        p.screenshot(SHOTS / f'e2e_thickness_{tag}.png')
        assert not check['bad'] and not check['wide'] and not check['sectionOverOverhang'] and not check['overhangOverThickness'] and not check['thicknessOverNote'] and not check['thicknessOut'], (tag, check)
    p.click('#overhangbar [data-action="overhang-off"]')
    p.wait('document.getElementById("overhangbar").hidden', timeout=5)
    p.click('[data-action="section-off"]')
    p.wait('document.getElementById("sectionbar").hidden', timeout=5)
    size(1440, 900)
    step('Responsive layout with Section + Overhangs + Thin walls + example note clean at 1440x900, 844x390 and 390x844')

    # ---- Off button + clean auto-resets: Sketch, Drawing and project switch
    p.click('#thicknessbar [data-action="thickness-off"]')
    p.wait('document.getElementById("thicknessbar").hidden', timeout=5)
    assert not p.js('document.getElementById("thickness").classList.contains("on")')
    assert 'thickness' not in p.js('corecad.looking')

    # 1. Entering sketch resets Thin walls and hides #thickness
    p.click('#thickness')
    p.wait('!document.getElementById("thicknessbar").hidden', timeout=5)
    p.click('[data-action="sketch"]')
    p.wait('!!document.querySelector("#panel [data-plane=XY]")', timeout=5)
    p.click('#panel [data-plane="XY"]')
    p.wait('document.getElementById("mode-pill").textContent.trim() === "SKETCH"', timeout=10)
    assert not shown('#thicknessbar') and not shown('#thickness') and 'thickness' not in p.js('corecad.looking')
    p.click('[data-action="discard-sketch"]')
    p.wait('document.getElementById("mode-pill").textContent.trim() === "MODEL"', timeout=10)
    assert not shown('#thicknessbar') and shown('#thickness')

    # 2. Opening a drawing sheet resets Thin walls and hides #thickness
    p.click('#thickness')
    p.wait('!document.getElementById("thicknessbar").hidden', timeout=5)
    call('add_drawing', part=p.js('corecad.doc.parts[0].id'))
    p.wait('!document.getElementById("sheet").hidden', timeout=10)
    assert not shown('#thicknessbar') and not shown('#thickness') and 'thickness' not in p.js('corecad.looking')
    p.click('#sheet [data-action="sheet-close"]')
    p.wait('document.getElementById("sheet").hidden', timeout=10)
    assert not shown('#thicknessbar') and shown('#thickness')

    # 3. Switching project resets Thin walls; empty project hides #thickness
    p.click('#thickness')
    p.wait('!document.getElementById("thicknessbar").hidden', timeout=5)
    call('new_document', name='ThinWallGeometryTest')
    settle()
    assert not shown('#thicknessbar') and not shown('#thickness') and 'thickness' not in p.js('corecad.looking')
    step('Off button and clean resets on Sketch, Drawing and project switch work')

    # ---- Real OpenCascade geometry: 0.9 mm shelled enclosure vs thick 30x30x20 block
    p_shell = call('add_part')['part']['id']
    call('edit_part', part=p_shell, name='Enclosure')
    s1 = call('add_sketch', plane='XY', part=p_shell)
    call('add_to_sketch', sketch=s1['id'], shapes=[dict(type='rectangle', center=[0, 0], width=40, height=30)])
    call('extrude', sketch=s1['id'], distance=20)
    call('shell', faces={'side': 'top', 'part': p_shell}, thickness=0.9)

    p_block = call('add_part')['part']['id']
    call('edit_part', part=p_block, name='SolidBlock')
    s2 = call('add_sketch', plane='XY', part=p_block)
    call('add_to_sketch', sketch=s2['id'], shapes=[dict(type='rectangle', center=[0, 0], width=30, height=30)])
    call('extrude', sketch=s2['id'], distance=20)
    call('move_part', part=p_block, position=[55, 0, 0])
    settle()

    call('set_view', view='home')
    time.sleep(0.2)
    stl_geom_off = call('export', format='stl')['base64']
    png_geom_off = call('screenshot')['png']
    amber_off = count_amber_pixels(png_geom_off)
    crimson_off = count_crimson_pixels(png_geom_off)

    # Turn Thin walls ON (default 1.2 mm -> 0.9 mm enclosure is WARNING tier, thick block is safe)
    p.click('#thickness')
    p.wait('!document.getElementById("thicknessbar").hidden', timeout=5)
    time.sleep(0.2)
    res12 = p.js('corecad.thickness')
    assert abs(res12['thinnestMm'] - 0.9) < 0.03, res12
    assert res12['warningTriangles'] > 0 and res12['criticalTriangles'] == 0 and res12['affectedCount'] == 1, res12
    assert '0.9 mm' in text('#thickness-text') and 'cm²' in text('#thickness-text'), text('#thickness-text')
    assert 'warning' in p.js('document.getElementById("thickness-summary").className')
    png_warn = call('screenshot')['png']
    amber_on = count_amber_pixels(png_warn)
    assert amber_on > amber_off + 1500, f'Warning tier highlights 0.9 mm shell in amber: off={amber_off}, on={amber_on}'
    p.screenshot(SHOTS / 'e2e_thickness_shell_warning.png')

    # Switch to 2.0 mm preset -> 0.9 mm enclosure (< 1.0 mm critical limit) becomes CRITICAL crimson!
    p.click('#thicknessbar [data-thickness-preset="2.0"]')
    time.sleep(0.2)
    res20 = p.js('corecad.thickness')
    assert res20['criticalTriangles'] > 0 and res20['warningTriangles'] == 0, res20
    assert 'critical' in p.js('document.getElementById("thickness-summary").className')
    png_crit = call('screenshot')['png']
    crimson_on = count_crimson_pixels(png_crit)
    assert crimson_on > crimson_off + 1500, f'Critical tier highlights 0.9 mm shell in crimson: off={crimson_off}, on={crimson_on}'
    p.screenshot(SHOTS / 'e2e_thickness_shell_critical.png')

    # Switch to 0.8 mm preset -> 0.9 mm enclosure passes completely!
    p.click('#thicknessbar [data-thickness-preset="0.8"]')
    time.sleep(0.15)
    res08 = p.js('corecad.thickness')
    assert res08['thinTriangles'] == 0 and res08['affectedCount'] == 0, res08
    assert text('#thickness-text').startswith('OK · min 0.9'), text('#thickness-text')
    assert 'clear' in p.js('document.getElementById("thickness-summary").className')

    # Back to 1.2 mm and test live hover readout over the thin shell wall vs thick block!
    p.click('#thicknessbar [data-thickness-preset="1.2"]')
    time.sleep(0.15)
    shell_pt = p.js('corecad.screen([0, -15, 10])')
    p.move(shell_pt[0], shell_pt[1])
    time.sleep(0.2)
    hov_thin = p.js('corecad.thicknessHover')
    assert hov_thin and abs(hov_thin['mm'] - 0.9) < 0.03 and hov_thin['tier'] == 'warning', hov_thin
    nums_thin = p.js('corecad.numbers')
    assert any(n['kind'] == 'thickness' and '0.9 mm' in n['text'] for n in nums_thin), nums_thin
    p.screenshot(SHOTS / 'e2e_thickness_hover_thin.png')

    block_pt = p.js('corecad.screen([55, -15, 10])')
    p.move(block_pt[0], block_pt[1])
    time.sleep(0.2)
    hov_thick = p.js('corecad.thicknessHover')
    assert hov_thick and hov_thick['mm'] >= 19.5 and hov_thick['tier'] == 'ok', hov_thick

    # Export -> PNG includes highlight while STL stays unchanged
    assert call('export', format='stl')['base64'] == stl_geom_off, 'STL export unaffected by Thin walls'

    # MCP command check_thickness (including out-of-range show refusal)
    mcp12 = call('check_thickness', min_mm=1.2, show=False)
    assert mcp12['has_thin_walls'] is True and mcp12['affected_parts'] == 1 and mcp12['shown'] is False, mcp12
    assert abs(mcp12['thinnest_mm'] - 0.9) < 0.03 and not shown('#thicknessbar'), mcp12
    mcp16 = call('check_thickness', min_mm=1.6, show=True)
    assert mcp16['shown'] is True and shown('#thicknessbar') and text('#thickness-mm') == '1.6 mm', mcp16
    bad_show = p.js('corecad.run("check_thickness", { min_mm: 10, show: true })')
    assert not bad_show['ok'] and '0.4' in bad_show['error'], bad_show

    # Touch tap at 390x844 displays local wall thickness readout on the tapped surface
    size(390, 844, True)
    p.call('Emulation.setTouchEmulationEnabled', enabled=True, maxTouchPoints=5)
    call('set_view', view='home')
    time.sleep(0.2)
    tap_pt = p.js('corecad.screen([0, -15, 10])')
    p.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=[dict(x=tap_pt[0], y=tap_pt[1])])
    p.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
    time.sleep(0.2)
    tap_hov = p.js('corecad.thicknessHover')
    assert tap_hov and abs(tap_hov['mm'] - 0.9) < 0.04 and tap_hov['tier'] == 'warning', tap_hov
    assert any(n['kind'] == 'thickness' and '0.9 mm' in n['text'] for n in p.js('corecad.numbers'))
    p.call('Emulation.setTouchEmulationEnabled', enabled=False)
    size(1440, 900, False)
    step('Real OpenCascade 0.9 mm shell vs thick block: warning/critical colors, hover & touch mm readout, STL untouched, check_thickness MCP')

    # ---- Review regression checks in real OpenCascade:
    # 1. Crossed grooves (0.4 mm center web on 60x60x10 block)
    call('new_document', name='CrossedGrooves')
    pg = call('add_part')['part']['id']
    sg0 = call('add_sketch', plane='XY', part=pg)
    call('add_to_sketch', sketch=sg0['id'], shapes=[dict(type='rectangle', center=[0, 0], width=60, height=60)])
    call('extrude', sketch=sg0['id'], distance=10)
    sg1 = call('add_sketch', plane='bottom', part=pg)
    call('add_to_sketch', sketch=sg1['id'], shapes=[dict(type='rectangle', center=[0, 0], width=60, height=6)])
    call('extrude', sketch=sg1['id'], operation='cut', distance=4.8)
    sg2 = call('add_sketch', plane='top', part=pg)
    call('add_to_sketch', sketch=sg2['id'], shapes=[dict(type='rectangle', center=[0, 0], width=6, height=60)])
    call('extrude', sketch=sg2['id'], operation='cut', distance=4.8)
    settle()
    cg = call('check_thickness', min_mm=1.2)
    assert cg['has_thin_walls'] is True and abs(cg['thinnest_mm'] - 0.4) < 0.03 and cg['critical_area_mm2'] > 40, cg

    # 2. Small 6x6 pocket at (10,-10) depth 9.5 under 60x60 top face -> ~0.72 cm^2, NOT 18 cm^2
    call('new_document', name='LocalPocket')
    pp = call('add_part')['part']['id']
    sp0 = call('add_sketch', plane='XY', part=pp)
    call('add_to_sketch', sketch=sp0['id'], shapes=[dict(type='rectangle', center=[0, 0], width=60, height=60)])
    call('extrude', sketch=sp0['id'], distance=10)
    sp1 = call('add_sketch', plane='bottom', part=pp)
    call('add_to_sketch', sketch=sp1['id'], shapes=[dict(type='rectangle', center=[10, -10], width=6, height=6)])
    call('extrude', sketch=sp1['id'], operation='cut', distance=9.5)
    settle()
    lp = call('check_thickness', min_mm=1.2)
    assert lp['has_thin_walls'] is True and abs(lp['thinnest_mm'] - 0.5) < 0.03 and 45 <= lp['thin_area_mm2'] <= 120, lp

    # 3. Large 300x300x10 plate with 25 through-holes and crossed 6x300/300x6 grooves (0.4 mm web)
    call('new_document', name='LargeHoledPlate')
    pl = call('add_part')['part']['id']
    sl0 = call('add_sketch', plane='XY', part=pl)
    call('add_to_sketch', sketch=sl0['id'], shapes=[dict(type='rectangle', center=[0, 0], width=300, height=300)])
    call('extrude', sketch=sl0['id'], distance=10)
    holes = []
    for ix in (-100, -50, 50, 100, 125):
        for iy in (-100, -50, 50, 100, 125):
            holes.append(dict(type='circle', center=[ix, iy], diameter=8))
    slh = call('add_sketch', plane='top', part=pl)
    call('add_to_sketch', sketch=slh['id'], shapes=holes)
    call('extrude', sketch=slh['id'], operation='cut', through_all=True)
    sl1 = call('add_sketch', plane='bottom', part=pl)
    call('add_to_sketch', sketch=sl1['id'], shapes=[dict(type='rectangle', center=[0, 0], width=300, height=6)])
    call('extrude', sketch=sl1['id'], operation='cut', distance=4.8)
    sl2 = call('add_sketch', plane='top', part=pl)
    call('add_to_sketch', sketch=sl2['id'], shapes=[dict(type='rectangle', center=[0, 0], width=6, height=300)])
    call('extrude', sketch=sl2['id'], operation='cut', distance=4.8)
    settle()
    lg = call('check_thickness', min_mm=1.2)
    assert lg['has_thin_walls'] is True and abs(lg['thinnest_mm'] - 0.4) < 0.03 and lg['coarse'] is False, lg

    # 4. Exact-threshold OpenCascade hollow tubes (R5/0.8, R10/1.2, R30/2.0) and solid rod R2: zero false alarms & coarse=False
    for r_out, wall, h in ((5, 0.8, 20), (10, 1.2, 20), (30, 2.0, 50)):
        call('new_document', name=f'Tube_{r_out}_{wall}')
        pt = call('add_part')['part']['id']
        st = call('add_sketch', plane='XY', part=pt)
        call('add_to_sketch', sketch=st['id'], shapes=[
            dict(type='circle', center=[0, 0], radius=r_out),
            dict(type='circle', center=[0, 0], radius=r_out - wall),
        ])
        call('extrude', sketch=st['id'], distance=h)
        settle()
        rt = call('check_thickness', min_mm=wall)
        assert rt['has_thin_walls'] is False and rt['thin_triangles'] == 0 and rt['coarse'] is False, (r_out, wall, rt)

    # Solid rod R2 H=20: coarse=False
    call('new_document', name='SolidRod')
    pr = call('add_part')['part']['id']
    sr = call('add_sketch', plane='XY', part=pr)
    call('add_to_sketch', sketch=sr['id'], shapes=[dict(type='circle', center=[0, 0], radius=2)])
    call('extrude', sketch=sr['id'], distance=20)
    settle()
    rr = call('check_thickness', min_mm=1.2)
    assert rr['has_thin_walls'] is False and rr['coarse'] is False, rr

    # 5. Hollow tube (R10, 2.0 mm wall, H=30) with a flat notch cut leaving a 0.5 mm thin spot in the middle -> detected!
    call('new_document', name='NotchedTube')
    pn = call('add_part')['part']['id']
    sn = call('add_sketch', plane='XY', part=pn)
    call('add_to_sketch', sketch=sn['id'], shapes=[
        dict(type='circle', center=[0, 0], radius=10),
        dict(type='circle', center=[0, 0], radius=8),
    ])
    call('extrude', sketch=sn['id'], distance=30)
    # Cut a 4 mm tall notch from the side at z=13..17 down to x=8.5 (leaving 0.5 mm wall to inner R8)
    snc = call('add_sketch', plane='XZ', part=pn, offset=12)
    call('add_to_sketch', sketch=snc['id'], shapes=[dict(type='rectangle', corner=[8.5, 13], width=4, height=4)])
    call('extrude', sketch=snc['id'], operation='cut', distance=24, flip=True)
    settle()
    rn = call('check_thickness', min_mm=1.2)
    assert rn['has_thin_walls'] is True and rn['thinnest_mm'] <= 0.65 and rn['coarse'] is False, rn
    step('Real OpenCascade regressions: 60x60 & 300x300+25-hole webs, 6x6 pocket, exact tubes & rod (coarse=False), notched tube detected')


def main():
    base = sys.argv[1] if len(sys.argv) > 1 else None
    with Browser(size=(1400, 900)) as b:
        run(b.page, base)
        errors = b.page.errors()
        assert not errors, f'console errors: {errors}'
    print('ALL THICKNESS E2E PASSED')


if __name__ == '__main__':
    main()
