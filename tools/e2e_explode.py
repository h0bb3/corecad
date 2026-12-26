"""Exploded view (Explode) with 0-100% slider for multi-part models (t1210; src/view/explode.js, src/app.js).

Run with: python tools/e2e_explode.py. Exercises Explode on the example engine: viewbar toggle, 0-100% slider,
Whole button, clicking and measuring an exploded part, PNG export vs unchanged STL/document/Undo, automatic reset
on Show alone / sketch / new project, single-part hiding, and layout at 1440x900, 844x390 and 390x844.
"""
import base64
import json
import struct
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

BUILT = '!corecad.busy && corecad.build && corecad.build.bodies.length === 8'


def stl_bounds(raw):
    """Computes [lo, hi] bounding box of a binary STL byte string."""
    n = struct.unpack_from('<I', raw, 80)[0]
    lo = [float('inf')] * 3
    hi = [float('-inf')] * 3
    off = 84
    for _ in range(n):
        off += 12  # normal
        for _ in range(3):
            x, y, z = struct.unpack_from('<3f', raw, off)
            off += 12
            for i, v in enumerate((x, y, z)):
                if v < lo[i]:
                    lo[i] = v
                if v > hi[i]:
                    hi[i] = v
        off += 2  # attribute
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

    def set_slider(val):
        p.js(f'''(() => {{
          const s = document.getElementById('explode-slider');
          s.value = String({val});
          s.dispatchEvent(new Event('input', {{ bubbles: true }}));
        }})()''')
        time.sleep(0.15)

    def scene_by_part():
        return {b['part']: b for b in p.js('corecad.scene')}

    def shift_of(before, after, pid):
        m0, m1 = before[pid]['matrix'], after[pid]['matrix']
        return [m1[3] - m0[3], m1[7] - m0[7], m1[11] - m0[11]]

    def dist3(v):
        return (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) ** 0.5

    parts = lambda: {x['name']: x['id'] for x in p.js('corecad.doc.parts')}
    kept = lambda: p.js('JSON.stringify([corecad.doc.parts, corecad.doc.features, corecad.doc.bodies])')
    shown = lambda s: p.js(f'!document.querySelector({json.dumps(s)}).hidden')
    text = lambda s: p.js(f'document.querySelector({json.dumps(s)}).textContent.trim()')

    # ---- Open example engine (8 bodies, 6 top-level parts)
    p.goto('index.html?explode=1')
    p.wait('window.corecadReady && window.corecad && ' + BUILT, timeout=120)
    settle()

    o = parts()
    assert shown('#explode'), 'Explode button visible on multi-part engine'
    assert not p.js('document.getElementById("explode").classList.contains("on")')
    assert not shown('#explodebar')
    assert 'explode' not in p.js('corecad.looking')

    doc0 = kept()
    metrics0 = text('#metrics')
    base_scene = scene_by_part()
    stl_whole = base64.b64decode(call('export', format='stl')['base64'])
    png_whole = call('screenshot')['png']

    # ---- Turn Explode on (starts at 50%) at desktop 1440x900 so framing check matches desktop viewport
    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=900, deviceScaleFactor=1, mobile=False)
    p.wait('innerWidth === 1440 && innerHeight === 900')
    time.sleep(0.15)
    p.click('#explode')
    p.wait('!document.getElementById("explodebar").hidden', timeout=5)
    time.sleep(0.2)
    assert p.js('document.getElementById("explode").classList.contains("on")')
    assert p.js('document.getElementById("explode-slider").value') == '50'
    assert text('#explode-pct') == '50%'
    assert p.js('corecad.looking.explode') == 50
    assert kept() == doc0, 'document untouched by Explode'
    assert text('#metrics') == metrics0, 'status metrics stay un-exploded physical mass/volume'
    assert p.js('document.getElementById("undo").disabled'), 'no Undo entry added by Explode'

    scene50 = scene_by_part()
    spark_50 = shift_of(base_scene, scene50, o['Spark plug'])
    base_50 = shift_of(base_scene, scene50, o['Base'])
    crank_50 = shift_of(base_scene, scene50, o['Crankshaft'])
    fly_50 = shift_of(base_scene, scene50, o['Flywheel'])
    piston_50 = shift_of(base_scene, scene50, o['Piston'])
    rod_50 = shift_of(base_scene, scene50, o['Rod'])

    assert spark_50[2] > 15, ('Spark plug moves up along +Z', spark_50)
    assert base_50[2] < -15, ('Base moves down along -Z', base_50)
    assert dist3([crank_50[i] - fly_50[i] for i in range(3)]) < 1e-6, ('Flywheel moves with Crankshaft', crank_50, fly_50)
    assert dist3([piston_50[i] - rod_50[i] for i in range(3)]) < 1e-6, ('Rod moves with Piston', piston_50, rod_50)

    # Desktop 1440x900 light + dark screenshots at 50% (with Section off for a crisp full exploded view too)
    p.screenshot(ROOT / '.scratch' / 'e2e_explode_desktop_section_50.png')
    p.click('[data-action="section-off"]')
    p.wait('document.getElementById("sectionbar").hidden', timeout=5)
    time.sleep(0.2)
    p.screenshot(ROOT / '.scratch' / 'e2e_explode_desktop_50.png')
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'dark'}])
    time.sleep(0.15)
    p.screenshot(ROOT / '.scratch' / 'e2e_explode_dark_50.png')
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'light'}])
    time.sleep(0.15)
    step('Explode turns on at 50%, separates top-level parts cleanly, keeps children together, leaves doc/Undo/metrics intact')

    # ---- Slider 100% (stays inside 1440x900 viewport without clipping) and 0%
    set_slider(100)
    assert text('#explode-pct') == '100%' and p.js('corecad.looking.explode') == 100
    scene100 = scene_by_part()
    spark_100 = shift_of(base_scene, scene100, o['Spark plug'])
    assert abs(spark_100[2] - spark_50[2] * 2) < 1e-4, ('linear scaling at 100%', spark_50, spark_100)
    vp_rect = p.rect('#viewport')
    corners = p.js('''corecad.pickBodies.flatMap((b) => [0,1,2,3,4,5,6,7].map((i) => {
      const q = [0,1,2].map((k) => b.bbox[(i >> k) & 1][k]), m = b.matrix;
      return corecad.screen(m ? [0,1,2].map((r) => m[4*r]*q[0] + m[4*r+1]*q[1] + m[4*r+2]*q[2] + m[4*r+3]) : q);
    }))''')
    xs, ys = [q[0] for q in corners], [q[1] for q in corners]
    assert min(xs) >= vp_rect[0] and max(xs) <= vp_rect[0] + vp_rect[2] and min(ys) >= vp_rect[1] and max(ys) <= vp_rect[1] + vp_rect[3], (
        'all exploded parts stay inside 1440x900 viewport at 100%', vp_rect, (min(xs), max(xs), min(ys), max(ys))
    )
    p.screenshot(ROOT / '.scratch' / 'e2e_explode_desktop_100.png')

    # Dimensions without selected part reports true assembled overall height (~226.4, not exploded ~529)
    p.click('#dimensions')
    p.wait('document.getElementById("dimensions").classList.contains("on")', timeout=5)
    time.sleep(0.15)
    nums = [n['text'] for n in p.js('corecad.numbers')]
    z_dim = next((t for t in nums if t.startswith('Z ')), None)
    assert z_dim is not None, ('overall Z dimension shown', nums)
    z_val = float(z_dim.split()[1])
    assert 200 < z_val < 260, ('overall Z reports true assembled height, not exploded height', z_dim, nums)
    p.click('#dimensions')
    p.wait('!document.getElementById("dimensions").classList.contains("on")', timeout=5)

    # Clicking Base at 100% Explode returns true assembled coordinates in get_selection (not shifted Z)
    base_pt = p.js(f'''(() => {{
      const b = corecad.pickBodies.find((x) => x.part === {json.dumps(o["Base"])});
      const c = [(b.bbox[0][0] + b.bbox[1][0]) / 2, (b.bbox[0][1] + b.bbox[1][1]) / 2, b.bbox[1][2]];
      const m = b.matrix;
      return corecad.screen([0,1,2].map((r) => m[4*r]*c[0] + m[4*r+1]*c[1] + m[4*r+2]*c[2] + m[4*r+3]));
    }})()''')
    p.click(base_pt[0], base_pt[1])
    time.sleep(0.2)
    sel_api = call('get_selection')['selected']
    assert sel_api and sel_api[0]['part'] == o['Base'], sel_api
    base_z_lo, base_z_hi = base_scene[o['Base']]['bbox'][0][2], base_scene[o['Base']]['bbox'][1][2]
    assert base_z_lo - 1 <= sel_api[0]['point'][2] <= base_z_hi + 1, (
        'get_selection reports true assembled point Z, not exploded Z', sel_api[0]['point'], (base_z_lo, base_z_hi)
    )
    p.key('Escape')
    time.sleep(0.1)

    set_slider(0)
    assert shown('#explodebar') and text('#explode-pct') == '0%' and p.js('corecad.looking.explode') == 0
    scene0 = scene_by_part()
    for pid in o.values():
        assert dist3(shift_of(base_scene, scene0, pid)) < 1e-6, ('0% returns every part to assembled spot', pid)
    step('slider 0-100% scales linearly, stays framed at 100%, keeps Dimensions & get_selection true, and restores at 0%')

    # ---- Clicking & measuring an exploded part in the 3D view + PNG export vs STL export
    set_slider(60)
    # Find a visible screen point of the exploded Spark plug (its world center at 60%)
    spark_pt = p.js(f'''(() => {{
      const b = corecad.pickBodies.find((x) => x.part === {json.dumps(o["Spark plug"])});
      const c = [0, 1, 2].map((i) => (b.bbox[0][i] + b.bbox[1][i]) / 2);
      const m = b.matrix;
      const w = [0, 1, 2].map((r) => m[4*r]*c[0] + m[4*r+1]*c[1] + m[4*r+2]*c[2] + m[4*r+3]);
      return corecad.screen(w);
    }})()''')
    p.move(spark_pt[0], spark_pt[1])
    time.sleep(0.45)
    p.click(spark_pt[0], spark_pt[1])
    time.sleep(0.25)
    sel = p.js('corecad.selection')
    assert sel and p.js(f'corecad.pickBodies.find(b => b.id === {json.dumps(sel[0]["body"])}).part') == o['Spark plug'], (
        'clicking exploded Spark plug selects it', sel, spark_pt
    )
    note = text('#context-note')
    assert 'mm' in note, ('selection measurement works in exploded view', note)

    # Export -> PNG via UI modal captures exploded view (different from assembled PNG)
    p.click('[data-action="export-menu"]')
    p.wait('!!document.querySelector("#modal-root [data-modal=png]")', timeout=5)
    p.js('window.__lastExport = null')
    p.click('#modal-root [data-modal=png]')
    p.wait('window.__lastExport && window.__lastExport.format === "png"', timeout=20)
    exp_png = p.js('window.__lastExport')
    assert exp_png['size'] > 1000 and exp_png['width'] > 100 and exp_png['height'] > 100, exp_png
    png_exploded = call('screenshot')['png']
    assert png_exploded != png_whole, 'exploded PNG differs from assembled PNG'

    # STL export while Explode is ON matches assembled STL bounds exactly
    stl_exploded = base64.b64decode(call('export', format='stl')['base64'])
    lo0, hi0 = stl_bounds(stl_whole)
    lo1, hi1 = stl_bounds(stl_exploded)
    assert all(abs(lo0[i] - lo1[i]) < 1e-3 and abs(hi0[i] - hi1[i]) < 1e-3 for i in range(3)), (
        'STL export unaffected by Explode', lo0, hi0, lo1, hi1
    )
    assert kept() == doc0 and p.js('document.getElementById("undo").disabled')
    step('clicking & measuring an exploded part works, Export PNG captures exploded view, STL & doc/Undo untouched')

    # ---- Whole button closes Explode cleanly
    p.click('#explodebar [data-action="explode-off"]')
    p.wait('document.getElementById("explodebar").hidden', timeout=5)
    assert not p.js('document.getElementById("explode").classList.contains("on")')
    assert 'explode' not in p.js('corecad.looking')
    scene_back = scene_by_part()
    for pid in o.values():
        assert dist3(shift_of(base_scene, scene_back, pid)) < 1e-6
    step('Whole closes Explode and restores exact assembled positions')

    # ---- Responsive layout with BOTH Section and Explode active on 1440x900, 844x390 and 390x844
    p.click('#section')
    p.wait('!document.getElementById("sectionbar").hidden', timeout=5)
    p.click('#explode')
    p.wait('!document.getElementById("explodebar").hidden', timeout=5)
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
          const e = document.getElementById('explodebar').getBoundingClientRect();
          const n = document.getElementById('example-note');
          const nr = n && !n.hidden ? n.getBoundingClientRect() : null;
          const v = document.getElementById('viewport').getBoundingClientRect();
          const bad = [...document.querySelectorAll('#explodebar button, #explodebar input')].filter((el) => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return r.left < 0 || r.right > innerWidth || r.bottom > innerHeight || hit !== el;
          }).map((el) => el.id || el.textContent.trim());
          return {
            bad,
            sectionOverExplode: s.bottom > e.top + 0.5,
            explodeOverNote: nr ? e.bottom > nr.top + 0.5 : false,
            explodeOut: e.right > innerWidth + 0.5 || e.bottom > v.bottom + 0.5,
            sBottom: Math.round(s.bottom), eTop: Math.round(e.top), eBottom: Math.round(e.bottom),
            nTop: nr ? Math.round(nr.top) : null,
          };
        })()''')
        assert not check['bad'] and not check['sectionOverExplode'] and not check['explodeOverNote'] and not check['explodeOut'], (tag, check)
        p.screenshot(ROOT / '.scratch' / f'e2e_explode_{tag}.png')
    p.call('Emulation.clearDeviceMetricsOverride')
    p.wait('innerWidth === 1400')
    step('layout with Section + Explode + example note has no overlap or overflow at 1440x900, 844x390 and 390x844')

    # ---- Auto-resets: Show alone, Sketch, and switching to a new (0/1/2 part) project
    # 1. Show alone resets Explode and hides Explode button while alone
    p.js(f'''(() => {{
      const row = document.querySelector('.part-row[data-part="{o["Piston"]}"] .tree-name');
      row.scrollIntoView({{ block: 'center' }});
      row.click();
    }})()''')
    p.wait('!!document.querySelector("#browser-actions [data-action=alone]")', timeout=5)
    p.click('#browser-actions [data-action="alone"]')
    p.wait('!document.getElementById("alonebar").hidden', timeout=5)
    assert not shown('#explodebar') and not shown('#explode') and 'explode' not in p.js('corecad.looking')
    p.click('#alonebar [data-action="alone-off"]')
    p.wait('document.getElementById("alonebar").hidden', timeout=5)
    assert shown('#explode') and not shown('#explodebar')

    # 2. Opening a sketch resets Explode cleanly
    p.click('#explode')
    p.wait('!document.getElementById("explodebar").hidden', timeout=5)
    p.click('[data-action="sketch"]')
    p.wait('!!document.querySelector("#panel [data-plane=XY]")', timeout=5)
    p.click('#panel [data-plane="XY"]')
    p.wait('document.getElementById("mode-pill").textContent.trim() === "SKETCH"', timeout=10)
    assert not shown('#explodebar') and 'explode' not in p.js('corecad.looking')
    p.click('[data-action="discard-sketch"]')
    p.wait('document.getElementById("mode-pill").textContent.trim() === "MODEL"', timeout=10)
    assert not shown('#explodebar') and shown('#explode')

    # 3. Switching project resets Explode; 0 or 1 part hides Explode; 2 parts shows it
    p.click('#explode')
    p.wait('!document.getElementById("explodebar").hidden', timeout=5)
    call('new_document', name='SinglePartTest')
    settle()
    assert not shown('#explodebar') and not shown('#explode') and 'explode' not in p.js('corecad.looking')

    def add_box(x):
        pid = call('add_part')['part']['id']
        s = call('add_sketch', plane='XY', part=pid)
        call('add_to_sketch', sketch=s['id'], shapes=[dict(type='rectangle', center=[x, 0], width=20, height=20)])
        call('extrude', sketch=s['id'], distance=15)
        settle()
        return pid

    p1 = add_box(-15)
    assert not shown('#explode'), '1-part model hides Explode button'
    p2 = add_box(15)
    assert shown('#explode'), '2-part model shows Explode button'
    # Boxes are 20x20x15 at x=[-25,-5] and x=[5,25], so true gap between inner faces is exactly 10 mm
    p.click('#explode')
    p.wait('!document.getElementById("explodebar").hidden', timeout=5)
    s2 = scene_by_part()
    assert s2[p1]['matrix'][3] < -1 and s2[p2]['matrix'][3] > 1, ('2-part model separates along X', s2[p1]['matrix'], s2[p2]['matrix'])

    # Measure between two exploded parts: true distance (10 mm), never inflated by explode
    def face_screen(pid, local_pt):
        return p.js(f'''(() => {{
          const b = corecad.pickBodies.find((x) => x.part === {json.dumps(pid)});
          const m = b.matrix, q = {json.dumps(local_pt)};
          return corecad.screen([0,1,2].map((r) => m[4*r]*q[0] + m[4*r+1]*q[1] + m[4*r+2]*q[2] + m[4*r+3]));
        }})()''')

    call('set_view', view='home')
    time.sleep(0.15)
    f1 = face_screen(p1, [-5, 0, 7.5])   # +X inner face of box 1
    f2 = face_screen(p2, [5, 0, 7.5])    # -X inner face of box 2 (not visible from home? Use top faces or front edges!)
    # Use top faces of both boxes (centers at [-15,0,15] and [15,0,15], parallel faces 0 mm apart in Z, or +Y/-Y?
    # Even better: front-top edges along Y at x=-5 and x=5 -> both clearly visible from isometric home, 10 mm apart!)
    top1 = face_screen(p1, [-15, 0, 15])
    top2 = face_screen(p2, [15, 0, 15])
    e1 = face_screen(p1, [-5, 0, 15])
    e2 = face_screen(p2, [5, 0, 15])
    p.click(e1[0], e1[1])
    time.sleep(0.15)
    p.click(e2[0], e2[1], modifiers=8)
    time.sleep(0.2)
    between_note = text('#context-note')
    assert '10 mm' in between_note, ('distance between two exploded parts reports true 10 mm gap', between_note)
    between_nums = [n['text'] for n in p.js('corecad.numbers')]
    assert '10 mm' in between_nums, ('overlay label between exploded parts reports true 10 mm', between_nums)

    # Joint created from selected face/edge while exploded saves true assembled axis coordinates
    set_slider(100)
    e2_100 = face_screen(p2, [5, 0, 15])
    p.click(e2_100[0], e2_100[1])
    time.sleep(0.15)
    call('add_joint', part=p2, type='revolute', axis='selected')
    joint_at = p.js(f'corecad.doc.parts.find(x => x.id === {json.dumps(p2)}).joint.at')
    assert 4.5 <= joint_at[0] <= 25.5, ('add_joint axis:"selected" saves true assembled coords, not exploded', joint_at)
    call('undo')
    settle()

    # Note placed on exploded part saves true assembled world coordinates (and dialog hint shows them)
    top1_100 = face_screen(p1, [-15, 0, 15])
    p.click('[data-action="note"]')
    time.sleep(0.1)
    p.click(top1_100[0], top1_100[1])
    p.wait('!!document.getElementById("note-text")', timeout=5)
    p.js('document.getElementById("note-text").value = "Check top face"')
    p.click('#modal-root [data-modal="save"]')
    p.wait('!document.querySelector("#modal-root .modal")', timeout=5)
    note_world = p.js('corecad.doc.notes[0].target.world')
    assert -25.5 <= note_world[0] <= -4.5 and 14 <= note_world[2] <= 16, (
        'saved note target.world uses true assembled coords, not exploded', note_world
    )
    step('Explode resets cleanly on Show alone/sketch/project switch, hides for <2 parts, and keeps between-measure/joint/note true')


def main():
    with Browser(size=(1400, 900)) as b:
        run(b.page)
        errors = b.page.errors()
        assert not errors, f'console errors: {errors}'
    print('ALL EXPLODE E2E PASSED')


if __name__ == '__main__':
    main()
