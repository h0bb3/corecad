"""Mechanism playback (Animate: Play / Pause / Speed / Reset) in CoreCAD (t1236).

Run with: python tools/e2e_animate.py.
Exercises:
- Example engine with Section ON and X-ray ON: never auto-starts, Joints shows #jointbar with Crankshaft,
  Play spins Crankshaft + Flywheel + Rod + Piston in real time with ZERO kernel rebuilds and ZERO Undo entries,
  speed switcher (0.5x / 1x / 2x), Pause preserves preview pose, Reset restores exact pre-playback pose.
- Auto-pause on tab hidden (visibilitychange), opening a modal, grabbing a joint handle, entering Sketch,
  and switching project; respects prefers-reduced-motion (no auto-start, defaults to 0.5x).
- Bounded revolute + bounded slider ping-pong and linked follower (`follows`) with unchanged Undo history.
- Responsive layout without overlap or overflow at 1440x900, 844x390, 390x844 and 320x844 (light & dark).
"""
import json
import math
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

BUILT = '!corecad.busy && corecad.build && corecad.build.bodies.length === 8'


def run(p):
    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        if not r['ok']:
            raise AssertionError(f'{command}{args}: {r["error"]}')
        return r['result']

    def step(text):
        print('PASS ' + text)

    def shown(sel):
        return p.js(f'!document.querySelector({json.dumps(sel)}).hidden')

    def text(sel):
        return p.js(f'document.querySelector({json.dumps(sel)}).textContent.trim()')

    def scene_by_part():
        return {b['part']: b for b in p.js('corecad.scene')}

    def matrix_diff(m0, m1):
        return max(abs(a - b) for a, b in zip(m0, m1))

    # ---- 1. Starter engine with Section ON: never auto-starts; Joints reveals #jointbar
    p.goto('index.html?animate=1')
    p.wait('window.corecadReady && window.corecad && ' + BUILT, timeout=120)
    time.sleep(0.25)

    parts = {x['name']: x['id'] for x in p.js('corecad.doc.parts')}
    assert p.js('corecad.looking.section') is not None, 'engine opens with Section ON'
    assert not shown('#jointbar'), '#jointbar hidden before Joints or jointed part is selected'
    assert p.js('corecad.animation') is None, 'animation never auto-starts'
    assert shown('#joints'), 'Joints toggle visible on engine'

    doc0 = p.js('JSON.stringify([corecad.doc.parts, corecad.doc.features, corecad.doc.bodies])')
    scene0 = scene_by_part()
    # Mark current build object to prove zero OpenCascade kernel rebuilds occur during animation
    p.js('window.__buildRef = corecad.build')

    p.click('#joints')
    p.wait('!document.getElementById("jointbar").hidden', timeout=5)
    assert p.js('document.getElementById("joint-target").value') == parts['Crankshaft'], 'Crankshaft is default driver'
    assert p.js('document.getElementById("joint-reset").disabled'), 'Reset disabled before playback'
    assert p.js('document.querySelector("#jointbar [data-anim-speed=\'1\']").classList.contains("on")'), '1x default speed'
    assert p.js('corecad.animation') is None, 'opening Joints never auto-starts animation'

    # ---- 2. Play spins the whole engine smoothly (Crankshaft, Flywheel, Rod, Piston) with Section ON
    p.click('#joint-play')
    p.wait('corecad.animation && corecad.animation.playing && corecad.animation.value > 65', timeout=10)
    time.sleep(0.35)
    a1 = p.js('corecad.animation')
    assert a1['playing'] and a1['part'] == parts['Crankshaft'] and a1['mode'] == 'loop' and a1['moved'], a1
    assert not p.js('document.getElementById("joint-reset").disabled'), 'Reset enabled once moved'
    assert p.js('document.getElementById("joint-play").classList.contains("on")')
    assert 'Pause' in text('#joint-play')

    scene1 = scene_by_part()
    assert matrix_diff(scene0[parts['Crankshaft']]['matrix'], scene1[parts['Crankshaft']]['matrix']) > 0.05, 'Crankshaft moved'
    assert matrix_diff(scene0[parts['Flywheel']]['matrix'], scene1[parts['Flywheel']]['matrix']) > 0.05, 'Flywheel moved with Crankshaft'
    assert matrix_diff(scene0[parts['Piston']]['matrix'], scene1[parts['Piston']]['matrix']) > 0.5, 'Piston pumped in closed loop'
    assert matrix_diff(scene0[parts['Rod']]['matrix'], scene1[parts['Rod']]['matrix']) > 0.05, 'Rod followed closed loop'
    assert matrix_diff(scene0[parts['Base']]['matrix'], scene1[parts['Base']]['matrix']) < 1e-6, 'Base stayed stationary'

    # Pure preview: zero kernel rebuilds, zero Undo entries, doc & autosave untouched
    assert p.js('corecad.build === window.__buildRef'), 'zero OpenCascade kernel rebuilds during playback'
    assert p.js('!corecad.busy')
    assert p.js('document.getElementById("undo").disabled'), 'Undo remains empty'
    assert p.js('JSON.stringify([corecad.doc.parts, corecad.doc.features, corecad.doc.bodies])') == doc0, 'doc untouched'
    assert text('#save-state') == 'An example', 'example status untouched'
    assert p.js('corecad.looking.section') is not None, 'Section stays active during playback'

    # Switch speed 2x and 0.5x live
    p.click('#jointbar [data-anim-speed="2"]')
    assert p.js('corecad.animation.speed') == 2 and p.js('document.querySelector("#jointbar [data-anim-speed=\'2\']").classList.contains("on")')
    p.click('#jointbar [data-anim-speed="0.5"]')
    assert p.js('corecad.animation.speed') == 0.5 and p.js('document.querySelector("#jointbar [data-anim-speed=\'0.5\']").classList.contains("on")')
    p.click('#jointbar [data-anim-speed="1"]')
    assert p.js('corecad.animation.speed') == 1

    # Also toggle X-ray ON while animating
    p.click('#xray')
    p.wait('corecad.looking.xray === true', timeout=5)
    v_before = p.js('corecad.animation.value')
    p.wait(f'corecad.animation && corecad.animation.playing && corecad.animation.value > {v_before + 8}', timeout=5)
    p.click('#xray')
    p.wait('corecad.looking.xray === false', timeout=5)

    # Pause preserves preview pose; Reset restores exact pre-playback pose
    p.click('#joint-play')
    p.wait('corecad.animation && !corecad.animation.playing', timeout=5)
    paused_val = p.js('corecad.animation.value')
    time.sleep(0.25)
    assert abs(p.js('corecad.animation.value') - paused_val) < 1e-6, 'paused angle stays still'
    assert not p.js('document.getElementById("joint-reset").disabled'), 'Reset stays enabled while paused'

    p.click('#joint-reset')
    p.wait('corecad.animation === null', timeout=5)
    assert p.js('document.getElementById("joint-reset").disabled'), 'Reset disabled after reset'
    scene_reset = scene_by_part()
    for name in ('Crankshaft', 'Flywheel', 'Piston', 'Rod'):
        assert matrix_diff(scene0[parts[name]]['matrix'], scene_reset[parts[name]]['matrix']) < 1e-5, f'{name} restored exactly'
    step('Engine with Section & X-ray: Play spins full loop without kernel rebuilds or Undo, speeds switch, Pause & Reset restore exact pose')

    # ---- 3. Auto-pause on tab hidden (visibilitychange), modal dialog, grabbing a handle, and entering Sketch
    p.click('#joint-play')
    p.wait('corecad.animation && corecad.animation.playing && corecad.animation.moved', timeout=5)
    # Simulate tab switch (hidden)
    p.js('''(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    })()''')
    p.wait('corecad.animation && !corecad.animation.playing', timeout=5)
    hidden_val = p.js('corecad.animation.value')
    time.sleep(0.2)
    assert abs(p.js('corecad.animation.value') - hidden_val) < 1e-6, 'stays paused when tab hidden'
    p.js('''(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    })()''')
    assert not p.js('corecad.animation.playing'), 'never auto-resumes on tab visible'

    # Resume, then open Help modal -> auto-pauses cleanly
    p.click('#joint-play')
    p.wait('corecad.animation && corecad.animation.playing', timeout=5)
    p.click('[data-action="help"]')
    p.wait('!!document.querySelector("#modal-root .modal")', timeout=5)
    assert p.js('corecad.animation && !corecad.animation.playing'), 'modal auto-pauses without resetting'
    p.key('Escape')
    p.wait('!document.querySelector("#modal-root .modal")', timeout=5)

    # Resume, then open Sketch plane picker -> auto-pauses; enter Sketch -> stops & hides bar
    p.click('#joint-play')
    p.wait('corecad.animation && corecad.animation.playing', timeout=5)
    p.click('[data-action="sketch"]')
    p.wait('!!document.querySelector("#panel [data-plane=XY]")', timeout=5)
    assert p.js('corecad.animation && !corecad.animation.playing'), 'sketch picker pauses playback'
    p.click('#panel [data-plane="XY"]')
    p.wait('document.getElementById("mode-pill").textContent.trim() === "SKETCH"', timeout=10)
    assert p.js('corecad.animation === null') and not shown('#jointbar'), 'entering sketch stops animation and hides bar'
    p.click('[data-action="discard-sketch"]')
    p.wait('document.getElementById("mode-pill").textContent.trim() === "MODEL"', timeout=10)
    assert shown('#jointbar') and p.js('corecad.animation === null')

    # Play, then grab Crankshaft handle -> pauses/detaches cleanly without error, Esc cancels back to doc0
    call('set_view', view='home')
    p.click('#joint-play')
    p.wait('corecad.animation && corecad.animation.playing && corecad.animation.moved', timeout=5)
    h = next(x for x in p.js('corecad.jointHandles') if x['part'] == parts['Crankshaft'])
    p.move(h['x'], h['y'])
    p.down()
    p.wait('corecad.animation === null', timeout=5)
    p.key('Escape')
    p.up()
    time.sleep(0.15)
    assert p.js('document.getElementById("undo").disabled'), 'Esc after grab leaves Undo untouched'
    step('Auto-pause works on tab hide, modal open, sketch start, and grabbing a joint handle')

    # ---- 4. Responsive layout checks & screenshots (1440x900, 844x390, 390x844, 320x844; light & dark)
    p.click('#joint-play')
    p.wait('corecad.animation && corecad.animation.playing && corecad.animation.moved', timeout=5)
    p.click('#joint-play')  # pause mid-stroke for crisp screenshots
    p.wait('corecad.animation && !corecad.animation.playing', timeout=5)

    for width, height, mobile, tag in (
        (1440, 900, False, '1440x900'),
        (844, 390, True, '844x390'),
        (390, 844, True, '390x844'),
        (320, 844, True, '320x844'),
    ):
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
        p.wait(f'innerWidth === {width} && innerHeight === {height}')
        time.sleep(0.2)
        assert p.js('document.documentElement.scrollWidth <= innerWidth'), f'horizontal overflow at {tag}'
        check = p.js('''(() => {
          const s = document.getElementById('sectionbar').getBoundingClientRect();
          const j = document.getElementById('jointbar').getBoundingClientRect();
          const n = document.getElementById('example-note');
          const nr = n && !n.hidden ? n.getBoundingClientRect() : null;
          const v = document.getElementById('viewport').getBoundingClientRect();
          const bad = [...document.querySelectorAll('#jointbar button, #jointbar select')].filter((el) => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return r.width < 10 || r.left < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5 || (hit !== el && !el.contains(hit));
          }).map((el) => el.id || el.textContent.trim());
          return {
            bad,
            sectionOverJoint: s.bottom > j.top + 0.5,
            jointOverNote: nr ? j.bottom > nr.top + 0.5 : false,
            jointOut: j.right > innerWidth + 0.5 || j.bottom > v.bottom + 0.5,
            sBottom: Math.round(s.bottom), jTop: Math.round(j.top), jBottom: Math.round(j.bottom),
            nTop: nr ? Math.round(nr.top) : null,
          };
        })()''')
        assert not check['bad'] and not check['sectionOverJoint'] and not check['jointOverNote'] and not check['jointOut'], (tag, check)
        if tag in ('1440x900', '844x390', '390x844'):
            p.screenshot(ROOT / '.scratch' / f'e2e_animate_{tag}.png')

    # Dark theme screenshot at 1440x900 & 390x844, plus Section + Explode + Jointbar triple-stack check
    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=900, deviceScaleFactor=1, mobile=False)
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'dark'}])
    time.sleep(0.15)
    p.screenshot(ROOT / '.scratch' / 'e2e_animate_1440x900_dark.png')
    p.click('#explode')
    p.wait('!document.getElementById("explodebar").hidden', timeout=5)
    for width, height, mobile, tag in ((1440, 900, False, 'triple-1440'), (390, 844, True, 'triple-390'), (844, 390, True, 'triple-844')):
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
        p.wait(f'innerWidth === {width} && innerHeight === {height}')
        time.sleep(0.15)
        triple = p.js('''(() => {
          const s = document.getElementById('sectionbar').getBoundingClientRect(),
                e = document.getElementById('explodebar').getBoundingClientRect(),
                j = document.getElementById('jointbar').getBoundingClientRect(),
                n = document.getElementById('example-note'),
                nr = n && !n.hidden ? n.getBoundingClientRect() : null;
          return {
            sOverE: s.bottom > e.top + 0.5,
            eOverJ: e.bottom > j.top + 0.5,
            jOverN: nr ? j.bottom > nr.top + 0.5 : false,
            overflow: document.documentElement.scrollWidth > innerWidth,
          };
        })()''')
        assert not any(triple.values()), (tag, triple)
    p.click('#explodebar [data-action="explode-off"]')
    p.wait('document.getElementById("explodebar").hidden', timeout=5)
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'light'}])
    p.call('Emulation.clearDeviceMetricsOverride')
    p.wait('innerWidth === 1400')
    step('Layout with Section, Explode, Jointbar and example note has zero overlap/overflow at 1440x900, 844x390, 390x844 and 320x844')

    # ---- 5. Switching project stops animation; bounded revolute/slider ping-pong + follower + reduced motion
    p.click('#joint-play')
    p.wait('corecad.animation && corecad.animation.playing', timeout=5)
    call('new_document', name='PingPongTest')
    p.wait('!corecad.busy && corecad.animation === null && document.getElementById("jointbar").hidden', timeout=30)

    def box(name, size, pos=None):
        pid = call('add_part')['part']['id']
        call('edit_part', part=pid, name=name)
        s = call('add_sketch', plane='XY', part=pid)
        call('add_to_sketch', sketch=s['id'], shapes=[{'type': 'rectangle', 'center': [0, 0], 'width': size[0], 'height': size[1]}])
        call('extrude', sketch=s['id'], distance=size[2])
        if pos:
            call('move_part', part=pid, position=pos)
        return pid

    lever = box('Lever', [40, 10, 8], [0, 0, 0])
    slide = box('Slider', [16, 16, 16], [50, 0, 0])
    call('add_joint', part=lever, type='revolute', axis='z', min=0, max=60)
    call('add_joint', part=slide, type='slider', axis='x', min=-15, max=0)
    call('follow_joint', part=slide, follows=lever, ratio=-0.25)
    p.wait('!corecad.busy', timeout=60)

    # Turn Joints OFF and select Lever directly -> #jointbar still appears for the selected jointed part!
    if p.js('document.getElementById("joints").classList.contains("on")'):
        p.click('#joints')
    p.js(f'document.querySelector(\'[data-part="{lever}"] .tree-name\').click()')
    p.wait('!document.getElementById("jointbar").hidden', timeout=5)
    assert text('#joint-target') == 'Lever'

    # Test prefers-reduced-motion: never auto-starts, defaults speed to 0.5x on a fresh speed choice
    p.goto('index.html?test=1')
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-reduced-motion', 'value': 'reduce'}])
    lever = box('Lever', [40, 10, 8], [0, 0, 0])
    slide = box('Slider', [16, 16, 16], [50, 0, 0])
    call('add_joint', part=lever, type='revolute', axis='z', min=0, max=60)
    call('add_joint', part=slide, type='slider', axis='x', min=-15, max=0)
    call('follow_joint', part=slide, follows=lever, ratio=-0.25)
    p.wait('!corecad.busy', timeout=60)

    p.js(f'document.querySelector(\'[data-part="{lever}"] .tree-name\').click()')
    p.wait('!document.getElementById("jointbar").hidden', timeout=5)
    assert p.js('corecad.animation') is None, 'prefers-reduced-motion never auto-starts'
    assert p.js('document.querySelector("#jointbar [data-anim-speed=\'0.5\']").classList.contains("on")'), 'reduced motion defaults speed to 0.5x'

    # Record Undo label before playback and verify it never changes
    undo_before = p.js('document.getElementById("undo").title')
    p.js('window.__buildRef2 = corecad.build')
    p.click('#jointbar [data-anim-speed="2"]')  # fast 2x so full ping-pong completes in ~1.8s
    p.click('#joint-play')
    p.wait('corecad.animation && corecad.animation.playing', timeout=5)

    vals = []
    t0 = time.time()
    peak = -1
    reversed_ok = False
    while time.time() - t0 < 10.0:
        a = p.js('corecad.animation')
        v = a['value']
        vals.append(v)
        assert -1e-5 <= v <= 60 + 1e-5, f'bounded revolute stayed inside [0, 60]: {a}'
        if v > peak:
            peak = v
        if peak > 50 and v < peak - 10:
            reversed_ok = True
            break
        time.sleep(0.06)
    assert reversed_ok, ('ping-pong reached peak and reversed', peak, vals[-5:])

    # Follower slider moved in sync (-0.25 * lever) in rendered scene
    cur_val = p.js('corecad.animation.value')
    slide_x = scene_by_part()[slide]['matrix'][3]
    assert abs(slide_x - (50 - 0.25 * cur_val)) < 1.5, (slide_x, cur_val)
    assert p.js('corecad.build === window.__buildRef2'), 'zero kernel rebuilds during ping-pong'
    assert p.js('document.getElementById("undo").title') == undo_before, 'Undo history completely unchanged'

    p.click('#joint-reset')
    p.wait('corecad.animation === null', timeout=5)
    assert abs(scene_by_part()[slide]['matrix'][3] - 50) < 1e-4, 'follower restored on Reset'
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-reduced-motion', 'value': 'no-preference'}])
    step('Bounded revolute + follower slider ping-pong smoothly, respect prefers-reduced-motion, keep Undo & kernel untouched')


def main():
    with Browser(size=(1400, 900)) as b:
        run(b.page)
        errors = b.page.errors()
        assert not errors, f'console errors: {errors}'
    print('ALL ANIMATE E2E PASSED')


if __name__ == '__main__':
    main()
