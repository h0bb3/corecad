"""Draft angle analysis (Draft) in the 3D view and with check_draft (t1360).

Run with: python tools/e2e_draft.py ["https://corecad.vibedit.app/"] [--part engine|solids] (both, without it).
On the example engine and on real OpenCascade solids with known angles: the button, the bar with its slider,
presets and pull directions, the three colours (also in the exported picture), the angle under the mouse and
under a finger, check_draft, Show alone, Section, X-ray and Animate, both themes, the layout at 1440 x 900,
844 x 390 and 390 x 844, what it is put away by, and that the project, Undo and the exports stay as they were.
"""
import json
import math
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

BUILT = 'window.corecadReady && window.corecad && !corecad.busy && corecad.build && corecad.build.bodies.length === 8'
SHOTS = ROOT / '.scratch'
# Counts the pixels of a picture that are clearly green, amber and red.
COUNT = '''(async (url) => {
  const img = await createImageBitmap(await (await fetch(url)).blob()), c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height).data, n = { green: 0, amber: 0, red: 0 };
  for (let i = 0; i < d.length; i += 4) {
    const [r, gr, b] = [d[i], d[i + 1], d[i + 2]];
    if (gr - r > 50 && gr - b > 25) n.green++;
    else if (r - b > 90 && gr - b > 45 && r > gr) n.amber++;
    else if (r - gr > 90 && r - b > 90) n.red++;
  }
  return n;
})'''


def run(p, base=None, part=None):
    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        if not r['ok']:
            raise AssertionError(f'{command}{args}: {r["error"]}')
        return r['result']

    def refused(text, **args):
        r = p.js(f'corecad.run("check_draft", {json.dumps(args)})')
        assert not r['ok'] and text in r['error'], r

    def step(text):
        print('PASS ' + text)

    def settle():
        time.sleep(.2)
        p.wait('corecad.settled', timeout=60)

    def size(w, h, mobile=False):
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=mobile)
        p.call('Emulation.setTouchEmulationEnabled', enabled=mobile, **({'maxTouchPoints': 5} if mobile else {}))
        p.wait(f'innerWidth === {w} && innerHeight === {h}')
        time.sleep(.25)

    def slider(v):
        p.js(f'(() => {{ const s = document.getElementById("draft-slider"); s.value = "{v}"; s.dispatchEvent(new Event("input", {{ bubbles: true }})); }})()')

    def theme(value):
        p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': value}])
        time.sleep(.25)

    press = lambda s: p.js(f'document.querySelector({json.dumps(s)}).click()')
    kept = lambda: p.js('JSON.stringify([corecad.doc, document.getElementById("undo").disabled])')
    shown = lambda s: p.js(f'!document.querySelector({json.dumps(s)}).hidden')
    text = lambda s: p.js(f'document.querySelector({json.dumps(s)}).textContent.trim()')
    tier = lambda t: text(f'[data-draft-tier="{t}"]')
    state = lambda: p.js('corecad.draftAngle')
    colours = lambda: p.js(f'{COUNT}({json.dumps(call("screenshot")["png"])})')
    near = lambda a, b, tol, what: None if abs(a - b) <= tol else (_ for _ in ()).throw(AssertionError(f'{what}: {a}, not {b}'))

    def off():
        assert not shown('#draftbar') and state() is None and 'draft' not in p.js('corecad.looking')
        assert not p.js('document.getElementById("draft").classList.contains("on")')

    def engine():
        # ---- the button, its settings, off
        before, stl = kept(), call('export', format='stl')['base64']
        assert shown('#draft')
        off()
        p.click('#draft')
        p.wait('!document.getElementById("draftbar").hidden', timeout=5)
        assert p.js('corecad.looking.draft') == {'min_angle_deg': 2, 'axis': '+Z'}
        assert text('#draft-deg') == '2°' and p.js('document.getElementById("draft-slider").value') == '2'
        assert p.js('[...document.querySelectorAll("#draftbar button.on")].map((b) => b.textContent)') == ['2°', '+Z']
        assert p.js('[...document.querySelectorAll("[data-draft-axis]")].map((b) => b.textContent)') == ['+Z', '−Z', '+Y', '+X']
        up = state()
        assert up['bodyCount'] == 8 and up['undercut']['areaMm2'] > 0 and up['insufficient']['areaMm2'] > 0, up
        near(sum(up[t]['share'] for t in ('positive', 'insufficient', 'undercut')), 1, 1e-9, 'the shares')
        p.click('[data-draft-axis="-Z"]')
        down = state()
        near(down['undercut']['areaMm2'], up['positive']['areaMm2'], up['sideAreaMm2'] * .02, 'the other half of the mould')
        p.click('[data-draft-axis="+Z"]')
        areas = []
        for v in (0.5, 3, 5, 10):
            slider(v)
            assert text('#draft-deg') == f'{v:g}°'
            areas.append(state()['insufficient']['areaMm2'])
            near(state()['undercut']['areaMm2'], up['undercut']['areaMm2'], 1e-6, 'undercuts do not depend on the limit')
        assert areas == sorted(areas) and areas[0] < areas[-1], areas
        p.click('[data-draft-preset="2"]')
        assert state() == up
        for name in ('light', 'dark'):
            theme(name)
            p.screenshot(SHOTS / f'e2e_draft_engine_{name}.png')
        theme('light')
        assert kept() == before and call('export', format='stl')['base64'] == stl
        step('the engine: the button, limits, presets, both halves of a mould, both themes; the project and its exports untouched')

        # ---- where the bar stands, with the cut's bar over it and the starter note under it
        for w, h, mobile in ((1440, 900, False), (844, 390, True), (390, 844, True)):
            size(w, h, mobile)
            got = p.js('''(() => {
              const at = (s) => { const e = document.querySelector(s); return e && !e.hidden ? e.getBoundingClientRect() : null; };
              const v = at('#viewport'), s = at('#sectionbar'), d = at('#draftbar'), note = at('#example-note'), n = note && note.height ? note : null; // away on a small screen while a check is on
              return {
                unreachable: [...document.querySelectorAll('#draftbar button, #draftbar input')].filter((e) => {
                  const r = e.getBoundingClientRect(), on = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                  return r.left < 0 || r.right > innerWidth || on !== e;
                }).map((e) => e.id || e.textContent),
                cut: [...document.querySelectorAll('.draft-tier')].some((e) => e.getBoundingClientRect().right > d.right),
                wide: document.documentElement.scrollWidth > innerWidth,
                overCut: s.bottom > d.top + .5, overNote: !!n && d.bottom > n.top + .5, outside: d.right > v.right || d.bottom > v.bottom,
                high: d.height,
              };
            })()''')
            p.screenshot(SHOTS / f'e2e_draft_{w}x{h}.png')
            high = got.pop('high')
            assert not any(got.values()), (w, h, got)
            assert high <= (120 if w == 390 else 50), (w, h, high)
        size(1440, 900)
        step('the bar fits at 1440 x 900, 844 x 390 (one row) and 390 x 844')

        # ---- with the other ways of looking
        press('[data-action="section-off"]')
        p.click('#xray')
        seen = colours()
        p.screenshot(SHOTS / 'e2e_draft_xray.png')
        assert seen['amber'] > 2000 and seen['red'] > 200, ('X-ray', seen)  # seen through each other the colours mix
        p.click('#xray')
        for other, bar in (('overhangs', 'overhangbar'), ('thickness', 'thicknessbar'), ('clearance', 'clearancebar'), ('interference', 'interferencebar')):
            press('#' + other)
            p.wait(f'!document.getElementById("{bar}").hidden', timeout=10)
            off()
            press('#draft')
            assert shown('#draftbar') and not shown('#' + bar), f'one at a time: {bar}'
        call('check_thickness', show=True)
        off()
        press('#draft')
        press('#joints')
        p.wait('!document.getElementById("jointbar").hidden', timeout=5)
        p.js('document.querySelector("#jointbar button").click()')
        time.sleep(.6)
        turning = state()
        assert turning and turning != up, 'the angles follow the crank while it turns'
        assert p.js('corecad.animation.playing')
        p.js('document.querySelector("#jointbar button").click()')
        p.wait('!corecad.animation.playing', timeout=5)
        step('X-ray and Animate; one check at a time beside Overhangs, Thin walls, Clearance and Interference')

        # ---- put away by a sketch, a drawing and another project
        for enter, leave in (
            (lambda: (press('[data-action="sketch"]'), p.wait('!!document.querySelector("#panel [data-plane=XY]")'), press('#panel [data-plane="XY"]'),
                      p.wait('document.getElementById("mode-pill").textContent.trim() === "SKETCH"')), lambda: press('[data-action="discard-sketch"]')),
            (lambda: (call('add_drawing', part='o1'), p.wait('!document.getElementById("sheet").hidden')), lambda: press('#sheet [data-action="sheet-close"]')),
        ):
            if not state():
                press('#draft')
            enter()
            off()
            assert not shown('#draft')
            leave()
            p.wait('!document.getElementById("draft").hidden', timeout=10)
            off()
        press('#draft')
        call('new_document', name='Mould')
        settle()
        off()
        assert not shown('#draft')
        step('a sketch, a drawing and another project put it away')

    def solids():
        call('new_document', name='Mould')
        settle()
        # ---- solids with known angles: a wedge with +3 and -4 degrees and two upright sides, and a cone of 1.97 degrees
        t3, t4, tc = (math.tan(math.radians(a)) for a in (3, 4, 1.97))
        wedge = call('add_part')['part']['id']
        call('edit_part', part=wedge, name='Wedge')
        ring = lambda pts: [dict(type='line', **{'from': a, 'to': b}) for a, b in zip(pts, pts[1:] + pts[:1])]
        s = call('add_sketch', plane='XZ', part=wedge)['id']
        call('add_to_sketch', sketch=s, shapes=ring([[-20, 0], [20, 0], [20 + 30 * t4, 30], [-20 + 30 * t3, 30]]))
        call('extrude', sketch=s, distance=24)
        cone = call('add_part')['part']['id']
        call('edit_part', part=cone, name='Cone')
        s = call('add_sketch', plane='XZ', part=cone)
        s = call('add_to_sketch', sketch=s['id'], shapes=ring([[0, 0], [12, 0], [12 - 30 * tc, 30], [0, 30]]))
        axis = [e['id'] for e in s['sketch']['entities'] if e['type'] == 'line'][3]
        call('revolve', sketch=s['id'] if 'id' in s else s['sketch']['id'], axis=axis)
        call('move_part', part=cone, position=[60, 0, 0])
        settle()
        call('set_view', view='home')
        box = {b['part']: b['box'] if 'box' in b else b['bbox'] for b in call('get_state')['bodies']}
        y = [min(v[1] for v in box[wedge]), max(v[1] for v in box[wedge])]
        stl = call('export', format='stl')['base64']
        grey = colours()
        r = call('check_draft', min_angle_deg=2)
        assert r['axis'] == '+Z' and r['has_undercuts'] and r['has_insufficient_draft'] and r['checked_solids'] == 2 and 'shown' not in r, r
        near(r['lowest_draft_deg'], -4, 1e-3, 'the undercut')
        of = {x['name']: x for x in r['parts']}
        near(of['Wedge']['positive']['area_mm2'], 24 * 30 / math.cos(math.radians(3)), .05, 'the wall of 3 degrees')
        near(of['Wedge']['undercut']['area_mm2'], 24 * 30 / math.cos(math.radians(4)), .05, 'the wall of -4 degrees')
        near(of['Wedge']['insufficient']['area_mm2'], 2 * 30 * (40 + 15 * (t4 - t3)), .05, 'the upright walls')
        assert of['Cone']['insufficient']['share'] == 1 and not of['Cone']['undercut']['area_mm2'], of['Cone']
        near(of['Cone']['lowest_draft_deg'], 1.97, 2e-3, 'the cone')
        assert call('check_draft', min_angle_deg=1.97)['parts'][1]['positive']['share'] == 1, 'a wall at the limit passes'
        assert not shown('#draftbar'), 'reading shows nothing'
        r = call('check_draft', axis='-Z', min_angle_deg=1, show=True)
        assert r['shown'] and shown('#draftbar') and p.js('corecad.looking.draft') == {'min_angle_deg': 1, 'axis': '-Z'}, r
        assert call('get_selection')['looking']['draft']['axis'] == '-Z'
        assert not call('check_draft', show=False)['shown']
        off()
        refused('3D view supports', min_angle_deg=20, show=True)
        refused('below 90', min_angle_deg=90)
        refused('positive number', min_angle_deg=0)
        refused('"axis"', axis='-Y')
        assert call('check_draft', min_angle_deg=20)['min_angle_deg'] == 20
        step('check_draft: areas and angles of known walls, a wall at its limit, both halves, show, and what it refuses')

        # ---- the colours, and the angle where the mouse and a finger point
        p.click('#draft')
        seen = colours()
        assert seen['amber'] > grey['amber'] + 2000, (grey, seen)
        assert (tier('undercut'), tier('insufficient'), tier('positive')) == tuple(
            f'{n} {round(100 * state()[t]["share"])}%' for n, t in (('Undercut', 'undercut'), ('Steep', 'insufficient'), ('OK', 'positive')))

        def points(at, says, view, kind):
            call('set_view', view=view)
            time.sleep(.2)
            x, y_ = p.js(f'corecad.screen({json.dumps(at)})')[:2]
            if kind == 'mouse':
                p.move(x - 3, y_)
                p.move(x, y_)
            else:
                p.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=[dict(x=x, y=y_)])
                p.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
            time.sleep(.2)
            labels = [n['text'] for n in p.js('corecad.numbers') if n['kind'] == 'draft']
            assert labels == [says], (labels, says, p.js('corecad.draftHover'))

        mid, lean, back = (y[0] + y[1]) / 2, [-20 + 15 * t3, 0, 15], [20 + 15 * t4, 0, 15]
        lean[1] = back[1] = mid
        points(lean, 'Draft +3.0°', 'left', 'mouse')
        left = colours()
        p.screenshot(SHOTS / 'e2e_draft_hover.png')
        assert left['green'] > 1500 and left['red'] < 100, left
        p.screenshot(SHOTS / 'e2e_draft_hover.png')
        p.click('[data-draft-axis="-Z"]')
        assert p.js('corecad.draftAngle.undercut.share') > 0
        p.click('[data-draft-axis="+Z"]')
        points([0, y[0], 15], 'Draft 0.0° · steep', 'front', 'mouse')
        points([0, mid, 30], 'Draft +90.0° · flat', 'top', 'mouse')
        points([60, -(12 - 15 * tc), 15], 'Draft +1.97° · steep', 'front', 'mouse')
        call('edit_part', part=cone, hidden=True)
        settle()
        assert [x['name'] for x in state()['parts']] == ['Wedge'], 'a hidden part is not counted'
        points(back, 'Draft −4.0° · undercut', 'right', 'mouse')
        right = colours()
        assert right['red'] > 1500 and right['green'] < 100, right
        call('edit_part', part=cone, hidden=False)
        settle()
        before = p.js('JSON.stringify(corecad.doc)')
        p.move(5, 5)
        time.sleep(.1)
        assert p.js('corecad.draftHover') is None
        size(390, 844, True)
        points(lean, 'Draft +3.0°', 'left', 'finger')
        p.screenshot(SHOTS / 'e2e_draft_finger.png')
        size(1440, 900)
        step('green, amber and red in the picture; the angle where the mouse and a finger point; hidden parts left out')

        # ---- the colours follow the triangles: seen close, after the other pull direction moved them elsewhere
        mould = call('get_document')
        call('new_document', name='Slab')
        s = call('add_sketch', plane='XZ', part=call('add_part')['part']['id'])['id']
        call('add_to_sketch', sketch=s, shapes=ring([[-100, 0], [100, 0], [102, 30], [-98, 30]]))
        call('extrude', sketch=s, distance=24)
        settle()
        call('set_view', view='home')
        press('#draft')
        p.click('[data-draft-axis="+Z"]')
        p.click('[data-draft-axis="-Z"]')
        time.sleep(.2)
        x, y_ = p.js('corecad.screen([101, -12, 15])')[:2]
        p.move(x, y_)
        for _ in range(5):
            p.wheel(x, y_, -240)
        p.move(5, 5)
        time.sleep(.3)
        p.screenshot(SHOTS / 'e2e_draft_close.png')
        close = colours()
        assert close['green'] > 20000, ('close to the end that leans the right way', close)
        # A limit from an agent is shown as it is, and a reading goes when the cut takes its surface away.
        call('check_draft', min_angle_deg=1.97, show=True)
        assert text('#draft-deg') == '1.97°'
        call('set_view', view='front')
        time.sleep(.2)
        x, y_ = p.js('corecad.screen([0, -24, 15])')[:2]
        p.move(x, y_)
        time.sleep(.2)
        assert p.js('corecad.draftHover')
        call('set_section', plane='XY', at=10)
        assert p.js('corecad.draftHover') is None
        call('set_section', plane=None)
        call('load_document', document=mould)
        settle()
        press('#draft')

        # ---- one part alone
        p.js(f'document.querySelector(\'[data-part="{wedge}"]\').click()')
        press('[data-action="alone"]')
        time.sleep(.3)
        assert [x['name'] for x in state()['parts']] == ['Wedge'] == [x['name'] for x in call('check_draft')['parts']], 'Show alone'
        press('#alonebar [data-action="alone-off"]')
        time.sleep(.3)
        assert len(state()['parts']) == 2

        # ---- the picture that Export gives, and the project
        assert p.js('JSON.stringify(corecad.doc)') == before, 'the project'
        assert call('export', format='stl')['base64'] == stl, 'the export'
        p.click('[data-action="draft-off"]')
        off()
        assert colours()['red'] < 100
        step('Off gives the parts their own colours back; the project and its exports untouched')

    p.goto(f'{base}?draft=1' if base else 'index.html?draft=1')
    p.wait(BUILT, timeout=120)
    settle()
    size(1440, 900)
    if part != 'solids':
        engine()
    if part != 'engine':
        solids()


def main():
    args = sys.argv[1:]
    part = None
    if '--part' in args:
        i = args.index('--part')
        part = args[i + 1]
        del args[i:i + 2]
    base = args[0] if args else None
    SHOTS.mkdir(exist_ok=True)
    with Browser(size=(1440, 900)) as b:
        run(b.page, base, part)
        errors = b.page.errors()
        assert not errors, f'console errors: {errors}'
    print('ALL DRAFT E2E PASSED')


if __name__ == '__main__':
    main()
