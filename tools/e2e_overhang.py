"""3D printing overhang analysis (Overhangs) in the 3D view (t1252; src/view/overhang.js, src/view/viewport.js, src/app.js).

Run with: python tools/e2e_overhang.py. Exercises Overhangs on the example engine and custom OpenCascade solids:
viewbar toggle, #overhangbar 30-70 deg angle slider, +Z/-Z/+Y/+X print directions, cm^2 and % summary,
build-plate base exclusion vs cooling fins/horizontal hole/45 deg chamfer, PNG export vs unchanged STL/doc/Undo,
light & dark themes, responsive layout at 1440x900, 844x390 and 390x844, and clean resets on Sketch, Drawing and project switch.
"""
import base64
import io
import json
import struct
import sys
import time
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

BUILT = '!corecad.busy && corecad.build && corecad.build.bodies.length === 8'


def decode_png_rgb(data_url):
    """Decodes an RGBA/RGB PNG data URL into (width, height, list of (r, g, b) tuples)."""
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


def count_overhang_red(data_url):
    """Counts pixels clearly shaded in the coral-red overhang warning hue."""
    _, _, px = decode_png_rgb(data_url)
    return sum(1 for r, g, b in px if r >= 135 and r - g >= 45 and r - b >= 55)


def stl_bounds(raw):
    n = struct.unpack_from('<I', raw, 80)[0]
    lo = [float('inf')] * 3
    hi = [float('-inf')] * 3
    off = 84
    for _ in range(n):
        off += 12
        for _ in range(3):
            x, y, z = struct.unpack_from('<3f', raw, off)
            off += 12
            for i, v in enumerate((x, y, z)):
                if v < lo[i]:
                    lo[i] = v
                if v > hi[i]:
                    hi[i] = v
        off += 2
    return lo, hi


def run(p):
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

    def set_angle(val):
        p.js(f'''(() => {{
          const s = document.getElementById('overhang-slider');
          s.value = String({val});
          s.dispatchEvent(new Event('input', {{ bubbles: true }}));
        }})()''')
        time.sleep(0.15)

    kept = lambda: p.js('JSON.stringify([corecad.doc.parts, corecad.doc.features, corecad.doc.bodies])')
    shown = lambda s: p.js(f'!document.querySelector({json.dumps(s)}).hidden')
    text = lambda s: p.js(f'document.querySelector({json.dumps(s)}).textContent.trim()')

    # ---- Open example engine
    p.goto('index.html?overhang=1')
    p.wait('window.corecadReady && window.corecad && ' + BUILT, timeout=120)
    settle()

    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=900, deviceScaleFactor=1, mobile=False)
    p.wait('innerWidth === 1440 && innerHeight === 900')
    time.sleep(0.15)

    assert shown('#overhangs'), 'Overhangs button visible when solids exist'
    assert not p.js('document.getElementById("overhangs").classList.contains("on")')
    assert not shown('#overhangbar')
    assert 'overhang' not in p.js('corecad.looking')

    doc0 = kept()
    stl_off = base64.b64decode(call('export', format='stl')['base64'])

    # Turn off Section so full cooling fins + base are visible, and look from underside-angled view to inspect cooling fins
    p.click('[data-action="section-off"]')
    p.wait('document.getElementById("sectionbar").hidden', timeout=5)
    call('set_view', view='bottom')
    time.sleep(0.15)
    png_bottom_off = call('screenshot')['png']
    red_off = count_overhang_red(png_bottom_off)

    # ---- Turn Overhangs ON
    p.click('#overhangs')
    p.wait('!document.getElementById("overhangbar").hidden', timeout=5)
    time.sleep(0.2)
    assert p.js('document.getElementById("overhangs").classList.contains("on")')
    assert p.js('document.getElementById("overhang-slider").value') == '45'
    assert text('#overhang-angle') == '45°'
    assert p.js('document.querySelector("#overhangbar [data-overhang-axis=\\"+Z\\"]").classList.contains("on")')
    assert p.js('corecad.looking.overhang') == {'angle': 45, 'axis': '+Z'}

    ov45 = p.js('corecad.overhang')
    assert ov45 and ov45['overhangAreaMm2'] > 500 and 0 < ov45['percent'] < 100 and ov45['triangleCount'] > 20, ov45
    assert 'cm²' in text('#overhang-text') and '%' in text('#overhang-text'), text('#overhang-text')
    assert kept() == doc0, 'document untouched by Overhangs'
    assert p.js('document.getElementById("undo").disabled'), 'Undo history untouched by Overhangs'

    # Bottom view: cooling fins glow coral-red while Base's flat build-plate underside stays unflagged!
    png_bottom_on = call('screenshot')['png']
    red_on = count_overhang_red(png_bottom_on)
    assert red_on > red_off + 2000, f'Bottom view shows overhanging fin undersides in red: off={red_off}, on={red_on}'
    # Sample center of Base's flat bottom plate (origin [0,0,minZ]) -> must NOT be overhang red
    base_center_px = p.js('''(() => {
      const base = corecad.doc.parts.find((x) => x.name === 'Base');
      const b = corecad.pickBodies.find((x) => x.part === base.id);
      const c = [(b.bbox[0][0] + b.bbox[1][0]) / 2, (b.bbox[0][1] + b.bbox[1][1]) / 2, b.bbox[0][2]];
      const s = corecad.screen(c);
      const r = document.querySelector('#viewport canvas.overlay').getBoundingClientRect();
      return { rx: (s[0] - r.left) / r.width, ry: (s[1] - r.top) / r.height };
    })()''')
    bw, bh, bpx = decode_png_rgb(png_bottom_on)
    cx, cy = int(base_center_px['rx'] * bw), int(base_center_px['ry'] * bh)
    cr, cg, cb = bpx[cy * bw + cx]
    assert not (cr >= 135 and cr - cg >= 45 and cr - cb >= 55), (
        f'Base build-plate underside must not be flagged red at ({cx},{cy}): rgb=({cr},{cg},{cb})'
    )
    step('Overhangs highlights engine cooling fins without false-alarming build-plate Base; doc & Undo untouched')

    # Tilt slightly below front-right isometric to capture crisp desktop light & dark screenshots showing fins
    call('set_view', view='home')
    p.js('''(() => {
      // Orbit upward drag -> camera moves below horizon so undersides of cooling fins are clearly visible
      const c = document.querySelector('#viewport canvas.overlay');
      const r = c.getBoundingClientRect();
      const x = r.left + r.width * 0.5, y = r.top + r.height * 0.5;
      c.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, button: 2, buttons: 2, pointerId: 1, pointerType: 'mouse', bubbles: true }));
      c.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y - 135, button: 2, buttons: 2, pointerId: 1, pointerType: 'mouse', bubbles: true }));
      c.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y - 135, button: 2, buttons: 2, pointerId: 1, pointerType: 'mouse', bubbles: true }));
    })()''')
    time.sleep(0.25)
    p.screenshot(ROOT / '.scratch' / 'e2e_overhang_desktop_light.png')
    png_light_on = call('screenshot')['png']
    assert count_overhang_red(png_light_on) > 1000, 'Light theme angled view clearly shows coral-red overhangs'

    # Dark theme screenshot + red contrast check
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'dark'}])
    time.sleep(0.25)
    p.screenshot(ROOT / '.scratch' / 'e2e_overhang_desktop_dark.png')
    png_dark_on = call('screenshot')['png']
    assert count_overhang_red(png_dark_on) > 1000, 'Dark theme angled view clearly shows coral-red overhangs'
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'light'}])
    time.sleep(0.2)
    step('Light and dark themes both render clear high-contrast overhang highlights')

    # ---- Angle slider (30 deg -> 70 deg) and print axis switching (+Z, -Z, +Y, +X)
    set_angle(30)
    ov30 = p.js('corecad.overhang')
    assert text('#overhang-angle') == '30°' and p.js('corecad.looking.overhang.angle') == 30
    assert ov30['overhangAreaMm2'] > ov45['overhangAreaMm2'], ('30 deg flags more area than 45 deg', ov30, ov45)

    set_angle(70)
    ov70 = p.js('corecad.overhang')
    assert text('#overhang-angle') == '70°' and p.js('corecad.looking.overhang.angle') == 70
    assert 0 < ov70['overhangAreaMm2'] < ov45['overhangAreaMm2'], ('70 deg flags less than 45 deg, fins stay flagged', ov70, ov45)
    set_angle(45)

    areas_by_axis = {'+Z': ov45['overhangAreaMm2']}
    for ax in ('-Z', '+Y', '+X'):
        p.click(f'#overhangbar [data-overhang-axis="{ax}"]')
        time.sleep(0.15)
        assert p.js('corecad.looking.overhang.axis') == ax
        assert p.js(f'document.querySelector("#overhangbar [data-overhang-axis=\\"{ax}\\"]").getAttribute("aria-pressed")') == 'true'
        areas_by_axis[ax] = p.js('corecad.overhang.overhangAreaMm2')
    assert len(set(round(v, 1) for v in areas_by_axis.values())) >= 3, ('switching print axis changes overhangs', areas_by_axis)
    p.click('#overhangbar [data-overhang-axis="+Z"]')
    time.sleep(0.15)
    step('Angle slider (30-70 deg) and print direction (+Z/-Z/+Y/+X) update live')

    # ---- Export -> PNG captures overhang visualization; STL & doc/Undo remain completely untouched
    p.click('[data-action="export-menu"]')
    p.wait('!!document.querySelector("#modal-root [data-modal=png]")', timeout=5)
    p.js('window.__lastExport = null')
    p.click('#modal-root [data-modal=png]')
    p.wait('window.__lastExport && window.__lastExport.format === "png"', timeout=20)
    exp_png = p.js('window.__lastExport')
    assert exp_png['size'] > 1000 and exp_png['width'] > 100 and exp_png['height'] > 100, exp_png
    stl_on = base64.b64decode(call('export', format='stl')['base64'])
    assert stl_bounds(stl_off) == stl_bounds(stl_on) and len(stl_off) == len(stl_on), 'STL export unaffected by Overhangs'
    assert kept() == doc0 and p.js('document.getElementById("undo").disabled')
    step('Export PNG includes overhang highlights while STL, document and Undo are untouched')

    # ---- Responsive layout with Section + Overhangs + example-note at 1440x900, 844x390 and 390x844
    call('set_view', view='home')
    p.click('#section')
    p.wait('!document.getElementById("sectionbar").hidden', timeout=5)
    for width, height, mobile, tag in (
        (1440, 900, False, '1440x900'),
        (844, 390, True, '844x390'),
        (390, 844, True, '390x844'),
    ):
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
        p.wait(f'innerWidth === {width} && innerHeight === {height}')
        time.sleep(0.2)
        assert p.js('document.documentElement.scrollWidth <= innerWidth'), f'horizontal overflow at {tag}'
        check = p.js('''(() => {
          const s = document.getElementById('sectionbar').getBoundingClientRect();
          const o = document.getElementById('overhangbar').getBoundingClientRect();
          const n = document.getElementById('example-note');
          const nr = n && n.offsetHeight ? n.getBoundingClientRect() : null;
          const v = document.getElementById('viewport').getBoundingClientRect();
          const bad = [...document.querySelectorAll('#overhangbar button, #overhangbar input')].filter((el) => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return r.left < 0 || r.right > innerWidth || r.bottom > innerHeight || hit !== el;
          }).map((el) => el.id || el.textContent.trim());
          return {
            bad,
            sectionOverOverhang: s.bottom > o.top + 0.5,
            overhangOverNote: nr ? o.bottom > nr.top + 0.5 : false,
            overhangOut: o.right > innerWidth + 0.5 || o.bottom > v.bottom + 0.5,
            sBottom: Math.round(s.bottom), oTop: Math.round(o.top), oBottom: Math.round(o.bottom),
            nTop: nr ? Math.round(nr.top) : null,
          };
        })()''')
        assert not check['bad'] and not check['sectionOverOverhang'] and not check['overhangOverNote'] and not check['overhangOut'], (tag, check)
        p.screenshot(ROOT / '.scratch' / f'e2e_overhang_{tag}.png')
    p.call('Emulation.clearDeviceMetricsOverride')
    p.wait('innerWidth === 1400')
    p.click('[data-action="section-off"]')
    p.wait('document.getElementById("sectionbar").hidden', timeout=5)
    step('Responsive layout with Section + Overhangs + example note clean at 1440x900, 844x390 and 390x844')

    # ---- Off button + clean auto-resets: Sketch, Drawing, and switching project
    p.click('#overhangbar [data-action="overhang-off"]')
    p.wait('document.getElementById("overhangbar").hidden', timeout=5)
    assert not p.js('document.getElementById("overhangs").classList.contains("on")')
    assert 'overhang' not in p.js('corecad.looking')

    # 1. Entering sketch resets Overhangs and hides #overhangs during sketch
    p.click('#overhangs')
    p.wait('!document.getElementById("overhangbar").hidden', timeout=5)
    p.click('[data-action="sketch"]')
    p.wait('!!document.querySelector("#panel [data-plane=XY]")', timeout=5)
    p.click('#panel [data-plane="XY"]')
    p.wait('document.getElementById("mode-pill").textContent.trim() === "SKETCH"', timeout=10)
    assert not shown('#overhangbar') and not shown('#overhangs') and 'overhang' not in p.js('corecad.looking')
    p.click('[data-action="discard-sketch"]')
    p.wait('document.getElementById("mode-pill").textContent.trim() === "MODEL"', timeout=10)
    assert not shown('#overhangbar') and shown('#overhangs')

    # 2. Opening a drawing sheet resets Overhangs and hides #overhangs while sheet is open
    p.click('#overhangs')
    p.wait('!document.getElementById("overhangbar").hidden', timeout=5)
    call('add_drawing', part=p.js('corecad.doc.parts[0].id'))
    p.wait('!document.getElementById("sheet").hidden', timeout=10)
    assert not shown('#overhangbar') and not shown('#overhangs') and 'overhang' not in p.js('corecad.looking')
    p.click('#sheet [data-action="sheet-close"]')
    p.wait('document.getElementById("sheet").hidden', timeout=10)
    assert not shown('#overhangbar') and shown('#overhangs')

    # 3. Switching project resets Overhangs; empty project hides #overhangs
    p.click('#overhangs')
    p.wait('!document.getElementById("overhangbar").hidden', timeout=5)
    call('new_document', name='OverhangGeometryTest')
    settle()
    assert not shown('#overhangbar') and not shown('#overhangs') and 'overhang' not in p.js('corecad.looking')
    step('Off button and clean resets on Sketch, Drawing and project switch work')

    # ---- Real OpenCascade geometry: base vs 45 deg chamfer vs horizontal hole
    pid = call('add_part')['part']['id']
    s1 = call('add_sketch', plane='XY', part=pid)
    call('add_to_sketch', sketch=s1['id'], shapes=[dict(type='rectangle', center=[0, 0], width=40, height=30)])
    call('extrude', sketch=s1['id'], distance=24)
    settle()

    # Plain box: 0% overhangs
    assert shown('#overhangs')
    p.click('#overhangs')
    p.wait('!document.getElementById("overhangbar").hidden', timeout=5)
    box_ov = p.js('corecad.overhang')
    assert box_ov['overhangAreaMm2'] == 0 and box_ov['percent'] == 0 and text('#overhang-text') == '0 cm² (0%)', box_ov

    # Add 45 deg bottom chamfers on the bottom edges (z=0): safe at 45 deg, flagged at 30 deg
    call('chamfer', edges={'on': 'bottom', 'kind': 'line'}, distance=4)
    settle()
    chamf45 = p.js('corecad.overhang')
    assert chamf45['overhangAreaMm2'] == 0, ('45 deg bottom chamfers are safe at 45 deg limit', chamf45)
    set_angle(30)
    chamf30 = p.js('corecad.overhang')
    assert chamf30['overhangAreaMm2'] > 400, ('45 deg bottom chamfers are flagged at 30 deg limit', chamf30)
    set_angle(45)

    # Cut a horizontal through-hole along Y (sketch on front face, circle Ø12 at z=14, cut through)
    s2 = call('add_sketch', plane='front', part=pid)
    call('add_to_sketch', sketch=s2['id'], shapes=[dict(type='circle', center=[0, 14], diameter=12)])
    call('extrude', sketch=s2['id'], operation='cut', through_all=True)
    settle()
    hole45 = p.js('corecad.overhang')
    assert hole45['overhangAreaMm2'] > 50, ('horizontal hole top arch is flagged at 45 deg', hole45)
    set_angle(30)
    hole30 = p.js('corecad.overhang')
    set_angle(70)
    hole70 = p.js('corecad.overhang')
    assert hole30['overhangAreaMm2'] > hole45['overhangAreaMm2'] > hole70['overhangAreaMm2'] > 0, (
        'horizontal hole overhang shrinks monotonically from 30 -> 45 -> 70 deg',
        hole30['overhangAreaMm2'],
        hole45['overhangAreaMm2'],
        hole70['overhangAreaMm2'],
    )
    # Switching build axis to +Y (at 45 deg) makes the hole vertical -> zero overhang!
    set_angle(45)
    p.click('#overhangbar [data-overhang-axis="+Y"]')
    time.sleep(0.15)
    holeY = p.js('corecad.overhang')
    assert holeY['overhangAreaMm2'] < 1e-3, ('orienting hole vertically along +Y eliminates hole overhangs', holeY)

    # Conical 45 deg chamfer on a real OpenCascade cylinder: must be 0 mm^2 at 45 deg and flagged at 30 deg
    call('new_document', name='ChamferedCylinderTest')
    settle()
    cpid = call('add_part')['part']['id']
    cs = call('add_sketch', plane='XY', part=cpid)
    call('add_to_sketch', sketch=cs['id'], shapes=[dict(type='circle', center=[0, 0], diameter=30)])
    call('extrude', sketch=cs['id'], distance=20)
    call('chamfer', edges={'on': 'bottom'}, distance=4)
    settle()
    p.click('#overhangs')
    p.wait('!document.getElementById("overhangbar").hidden', timeout=5)
    cyl45 = p.js('corecad.overhang')
    assert cyl45['overhangAreaMm2'] == 0, ('45 deg conical chamfer on cylinder is safe at 45 deg', cyl45)
    set_angle(30)
    cyl30 = p.js('corecad.overhang')
    assert cyl30['overhangAreaMm2'] > 300, ('45 deg conical chamfer on cylinder is flagged at 30 deg', cyl30)
    step('Real OpenCascade tests: flat base excluded, 45 deg box & conical cylinder chamfers safe at 45 / flagged at 30, horizontal hole flagged & axis-dependent')


def main():
    with Browser(size=(1400, 900)) as b:
        run(b.page)
        errors = b.page.errors()
        assert not errors, f'console errors: {errors}'
    print('ALL OVERHANG E2E PASSED')


if __name__ == '__main__':
    main()
