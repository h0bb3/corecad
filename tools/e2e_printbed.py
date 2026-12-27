"""The print bed (Print bed) in the 3D view (t1265; src/view/printbed.js, src/view/viewport.js, src/app.js).

Run with: python tools/e2e_printbed.py ["https://corecad.vibedit.app/"]. On the example engine and on boxes of known
size: printers and Custom (remembered), Fits against Exceeds by axis, Show alone, hidden parts, a part moved down,
Explode and Animate, the camera on Off, Export PNG against an unchanged STL, document and Undo, light and dark,
the bars at 1440x900, 844x390 and 390x844, and the resets on Sketch, Drawing, project switch and an empty view.
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

BUILT = '!corecad.busy && corecad.build && corecad.build.bodies.length === 8'
SHOTS = ROOT / '.scratch'


def run(p, base):
    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        if not r['ok']:
            raise AssertionError(f'{command}{args}: {r["error"]}')
        return r['result']

    def step(text):
        print('PASS ' + text)

    def settle():
        time.sleep(0.25)
        p.wait('corecad.settled', timeout=60)

    def change(selector, value):
        p.js(f'''(() => {{ const e = document.querySelector({json.dumps(selector)}); e.value = {json.dumps(str(value))};
          e.dispatchEvent(new Event('change', {{ bubbles: true }})); }})()''')
        time.sleep(0.1)

    def size(w, h, mobile=False):
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=mobile)
        p.wait(f'innerWidth === {w} && innerHeight === {h}')
        time.sleep(0.25)

    kept = lambda: p.js('JSON.stringify([corecad.doc.parts, corecad.doc.features, corecad.doc.bodies])')
    shown = lambda s: p.js(f'!document.querySelector({json.dumps(s)}).hidden')
    text = lambda s: p.js(f'document.querySelector({json.dumps(s)}).textContent.trim()')
    bed = lambda: p.js('corecad.printbed')
    near = lambda a, b, tol=1e-3: all(abs(x - y) <= tol for x, y in zip(a, b))
    camera = lambda: json.dumps(call('get_selection')['looking']['camera']) + p.js('JSON.stringify(corecad.screen([0, 0, 0]))')

    def opened():
        p.click('#printbed')
        p.wait('!document.getElementById("printbedbar").hidden', timeout=5)

    def is_off(button=True):
        assert bed() is None and not shown('#printbedbar') and shown('#printbed') == button and 'printbed' not in p.js('corecad.looking')
        assert p.js('document.getElementById("viewport").style.getPropertyValue("--printbed")') in ('', '0px')

    # ---- the example engine
    p.goto(f'{base}?printbed=1' if base else 'index.html?printbed=1')
    p.wait('window.corecadReady && window.corecad && ' + BUILT, timeout=60)
    settle()
    size(1440, 900)
    is_off()
    doc0, cam0, stl0 = kept(), camera(), call('export', format='stl')['base64']
    png0 = call('screenshot')['png']

    opened()
    b = bed()
    assert b['volume'] == [256, 256, 256] and b['fits'] and near(b['model'], [150, 104, 211], 0.5), b
    assert text('#printbed-fit') == 'Fits' and text('#printbed-size') == b['modelText'], text('#printbedbar')
    assert p.js('corecad.looking.printbed.fits') is True and 'on' in p.js('document.getElementById("printbed").className')
    corners = p.js(f'''[{json.dumps(b['lo'])}, {json.dumps(b['hi'])}].map((c) => corecad.screen(c))''')
    assert all(0 < x < 1440 and 0 < y < 900 for x, y, *_ in corners), ('the build volume is in the picture', corners)
    assert call('screenshot')['png'] != png0, 'the bed is in the picture'
    assert kept() == doc0 and p.js('document.getElementById("undo").disabled') and call('export', format='stl')['base64'] == stl0
    p.screenshot(SHOTS / 'e2e_printbed_light.png')
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'dark'}])
    time.sleep(0.25)
    p.screenshot(SHOTS / 'e2e_printbed_dark.png')
    p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'light'}])
    step('Print bed under the engine: Fits in 256³, in PNG, framed; document, Undo and STL untouched')

    # ---- printers
    change('#printbed-printer', '180')
    b = bed()
    assert b['axes'] == ['Z'] and not b['fits'] and near(b['over'], [0, 0, b['model'][2] - 180]), b
    assert text('#printbed-fit').startswith('Exceeds by Z ') and text('#printbed-fit').endswith(' mm')
    assert 'over' in p.js('document.getElementById("printbed-result").className')
    p.screenshot(SHOTS / 'e2e_printbed_over.png')
    change('#printbed-printer', 'mk4')
    assert bed()['volume'] == [250, 210, 220] and bed()['fits']
    assert not shown('#printbed-custom')
    change('#printbed-printer', 'custom')
    assert shown('#printbed-custom') and bed()['volume'] == [220, 220, 250]
    for i, v in enumerate(('100', '100', '60*2')):
        change(f'[data-bed-axis="{i}"]', v)
    b = bed()
    assert b['volume'] == [100, 100, 120] and b['axes'] == ['X', 'Y', 'Z'], b
    change('[data-bed-axis="0"]', '5')
    assert bed()['volume'][0] == 100 and p.js('document.querySelector("[data-bed-axis]").value') == '100', 'a size out of range is refused'
    p.click('[data-action="printbed-off"]')
    is_off()
    assert camera() == cam0, 'Off gives back the camera nobody moved'
    p.click('#printbed')
    assert bed()['volume'] == [100, 100, 120], 'the printer is remembered'
    assert json.loads(p.js('localStorage.getItem("corecad.printbed")')) == {'id': 'custom', 'custom': [100, 100, 120]}
    step('180³, 256³, 250×210×220 and Custom; the excess by axis; a wrong size refused; remembered; Off restores the camera')

    # ---- the bars, with the cut, the overhangs and the longest text
    p.click('#overhangs')
    for w, h, mobile in ((1440, 900, False), (844, 390, True), (390, 844, True)):
        size(w, h, mobile)
        for custom in (True, False):
            change('#printbed-printer', 'custom' if custom else '256')
            time.sleep(0.15)
            got = p.js('''(() => {
              const box = (id) => { const e = document.getElementById(id), r = e.getBoundingClientRect(); return e.hidden || !r.height ? null : r; },
                v = box('viewport'), b = box('printbedbar'), o = box('overhangbar'), s = box('sectionbar'), n = box('example-note'),
                c = document.getElementById('context-note'), old = c.innerHTML;
              c.textContent = 'A face';
              const cn = c.getBoundingClientRect();
              c.innerHTML = old;
              const covered = [...document.querySelectorAll('#printbedbar :is(button, input, select, b)')].filter((e) => {
                const r = e.getBoundingClientRect(), hit = r.width && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                return r.width && (r.right > b.right || r.left < b.left || hit !== e);
              }).map((e) => e.id || e.textContent || e.outerHTML);
              return { covered, wide: document.documentElement.scrollWidth > innerWidth, stacked: s.bottom <= o.top && o.bottom <= b.top,
                inside: b.right <= v.right && b.bottom <= v.bottom, note: !n || b.bottom <= n.top, context: b.bottom <= cn.top, at: [b.top, b.bottom, n && n.top, n && n.height, cn.top] };
            })()''')
            p.screenshot(SHOTS / f'e2e_printbed_{w}x{h}{"_custom" if custom else ""}.png')
            assert not got['covered'] and not got['wide'] and got['stacked'] and got['inside'] and got['note'] and got['context'], (w, h, custom, got)
    p.click('#overhangs')

    # The starter note would cover the footprint at the bottom of the phone screen.
    note_height = 'document.getElementById("example-note").offsetHeight'
    assert p.js(note_height)
    assert call('center_of_mass', show=True)['shown']
    assert not p.js(note_height)
    assert not call('center_of_mass', show=False)['shown']
    assert p.js(note_height)

    reach = lambda sel: p.js(f'''(() => {{ const e = document.querySelector({json.dumps(sel)}), r = e.getBoundingClientRect(), v = document.getElementById('viewport').getBoundingClientRect();
      return r.width > 0 && r.left >= v.left && r.right <= v.right && r.bottom <= v.bottom && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e; }})()''')
    OFF, FIT = '[data-action="printbed-off"]', '#printbed-fit'

    # framed in what is free under the bars on a phone
    change('#printbed-printer', '180')
    low = p.js(f'Math.max(...[{json.dumps(bed()["lo"])}, {json.dumps(bed()["hi"])}].map((c) => corecad.screen(c)[1]))')
    high = p.js(f'Math.min(...[{json.dumps(bed()["lo"])}, {json.dumps(bed()["hi"])}].map((c) => corecad.screen(c)[1]))')
    assert high >= p.js('document.getElementById("printbedbar").getBoundingClientRect().bottom') - 1 and low <= 844, (high, low)

    # beside a dialog, and with more bars than there is room for: the answer and Off are there to see and press
    change('#printbed-printer', 'custom')
    base_part = p.js('corecad.doc.parts.find((x) => x.name === "Base").id')
    for w, h, mobile in ((390, 844, True), (844, 390, True), (1440, 900, False)):
        size(w, h, mobile)
        p.js(f'document.querySelector(\'#browser-content [data-part="{base_part}"]\').click()')
        p.js('document.querySelector(\'#tools [data-action="move-part"]\').click()')
        p.wait('!document.getElementById("panel").hidden', timeout=5)
        p.js('document.querySelector(".tree-open") && document.getElementById("tree-toggle")?.click()')
        time.sleep(0.3)
        p.screenshot(SHOTS / f'e2e_printbed_move_{w}.png')
        assert reach(OFF) and reach(FIT), (w, 'under the dialog')
        p.js('document.querySelector(\'#panel [data-action="cancel-move"]\').click()')
        p.wait('document.getElementById("panel").hidden', timeout=5)
    size(844, 390, True)
    for sel in ('#overhangs', '#joints', '#interference'):
        p.js(f'document.querySelector("{sel}").click()')
    p.wait('corecad.interference && corecad.interference.status === "ready"', timeout=60)
    time.sleep(0.3)
    p.screenshot(SHOTS / 'e2e_printbed_stack.png')
    assert reach(OFF) and reach(FIT), 'five bars on a short screen'
    for sel in ('#overhangs', '#joints', '#interference'):
        p.js(f'document.querySelector("{sel}").click()')

    # every button of the view bar can be reached where it does not fit
    size(1024, 800)
    p.js('document.getElementById("printbed").scrollIntoView({ inline: "center" })')
    assert reach('#printbed'), 'Print bed at 1024 px'

    # a size typed and Off pressed at once: one click is enough
    size(1440, 900)
    p.js('(() => { const e = document.querySelector("[data-bed-axis]"); e.focus(); e.select(); })()')
    p.call('Input.insertText', text='250')
    time.sleep(0.1)
    assert bed()['volume'] == [250, 100, 120], ('the answer follows the typing', bed())
    p.click(OFF)
    is_off()
    p.click('#printbed')
    for i, v in enumerate((100, 100, 120)):
        change(f'[data-bed-axis="{i}"]', v)
    step('Bars and notes clear of each other at 1440x900, 844x390 and 390x844, with Section, Overhangs and Custom')

    # ---- what is not the project's own pose does not move the bed
    whole = bed()
    p.click('#explode')
    time.sleep(0.2)
    assert bed() == whole, 'Explode leaves the bed under the assembled model'
    p.click('#explode')
    p.click('#joints')
    p.click('#joint-play')
    time.sleep(0.5)
    assert p.js('corecad.animation.playing') and bed() == whole, 'a playing mechanism leaves the bed still'
    p.click('#joint-reset')
    p.click('#joints')

    # ---- resets
    p.click('[data-action="sketch"]')
    p.wait('!!document.querySelector("#panel [data-plane=XY]")', timeout=5)
    p.click('#panel [data-plane="XY"]')
    p.wait('document.getElementById("mode-pill").textContent.trim() === "SKETCH"', timeout=10)
    is_off(button=False)
    p.click('[data-action="discard-sketch"]')
    p.wait('document.getElementById("mode-pill").textContent.trim() === "MODEL"', timeout=10)
    is_off()
    opened()
    call('add_drawing', part=p.js('corecad.doc.parts[0].id'))
    p.wait('!document.getElementById("sheet").hidden', timeout=10)
    is_off(button=False)
    p.click('#sheet [data-action="sheet-close"]')
    p.wait('document.getElementById("sheet").hidden', timeout=10)
    is_off()
    opened()
    call('new_document', name='Beds')
    settle()
    is_off(button=False)
    step('Explode and Animate leave the bed still; Sketch, Drawing and another project close it')

    # ---- boxes of known size: Show alone, hidden, moved
    def box(name, w, d, h, at):
        pid = call('add_part')['part']['id']
        call('edit_part', part=pid, name=name)
        s = call('add_sketch', plane='XY', part=pid)
        call('add_to_sketch', sketch=s['id'], shapes=[dict(type='rectangle', center=[0, 0], width=w, height=d)])
        call('extrude', sketch=s['id'], distance=h)
        call('move_part', part=pid, position=at)
        return pid

    small, long = box('Small', 40, 30, 20, [0, 0, 0]), box('Long', 200, 20, 10, [150, 0, -5])
    settle()
    opened()
    change('#printbed-printer', '256')
    b = bed()
    assert near(b['model'], [270, 30, 25]) and b['axes'] == ['X'] and near(b['over'], [14, 0, 0]) and near(b['lo'], [115 - 128, -128, -5]), b
    assert text('#printbed-fit') == 'Exceeds by X 14 mm', text('#printbed-fit')
    p.js(f'document.querySelector(\'#browser-content [data-part="{small}"]\').click()')
    p.click('#browser-actions [data-action="alone"]')
    p.wait('!document.getElementById("alonebar").hidden', timeout=5)
    b = bed()
    assert near(b['model'], [40, 30, 20]) and b['fits'] and near(b['lo'], [-128, -128, 0]), ('Show alone', b)
    p.click('#alonebar button')
    time.sleep(0.2)
    assert bed()['axes'] == ['X']
    call('edit_part', part=long, hidden=True)
    settle()
    assert near(bed()['model'], [40, 30, 20]), ('a hidden part is not printed', bed())
    call('move_part', part=small, position=[10, 0, -30])
    settle()
    assert near(bed()['lo'], [10 - 128, -128, -30]), ('the plate follows the lowest point', bed())
    call('edit_part', part=small, hidden=True)
    settle()
    is_off(button=False)
    step('Exceeds by X 14 mm exactly; Show alone, hidden and moved parts; nothing visible closes it')


def main():
    base = sys.argv[1] if len(sys.argv) > 1 else ''
    with Browser(size=(1400, 900)) as b:
        run(b.page, base)
        errors = b.page.errors()
        assert not errors, f'console errors: {errors}'
    print('ALL PRINT BED E2E PASSED')


if __name__ == '__main__':
    main()
