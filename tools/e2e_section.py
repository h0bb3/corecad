"""Section measurements and 1:1 files on the example and a real machined plate.

Run with python tools/e2e_section.py ["https://corecad.vibedit.app/"].
"""
import json
import math
import sys
import tempfile
import time
from pathlib import Path

from browser import Browser, ROOT
from e2e_export2d import parse_dxf, parse_svg
from e2e_smallview import LOOK

SHOTS = ROOT / '.scratch'
LAYOUT = """(() => {
  const box = e => e.getBoundingClientRect(), el = s => document.querySelector(s),
    bar = el('#sectionbar'), v = box(el('#viewport')), b = box(bar), bad = [],
    room = parseFloat(getComputedStyle(el('#viewport')).getPropertyValue('--section'));
  if (!b.width || b.left < v.left || b.right > v.right + 1 || b.bottom > v.bottom || bar.scrollWidth > bar.clientWidth + 1 ||
      document.documentElement.scrollWidth > innerWidth ||
      Math.abs(room - b.height - parseFloat(getComputedStyle(bar).marginBottom)) > 1) bad.push(['bounds', b, room]);
  for (const e of bar.querySelectorAll('button, input, output')) {
    const r = box(e), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    if ((e.type === 'range' && (r.width < 40 || r.height < 24)) || (e.tagName === 'BUTTON' && r.width < 24) ||
        r.width < 8 || r.left < b.left || r.right > b.right + 1 ||
        r.top < b.top || r.bottom > b.bottom + 1 || !e.contains(hit)) bad.push([e.id || e.textContent, r]);
  }
  for (const s of ['#explodebar', '#overhangbar', '#jointbar', '#context-note', '#example-note']) {
    const r = box(el(s));
    if (r.height && r.top < b.bottom) bad.push([s, r.top, b.bottom]);
  }
  return bad;
})()"""


def run(p, url):
    def call(command, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        assert r['ok'], (command, args, r.get('error'))
        return r['result']

    def press(selector):
        p.js(f'document.querySelector({json.dumps(selector)}).click()')

    def summary():
        return p.js('document.getElementById("section-summary").innerText')

    def layout(tag):
        # The bar's ResizeObserver writes --section on the next animation frame.
        # After a resize the first frame can still have the old height under load.
        p.js('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))')
        bad = p.js(LAYOUT)
        assert not bad, (tag, bad)

    def size(w, h):
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=w < 1000)
        p.wait(f'innerWidth === {w} && innerHeight === {h}')

    p.goto(url)
    p.js("""window.sectionErrors = []; window.addEventListener('error', e => sectionErrors.push(e.message))""")
    p.wait('window.corecadReady && window.corecad && !corecad.busy && corecad.build?.bodies.length === 8', timeout=120)
    original = call('inspect_section')
    assert original['area_mm2'] > 0 and 'cm²' in summary() and 'loops' in summary(), original
    for theme in ('light', 'dark'):
        p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': theme}])
        for w, h in ((1440, 900), (390, 844), (844, 390), (1001, 500), (770, 390), (568, 320), (320, 844)):
            size(w, h)
            press('[data-action="fit"]')
            p.js('document.getElementById("toast").hidden = true')
            tag = f'{w}x{h}_{theme}'
            layout(tag)
            if w in (390, 844):
                scene = p.js(LOOK)
                assert scene['top'] >= scene['under'] and scene['bottom'] <= scene['note']['top'], scene
            if w in (1440, 390, 844):
                p.screenshot(SHOTS / f'e2e_section_{tag}.png')
                press('#explode')
                p.js("""(() => {const e = document.querySelector('#explode-slider'); e.value = 100; e.dispatchEvent(new Event('input',{bubbles:true}))})()""")
                layout('explode ' + tag)
                assert call('inspect_section') == original
                if w == 1440:
                    call('set_section', plane='XY')
                    lo, hi = p.js('(() => {const s = document.querySelector("#section-slider"); return [+s.min, +s.max]})()')
                    assert lo < -200 and hi > 300, (lo, hi)
                    call('set_section', **original['section'])
                    assert call('inspect_section') == original
                press('#overhangs')
                layout('overhangs ' + tag)
                press('#overhangs')
                press('#explode')
    print('PASS Section, Explode and Overhangs, all sizes and both themes')

    size(1440, 900)
    # Across the moving mechanism, not along its motion where area can stay constant.
    call('set_section', plane='YZ', at=8)
    resting = call('inspect_section')
    press('#joints')
    p.click('#joint-play')
    p.wait('corecad.animation?.playing && corecad.animation.moved && corecad.animation.value > 65 && '
           'document.querySelector("#section-summary").ariaLive === "off"')
    p.click('#joint-play')
    p.wait('!corecad.animation.playing')
    paused = call('inspect_section')
    assert abs(paused['area_mm2'] - resting['area_mm2']) > 1 and paused['section'] == resting['section'], (paused, p.js('corecad.animation'))
    assert p.js('document.querySelector("#section-summary").ariaLive') == 'polite'
    area = paused['area_mm2']
    amount = f'{area / 100 if area >= 10000 else area:.2f}'.rstrip('0').rstrip('.')
    assert amount in summary(), (summary(), area)
    p.click('#joint-reset')
    assert call('inspect_section') == resting
    print('PASS the measurement follows the paused pose, reset restores the original')

    # The cut grazes two bores. Both mesh edges of each can lie on one side of the true axis.
    base = next(row['part'] for row in original['parts'] if row['name'] == 'Base')
    press(f'[data-part="{base}"] .tree-name')
    press('#browser-actions [data-action=alone]')
    for flip in (False, True):
        call('set_section', plane='XZ', at=36.495, flip=flip)
        cut = call('inspect_section')
        assert cut['approximate'] and '≈' in summary() and 1190 < cut['area_mm2'] < 1198, cut
        assert (cut['outer'], cut['holes']) == (3, 0) and len(cut['parts']) == 1, cut
        dxf = parse_dxf(call('export', format='dxf', section={})['text'])
        svg = parse_svg(call('export', format='svg', section={})['text'])
        assert [e[8] for e in dxf['entities']] == ['OUTER'] * 12
        assert len(svg['outer_paths']) == 3 and not svg['hole_paths']
    assert call('inspect_section', at=36.499)['approximate']
    print('PASS near-tangent bores keep three outer contours and no hole in both files')
    assert not p.js('sectionErrors'), p.js('sectionErrors')

    p.goto(url + '?test=1')
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    call('new_document', name='Cut plate')
    plate = call('add_part')['part']['id']
    call('add_sketch', plane='XY')
    call('add_to_sketch', shapes=[dict(type='rectangle', center=[0, 0], width=60, height=40),
                                  dict(type='circle', center=[15, 0], diameter=10)])
    call('extrude', distance=12)
    call('set_view', view='home')
    before, stl = call('get_document'), call('export', format='stl')['base64']
    p.click('#section')
    p.click('[data-action=section-XY]')
    assert 'Area 2321.46 mm² · Perimeter 231.42 mm' in summary() and '2 loops · 60 × 40 mm' in summary(), summary()
    p.click('[data-action=section-flip]')
    p.click('[data-action=section-XZ]')
    assert 'Area 600 mm²' in summary() and '60 × 12 mm' in summary(), summary()
    p.click('[data-action=section-YZ]')
    assert 'Area 480 mm²' in summary() and '40 × 12 mm' in summary(), summary()
    p.click('[data-action=section-XY]')
    p.js('window.slider = document.querySelector("#section-slider")')
    x, y, w, h = p.rect('#section-slider')
    p.drag(x + w / 2, y + h / 2, x + w - 3, y + h / 2)
    assert p.js('slider === document.querySelector("#section-slider") && +slider.value > 12')
    assert summary() == 'No cut' and p.js('document.querySelectorAll("#sectionbar button:disabled").length') == 2, summary()
    # A position entered outside the part extends the range. Keep that scale until pointerup.
    call('set_section', plane='XY', at=100)
    p.move(x + w - 8, y + h / 2)
    p.down()
    values = []
    for dx in (0, 1, 0, 1, 0):
        p.move(x + w * .87 + dx, y + h / 2, buttons=1)
        values.append(p.js('+slider.value'))
        assert p.js('+slider.max === 100 && document.querySelector("#section-summary").ariaLive === "off"')
    p.up()
    assert min(values) > 80 and max(values) - min(values) <= 2 and p.js('+slider.max < 100'), values
    p.js('document.querySelector("#section-at").select()')
    p.call('Input.insertText', text='25/4')
    p.key('Enter')
    assert call('inspect_section')['section']['at'] == 6.25 and '2321.46' in summary()
    assert p.js('document.querySelector("#sectionbar button:disabled") === null')
    print('PASS all planes, Flip, slider drag inside and outside, No cut and typed position')

    with tempfile.TemporaryDirectory() as folder:
        p.call('Browser.setDownloadBehavior', behavior='allow', downloadPath=folder)
        def download(fmt, suffix):
            p.click(f'[data-action=section-{fmt}]')
            path = Path(folder) / f'Cut plate-section-{suffix}mm.{fmt}'
            end = time.time() + 10
            while not path.is_file() and time.time() < end:
                time.sleep(.05)
            text = path.read_bytes().decode('utf-8')
            assert text == call('export', format=fmt, section={})['text']
            return text

        for fmt in ('dxf', 'svg'):
            text = download(fmt, 'XY-6.25')
            if fmt == 'dxf':
                d = parse_dxf(text)
                assert d['header']['$INSUNITS'][70] == 4
                assert [d['header']['$EXTMAX'][k] for k in (10, 20)] == [60, 40]
                assert [e[8] for e in d['entities']] == ['HOLES'] + ['OUTER'] * 4
                assert d['entities'][0][40] == 5
            else:
                s = parse_svg(text)
                assert (s['width'], s['height']) == (60, 40)
                assert s['hole_circles'][0].attrib == dict(cx='45', cy='20', r='5')
                assert s['outer_paths'][0].get('d').endswith('Z')
                assert text.index('id="HOLES"') < text.index('id="OUTER"')
        # The field commits on mousedown. The same button must still be there on mouseup.
        call('set_section', plane='XZ', at=0)
        p.js('document.querySelector("#section-at").select()')
        p.type('5/3')
        download('dxf', 'XZ-1.667')
        call('set_section', plane='XY', at=6.25)
    assert before == call('get_document') and stl == call('export', format='stl')['base64']
    call('undo')
    assert len(call('get_document')['features']) == len(before['features']) - 1
    call('redo')
    assert before == call('get_document')
    print('PASS browser downloads match MCP, metric 1:1 with holes first, no document or STL change')

    extra = call('add_part')['part']['id']
    call('add_sketch', plane='XY')
    call('add_to_sketch', shapes=[dict(type='rectangle', center=[50, 0], width=10, height=4)])
    call('extrude', distance=12)
    assert '2361.46' in summary() and len(call('inspect_section')['parts']) == 2
    press(f'[data-part-eye="{extra}"]')
    p.wait('document.querySelector("#section-summary").textContent.includes("2321.46")')
    assert [r['part'] for r in call('inspect_section')['parts']] == [plate]
    press(f'[data-part-eye="{extra}"]')
    press(f'[data-part="{extra}"] .tree-name')
    press('#browser-actions [data-action=alone]')
    assert 'Area 40 mm²' in summary() and call('inspect_section')['area_mm2'] == 40
    assert call('export', format='svg', section={})['width'] == 10
    layout('alone')
    press('#alonebar [data-action=alone-off]')
    p.click('[data-action=section-off]')
    p.wait('getComputedStyle(document.getElementById("viewport")).getPropertyValue("--section").trim() === "0px"')
    assert len(call('get_document')['features']) == len(before['features']) + 2
    call('undo')
    assert next(q for q in call('get_document')['parts'] if q['id'] == extra)['hidden']
    print('PASS shown parts, Show alone, Whole and Undo')


if __name__ == '__main__':
    SHOTS.mkdir(exist_ok=True)
    with Browser(size=(1440, 900)) as browser:
        run(browser.page, sys.argv[1] if len(sys.argv) > 1 else 'index.html')
        assert not browser.page.errors(), browser.page.errors()
    print('ALL SECTION CHECKS PASSED')
