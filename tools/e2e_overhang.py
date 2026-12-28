"""3D printing overhang analysis (Overhangs) in the 3D view (t1252; src/view/overhang.js, src/view/viewport.js, src/app.js).

Run with: python tools/e2e_overhang.py [--part main|layout] (both without it; they can run at the same time). Exercises Overhangs on the example engine and custom OpenCascade solids:
viewbar toggle, #overhangbar 30-70 deg angle slider, the six print directions, Best orientation (t1413), cm^2 and % summary,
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


LAYOUT = '''(() => {
  const v = document.getElementById('viewport').getBoundingClientRect(),
    box = (id) => { const e = document.getElementById(id), r = e && e.getBoundingClientRect(); return r && r.height ? { l: r.left - v.left, r: r.right - v.left, t: r.top - v.top, b: r.bottom - v.top } : null; },
    hidden = (sel) => [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.height && !(hit && (hit === e || e.contains(hit))); }).map((e) => e.textContent.trim() || e.id),
    pts = corecad.pickBodies.flatMap(({ bbox: b, matrix: m }) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const p = [b[i & 1][0], b[(i >> 1) & 1][1], b[i >> 2][2]]; return corecad.screen(m ? [0, 4, 8].map((r) => m[r] * p[0] + m[r + 1] * p[1] + m[r + 2] * p[2] + m[r + 3]) : p); }));
  return { w: v.width, h: v.height, card: box('orientationbar'), bar: box('overhangbar'), bed: box('printbedbar'), thin: box('thicknessbar'), note: box('example-note'),
    unreachable: hidden('#overhangbar button, #printbedbar button, #printbedbar select'),
    model: { l: Math.min(...pts.map((q) => q[0])) - v.left, r: Math.max(...pts.map((q) => q[0])) - v.left, t: Math.min(...pts.map((q) => q[1])) - v.top, b: Math.max(...pts.map((q) => q[1])) - v.top } };
})()'''


def run_layout(p):
    """The card with other bars, a dialog and windows between the usual sizes; and a row pressed while Animate plays."""
    press = lambda s: p.js(f'document.querySelector({json.dumps(s)}).click()')
    look = lambda: p.js(LAYOUT)
    p.goto('index.html?orientation=1')
    p.wait('window.corecadReady && window.corecad && ' + BUILT, timeout=60)
    p.js('window.__loops = []; window.addEventListener("error", (e) => window.__loops.push(e.message))')

    def size(w, h, mobile=True):
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=mobile)
        p.wait(f'innerWidth === {w} && innerHeight === {h}')
        time.sleep(.25)

    def is_open(on=True):
        if p.js('!!corecad.overhang?.orientations') != on:
            press('#orientation-toggle')
        time.sleep(.25)

    def clear(g, tag):
        c, m = g['card'], g['model']
        assert m['t'] >= g['bar']['b'] and (m['l'] >= c['r'] or m['t'] >= c['b']) and m['b'] <= g['h'] and (not g['bed'] or m['l'] >= g['bed']['r'] or m['b'] <= g['bed']['t']), (tag, 'the model stands clear', g)

    # low windows beside the tree, with Section open
    for w in (844, 800, 770):
        size(w, 390)
        press('#overhangs')
        is_open()
        g = look()
        assert g['bar']['b'] - g['bar']['t'] <= 48 and not g['unreachable'], (w, 'one row', g)
        clear(g, w)
        p.screenshot(ROOT / '.scratch' / f'e2e_orientation_low_{w}.png')
        press('#printbed')
        time.sleep(.3)
        g = look()
        clear(g, (w, 'print bed'))
        assert not g['unreachable'] and g['card']['b'] <= g['bed']['t'], (w, g)
        p.screenshot(ROOT / '.scratch' / f'e2e_orientation_bed_{w}.png')
        press('#thickness')
        time.sleep(.3)
        g = look()
        # no room for all: the card lies over Thin walls, and closing either gives the other back
        assert not g['unreachable'] and g['card']['b'] <= g['bed']['t'], (w, g)
        if w >= 800:
            m, c = g['model'], g['card']
            assert m['l'] >= c['r'] and m['t'] >= g['thin']['b'] and (m['l'] >= g['bed']['r'] or m['b'] <= g['bed']['t']), (w, 'the model is beside them all', g)
            p.screenshot(ROOT / '.scratch' / f'e2e_orientation_all_{w}.png')
            for printer in ('180', 'custom', '256'): # a wider bar of Print bed
                p.js(f'(() => {{ const s = document.getElementById("printbed-printer"); s.value = "{printer}"; s.dispatchEvent(new Event("change", {{ bubbles: true }})); }})()')
                time.sleep(.3)
                clear(look(), (w, 'all, printer', printer))
        press('#thickness')
        time.sleep(.3)
        clear(look(), (w, 'print bed again, after Thin walls'))
        press('#thickness')
        time.sleep(.3)
        is_open(False)
        g = look()
        assert not g['card'] and not g['unreachable'] and g['thin']['b'] <= g['bed']['t'] and g['thin']['t'] >= g['bar']['b'], (w, g)
        press('#thickness')
        # with Joints too only the rows are left, clear of Print bed
        p.js('document.getElementById("jointbar").hidden') and press('#joints')
        is_open()
        g = look()
        assert not g['unreachable'] and g['card']['b'] <= g['bed']['t'] and g['card']['b'] - g['card']['t'] >= 24, (w, 'Joints', g)
        # with Explode as well there is no room for it, and its button says so; it comes back by itself
        press('#explode')
        time.sleep(.3)
        g = look()
        assert not g['card'] and not g['unreachable'] and p.js('document.getElementById("orientation-toggle").disabled'), (w, 'Explode', g)
        press('#explode')
        time.sleep(.3)
        assert look()['card'] and not p.js('document.getElementById("orientation-toggle").disabled'), (w, 'the card is back')
        press('#joints')
        for s in ('#printbed', '#overhangs'):
            press(s)
        time.sleep(.2)

    # without the card nothing is less free than before it: the bar is one row between a phone and the tree too
    for w, h in ((568, 390), (610, 450), (740, 390)):
        size(w, h)
        press('#overhangs')
        is_open(False)
        g = look()
        assert g['bar']['b'] - g['bar']['t'] <= 48 and g['model']['t'] >= g['bar']['b'], (w, h, g)
        press('#printbed')
        time.sleep(.3)
        g = look()
        assert h < 440 or g['model']['t'] >= g['bed']['b'], (w, h, 'print bed', g)
        press('#printbed')
        press('#overhangs')
        time.sleep(.2)

    # a phone with every check of these on: the card is shorter, and the model stands under it
    size(390, 844)
    for s in ('#overhangs', '#printbed', '#thickness'):
        press(s)
    for again in (False, True):
        if again:
            is_open(False)
        is_open()
        time.sleep(.2)
        g = look()
        assert not g['unreachable'] and g['model']['t'] >= max(g[k]['b'] for k in ('card', 'thin', 'bed') if g[k]['b'] < g['h'] - 12), (again, 'the model under the bars', g)
        assert g['model']['b'] - g['model']['t'] > 60, g
    p.screenshot(ROOT / '.scratch' / 'e2e_orientation_all_390.png')
    for s in ('#thickness', '#printbed', '#overhangs'):
        press(s)

    # the starter note gives way where the window is not high enough, and comes back
    press('#overhangs')
    for w, h, away in ((900, 580, True), (761, 650, True), (1001, 620, True), (1440, 900, False)):
        size(w, h, False)
        is_open(False)
        assert look()['note'], (w, h, 'the note shows without the card')
        is_open()
        g = look()
        assert (g['note'] is None) == away and (away or g['note']['t'] >= g['card']['b']), (w, h, g)
    step_ok = 'low windows, Print bed and Thin walls, the starter note'

    # a dialog: the card makes room for it, and comes back
    rod = p.js('corecad.doc.parts.find((x) => x.name === "Rod").id')
    for w, h, mobile in ((390, 844, True), (844, 390, True), (761, 600, False), (1001, 700, False), (1440, 900, False)):
        size(w, h, mobile)
        is_open()
        p.js(f'document.querySelector(\'[data-part="{rod}"]\').click()')
        time.sleep(.1)
        p.js('document.activeElement?.blur()')
        p.key('m')
        p.wait('!document.getElementById("panel").hidden', timeout=5)
        time.sleep(.2)
        g = look()
        p.screenshot(ROOT / '.scratch' / f'e2e_orientation_panel_{w}.png')
        if w > 1000:
            assert g['card'] and not g['unreachable'], (w, g)
        else:
            assert not g['card'] and (w < 561 or not g['unreachable']), (w, g)
        p.js('[...document.querySelectorAll("#panel button")].find((b) => b.textContent.trim() === "Cancel").click()')
        time.sleep(.3)
        assert look()['card'], (w, 'the card is back')

    # a row that is pressed while Animate plays stays where it is until it is let go of
    size(1440, 900, False)
    press('#overhangbar [data-overhang-axis="+Z"]')
    if p.js('document.getElementById("jointbar").hidden'):
        press('#joints')
    order = lambda: p.js('[...document.querySelectorAll("#orientation-list [data-orientation]")].map((r) => r.dataset.orientation)')
    start = order()
    press('#joint-play')
    row = '#orientation-list [data-orientation="-Y"]'
    x, y = p.js(f'(() => {{ const r = document.querySelector({json.dumps(row)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }})()')
    p.call('Input.dispatchMouseEvent', type='mousePressed', x=x, y=y, button='left', clickCount=1)
    held, ranks = order(), set()
    for _ in range(12):
        time.sleep(.2)
        p.key('Shift') # another key let go of is not the row let go of
        ranks.add(tuple(p.js('corecad.overhang.orientations.map((r) => r.axis)')))
        assert order() == held, 'the rows stay while one is pressed'
    assert len(ranks) > 1, ('the ranking changed meanwhile, or this tests nothing', start, ranks)
    p.call('Input.dispatchMouseEvent', type='mouseReleased', x=x, y=y, button='left', clickCount=1)
    time.sleep(.3)
    assert p.js('corecad.looking.overhang.axis') == '-Y', 'the click counts'
    press('#joint-play')
    time.sleep(.2)
    assert order() == p.js('corecad.overhang.orientations.map((r) => r.axis)'), 'the order is right again'
    assert not p.js('window.__loops'), p.js('window.__loops')
    print('PASS the card in ' + step_ok + ', beside a dialog, and pressed while Animate plays')

    # the size is the one Print bed measures: 180.01 mm is too much for 180
    r = p.js('corecad.run("new_document", { name: "Fit" })')
    assert r['ok'], r
    pid = p.js('corecad.run("add_part", {})')['result']['part']['id']
    sk = p.js(f'corecad.run("add_sketch", {{ plane: "XY", part: "{pid}" }})')['result']['id']
    p.js(f'corecad.run("add_to_sketch", {{ sketch: "{sk}", shapes: [{{ type: "circle", center: [0, 0], diameter: 180.01 }}] }})')
    p.js(f'corecad.run("extrude", {{ sketch: "{sk}", distance: 30 }})')
    p.wait('corecad.settled', timeout=30)
    press('#printbed')
    p.js('''(() => { const s = document.getElementById('printbed-printer'); s.value = '180'; s.dispatchEvent(new Event('change', { bubbles: true })); })()''')
    r = p.js('corecad.run("recommend_orientation", {})')['result']['orientations']
    up = next(x for x in r if x['up'] == '+Z')
    assert up['footprint_mm'] == [180.01, 180.01] and up['fits_print_bed'] is False and p.js('document.getElementById("printbed-fit").textContent').startswith('Exceeds'), up
    print('PASS the size and the fit are those of Print bed')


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

    # ---- Angle slider (30 deg -> 70 deg) and print axis switching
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
    for ax in ('-Z', '+X', '-X', '+Y', '-Y'):
        p.click(f'#overhangbar [data-overhang-axis="{ax}"]')
        time.sleep(0.15)
        assert p.js('corecad.looking.overhang.axis') == ax
        assert p.js(f'document.querySelector("#overhangbar [data-overhang-axis=\\"{ax}\\"]").getAttribute("aria-pressed")') == 'true'
        areas_by_axis[ax] = p.js('corecad.overhang.overhangAreaMm2')
    assert len(set(round(v, 1) for v in areas_by_axis.values())) >= 3, ('switching print axis changes overhangs', areas_by_axis)
    p.click('#overhangbar [data-overhang-axis="+Z"]')
    time.sleep(0.15)
    step('Angle slider (30-70 deg) and print direction (all six) update live')

    # ---- Best orientation: closed at first, then the six directions with the numbers Overhangs gives for each
    rows = lambda: p.js('''[...document.querySelectorAll('#orientation-list [data-orientation]')].map((r) => ({
      axis: r.dataset.orientation, on: r.getAttribute('aria-pressed') === 'true', says: r.getAttribute('aria-label'),
      best: !r.querySelector('.orientation-best').hidden, big: !r.querySelector('.orientation-big').hidden,
      overhang: r.querySelector('[data-is=overhang]').textContent, contact: r.querySelector('[data-is=contact]').textContent }))''')
    ranked = lambda: p.js('corecad.overhang.orientations')
    assert not shown('#orientationbar') and ranked() is None
    assert p.js('document.getElementById("orientation-toggle").getAttribute("aria-expanded")') == 'false'
    camera = p.js('JSON.stringify(corecad.looking.camera)')
    p.click('#orientation-toggle')
    p.wait('!document.getElementById("orientationbar").hidden', timeout=5)
    assert p.js('document.getElementById("orientation-toggle").getAttribute("aria-expanded")') == 'true'
    got, listed = ranked(), rows()
    assert len(listed) == 6 and [r['axis'] for r in listed] == [r['axis'] for r in got], (listed, got)
    assert [r['best'] for r in listed] == [True] + [False] * 5 and not any(r['big'] for r in listed), listed
    assert [r['axis'] for r in listed if r['on']] == ['+Z'], listed
    for r in got:
        assert abs(r['overhangAreaMm2'] - areas_by_axis[r['axis']]) < .1, (r, areas_by_axis)
    areas = [r['overhangAreaMm2'] for r in got]
    assert all(b > a - 5.001 for a, b in zip(areas, areas[1:])), ('least overhang first', areas)
    # a row turns the check that way, the keyboard too, and the list stays with the focus where it was
    best = listed[0]['axis']
    p.click(f'#orientation-list [data-orientation="{best}"]')
    time.sleep(.15)
    assert p.js('corecad.looking.overhang') == {'angle': 45, 'axis': best} and [r['axis'] for r in rows() if r['on']] == [best]
    assert text('#overhang-text') == listed[0]['overhang'], (text('#overhang-text'), listed[0])
    assert p.js(f'document.querySelector("#overhangbar [data-overhang-axis=\\"{best}\\"]").getAttribute("aria-pressed")') == 'true'
    p.js('document.querySelector("#orientation-list").children[1].focus()')
    second = p.js('document.activeElement.dataset.orientation')
    for kind in ('keyDown', 'keyUp'):
        p.call('Input.dispatchKeyEvent', type=kind, key='Enter', code='Enter', windowsVirtualKeyCode=13, **({'text': '\r'} if kind == 'keyDown' else {}))
    time.sleep(.15)
    assert p.js('corecad.looking.overhang.axis') == second and p.js('document.activeElement.dataset.orientation') == second
    # the slider ranks anew, and the focused row keeps the focus wherever it goes
    set_angle(70)
    at70 = ranked()
    assert all(r['overhangAreaMm2'] <= areas_by_axis[r['axis']] + .1 for r in at70) and [r['axis'] for r in rows()] == [r['axis'] for r in at70], at70
    assert p.js('document.activeElement.dataset.orientation') == second
    set_angle(45)
    # an open Print bed says which directions are too big for it
    p.click('#printbed')
    p.wait('!document.getElementById("printbedbar").hidden', timeout=5)
    p.js('''(() => { const s = document.getElementById('printbed-printer'); s.value = '180'; s.dispatchEvent(new Event('change', { bubbles: true })); })()''')
    time.sleep(.2)
    assert all(r['big'] and 'too big for the print bed' in r['says'] for r in rows()), ('211 mm is more than 180 whichever way', rows())
    p.js('''(() => { const s = document.getElementById('printbed-printer'); s.value = '256'; s.dispatchEvent(new Event('change', { bubbles: true })); })()''')
    time.sleep(.2)
    assert not any(r['big'] for r in rows()), rows()
    p.click('#printbedbar [data-action="printbed-off"]')
    p.wait('document.getElementById("printbedbar").hidden', timeout=5)
    assert [r['fits'] for r in ranked()] == [None] * 6
    assert p.js('JSON.stringify(corecad.looking.camera)') == camera, 'the list does not turn the camera'
    assert kept() == doc0 and p.js('document.getElementById("undo").disabled')
    p.click('#orientation-toggle')
    p.wait('document.getElementById("orientationbar").hidden', timeout=5)
    p.click('#overhangbar [data-overhang-axis="+Z"]')
    time.sleep(.1)
    step('Best orientation ranks the six directions, turns the check by click and Enter, follows the angle and the print bed')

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
        # with the list open: clear of the other bars, the starter note and the model's own room, every row can be reached
        p.js('document.getElementById("toast").hidden = true')
        base = check['oBottom'] - check['oTop']
        assert base <= (48 if width > 560 else 82), ('the bar is as low as before', tag, base)
        p.click('#orientation-toggle')
        p.wait('!document.getElementById("orientationbar").hidden', timeout=5)
        for theme in ('light', 'dark'):
            p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': theme}])
            time.sleep(.25)
            p.screenshot(ROOT / '.scratch' / f'e2e_orientation_{tag}_{theme}.png')
        card = p.js('''(() => {
          const v = document.getElementById('viewport').getBoundingClientRect(), box = (e) => { const r = e.getBoundingClientRect(); return r.height ? { l: r.left - v.left, r: r.right - v.left, t: r.top - v.top, b: r.bottom - v.top } : null; },
            c = document.getElementById('orientationbar'), out = [];
          for (const row of document.querySelectorAll('#orientation-list button')) {
            row.scrollIntoView({ block: 'nearest' });
            const r = row.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            if (hit?.closest('button') !== row || [...row.children].some((x) => x.scrollWidth > x.clientWidth + 1)) out.push(row.dataset.orientation);
          }
          const pts = corecad.pickBodies.flatMap(({ bbox: b, matrix: m }) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const p = [b[i & 1][0], b[(i >> 1) & 1][1], b[i >> 2][2]]; return corecad.screen(m ? [0, 4, 8].map((r) => m[r] * p[0] + m[r + 1] * p[1] + m[r + 2] * p[2] + m[r + 3]) : p); })),
            n = document.getElementById('example-note');
          return { out, card: box(c), bar: box(document.getElementById('overhangbar')), note: box(n), h: v.height, w: v.width,
            overhang: parseFloat(getComputedStyle(document.getElementById('viewport')).getPropertyValue('--overhang')),
            context: document.getElementById('context-note').offsetTop,
            model: { l: Math.min(...pts.map((q) => q[0])) - v.left, t: Math.min(...pts.map((q) => q[1])) - v.top, b: Math.max(...pts.map((q) => q[1])) - v.top } };
        })()''')
        c = card['card']
        assert not card['out'] and c['t'] >= card['bar']['b'] and c['b'] <= card['h'] and c['r'] <= card['w'], (tag, card)
        assert abs(card['overhang'] - (c['b'] + 8 - card['bar']['t'])) < 1.5 and card['context'] >= c['b'], (tag, 'what stands under it follows', card)
        assert not card['note'] or card['note']['t'] >= c['b'] or card['note']['l'] >= c['r'], (tag, 'clear of the starter note', card)
        if mobile:
            assert card['model']['t'] >= c['b'] or (card['model']['l'] >= c['r'] and card['model']['t'] >= card['bar']['b']), (tag, 'the model is framed clear of the list', card)
            assert card['model']['b'] <= card['h'], (tag, card)
        p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'light'}])
        p.click('#orientation-toggle')
        p.wait('document.getElementById("orientationbar").hidden', timeout=5)
    p.call('Emulation.clearDeviceMetricsOverride')
    p.wait('innerWidth === 1400')
    p.click('[data-action="section-off"]')
    p.wait('document.getElementById("sectionbar").hidden', timeout=5)
    step('Responsive layout with Section + Overhangs + example note clean at 1440x900, 844x390 and 390x844')

    # ---- Off button + clean auto-resets: Sketch, Drawing, and switching project
    p.click('#orientation-toggle')
    p.wait('!document.getElementById("orientationbar").hidden', timeout=5)
    # Animate moves the parts: the list follows, and is of the pose it stops in
    p.js('corecad.run("set_view", { view: "home" })')
    p.click('#joints')
    p.wait('!document.getElementById("jointbar").hidden', timeout=5)
    first = ranked()
    p.click('#joint-play')
    time.sleep(.9)
    p.click('#joint-play')
    time.sleep(.2)
    now, at = ranked(), p.js('corecad.overhang')
    assert now != first and abs(next(r for r in now if r['axis'] == at['axis'])['overhangAreaMm2'] - at['overhangAreaMm2']) < 1e-6, 'the list is of the pose Animate stopped in'
    p.click('#joints')
    p.js('corecad.stopAnimation?.()')
    time.sleep(.2)
    p.click('#overhangbar [data-action="overhang-off"]')
    p.wait('document.getElementById("overhangbar").hidden && document.getElementById("orientationbar").hidden', timeout=5)
    assert p.js('getComputedStyle(document.getElementById("viewport")).getPropertyValue("--overhang")') == '0px'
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
    # Best orientation is closed again after Off, and agrees with recommend_orientation
    assert not shown('#orientationbar')
    rec = call('recommend_orientation')
    assert rec['recommended'][1] == 'Y' and rec['orientations'][0]['overhang_area_mm2'] < 1e-3 and 'shown' not in rec, rec
    assert not shown('#orientationbar'), 'asking does not change the view'
    rec = call('recommend_orientation', angle_deg=50, show=True)
    assert rec['shown'] and shown('#orientationbar') and p.js('corecad.looking.overhang') == {'angle': 50, 'axis': rec['recommended']}, rec
    assert [r['up'] for r in rec['orientations']] == [r['axis'] for r in rows()]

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
    for name, part in (('main', run), ('layout', run_layout)):
        if '--part' in sys.argv and name not in sys.argv:
            continue
        with Browser(size=(1400, 900)) as b: # a fresh one: the page keeps its last project
            part(b.page)
            errors = b.page.errors()
            assert not errors, f'console errors: {errors}'
    print('ALL OVERHANG E2E PASSED')


if __name__ == '__main__':
    main()
