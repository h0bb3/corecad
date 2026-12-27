"""Center of mass in Chromium. Pass a page URL to check its published build."""
import json
import sys
import time

from browser import Browser, ROOT


def run(p, page):
    p.goto(page)
    p.wait('window.corecadReady && window.corecad && corecad.settled', timeout=120)

    def call(command, **args):
        response = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        assert response['ok'], (command, response)
        return response['result']

    def solid(plane, shape, height):
        part = call('add_part')['part']['id']
        sketch = call('add_sketch', part=part, plane=plane)['id']
        call('add_to_sketch', sketch=sketch, shapes=[shape])
        call('extrude', sketch=sketch, distance=height)
        return part

    def size(width, height):
        mobile = width < 1000
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
        p.call('Emulation.setTouchEmulationEnabled', enabled=mobile)
        p.wait(f'innerWidth === {width} && innerHeight === {height}')
        # the canvas follows a frame or two later: a camera set before that fits the old size
        p.js('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
        call('set_view', view='home')
        time.sleep(0.25)

    def press(selector):
        p.js(f'document.querySelector({json.dumps(selector)}).scrollIntoView({{inline:"nearest", block:"nearest"}})')
        if p.js('innerWidth') < 1000:
            p.tap(selector)
        else:
            p.click(selector)

    def text(selector):
        return p.js(f'document.querySelector({json.dumps(selector)}).textContent.trim()')

    def material(value):
        p.js(f"""(() => {{
            const el = document.getElementById('prop-material');
            el.value = {json.dumps(value)};
            el.dispatchEvent(new Event('change', {{bubbles:true}}));
        }})()""")

    def off():
        p.wait('document.getElementById("combar").hidden && !corecad.looking.center_of_mass')
        assert p.js('document.getElementById("com").getAttribute("aria-pressed") === "false"')

    def shot(name):
        time.sleep(.25)
        p.screenshot(ROOT / '.scratch' / f'e2e_com_{name}.png')

    def check_layout():
        problem = p.js("""(() => {
          const v = document.querySelector('#viewport').getBoundingClientRect();
          let bottom = v.top;
          for (const e of document.querySelectorAll('.viewbar, .sectionbar:not([hidden])')) {
            const r = e.getBoundingClientRect();
            if (r.top < bottom || r.bottom > v.bottom || r.left < v.left || r.right > v.right)
              return [e.id, r.toJSON(), bottom];
            bottom = r.bottom;
          }
          for (const e of document.querySelector('#combar').children) {
            const r = e.getBoundingClientRect();
            if (!r.width || document.elementFromPoint(r.x + r.width/2, r.y + r.height/2) !== e)
              return [e.outerHTML, r.toJSON()];
          }
          return document.documentElement.scrollWidth > innerWidth;
        })()""")
        assert not problem, problem

    def check_status_line():
        height, line = p.js("""(() => {
          const e = document.querySelector('#com-status');
          return [e.getBoundingClientRect().height, parseFloat(getComputedStyle(e).fontSize)];
        })()""")
        assert height < 2 * line, (height, line)

    def check_crowded(status, name):
        press('#printbed')
        p.wait('!!corecad.printbed')
        call('set_section', plane='XZ')
        p.wait('!document.getElementById("sectionbar").hidden')
        p.js('document.getElementById("com").scrollIntoView({inline:"nearest"})')
        assert text('#com-status') == status
        shot(name)
        check_layout()
        check_status_line()
        call('set_section', plane=None)
        press('#printbedbar button')
        p.wait('!corecad.printbed')

    def check_ink(center, support, corner):
        # Inspect the transparent overlay itself. A color change somewhere in a PNG
        # would not tell whether the target and both ends of the line followed the camera.
        ink = p.js("""(() => {
          const canvas = document.querySelector('#viewport canvas.overlay'), g = canvas.getContext('2d'),
            r = canvas.getBoundingClientRect(), [c, f, edge] = %s.map(p => corecad.screen(p)),
            pixel = (x,y) => Array.from(g.getImageData(Math.round(x-r.x), Math.round(y-r.y), 1, 1).data);
          const [x,y] = c, quarters = [[4,4], [-4,4], [-4,-4], [4,-4]].map(([u,v]) => pixel(x+u,y+v)[0]);
          const line = [0.35,0.5,0.65,0.8,1].map(t => pixel(x + t*(f[0]-x), y + t*(f[1]-y))[3]);
          return {quarters, line, edge: pixel(...edge)[3]};
        })()""" % json.dumps([center, [*center[:2], support], corner]))
        a, b, c, d = ink['quarters']
        assert a < 50 and b > 240 and c < 50 and d > 240, ink
        assert min(ink['line']) > 150 and ink['edge'] > 150, ink

    call('new_document', name='Balance')
    off()
    block = solid('XY', dict(type='rectangle', center=[0, 0], width=40, height=30), 30)
    call('move_part', part=block, position=[10, -6, -6])
    call('set_view', view='home')
    before = call('get_document')
    stl = call('export', format='stl')['base64']
    png = call('screenshot')['png']
    press('#com')
    p.wait('corecad.looking.center_of_mass')
    assert text('#com-coords') == 'X 10  Y -6  Z 9 mm'
    assert text('#com-status') == 'Balanced · 15 mm margin'
    assert call('screenshot')['png'] != png
    check_ink([10, -6, 9], -6, [-10, -21, -6])
    assert call('export', format='stl')['base64'] == stl
    assert call('get_document') == before
    press('#combar button')
    off()
    p.wait("""(() => {
        const c = document.querySelector('#viewport canvas.overlay'), r = c.getBoundingClientRect(),
          [x, y] = corecad.screen([10,-6,9]);
        return c.getContext('2d').getImageData(x-r.x+4,y-r.y+4,1,1).data[3] === 0;
    })()""")
    call('undo')
    assert call('center_of_mass')['support_z'] == 0, 'Undo must undo Move'
    print('PASS placed block, internal target, plumb line, hull, Off, PNG, STL and Undo')

    # The upper arm and post are a single concave extrusion. A second foot
    # makes the assembly stable even though the plumb line lands in the gap.
    call('new_document', name='Overhanging stand')
    stand = solid('XZ', dict(type='polyline', closed=True,
                            points=[[0, 0], [20, 0], [20, 40], [120, 40], [120, 60], [0, 60]]), 40)
    for w, h in [(1440, 900), (844, 390), (390, 844)]:
        size(w, h)
        press('#com')
        p.wait('corecad.looking.center_of_mass')
        assert call('center_of_mass') == dict(x=47.5, y=-20, z=42.5, total_mass_g=158.72,
                                              support_z=0, balanced=False, margin_mm=-27.5)
        assert text('#com-status') == 'Tips over · 27.5 mm outside support'
        shot(f'tips_{w}')
        check_layout()
        check_ink([47.5, -20, 42.5], 0, [0, -40, 0])
        check_status_line()
        check_crowded('Tips over · 27.5 mm outside support', f'crowded_tips_{w}')
        press('#metrics')
        p.wait('!!document.querySelector("#prop-material")')
        assert text('[data-prop="center-of-mass"]') == text('#com-coords')
        material('steel')
        assert call('center_of_mass')['total_mass_g'] == 1004.8
        assert text('#com-mass') == text('[data-prop="mass"]') == '1 kg'
        shot(f'properties_{w}')
        material('pla')
        press('[data-modal="close"]')
        press('#combar button')
        off()
    print('PASS one-piece L, signed tipping margin, Properties & mass and material changes at 1440, 844 and 390 px, also with Print bed and Section')

    foot = solid('XY', dict(type='rectangle', center=[110, -20], width=20, height=40), 40)
    assert call('center_of_mass', show=True) == dict(x=60, y=-20, z=38, total_mass_g=198.4,
                                                     support_z=0, balanced=True, margin_mm=20, shown=True)
    for w, h in [(390, 844), (844, 390), (1440, 900)]:
        size(w, h)
        press('#printbed')
        p.wait('corecad.printbed && corecad.printbed.fits')
        p.js('document.getElementById("com").scrollIntoView({inline:"nearest"})')
        assert p.js('corecad.printbed.lo[2]') == call('center_of_mass')['support_z']
        assert text('#com-status') == 'Balanced · 20 mm margin'
        for theme in ['light', 'dark']:
            p.call('Emulation.setEmulatedMedia', features=[dict(name='prefers-color-scheme', value=theme)])
            shot(f'bed_{w}_{theme}')
            check_layout()
        press('#printbedbar button')
        p.wait('!corecad.printbed')
        check_crowded('Balanced · 20 mm margin', f'crowded_balanced_{w}')
    press('#explode')
    assert call('center_of_mass')['margin_mm'] == 20
    press('#explode')
    press(f'#browser-content [data-part="{stand}"]')
    press('#browser-actions [data-action="alone"]')
    assert call('center_of_mass')['margin_mm'] == -27.5 and text('#com-status').startswith('Tips over')
    press('#alonebar button')
    assert text('#com-status').startswith('Balanced')
    call('move_part', part=foot, position=[0, 0, 1])
    assert text('#com-status').startswith('Tips over')
    call('undo')
    assert text('#com-status').startswith('Balanced')
    call('edit_part', part=foot, hidden=True)
    assert text('#com-status').startswith('Tips over')
    call('edit_part', part=stand, hidden=True)
    off()
    assert p.js('document.getElementById("com").hidden')
    print('PASS support between two feet, Print bed, light and dark, Explode, Show alone and hidden parts')

    call('edit_part', part=stand, hidden=False)
    press('#com')
    p.wait('corecad.looking.center_of_mass')
    press('[data-action="sketch"]')
    press('#panel [data-plane="XY"]')
    p.wait('corecad.editing')
    off()
    assert p.js('document.getElementById("com").hidden')
    press('[data-action="discard-sketch"]')
    p.wait('!corecad.editing && !document.getElementById("com").hidden')
    press('#com')
    call('add_drawing', part=stand)
    p.wait('!document.getElementById("sheet").hidden')
    off()
    assert not call('center_of_mass', show=True)['shown']
    press('#sheet [data-action="sheet-close"]')
    press('#com')
    p.wait('corecad.looking.center_of_mass')
    call('new_document')
    off()
    print('PASS the overlay resets on Sketch, Drawing and project switch')
    assert not p.errors(), p.errors()


if __name__ == '__main__':
    base = sys.argv[1] if len(sys.argv) > 1 else 'index.html'
    with Browser(size=(1440, 900)) as browser:
        try:
            run(browser.page, base + ('?test=1' if '?' not in base else ''))
        except Exception:
            browser.page.screenshot(ROOT / '.scratch' / 'e2e_com_failure.png')
            print(browser.page.errors())
            raise
    print('ALL CENTER OF MASS CHECKS PASSED')
