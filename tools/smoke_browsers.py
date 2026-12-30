"""Firefox and WebKit with Playwright for Python. Give a local server URL or --live for the public page and MCP.

    python -m pip install playwright
    python -m playwright install firefox webkit
    python tools/smoke_browsers.py --live
"""
import json
import re
import sys
import time

from playwright.sync_api import expect, sync_playwright

from browser import ROOT
from e2e_bridge import LIVE_PREFIX, Mcp
from e2e_export import read_3mf, read_glb, read_stl, volume

LIVE = 'https://corecad.vibedit.app/'


def no_webgl(p, url):
    """Without a renderer there must still be a build, and no PNG with only the labels."""
    p.add_init_script("""localStorage.setItem("skipgc","t");
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
            return type === 'webgl2' ? null : get.call(this, type, ...args);
        };""")
    p.goto(url, timeout=60000)
    expect(p.locator('#metrics')).to_contain_text('8 bodies', timeout=90000)
    expect(p.locator('#view-error')).to_contain_text('WebGL 2')
    expect(p.locator('#view-error')).to_be_visible()
    expect(p.locator('#retry')).to_be_hidden()
    result = p.evaluate('corecad.run("screenshot", {})')
    assert not result['ok'] and 'WebGL 2' in result['error']


def run(p, url, tag, touch):
    def wait(expr, seconds=15):
        # Playwright's wait_for_function uses eval, blocked by the page's CSP in Firefox.
        end = time.monotonic() + seconds
        while not p.evaluate('!!(' + expr + ')'):
            assert time.monotonic() < end, expr
            p.wait_for_timeout(80)

    def press(target):
        if isinstance(target, str):
            item = p.locator(target)
            item.tap() if touch else item.click()
        elif touch:
            p.touchscreen.tap(*target)
        else:
            p.mouse.click(*target)

    def type_size(field, value):
        press(field)
        p.keyboard.type(value)
        assert p.locator(field).input_value() == value, field

    def shot(name):
        # Force a redraw and read the WebGL surface in the same task, without labels or the view cube.
        assert p.evaluate("""() => {
            void corecad.numbers;
            const ctx = document.createElement('canvas').getContext('2d');
            ctx.drawImage(document.querySelector('.solid-surface canvas'), 0, 0, 64, 64);
            return ctx.getImageData(0, 0, 64, 64).data.filter((v, i) => i % 4 === 3 && v > 200).length > 40;
        }"""), f'{name} not drawn'
        p.screenshot(path=ROOT / '.scratch' / f'{tag}-{name}.png')

    errors = []
    def record(message):
        # A browser diagnostic might include a private address.
        errors.append(re.sub(r'[a-zA-Z0-9_-]{24,}', '[redacted]', message)[:350])

    p.set_default_timeout(12000)
    p.on('pageerror', lambda e: record(str(e)))
    p.on('console', lambda m: record(m.text) if m.type == 'error' else None)
    p.add_init_script('localStorage.setItem("skipgc","t")')
    p.goto(url, timeout=60000)
    wait('window.corecadReady && corecad.settled && corecad.pickBodies.length === 8', 90)
    wait('document.querySelector("#sectionbar").textContent.includes("Perimeter")')
    assert p.evaluate("""document.querySelector('#sectionbar').getBoundingClientRect().top -
        document.querySelector('.viewbar').getBoundingClientRect().bottom >= 4"""), 'view bar crowds Section'
    shot('engine')
    if not p.evaluate('!!navigator.xr'):
        press('[data-action=help]')
        assert 'WebXR' in p.locator('#modal-root').inner_text()
        press('[data-modal=close]')
    press('[data-action=new]')
    wait('corecad.settled && !corecad.pickBodies.length')
    press('[data-action=box]')
    preview = 'document.querySelector("#preview-state")?.textContent.includes("Preview ready")'
    wait(preview)
    type_size('#box-x', '60')
    type_size('#box-y', '40')
    wait(preview)
    press('#apply-feature')
    wait('corecad.settled && corecad.pickBodies.length === 1 && document.querySelector("#panel").hidden')
    press(p.evaluate('corecad.screen([0,0,20])'))
    wait('document.querySelector("#context-note").textContent.includes("60 × 40")')
    press('[data-action=hole]')
    wait(preview)
    type_size('#hole-diameter', '10')
    wait(preview)
    press('#apply-feature')
    wait('corecad.settled && document.querySelector("#metrics").textContent.includes("46.43")')
    press(p.evaluate('corecad.screen([20,10,20])'))
    press('#dimensions')
    width = 'corecad.dimensions.find(d => d.key === "size.0")'
    wait(width)
    d = p.evaluate(width)
    press((d['x'], d['y']))
    p.locator('#dim-input').wait_for()
    p.keyboard.type('80')
    press('#dim-ok')
    for button, size in [(None, 80), ('#undo', 60), ('#redo', 80)]:
        if button:
            press(button)
        wait(f'corecad.settled && corecad.doc.features[0].size[0] === {size}')
    shot('model')
    press('#dimensions')
    press('#section')
    wait('document.querySelector("#sectionbar").innerText.includes("1400 mm²")')
    shot('section')
    press('#section')

    files = {}
    for fmt in ['stl', '3mf', 'step', 'glb', 'corecad']:
        if fmt != 'corecad':
            press('[data-action=export-menu]')
        with p.expect_download(timeout=30000) as event:
            press('[data-action=save]' if fmt == 'corecad' else f'[data-modal="{fmt}"]')
        file = event.value
        assert file.suggested_filename.endswith('.' + fmt), file.suggested_filename
        files[fmt] = file.path().read_bytes()
        if fmt != 'corecad':
            assert len(files[fmt]) == p.evaluate('window.__lastExport.size')
        print(tag, fmt, len(files[fmt]))
    assert read_stl(files['stl'])[1] == [[-40, -20, 0], [40, 20, 20]]
    for model, in (read_3mf(files['3mf']), read_glb(files['glb'])):
        assert abs(volume(model) - 62429) < 10
    assert b'MANIFOLD_SOLID_BREP' in files['step'] and files['step'].rstrip().endswith(b'END-ISO-10303-21;')
    for action, fmt, count in [('import', 'stl', 2), ('open', 'corecad', 1)]:
        with p.expect_file_chooser() as picker:
            press(f'[data-action={action}]')
        picker.value.set_files(dict(name='Part.' + fmt, mimeType='application/octet-stream', buffer=files[fmt]))
        wait(f'corecad.settled && corecad.pickBodies.length === {count}', 45)
    assert p.evaluate('corecad.doc.features[0].size') == [80, 40, 20]
    assert not errors, errors
    if url == LIVE:
        press('#connect-button')
        press('[data-modal=toggle]')
        wait('corecad.bridge.status === "on"', 30)
        address = p.locator('#bridge-address').input_value()
        assert address.startswith(LIVE_PREFIX)
        try:
            client = Mcp(address)
            client.start()
            result = client.call('get_state')
            assert not result.get('isError')
            body, = json.loads(result['content'][-1]['text'])['bodies']
            assert abs(body['volume'] - 62429) < 1
        except Exception:
            raise AssertionError('MCP did not return the reopened solid') from None
        finally:
            press('[data-modal=toggle]')
            wait('corecad.bridge.status === "off"')
        assert not errors, errors
    print('PASS', tag)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('Usage: python tools/smoke_browsers.py --live | http://localhost:8000/')
    url = LIVE if sys.argv[1] == '--live' else sys.argv[1]
    with sync_playwright() as pw:
        for engine in [pw.firefox, pw.webkit]:
            browser = engine.launch()
            try:
                print(engine.name, browser.version)
                for w, h in [(390, 844), (1440, 900)]:
                    page = browser.new_page(viewport=dict(width=w, height=h), has_touch=w == 390)
                    try:
                        run(page, url, f'{engine.name}-{w}', w == 390)
                    finally:
                        page.close()
                no_webgl(browser.new_page(), url)
                print('PASS', engine.name, 'without WebGL 2')
            finally:
                browser.close()
