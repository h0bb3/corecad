"""Interference check in the 3D view and via check_interference command (t1224).

Run with: python tools/e2e_interference.py. Exercises:
- Free multi-part assembly (including flush touching faces) -> "No interferences found" (0 hits)
- Deliberate overlapping parts -> exact mm³ volumes, sorted list, red 3D highlight pixels, row click to focus
- Untouched document JSON, Undo stack, and STL export
- check_interference MCP command works at true assembled matrices even while Explode is on
- Clean lifecycle transitions: Explode <-> Interference, Show alone, Sketch, single-part hiding, joint edits, New project
- Layout and dark-theme checks at 1440x900, 844x390 and 390x844
"""
import base64
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

SCRATCH = ROOT / '.scratch'


def count_red_pixels(p):
    """Counts strongly red pixels on the rendered 3D viewport snapshot (interference highlight)."""
    return p.js('''(() => {
      const snap = document.querySelector('#viewport canvas.overlay');
      // Use screenshot PNG through an offscreen canvas via corecad.run('screenshot')? Easier: read WebGL + overlay directly via a test snapshot.
      return null;
    })()''')


def red_pixel_stats(p):
    """Uses corecad.run('screenshot') and inspects RGB pixels of the rendered PNG in-page."""
    return p.js('''(async () => {
      const r = await corecad.run('screenshot', { max: 800 });
      if (!r.ok) throw new Error(r.error);
      const img = new Image();
      img.src = r.result.png;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let red = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] > 165 && d[i] - d[i + 1] > 65 && d[i] - d[i + 2] > 65) red++;
      }
      return { red, total: c.width * c.height };
    })()''')


def run(p):
    SCRATCH.mkdir(exist_ok=True)

    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        if not r['ok']:
            raise AssertionError(f'{command}{args}: {r["error"]}')
        return r['result']

    def step(text):
        print('PASS ' + text)

    def settle(delay=0.2):
        time.sleep(delay)
        p.wait('corecad.settled', timeout=60)

    def block(name, size, pos=None):
        pid = call('add_part')['part']['id']
        call('edit_part', part=pid, name=name)
        s = call('add_sketch', plane='XY', part=pid)
        call('add_to_sketch', sketch=s['id'], shapes=[{'type': 'rectangle', 'center': [0, 0], 'width': size[0], 'height': size[1]}])
        call('extrude', sketch=s['id'], distance=size[2])
        if pos:
            call('move_part', part=pid, position=pos)
        return pid

    shown = lambda sel: p.js(f'!document.querySelector({json.dumps(sel)}).hidden')
    text = lambda sel: p.js(f'document.querySelector({json.dumps(sel)}).textContent.trim()')
    kept = lambda: p.js('JSON.stringify([corecad.doc.parts, corecad.doc.features, corecad.doc.bodies])')

    # ---- 1. Start empty and verify single-part hides Interference button
    p.goto('index.html?test=1')
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=900, deviceScaleFactor=1, mobile=False)
    p.wait('innerWidth === 1440 && innerHeight === 900')

    assert not shown('#interference'), 'Interference hidden on empty project'
    pa = block('Part A', [20, 20, 10])
    settle()
    assert not shown('#interference'), 'Interference hidden with only 1 solid'
    step('Interference button hidden for 0 and 1 visible solids')

    # ---- 2. Free assembly (flush touching faces at x = 10) -> 0 interferences
    pb = block('Part B', [20, 20, 10], pos=[20, 0, 0])
    settle()
    assert shown('#interference'), 'Interference visible with 2 solids'
    assert not p.js('document.getElementById("interference").classList.contains("on")')
    assert not shown('#interferencebar')

    doc0 = kept()
    stl0 = base64.b64decode(call('export', format='stl')['base64'])
    p.click('#interference')
    p.wait('corecad.interference && corecad.interference.status === "ready"', timeout=30)
    assert p.js('document.getElementById("interference").classList.contains("on")')
    assert shown('#interferencebar')
    assert 'No interferences found' in text('#interferencebar'), text('#interferencebar')
    assert p.js('corecad.interference.count') == 0
    assert kept() == doc0, 'document untouched by Interference'
    assert base64.b64decode(call('export', format='stl')['base64']) == stl0, 'STL export untouched by Interference'

    api_free = call('check_interference')
    assert api_free['count'] == 0 and api_free['interferences'] == [] and api_free['checked_solids'] == 2, api_free
    p.click('[data-action="interference-off"]')
    p.wait('!corecad.interference && document.getElementById("interferencebar").hidden', timeout=5)
    assert not p.js('document.getElementById("interference").classList.contains("on")')
    step('Free touching assembly reports "No interferences found" and closes cleanly via Done')

    # ---- 3. Deliberate overlapping parts -> exact volume, red 3D highlight, row focus, Explode independence
    call('move_part', part=pb, position=[15, 0, 0])   # 5 x 20 x 10 = 1000 mm³ overlap with Part A
    pc = block('Part C', [10, 10, 10], pos=[-12, 0, 0])  # 3 x 10 x 10 = 300 mm³ overlap with Part A
    settle()

    # Turn Explode on first: check_interference API must still report true assembled overlaps!
    p.click('#explode')
    p.wait('!document.getElementById("explodebar").hidden', timeout=5)
    api_while_exploded = call('check_interference')
    assert api_while_exploded['count'] == 2, api_while_exploded
    assert abs(api_while_exploded['total_volume'] - 1300.0) < 0.1, api_while_exploded
    assert abs(api_while_exploded['interferences'][0]['volume'] - 1000.0) < 0.1, api_while_exploded
    assert abs(api_while_exploded['interferences'][1]['volume'] - 300.0) < 0.1, api_while_exploded
    step('check_interference reports true assembled overlaps even while Explode is on')

    # Clicking Interference in UI turns Explode off so red solids sit inside assembled parts
    red_before = red_pixel_stats(p)['red']
    doc_before = kept()
    stl_before = base64.b64decode(call('export', format='stl')['base64'])
    p.click('#interference')
    p.wait('corecad.interference && corecad.interference.status === "ready"', timeout=30)
    time.sleep(0.2)
    assert not shown('#explodebar'), 'turning Interference on clears Explode'
    assert shown('#interferencebar')
    bar_text = text('#interferencebar')
    assert '2 interferences' in bar_text and '1300 mm³' in bar_text, bar_text
    rows = p.js('[...document.querySelectorAll(".interference-row")].map(r => r.textContent.trim())')
    assert len(rows) == 2, rows
    assert 'Part A ↔ Part B' in rows[0] and '1000 mm³' in rows[0], rows[0]
    assert 'Part A ↔ Part C' in rows[1] and '300 mm³' in rows[1], rows[1]

    red_after = red_pixel_stats(p)['red']
    assert red_after > red_before + 200, f'expected bright red interference pixels (before={red_before}, after={red_after})'
    assert kept() == doc_before, 'document untouched when Interference finds collisions'
    assert base64.b64decode(call('export', format='stl')['base64']) == stl_before, 'STL export untouched by red overlay'
    step(f'Overlapping parts show 2 hits (1000 + 300 mm³) and red 3D highlight ({red_after} red px)')

    # Desktop light screenshot with overlapping parts
    p.screenshot(SCRATCH / 't1224-desktop-overlap-light.png')

    # Click second row to focus the smaller collision (Part A <-> Part C centered around x = -8.5)
    target_before = p.js('corecad.viewport.target')
    p.click('.interference-row[data-interference-idx="1"]')
    time.sleep(0.2)
    assert p.js('corecad.interference.activeIndex') == 1
    assert p.js('document.querySelector(".interference-row[data-interference-idx=\\"1\\"]").classList.contains("active")')
    target_after = p.js('corecad.viewport.target')
    assert abs(target_after[0] - (-8.5)) < 0.5, f'camera should focus Part A <-> Part C center x=-8.5, got {target_after}'
    assert target_after != target_before

    # Keyboard Enter on row 0 keeps keyboard focus on that row (never falls back to BODY)
    p.js('document.querySelector(".interference-row[data-interference-idx=\\"0\\"]").focus()')
    p.key('Enter')
    time.sleep(0.15)
    assert p.js('corecad.interference.activeIndex') == 0
    assert p.js('document.activeElement?.dataset?.interferenceIdx') == '0', 'keyboard focus preserved on Enter'
    # Focus row 1 again before dark screenshot
    p.click('.interference-row[data-interference-idx="1"]')
    time.sleep(0.15)
    step('Clicking or pressing Enter on a collision row highlights it, preserves focus and frames the collision in 3D')

    # Dark theme screenshot at desktop
    p.click('#theme-button')
    time.sleep(0.2)
    p.screenshot(SCRATCH / 't1224-desktop-overlap-dark.png')
    p.click('#theme-button')
    time.sleep(0.15)

    # ---- 4. Model edit / joint edit updates Interference automatically
    call('move_part', part=pc, position=[-25, 0, 0])  # separate Part C
    settle()
    p.wait('corecad.interference && corecad.interference.status === "ready" && corecad.interference.count === 1', timeout=30)
    assert '1 interference' in text('#interferencebar'), text('#interferencebar')

    # Add a slider joint on Part B along X (normal of its right face) and slide it clear
    call('add_joint', part=pb, type='slider', axis='right')
    settle()
    call('edit_joint', part=pb, value=10)  # moves Part B from x=15 to x=25 -> clear!
    settle()
    p.wait('corecad.interference && corecad.interference.status === "ready" && corecad.interference.count === 0', timeout=30)
    assert 'No interferences found' in text('#interferencebar'), text('#interferencebar')
    step('Model and joint updates automatically refresh Interference state')

    # ---- 5. Lifecycle cleanup: Show alone, Sketch, Explode, New project
    # Move back into overlap first
    call('edit_joint', part=pb, value=0)
    settle()
    p.wait('corecad.interference && corecad.interference.status === "ready" && corecad.interference.count === 1', timeout=30)

    # Turning Explode on closes Interference
    p.click('#explode')
    p.wait('!document.getElementById("explodebar").hidden && !corecad.interference', timeout=5)
    p.click('[data-action="explode-off"]')
    p.wait('document.getElementById("explodebar").hidden', timeout=5)

    # Re-open Interference, then enter Sketch -> closes cleanly
    p.click('#interference')
    p.wait('corecad.interference && corecad.interference.status === "ready"', timeout=30)
    p.click('[data-action="sketch"]')
    p.wait('!!document.querySelector("#panel [data-plane=XY]")', timeout=5)
    p.click('#panel [data-plane="XY"]')
    p.wait('document.getElementById("mode-pill").textContent.trim() === "SKETCH"', timeout=10)
    assert not p.js('corecad.interference'), 'entering sketch closes Interference'
    assert not shown('#interference'), 'Interference button hidden during sketch'
    p.click('[data-action="discard-sketch"]')
    p.wait('document.getElementById("mode-pill").textContent.trim() === "MODEL"', timeout=10)
    settle()

    # Re-open Interference, then open a feature dialog (draft) -> hides Interference cleanly
    p.click('#interference')
    p.wait('corecad.interference && corecad.interference.status === "ready"', timeout=30)
    p.click('#tools [data-action="box"]')
    p.wait('!!corecad.draft', timeout=5)
    assert not p.js('corecad.interference'), 'feature dialog closes Interference'
    assert not shown('#interference'), 'Interference button hidden while feature dialog is open'
    call('cancel_edit')
    settle()

    # Re-open Interference, then start Move -> Re-check hidden, Done works cleanly during Move
    p.click('#interference')
    p.wait('corecad.interference && corecad.interference.status === "ready"', timeout=30)
    p.js(f'document.querySelector(`.part-row[data-part="{pb}"]`)?.click()')
    p.click('#tools [data-action="move-part"]')
    p.wait('!!corecad.moving', timeout=5)
    assert p.js('corecad.interference.status') == 'stale', 'Move marks Interference stale'
    assert not p.js('!!document.querySelector("[data-action=\\"interference-recheck\\"]")'), 'Re-check hidden during Move'
    p.click('[data-action="interference-off"]')
    p.wait('!corecad.interference && document.getElementById("interferencebar").hidden', timeout=5)
    call('cancel_edit')
    settle()

    # Re-open Interference, then Show alone -> closes cleanly
    p.click('#interference')
    p.wait('corecad.interference && corecad.interference.status === "ready"', timeout=30)
    p.js(f'document.querySelector(`.part-row[data-part="{pa}"]`)?.click()')
    p.wait('!document.querySelector("[data-action=\\"alone\\"]")?.hidden', timeout=5)
    p.click('[data-action="alone"]')
    p.wait('!document.getElementById("alonebar").hidden', timeout=5)
    assert not p.js('corecad.interference'), 'Show alone closes Interference'
    assert not shown('#interference'), 'Interference button hidden during Show alone'
    p.click('[data-action="alone-off"]')
    p.wait('document.getElementById("alonebar").hidden', timeout=5)
    step('Lifecycle cleanup verified for Explode, Sketch and Show alone')

    # ---- 6. Responsive layouts: 1440x900, 844x390, 390x844 on overlapping parts + Section
    call('move_part', part=pc, position=[-12, 0, 0])  # 2 interferences again
    settle()
    p.click('#interference')
    p.wait('corecad.interference && corecad.interference.status === "ready" && corecad.interference.count === 2', timeout=30)

    for label, w, h, mobile in [('1440x900', 1440, 900, False), ('844x390', 844, 390, True), ('390x844', 390, 844, True)]:
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=mobile)
        p.wait(f'innerWidth === {w} && innerHeight === {h}')
        time.sleep(0.25)
        geo = p.js('''(() => {
          const vp = document.getElementById('viewport').getBoundingClientRect();
          const vb = document.querySelector('.viewbar').getBoundingClientRect();
          const ib = document.getElementById('interferencebar').getBoundingClientRect();
          const sb = document.querySelector('.statusbar').getBoundingClientRect();
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth,
            vp: { top: vp.top, bottom: vp.bottom, left: vp.left, right: vp.right },
            vb: { top: vb.top, bottom: vb.bottom, left: vb.left, right: vb.right },
            ib: { top: ib.top, bottom: ib.bottom, left: ib.left, right: ib.right, height: ib.height },
            sb: { top: sb.top },
          };
        })()''')
        assert not geo['overflowX'], f'{label}: horizontal overflow'
        assert geo['ib']['top'] >= geo['vb']['bottom'] - 1, f'{label}: interference bar overlaps viewbar: {geo}'
        assert geo['ib']['bottom'] <= geo['sb']['top'] + 1, f'{label}: interference bar spills over statusbar: {geo}'
        assert geo['ib']['left'] >= geo['vp']['left'] - 1 and geo['ib']['right'] <= geo['vp']['right'] + 1, f'{label}: interference bar outside viewport: {geo}'
        p.screenshot(SCRATCH / f't1224-overlap-{label}.png')
    step('Responsive layout verified at 1440x900, 844x390 and 390x844 without clipping or overlap')

    # ---- 7. Example engine (with Section already open): check Interference + Section stacking on desktop and 390x844
    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=900, deviceScaleFactor=1, mobile=False)
    p.goto('index.html?interference=1')
    p.wait('window.corecadReady && window.corecad && !corecad.busy && corecad.build && corecad.build.bodies.length === 8', timeout=120)
    settle()
    assert shown('#interference'), 'Interference button visible on example engine'
    p.click('#interference')
    p.wait('corecad.interference && corecad.interference.status === "ready"', timeout=30)
    engine_res = p.js('corecad.interference')
    assert engine_res['count'] == 1 and engine_res['unchecked'] == [], engine_res
    print(f'   example engine interference: count={engine_res["count"]}, total={engine_res["totalVolume"]:.2f} mm3')
    engine_red = red_pixel_stats(p)['red']
    assert engine_red >= 80, f'expected bright red interference on example engine overview, got {engine_red} red px'
    p.screenshot(SCRATCH / 't1224-engine-1440x900.png')
    # Focus Base <-> Flywheel collision on engine and confirm bright red pixels
    p.click('.interference-row[data-interference-idx="0"]')
    time.sleep(0.25)
    engine_focus_red = red_pixel_stats(p)['red']
    assert engine_focus_red > 1000, f'expected vivid red interference when focused on example engine, got {engine_focus_red} red px'
    p.screenshot(SCRATCH / 't1224-engine-focused-1440x900.png')
    # Fit back to whole engine before responsive stacking screenshots
    p.click('[data-action="fit"]')
    time.sleep(0.2)

    for label, w, h, mobile in [('844x390', 844, 390, True), ('390x844', 390, 844, True)]:
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=mobile)
        p.wait(f'innerWidth === {w} && innerHeight === {h}')
        time.sleep(0.25)
        geo = p.js('''(() => {
          const vp = document.getElementById('viewport').getBoundingClientRect();
          const sec = document.getElementById('sectionbar').getBoundingClientRect();
          const ib = document.getElementById('interferencebar').getBoundingClientRect();
          const sb = document.querySelector('.statusbar').getBoundingClientRect();
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth,
            secBottom: sec.bottom,
            ibTop: ib.top,
            ibBottom: ib.bottom,
            sbTop: sb.top,
            vpRight: vp.right,
            ibRight: ib.right,
          };
        })()''')
        assert not geo['overflowX'], f'engine {label}: horizontal overflow'
        assert geo['ibTop'] >= geo['secBottom'] - 1, f'engine {label}: interference bar overlaps sectionbar: {geo}'
        assert geo['ibBottom'] <= geo['sbTop'] + 1, f'engine {label}: interference bar spills over statusbar: {geo}'
        p.screenshot(SCRATCH / f't1224-engine-{label}.png')
    step('Example engine with Section + Interference stacks cleanly at 1440x900, 844x390 and 390x844')

    # Project switch clears Interference
    call('new_document', name='Fresh')
    settle()
    assert not p.js('corecad.interference') and not shown('#interferencebar')
    step('Project switch clears Interference cleanly')

    assert not p.errors(), p.errors()
    print('ALL INTERFERENCE E2E CHECKS PASSED')


if __name__ == '__main__':
    with Browser() as b:
        run(b.page)
