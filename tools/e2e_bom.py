"""Parts list and real CSV downloads in Chromium. Accepts a local or published URL."""
import csv
import json
import math
import sys
import tempfile
import time
from pathlib import Path

from browser import Browser, ROOT


def run(p, page, downloads):
    p.call('Browser.setDownloadBehavior', behavior='allow', downloadPath=str(downloads))
    p.goto(page)
    p.wait('window.corecadReady && window.corecad && corecad.settled', timeout=120)

    def call(command, **args):
        response = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        assert response['ok'], (command, response)
        return response['result']

    def press(selector):
        p.js(f'document.querySelector({json.dumps(selector)}).scrollIntoView({{block:"nearest",inline:"center"}})')
        if p.js('innerWidth') <= 760:
            p.tap(selector)
        else:
            p.click(selector)

    def size(width, height):
        mobile = width <= 760
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
        p.call('Emulation.setTouchEmulationEnabled', enabled=mobile)
        p.wait(f'innerWidth === {width} && innerHeight === {height}')
        p.js('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')

    def shot(name):
        time.sleep(.2)
        p.screenshot(ROOT / '.scratch' / f'e2e_bom_{name}.png')

    def open_list():
        press('[data-action="export-menu"]')
        p.wait('!!document.querySelector("[data-modal=bom]")')
        press('[data-modal=bom]')
        p.wait('!!document.querySelector(".bom-dialog[aria-modal=true]")')

    def layout():
        problem = p.js("""(() => {
          const modal = document.querySelector('.bom-dialog'), r = modal.getBoundingClientRect();
          if (r.x < 0 || r.y < 0 || r.right > innerWidth || r.bottom > innerHeight) return r.toJSON();
          for (const el of modal.querySelectorAll('.panel-body, tr, button, td, th'))
            if (el.scrollWidth > el.clientWidth + 1) return [el.outerHTML.slice(0,200), el.scrollWidth, el.clientWidth];
          for (const el of modal.querySelectorAll('.panel-actions button')) {
            const b = el.getBoundingClientRect();
            if (document.elementFromPoint(b.x + b.width/2, b.y + b.height/2) !== el) return el.outerHTML;
          }
          return document.documentElement.scrollWidth > innerWidth;
        })()""")
        assert not problem, problem

    def download(bom, label):
        target = downloads / 'Engine-bom.csv'
        press('[data-modal=csv]')
        end = time.time() + 10
        while time.time() < end and not (target.exists() and target.stat().st_size):
            time.sleep(.05)
        with target.open(encoding='utf-8-sig', newline='') as f:
            rows = list(csv.DictReader(f))
        target.rename(downloads / f'{label}.csv')
        assert [r['Type'] for r in rows] == ['Part'] * len(bom['parts']) + ['Material'] * len(bom['materials']) + ['Total']
        for r, source in zip(rows, bom['parts'] + bom['materials'] + [bom['total']]):
            assert None not in r and int(r['Count']) == source.get('part_count', 1)
            for key, column in [('volume_cm3', 'Volume (cm³)'), ('area_cm2', 'Area (cm²)'), ('mass_g', 'Mass (g)')]:
                assert float(r[column]) == source[key], r
            assert r['Material'] == source.get('material', '')
            if r['Type'] == 'Part':
                assert r['Part ID'] == source['part'] and r['Part'] == source['name']
                assert r['Group path'] == ' / '.join(source['groups']) and r['Color'] == ' '.join(source['colors'])
                assert [float(r[axis + ' (mm)']) for axis in 'XYZ'] == source['size_mm']

    engine = json.loads((ROOT / 'assets' / 'engine.corecad').read_text(encoding='utf-8'))
    call('load_document', document=engine)
    call('set_view', view='home')
    original = call('get_document')
    bom = call('get_bom')
    assert [r['name'] for r in bom['parts']] == ['Base', 'Crankcase', 'Cylinder', 'Spark plug', 'Crankshaft', 'Flywheel', 'Piston', 'Rod']
    base = bom['parts'][0]
    assert base['size_mm'] == [150, 90, 8] and base['colors'] == ['#3b4a50']
    # Four Ø9 holes and four R10 corners on the 8 mm thick base plate.
    area = 150 * 90 - 4 * math.pi * 4.5**2 - (4 - math.pi) * 10**2
    assert abs(base['volume_cm3'] - area * 8 / 1000) < .001
    assert bom['total']['part_count'] == 8 and abs(bom['total']['mass_g'] - 934.24) < .01
    assert bom['materials'] == [dict(material='PLA', density_g_cm3=1.24, **bom['total'])]
    for theme in ('light', 'dark'):
        p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': theme}])
        for width, height in ((1440, 900), (390, 844)):
            size(width, height)
            label = f'{theme}_{width}'
            call('set_view', view='home')
            open_list()
            assert p.js("document.querySelectorAll('.bom-parts tbody tr').length") == 8
            assert p.js("document.querySelector('.bom-totals tfoot .bom-mass').innerText") == '934.24'
            assert '150 × 90 × 8' in p.js("document.querySelector('.bom-size').innerText")
            layout()
            shot(label)
            download(bom, label)
            press('[data-modal="pick-o6"] .bom-mass')
            p.wait('!document.querySelector("#bom") && corecad.selectedPart === "o6"')
            assert p.js('corecad.scene.find(b => b.part === "o6").chosen && !document.body.classList.contains("tree-open")')
            assert p.js("""(() => {
              const b = corecad.scene.find(b => b.part === 'o6'), m = b.matrix;
              const c = b.bbox[0].map((x,i) => (x+b.bbox[1][i])/2);
              return corecad.viewport.target.every((x,i) =>
                Math.abs(x - m[i*4+3] - c.reduce((s,y,j) => s+y*m[i*4+j],0)) < 0.01);
            })()"""), 'camera must frame the flywheel'
            shot('focus_' + label)
            assert call('get_document') == original
            print('PASS Engine', label, 'layout, CSV, selection and camera')

    size(1440, 900)
    open_list()
    p.key('Tab', modifiers=8)
    assert p.js('document.activeElement.matches("[data-modal=csv]")')
    p.key('Tab')
    assert p.js('document.activeElement.id === "bom-edit"')
    p.key('Escape')
    assert p.js('document.activeElement.matches("[data-action=export-menu]")')
    open_list()
    p.key('Tab')
    p.key('Enter')
    p.wait('corecad.selectedPart === "o1" && !document.querySelector("#bom")')
    press('#browser-actions [data-action=alone]')
    assert [r['part'] for r in call('get_bom')['parts']] == ['o1']
    open_list()
    assert p.js('document.querySelectorAll(".bom-parts tbody tr").length === 1')
    p.key('Escape')
    press('#alonebar [data-action=alone-off]')
    call('edit_part', part='o7', hidden=True)
    open_list()
    assert p.js('document.querySelectorAll(".bom-parts tbody tr").length === 6'), 'hidden Piston also hides Rod'
    call('edit_part', part='o7', hidden=False)
    assert p.js('document.querySelectorAll(".bom-parts tbody tr").length === 8')
    print('PASS Keyboard, focus return, Show alone and visibility updates while open')

    press('#bom-edit')
    p.js('document.getElementById("bom-material-o6").focus()')
    p.key('s')
    p.wait('corecad.settled && corecad.parts.find(p => p.id === "o6").material === "steel"')
    assert p.js('document.activeElement.id === "bom-material-o6" && document.querySelectorAll(".bom-totals tbody tr").length === 2')
    mixed = call('get_bom')
    assert [m['part_count'] for m in mixed['materials']] == [7, 1]
    assert abs(mixed['total']['mass_g'] - call('center_of_mass')['total_mass_g']) < 1e-6
    assert p.js('document.querySelector("#metrics").textContent.includes("1.25 kg")')
    press('#bom-edit')
    shot('mixed_1440')
    size(390, 844)
    layout()
    shot('mixed_390')
    download(mixed, 'mixed')
    p.key('Escape')
    call('undo')
    assert call('get_bom') == bom
    print('PASS Material choice updates totals, mass, center of mass and CSV in one undo step')

    size(320, 568)
    name = 'Å, "shaft"\n<part>' + 'x'*65
    call('edit_part', part='o1', name=name, material='aluminium')
    open_list()
    layout()
    assert not p.js('!!document.querySelector("#bom part")')
    download(call('get_bom'), 'quoted')
    size(844, 390)
    layout()
    call('new_document')
    assert not p.js('!!document.querySelector("#bom")')
    open_list()
    assert p.js('document.querySelector("[data-modal=csv]").disabled && !!document.querySelector("#bom .props-empty")')
    assert not p.errors(), p.errors()
    print('PASS Narrow and short screens, quoted names, project switch, empty list and no console errors')


if __name__ == '__main__':
    base = sys.argv[1] if len(sys.argv) > 1 else 'index.html'
    with Browser(size=(1440, 900)) as browser, tempfile.TemporaryDirectory() as folder:
        try:
            run(browser.page, base + ('?test=1' if '?' not in base else ''), Path(folder))
        except Exception:
            browser.page.screenshot(ROOT / '.scratch' / 'e2e_bom_failure.png')
            print(browser.page.errors())
            raise
    print('ALL PARTS LIST CHECKS PASSED')
