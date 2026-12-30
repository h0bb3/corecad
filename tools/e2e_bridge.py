"""The whole chain: an MCP client -> the bridge relay (bridge/server.js, Node) -> a CoreCAD tab -> the kernel.

Run with: python tools/e2e_bridge.py. It starts the relay on a free port, opens the page
with ?bridge= pointing at it, connects through the page's own Connect dialog, and then
speaks MCP over HTTP to the address the dialog shows, the way Claude's connector does.

Needs Node (the relay): on the PATH, or its path in the NODE environment variable.
With --port N it uses a relay that is already listening on 127.0.0.1:N instead (it must
allow pages on localhost). With --live it uses the public page and the public relay:
the deployed chain, through whatever stands in front of it.
"""
import base64
import hashlib
import pathlib
import re
import tempfile
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT, chrome_path  # noqa: E402
from e2e_export import read_glb, volume  # noqa: E402
from e2e_stl_import import brick  # noqa: E402



def relay_port(proc, line):
    # PORT=0 leaves the port reserved from listen() on, even with other suites starting.
    match = re.search(r'listening on :(\d+)/', line)
    if not match:
        try:
            proc.wait(timeout=1)
        except subprocess.TimeoutExpired:
            pass
        else:
            line += proc.stdout.read()
        raise RuntimeError('the relay did not start: ' + line)
    return int(match[1])


def node_path():
    for c in (os.environ.get('NODE'), shutil.which('node')):
        if c and Path(c).exists():
            return c
    return None


cloud_dir = None  # where the local relay keeps projects for the cloud (main sets it)


def code_key(address):
    """The name the relay keeps a project under: the SHA-256 of the code in the address."""
    return hashlib.sha256(address.rsplit('/', 1)[1].encode()).hexdigest()


class Mcp:
    """Just enough of an MCP client over Streamable HTTP: JSON-RPC by POST, answers as JSON or as an event stream."""

    def __init__(self, address):
        self.address, self.n = address, 0

    def post(self, message):
        req = urllib.request.Request(self.address, data=json.dumps(message).encode(), method='POST', headers={
            'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream',
            'User-Agent': 'corecad-e2e/1'})   # a front such as Cloudflare refuses Python's default one
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                body, kind, status = r.read().decode(), r.headers.get('Content-Type', ''), r.status
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode() or 'null')
        if not body:
            return status, None
        if 'text/event-stream' in kind:
            data = [line[5:].strip() for line in body.splitlines() if line.startswith('data:')]
            return status, json.loads(data[-1])
        return status, json.loads(body)

    def request(self, method, params=None):
        self.n += 1
        status, answer = self.post({'jsonrpc': '2.0', 'id': self.n, 'method': method, **({'params': params} if params is not None else {})})
        assert status == 200 and answer.get('id') == self.n, (status, answer)
        assert 'error' not in answer, answer
        return answer['result']

    def start(self):
        hello = self.request('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'e2e', 'version': '1'}})
        status, _ = self.post({'jsonrpc': '2.0', 'method': 'notifications/initialized'})
        assert status == 202, status
        return hello

    def call(self, tool, **arguments):
        return self.request('tools/call', {'name': tool, 'arguments': arguments})


LIVE_PAGE = 'https://corecad.vibedit.app/?test=1&connect'
LIVE_PREFIX = 'https://vibedit.app/CoreCAD/mcp/'


def undo_agent(p, mcp, ok, live):
    """The plate after reload has no undo history. Only commits count."""
    hidden = 'document.getElementById("undo-agent").hidden'
    assert p.js(hidden)
    before = p.js('corecad.doc')
    part = before['parts'][0]['id']
    fillet = next(f['id'] for f in before['features'] if f['type'] == 'fillet')
    ok(mcp.call('edit_part', part=part, name='Bracket'))
    assert p.js(hidden)
    ok(mcp.call('get_state'))
    ok(mcp.call('set_color', part=part, color='#328e86'))
    assert p.js('document.getElementById("undo-agent").textContent') == 'Undo agent (2)'
    changed = ok(mcp.call('edit_feature', id=fillet, radius=2))['bodies'][0]['volume']
    assert abs(changed - 23360) > 1
    assert p.js("""(() => {
        const b = document.getElementById('undo-agent');
        return !b.hidden && !b.disabled && b.textContent === 'Undo agent (3)' &&
          b.title === 'Undo 3 agent changes' && b.getAttribute('aria-label') === b.title;
    })()""")
    for width, height in [(1440, 900), (1000, 760), (844, 390), (761, 760), (390, 844)]:
        p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=width == 390)
        p.wait(f'innerWidth === {width} && innerHeight === {height}')
        ok(mcp.call('set_view', fit=True))
        for theme in ('light', 'dark'):
            p.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': theme}])
            p.js('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))')
            clash = p.js("""(() => {
                const fits = e => {
                    const r = e.getBoundingClientRect();
                    return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
                        e.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
                };
                const bar = document.querySelector('.app-actions'), undo = document.getElementById('undo-agent');
                if (!fits(undo) || undo.scrollWidth > undo.clientWidth || document.documentElement.scrollWidth > innerWidth) return 'undo';
                if (!document.getElementById('agent').hidden && !fits(document.getElementById('agent'))) return 'activity';
                // The phone's top bar scrolls. Export stands first in it (t1515) and Help last: each must be reachable
                // at its end of the bar.
                const reach = e => {
                    if (innerWidth > 760) return fits(e);
                    bar.scrollLeft = 0;
                    if (fits(e)) return true;
                    bar.scrollLeft = bar.scrollWidth;
                    return fits(e);
                };
                const clipped = [...bar.querySelectorAll('.export-button,[data-action=help]')].filter(e => !reach(e));
                bar.scrollLeft = 0;
                return clipped.map(e => e.dataset.action).join();
            })()""")
            assert not clash, (width, height, theme, clash)
            if width in (390, 1440, 844):
                kind = 'live' if live else 'local'
                p.screenshot(ROOT / '.scratch' / f'undo-agent-{kind}-{width}-{theme}.png')
    # One press restores the original model and writes just that revision.
    p.js("""(() => {
        const save = Storage.prototype.setItem, send = Worker.prototype.postMessage;
        let saves = 0, builds = 0;
        Storage.prototype.setItem = function(k, ...args) {
            if (k === 'corecad.autosave.v1.test') saves++;
            return save.call(this, k, ...args);
        };
        Worker.prototype.postMessage = function(m, ...args) {
            if (m.type === 'rebuild') builds++;
            return send.call(this, m, ...args);
        };
        window.finishCount = () => {
            Storage.prototype.setItem = save;
            Worker.prototype.postMessage = send;
            return [saves, builds];
        };
    })()""")
    p.click('#undo-agent')
    p.wait('!corecad.busy && ' + hidden)
    assert p.js('finishCount()') == [1, 1]
    assert p.js('corecad.doc') == before == p.js('JSON.parse(localStorage.getItem("corecad.autosave.v1.test"))')
    assert abs(p.js('corecad.build.bodies[0].volume') - 23360) < .01
    p.call('Emulation.setDeviceMetricsOverride', width=1400, height=900, deviceScaleFactor=1, mobile=False)
    p.call('Emulation.setEmulatedMedia', features=[])
    for key, count in zip('yyyz', (1, 2, 3, 2)):
        p.key(key, modifiers=2)
        p.wait('!corecad.busy')
        assert p.js(hidden) == (count == 1)
        if count > 1:
            assert p.js('document.getElementById("undo-agent").textContent') == f'Undo agent ({count})'
        expected = changed if count == 3 else 23360
        assert abs(p.js('corecad.build.bodies[0].volume') - expected) < .01
    p.click('#undo-agent')
    p.wait('!corecad.busy && ' + hidden)
    assert p.js('corecad.doc') == before
    print('PASS Undo agent restores the plate in one save and rebuild, with stepwise Redo and Undo')


def run(p, relay_port=None):
    """relay_port: a relay on this machine; None: the public page and relay."""
    def step(text):
        print('PASS ' + text)

    def ok(result):
        assert not result.get('isError'), result
        return json.loads(result['content'][-1]['text'])

    local = relay_port is not None
    page = f'index.html?test=1&bridge=ws://127.0.0.1:{relay_port}/CoreCAD/ws' if local else LIVE_PAGE
    prefix = f'http://127.0.0.1:{relay_port}/CoreCAD/mcp/' if local else LIVE_PREFIX
    p.goto(page)
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    if p.js('corecad.bridge.status') != 'off':      # left on by an earlier run in this browser profile
        p.js('document.getElementById("connect-button").click()')
        p.wait('!!document.querySelector("[data-modal=toggle]")')
        p.click('[data-modal="toggle"]')
        p.wait('corecad.bridge.status === "off"')
        p.click('[data-modal="close"]')
    p.js('corecad.run("new_document", {})')
    assert p.js('corecad.bridge.status') == 'off', 'nothing connects until the person says so'

    # ---- an empty project offers the connection first, on its start screen
    assert p.js('!document.getElementById("welcome").hidden && !document.getElementById("welcome").classList.contains("no-agent")')
    assert 'works best with an AI agent' in p.js('document.getElementById("welcome").textContent')
    assert p.js('document.getElementById("start-address").value') == p.js('corecad.bridge.address'), 'the address of this tab is shown'
    # Copy for your agent: the address with a note that says what it is; and it connects the tab
    p.js('Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } })')
    p.click('[data-action="start-copy"]')
    p.wait('corecad.bridge.status === "on" && !document.querySelector("[data-action=start-connect]")', timeout=20)
    address = p.js('corecad.bridge.address')
    assert p.js('document.getElementById("start-address").value') == address
    p.wait('!!window.__copied')
    copied = p.js('window.__copied')
    assert address in copied and 'MCP server' in copied and 'corecad' in copied, copied
    p.click('[data-action="start-copy-address"]')
    p.wait(f'window.__copied === {json.dumps(address)}')
    assert 'Connected' in p.js('document.querySelector("#agent-start .bridge-status").textContent')
    assert all(p.js('[...document.querySelectorAll("#agent-start button, #agent-start input")].map(e => !!e.title)')), 'every control explains itself'
    p.click('#connect-button')
    p.wait('!!document.querySelector("[data-modal=toggle]")')
    p.click('[data-modal="toggle"]')
    p.wait('corecad.bridge.status === "off" && !!document.querySelector("[data-action=start-connect]")')
    p.click('[data-modal="close"]')
    # its × puts it away; a new project brings it back
    p.click('[data-action="close-start"]')
    p.wait('document.getElementById("welcome").hidden')
    p.js('corecad.run("new_document", {})')
    p.wait('!document.getElementById("welcome").hidden')
    step('start screen: an empty project offers the connection first, with the address of the tab; Copy for your agent gives the address with a note that says what it is, and connects; its × puts it away, a new project brings it back')

    # ---- the person connects through the dialog
    p.click('#connect-button')
    p.wait('!!document.getElementById("bridge-address")')
    assert 'Not connected' in p.js('document.getElementById("bridge-status").textContent')
    p.click('[data-modal="toggle"]')
    p.wait('corecad.bridge.status === "on"', timeout=20)
    address = p.js('document.getElementById("bridge-address").value')
    assert address.startswith(prefix) and len(address.rsplit('/', 1)[1]) == 24, address
    assert p.js('document.getElementById("connect-button").textContent.trim()') == 'Connected'
    assert all(p.js('[...document.querySelectorAll("#modal-root button, #modal-root input")].map(e => !!e.title)')), 'every control explains itself'
    step('Connect dialog: connected, address shown')

    # ---- an MCP client with that address
    mcp = Mcp(address)
    hello = mcp.start()
    assert hello['serverInfo']['name'] == 'corecad' and 'get_state' in hello['instructions'], hello
    assert hello['instructions'] == p.js("import('./src/api/bridge.js').then(m => m.INSTRUCTIONS)"), 'truncated MCP instructions'
    tools = mcp.request('tools/list')['tools']
    names = [t['name'] for t in tools]
    assert names[0] == 'corecad_status' and {'get_state', 'add_sketch', 'extrude', 'fillet', 'screenshot', 'add_part', 'combine', 'move_part'} <= set(names) and not {'add_box', 'hole'} & set(names) and len(names) == 1 + p.js('corecad.tools.length'), names
    assert all(t['inputSchema']['type'] == 'object' and len(t['description']) > 20 for t in tools)
    p.wait('document.getElementById("welcome").hidden', timeout=10)
    step('initialize and tools/list: %d tools; the start screen goes when the agent comes' % len(names))

    stl_tool = next(t for t in tools if t['name'] == 'import')
    assert 'stl' in stl_tool['inputSchema']['properties']['format']['enum']
    ascii_stl, binary_stl = brick()
    encoded = base64.b64encode(binary_stl).decode()
    for data in (ascii_stl, encoded):
        imported = ok(mcp.call('import', format='stl', content=data))
        assert imported['status'] == 'ok' and imported['bodies'][0]['volume'] == 800
        assert ok(mcp.call('undo'))['bodies'] == []
    step('ASCII and binary STL through import over MCP')

    assert ok(mcp.call('add_part'))['part']['kind'] == 'empty'
    assert p.js('document.getElementById("welcome").hidden'), 'the start screen gives way to what the agent makes'
    assert ok(mcp.call('add_sketch', plane='XY'))['sketch']['entities'] == []
    s = ok(mcp.call('add_to_sketch', shapes=[{'type': 'rectangle', 'corner': [0, 0], 'width': 60, 'height': 40}]))
    assert s['sketch']['degrees_of_freedom'] == 0
    r = ok(mcp.call('extrude', distance=10))
    assert abs(r['bodies'][0]['volume'] - 24000) < 0.01, r
    assert 'glb' in next(t for t in tools if t['name'] == 'export')['inputSchema']['properties']['format']['enum']
    model, = read_glb(base64.b64decode(ok(mcp.call('export', format='glb'))['base64']))
    assert abs(volume(model) - 24000) < .01
    step('GLB over MCP, closed plate at scale')
    assert 'inspect_section' in names
    section = ok(mcp.call('inspect_section', plane='XY', at=5))
    assert (section['area_mm2'], section['perimeter_mm'], section['loops']) == (2400, 200, 1), section
    profile = ok(mcp.call('export', format='svg', section={'plane': 'XY', 'at': 5}))
    assert 'width="60mm" height="40mm"' in profile['text']
    step('inspect_section and SVG export measure the same plate over MCP')
    assert 'sheet' in next(t for t in tools if t['name'] == 'export')['inputSchema']['properties']
    drawing = ok(mcp.call('add_drawing'))['id']
    ok(mcp.call('add_view', look='front', at=[120, 140]))
    for fmt, mark in [('svg', 'width="297mm" height="210mm"'), ('dxf', 'AC1009')]:
        sheet = ok(mcp.call('export', format=fmt, drawing=drawing, sheet=1))
        assert mark in sheet['text'] and 'SHEET' in sheet['text'] and sheet['drawing'] == drawing
    ok(mcp.call('delete_drawing', drawing=drawing))
    step('a workshop drawing as SVG and DXF over MCP')
    com = ok(mcp.call('center_of_mass', show=True))
    assert com == dict(x=30, y=20, z=5, total_mass_g=29.76, balanced=True, margin_mm=20, support_z=0, shown=True), com
    assert p.js('!document.getElementById("combar").hidden')
    assert ok(mcp.call('center_of_mass', show=False))['shown'] is False
    step('center_of_mass over MCP measures the plate and toggles the same 3D overlay')
    bom = ok(mcp.call('get_bom'))
    assert bom['parts'][0]['size_mm'] == [60, 40, 10] and bom['total']['mass_g'] == com['total_mass_g'], bom
    assert bom['materials'][0]['material'] == 'PLA' and bom['total']['area_cm2'] == 68
    step('get_bom over MCP returns the same plate and material totals')
    ok(mcp.call('add_sketch', plane='top'))
    ok(mcp.call('add_to_sketch', shapes=[{'type': 'circle', 'center': [20, 20], 'diameter': 8}]))
    ok(mcp.call('extrude', operation='cut', through_all=True))
    r = ok(mcp.call('fillet', edges={'parallel': 'z'}, radius=4))
    assert abs(r['bodies'][0]['volume'] - 23360) < 0.01, r
    assert p.js('document.getElementById("metrics").textContent').startswith('1 body'), 'the person sees it'
    step('a plate with a hole and four fillets, built over MCP: 23,360 mm3')

    # ---- the person is told that an agent is at work: a line in the view, a frame round it, the Connect button
    told = lambda: p.js('document.getElementById("agent").hidden ? null : document.getElementById("agent").textContent.trim()')
    assert told() == 'An agent is at work · last: fillet', told()
    assert p.js('document.getElementById("viewport").classList.contains("agent-active")'), 'a frame round the view'
    assert p.js('document.getElementById("connect-button").textContent.trim()') == 'Agent working'
    assert 'extrude' in p.js('document.getElementById("agent").title') and 'fillet' in p.js('document.getElementById("agent").title')
    # while a command is being done it says which, and whether it changes the model: the whole model is built again here
    whole = ok(mcp.call('get_document'))
    assert told() == 'An agent is at work · last: get_document', told()
    # A fast rebuild can finish between two DevTools round trips. Observe each UI change in the page.
    p.js("""(() => {
        const e = document.getElementById('agent');
        window.seenStatuses = [];
        window.statusObserver = new MutationObserver(() => seenStatuses.push(e.className + ' | ' + e.textContent.trim()));
        statusObserver.observe(e, {attributes:true, childList:true, subtree:true, characterData:true});
    })()""")
    ok(mcp.call('load_document', document=whole))
    seen = set(p.js('statusObserver.disconnect(), seenStatuses'))
    assert 'agent busy | An agent is changing the model · load_document' in seen, seen
    assert told() == 'An agent is at work · last: load_document' and abs(ok(mcp.call('get_state'))['bodies'][0]['volume'] - 23360) < 0.01
    # the connection (its dialog is still open) lists what was done, newest first
    lines = p.js('[...document.querySelectorAll(".bridge-recent li")].map(e => e.textContent)')
    assert 'get_state' in lines[0] and 'load_document' in lines[1] and 'get_document' in lines[2] and len(lines) == 8, lines
    # and when nothing more is asked for a while, it is over: the tab is only connected again
    p.wait('document.getElementById("agent").hidden', timeout=40)
    assert not p.js('document.getElementById("viewport").classList.contains("agent-active")') and p.js('document.getElementById("connect-button").textContent.trim()') == 'Connected'
    step('an agent at work: the view says what it does while it does it and what it did last; the connection lists it; after a while of nothing it is over')

    bad = mcp.call('fillet', edges={'parallel': 'z'}, radius=500)
    assert bad['isError'] and 'cannot be built' in bad['content'][0]['text'], bad
    assert told() == 'An agent is at work · last: fillet (refused)', told()
    assert abs(ok(mcp.call('get_state'))['bodies'][0]['volume'] - 23360) < 0.01
    wrong = mcp.call('extrude', distanse=3)
    assert wrong['isError'] and 'no argument "distanse"' in wrong['content'][0]['text'], wrong
    gone = mcp.call('add_box', size=[1, 2, 3])
    assert gone['isError'] and 'has no tool "add_box"' in gone['content'][0]['text'], 'a client that still holds an older list of tools is told that the tool is not there: %s' % gone
    shot = mcp.call('screenshot', max=600)
    assert shot['content'][0]['type'] == 'image' and shot['content'][0]['mimeType'] == 'image/png'
    png = base64.b64decode(shot['content'][0]['data'])
    assert png[:8] == b'\x89PNG\r\n\x1a\n' and json.loads(shot['content'][1]['text'])['width'] <= 600
    (ROOT / '.scratch').mkdir(exist_ok=True)
    (ROOT / '.scratch' / 'e2e_bridge.png').write_bytes(png)
    step('refusals come back as errors, a screenshot as a picture')
    assert 'Last command: screenshot' in p.js('document.getElementById("bridge-status").textContent'), 'the dialog shows what was asked'

    # ---- "this": the client is told what the person clicked, and can use it
    import math
    import time
    p.click('[data-modal="close"]')
    p.click(*p.js('corecad.screen([45, 20, 10])'))
    sel = ok(mcp.call('get_selection'))
    face = sel['selected'][0]
    assert face['side'] == 'top' and abs(face['at'][0] - 45) < .5 and abs(face['at'][1] - 20) < .5 and face['made_by'][0]['type'] == 'extrude', face
    ok(mcp.call('add_sketch', plane='this'))
    ok(mcp.call('add_to_sketch', shapes=[{'type': 'circle', 'center': face['at'], 'diameter': 3}]))
    r = ok(mcp.call('extrude', operation='cut', distance=4))
    assert abs(r['bodies'][0]['volume'] - (23360 - math.pi * 2.25 * 4)) < 0.01, r
    time.sleep(.45)
    assert p.js('corecad.pointed && corecad.pointed.type') in ('face', 'edge'), 'the mouse rests on the new hole: that is what it points at now'
    p.screenshot(ROOT / '.scratch' / 'e2e_bridge_pointing.png')
    deeper = ok(mcp.call('edit_feature', id='pointed', distance=6))
    assert deeper['type'] == 'extrude' and abs(deeper['bodies'][0]['volume'] - (23360 - math.pi * 2.25 * 6)) < 0.01, deeper
    ok(mcp.call('undo'))
    assert abs(ok(mcp.call('undo'))['bodies'][0]['volume'] - 23360) < 0.01, 'both are undo steps'
    p.click('#agent')                                   # the line in the view opens the connection
    p.wait('!!document.getElementById("bridge-address")')
    assert 'undo' in p.js('document.querySelector(".bridge-recent li").textContent')
    step('"a hole here" over MCP: a circle on the face that was clicked, where it was clicked, cut; then "this hole" deeper, by pointing at it')

    # ---- the agent reloads the tab itself
    volume_before = ok(mcp.call('get_state'))['bodies'][0]['volume']
    p.js('window.__old = true')
    out = ok(mcp.call('reload_app'))
    assert out['reloading'] is True and out['was'] == p.js('corecad.version'), out
    p.wait('!window.__old && window.corecadReady && window.corecad && corecad.bridge.status === "on" && !corecad.busy', timeout=120)
    assert p.js('corecad.bridge.address') == address, 'the same address after the reload'
    assert abs(ok(mcp.call('get_state'))['bodies'][0]['volume'] - volume_before) < 1e-9
    assert [t['name'] for t in mcp.request('tools/list')['tools']] == names
    undo_agent(p, mcp, ok, not local)
    p.click('#connect-button')
    p.wait('!!document.getElementById("bridge-address")')
    step('reload_app over MCP: the tab comes back by itself, connected, with its project')

    # ---- the person is in charge: disconnect, a new address
    ok(mcp.call('edit_document', name='Before disconnect'))
    ok(mcp.call('get_state'))
    assert p.js('!document.getElementById("agent").hidden'), 'an agent was at work a moment ago'
    p.click('[data-modal="toggle"]')
    p.wait('corecad.bridge.status === "off"')
    assert p.js('document.getElementById("agent").hidden') and not p.js('document.getElementById("viewport").classList.contains("agent-active")'), 'disconnected: nobody is at work in the model'
    gone = mcp.call('get_state')
    assert gone['isError'] and 'No CoreCAD tab is connected' in gone['content'][0]['text'], gone
    assert 'No CoreCAD tab' in mcp.call('corecad_status')['content'][0]['text']
    p.click('[data-modal="toggle"]')
    p.wait('corecad.bridge.status === "on"', timeout=20)
    assert abs(ok(mcp.call('get_state'))['bodies'][0]['volume'] - 23360) < 0.01
    ok(mcp.call('edit_document', name='Reconnected'))
    assert p.js('document.getElementById("undo-agent").hidden'), 'a fresh connection starts a fresh batch'
    p.click('[data-modal="renew"]')
    p.wait(f'corecad.bridge.status === "on" && corecad.bridge.address !== {json.dumps(address)}', timeout=20)
    fresh = p.js('corecad.bridge.address')
    assert mcp.call('get_state')['isError'], 'the old address is dead'
    assert abs(ok(Mcp(fresh).call('get_state'))['bodies'][0]['volume'] - 23360) < 0.01
    step('disconnect cuts the client off; a new address kills the old one')

    if local:
        # ---- the cloud (the local relay has one), for those signed in: the tab goes away, the agent goes on, the tab gets the work back
        assert p.js('corecad.bridge.offered && !corecad.bridge.standIn'), 'the relay has a cloud, but only for those signed in'
        assert p.js('!!document.querySelector("[data-modal=signin]")'), 'the Connect dialog offers to sign in for it'
        p.click('[data-modal="close"]')
        # signed in, with a sign-in the local store takes (STORE_DEV), on a page that uses that store
        page_in = page + f'&store=http://127.0.0.1:{relay_port}/CoreCAD/store'
        p.js("localStorage.setItem('corecad.signin.v1.test.dev', JSON.stringify({ token: 'dev.cloud-e2e', expires: '2099-01-01T00:00:00Z', name: 'Tester' }))")
        p.goto(page_in)
        p.wait('window.corecad && corecad.bridge.status === "on" && corecad.bridge.standIn && !corecad.busy', timeout=120)
        p.click('#connect-button')
        p.wait('!!document.querySelector(".bridge-cloud input:checked")')
        p.click('[data-modal="close"]')
        agent = Mcp(fresh)
        parts = len(ok(agent.call('get_state'))['parts'])
        p.call('Page.navigate', url='about:blank')  # the tab is closed
        time.sleep(0.5)
        r = agent.call('import', format='stl', content=encoded)
        assert ok(r)['bodies'][-1]['volume'] == 800
        assert not r.get('isError') and r['content'][0]['text'].startswith('Note: the CoreCAD tab is away'), r
        assert len(ok(agent.call('get_state'))['parts']) == parts + 1
        assert 'The CoreCAD tab is away' in agent.call('corecad_status')['content'][0]['text']
        shot = agent.call('screenshot')
        image = next(c['data'] for c in shot['content'] if c['type'] == 'image')
        assert base64.b64decode(image).startswith(b'\x89PNG')
        # A failed kernel can still draw the axes and produce a valid PNG. Count the shaded model pixels.
        coverage = p.js("""(async () => {
            const img = new Image();
            img.src = 'data:image/png;base64,' + %s;
            await img.decode();
            const ctx = document.createElement('canvas').getContext('2d');
            ctx.drawImage(img, 0, 0, 200, 140);
            const px = ctx.getImageData(0, 0, 200, 140).data;
            let solid = 0;
            for (let i = 0; i < px.length; i += 4)
                if (Math.abs(px[i] - px[0]) + Math.abs(px[i+1] - px[1]) + Math.abs(px[i+2] - px[2]) > 75) solid++;
            return solid / (200 * 140);
        })()""" % json.dumps(image))
        assert coverage > 0.02, f'The snapshot has no shaded plate ({coverage:.1%} coverage)'
        step(f'headless screenshot shows the plate ({coverage:.1%} coverage)')
        p.goto(page_in)
        p.wait(f'window.corecad && corecad.bridge.status === "on" && !corecad.bridge.away && !corecad.busy && corecad.run("get_state").then(s => s.result.parts.length === {parts + 1})', timeout=120)
        assert 'your agent worked on in the cloud: 3 commands' in p.js('document.getElementById("toast").textContent'), p.js('document.getElementById("toast").textContent')
        r = agent.call('get_state')
        assert not r['content'][0]['text'].startswith('Note'), 'the tab answers again'
        assert ok(r)['bodies'][-1]['volume'] == 800 and ok(r)['features'][-1]['format'] == 'stl'
        ok(agent.call('undo'))
        assert len(ok(agent.call('get_state'))['parts']) == parts, 'the work from the cloud is one step'
        step('the tab closed: the agent works on in the cloud; opened again, the tab gets the work as one undo step')

        p.call('Page.setWebLifecycleState', state='frozen')  # as a phone freezes a tab in the background
        r = agent.call('add_part')
        assert r['content'][0]['text'].startswith('Note: the CoreCAD tab is away'), r
        p.call('Page.setWebLifecycleState', state='active')
        # Awake is not yet in view: headless Chrome leaves a thawed page 'hidden' (147 and 160 alike), and a hidden
        # tab rightly leaves the work with the cloud. Focus makes it visible, as a person coming back to the tab,
        # and it stays on for the steps after: without it the page goes back to 'hidden'.
        p.call('Emulation.setFocusEmulationEnabled', enabled=True)
        p.wait('document.visibilityState === "visible"')
        # Chrome 160 also closes the frozen page's socket on resume (1006): the tab connects again after its backoff.
        # So wait for the tab to be connected and stood in for again, not only for the work, before the next step.
        p.wait(f'corecad.bridge.status === "on" && corecad.bridge.standIn && !corecad.bridge.away && !corecad.busy && corecad.run("get_state").then(s => s.result.parts.length === {parts + 1})', timeout=30)
        end = time.time() + 15  # the relay has the tab's copy of the work back: until then it says it is saving
        while 'is saving the cloud changes' in (said := agent.call('get_state')['content'][0]['text']) and time.time() < end:
            time.sleep(0.25)
        assert not said.startswith('Note') and 'is saving the cloud changes' not in said, said[:200]
        # The thawed tab reads the call it got before it froze, after the relay gave it to the cloud: it asks (`took`
        # with `ask`), hears `gone`, and does not do it again (t608). Before relay 0.6.2 the work was done twice here.
        ok(agent.call('undo'))
        assert len(ok(agent.call('get_state'))['parts']) == parts
        step('a frozen tab: the cloud takes the command; awake again, the tab takes the work back')

        folder = ok(agent.call('add_shared_folder', name='Away'))['link']
        view = ok(agent.call('share_link', link=folder, access='view'))['link']
        p.js("""(() => {
            const d = corecad.doc;
            d.meta.name = 'Edited locally';
            localStorage.setItem('corecad.autosave.v1.test', JSON.stringify(d));
        })()""")
        p.call('Page.navigate', url='about:blank')
        time.sleep(0.5)
        assert ok(agent.call('get_selection'))['tab'] == 'away'
        engine = json.loads((ROOT / 'assets' / 'engine.corecad').read_text(encoding='utf-8'))
        imported = ok(agent.call('import', format='stl', content=ascii_stl))
        assert imported['status'] == 'ok' and imported['bodies'][-1]['volume'] == 800
        step('binary STL from the cloud returned to the page, ASCII STL also builds while away')
        drawing = ok(agent.call('add_drawing'))['id']
        ok(agent.call('edit_drawing', sheets=2))
        ok(agent.call('add_view', look='front', at=[120, 140], sheet=2))
        assert '1/2' in ok(agent.call('export', format='svg', drawing=drawing))['text']
        item = ok(agent.call('export', format='dxf', drawing=drawing, sheet=2, download=True))
        with urllib.request.urlopen(urllib.request.Request(fresh, headers={'X-CoreCAD-File': item['fileId']})) as response:
            dxf = response.read().decode('ascii').splitlines()
        assert '2/2' in dxf and 'LINE' in dxf and 'AC1009' in dxf
        part = ok(agent.call('get_state'))['parts'][-1]
        item = ok(agent.call('export', format='glb', part=part['id'], download=True))
        assert item['filename'].endswith('.glb')
        with urllib.request.urlopen(urllib.request.Request(fresh, headers={'X-CoreCAD-File': item['fileId']})) as response:
            model, = read_glb(response.read())
        assert model['name'] == part['name'] and abs(volume(model) - 800) < .01
        step('away, GLB downloads just the selected solid')
        step('away, SVG defaults to sheet one and DXF downloads the requested sheet')
        # Commands and tool schemas must also work in the tab's stand-in.
        lead = ok(agent.call('add_part'))['part']['id']
        slide = ok(agent.call('add_part'))['part']['id']
        ok(agent.call('set_number', name='stroke', value=5))
        ok(agent.call('move_part', part=slide, position=['stroke', 0, 0], rotation=[0, 'stroke*2', 0]))
        ok(agent.call('add_joint', part=lead, type='slider', axis='x', max='stroke'))
        ok(agent.call('add_joint', part=slide, type='slider', axis='y'))
        ok(agent.call('edit_joint', part=lead, min='-stroke', value=2))
        ok(agent.call('follow_joint', part=slide, follows=lead, ratio='-stroke', offset='stroke/2'))
        ok(agent.call('set_number', name='stroke', value=6))
        moved = ok(agent.call('get_state'))['parts'][-1]
        assert moved['position'][0] == 6 and moved['rotation'][1] == 12 and moved['joint']['value'] == -9, moved
        step('placement and joint formulas work in the cloud')
        ok(agent.call('load_document', document=engine))
        com = ok(agent.call('center_of_mass', show=True))
        assert com['balanced'] and com['margin_mm'] > 40 and com['support_z'] == -55 and not com['shown'], com
        bom = ok(agent.call('get_bom'))
        assert bom['total']['part_count'] == 8 and abs(bom['total']['mass_g'] - com['total_mass_g']) < 1e-6
        draft = ok(agent.call('check_draft', axis='-Z', min_angle_deg=3, show=True))
        assert draft['checked_solids'] == 8 and len(draft['parts']) == 8 and draft['has_undercuts'] and draft['shown'] is False, draft
        lay = ok(agent.call('recommend_orientation', angle_deg=45, show=True))
        assert lay['recommended'] in ('+X', '-X') and lay['checked_solids'] == 8 and len(lay['orientations']) == 6 and lay['shown'] is False, lay
        holes = ok(agent.call('inspect_holes', show=True))
        cut = ok(agent.call('inspect_section', plane='XZ', at=0, flip=True))
        assert cut['area_mm2'] > 0 and cut['loops'] > 1 and len(cut['parts']) > 1, cut
        assert holes['count'] == 16 and len(holes['groups']) == 9 and holes['shown'] is False, holes
        assert [(g['count'], g['diameter_mm'], g['reference']['thread']) for g in holes['groups'] if g['reference']][0] == (4, 9, 'M8'), holes['groups']
        near = ok(agent.call('check_clearance', min_mm=0.5))
        assert near['checked_solids'] == 8 and near['unchecked'] == [], near
        assert [x['distance_mm'] for x in near['pairs'] if sorted(x['names']) == ['Cylinder', 'Piston']] == [0.4], near
        for _ in range(5):
            item = ok(agent.call('export', format='step', download=True))
            if item['bytes'] > 1048576:
                break
            ok(agent.call('import', format='corecad', content=engine))
        assert item['bytes'] > 1048576 and 'text' not in item and 'base64' not in item, item.keys()
        headers = {'X-CoreCAD-File': item['fileId']}
        with urllib.request.urlopen(urllib.request.Request(fresh, headers=headers)) as response:
            data = response.read()
            assert 'no-store' in response.headers['Cache-Control']
        try:
            urllib.request.urlopen(urllib.request.Request(prefix + 'x' * 24, headers=headers))
            raise AssertionError('export accessible through another MCP address')
        except urllib.error.HTTPError as error:
            assert error.code == 404
        assert data.startswith(b'ISO-10303-21') and hashlib.sha256(data).hexdigest() == item['sha256']
        assert agent.call('export', format='step').get('isError')
        step(f"private STEP download ({len(data)} bytes), inline refused")
        assert agent.call('save_shared', to=view, name='Denied').get('isError')
        saved = ok(agent.call('save_shared', to=folder, name='Engine'))['saved']
        assert ok(agent.call('save_shared', to=saved['link']))['saved']['version'] == 2
        assert ok(agent.call('list_shared', link=saved['link']))['open_project']['saves_after'] == 2
        step('away: link rights, save as a file, append a version and list it')
        p.goto(page_in)
        p.wait('window.corecad && corecad.bridge.status === "on" && !corecad.bridge.away && !corecad.busy && Object.keys(localStorage).some(k => k.includes(".conflict."))', timeout=120)
        assert p.js('corecad.doc.meta.name') == engine['meta']['name']
        ok(agent.call('undo'))
        assert p.js('corecad.doc.meta.name') == 'Edited locally'
        step('a conflict keeps the local version across sync and as an undo step')

        p.goto(page_in)
        p.wait('window.corecad && corecad.bridge.status === "on" && !corecad.busy', timeout=120)
        p.click('#connect-button')
        p.wait('!!document.querySelector("[data-modal^=recover-]")')
        p.click('[data-modal="close"]')
        # turned off: the copy is forgotten, and a closed tab is a closed tab again
        p.click('#connect-button')
        p.wait('!!document.querySelector(".bridge-cloud input")')
        p.click('.bridge-cloud input')
        # the relay has said `forgot`: until then the tab keeps the code to delete (t554), and the copy may stand in
        p.wait('!corecad.bridge.cloud && corecad.bridge.status === "on" && corecad.bridge.forgetting === 0 && !corecad.bridge.forgetBusy', timeout=20)
        p.call('Page.navigate', url='about:blank')
        # the page goes (into the back-forward cache, which closes its socket): give that a moment on a busy machine
        end = time.time() + 15
        while 'No CoreCAD tab is connected' not in (said := agent.call('get_state')['content'][0]['text']) and time.time() < end:
            assert not said.startswith('Note'), 'nothing stands in once the cloud is off: ' + said[:160]
            time.sleep(0.25)
        assert 'No CoreCAD tab is connected' in said, said[:200]
        p.goto(page_in)
        p.wait('window.corecad && corecad.bridge.status === "on" && !corecad.busy', timeout=120)
        p.click('#connect-button')
        p.wait('!!document.querySelector(".bridge-cloud input")')
        p.click('.bridge-cloud input')
        p.wait('corecad.bridge.cloud && corecad.bridge.standIn && corecad.bridge.status === "on"', timeout=20)
        end = time.time() + 10  # written a moment after it is sent
        while [f.stem for f in pathlib.Path(cloud_dir).glob('*.json')] != [code_key(fresh)] and time.time() < end:
            time.sleep(0.2)
        assert [f.stem for f in pathlib.Path(cloud_dir).glob('*.json')] == [code_key(fresh)], 'kept on disk, under the SHA-256 of the code'
        step('turned off: the server forgets the copy at once, and the agent waits for the tab')

    # ---- it stays connected over a reload, because the person left it on
    p.click('[data-modal="close"]')
    p.goto(page_in if local else page)
    p.wait('window.corecad && corecad.bridge.status === "on"', timeout=120)
    p.wait('!corecad.busy', timeout=120)
    assert p.js('corecad.bridge.address') == fresh
    assert abs(ok(Mcp(fresh).call('get_state'))['bodies'][0]['volume'] - 23360) < 0.01, 'the autosaved model, over the same address'
    p.click('#connect-button')
    p.wait('!!document.querySelector("[data-modal=toggle]")')
    p.click('[data-modal="toggle"]')
    p.wait('corecad.bridge.status === "off"')
    p.goto(page)
    p.wait('!!(window.corecadReady && window.corecad)')
    time.sleep(0.5)
    assert p.js('corecad.bridge.status') == 'off', 'and stays off once switched off'
    step('left on: reconnects after a reload; switched off: stays off')

    if local:
        # ---- an address for another host is never taken from the page's address
        p.goto('index.html?test=1&bridge=wss://example.com/x/ws')
        p.wait('!!(window.corecad && corecad.bridge)')
        assert p.js('corecad.bridge.address').startswith(LIVE_PREFIX), p.js('corecad.bridge.address')
        step('?bridge= is honoured for localhost only')

    errors = [e for e in p.errors() if 'WebSocket' not in e]
    assert not errors, errors
    print('ALL BRIDGE CHECKS PASSED')


def main():
    if '--port' in sys.argv or '--live' in sys.argv:    # a relay that is already running, here or in public
        with Browser(size=(1400, 900)) as b:
            try:
                run(b.page, None if '--live' in sys.argv else int(sys.argv[sys.argv.index('--port') + 1]))
            except Exception as e:
                b.page.screenshot(ROOT / '.scratch' / 'e2e_bridge_failure.png')
                print('FAILED:', e)
                return 1
        return 0
    node = node_path()
    if not node:
        print('This test needs Node for the relay: put it on the PATH or set NODE.')
        return 2
    store_dir, cloud_dir = tempfile.mkdtemp(prefix='corecad-store-'), tempfile.mkdtemp(prefix='corecad-cloud-')
    globals()['cloud_dir'] = cloud_dir
    relay = subprocess.Popen([node, str(ROOT / 'bridge' / 'server.js')],
                             env={**os.environ, 'CORECAD_CHROME': os.environ.get('CORECAD_CHROME') or chrome_path(), 'PORT': '0', 'ALLOW_LOCAL': '1', 'CLOUD': '1', 'TOOK_MS': '2500', 'STORE_DIR': store_dir, 'STORE_DEV': '1', 'CLOUD_DIR': cloud_dir},
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        line = relay.stdout.readline()
        port = relay_port(relay, line)
        with Browser(size=(1400, 900)) as b:
            try:
                run(b.page, port)
            except Exception as e:
                b.page.screenshot(ROOT / '.scratch' / 'e2e_bridge_failure.png')
                print('FAILED:', e)
                for line in b.page.errors():
                    print('  ', line)
                return 1
        return 0
    finally:
        relay.terminate()
        shutil.rmtree(store_dir, ignore_errors=True)
        shutil.rmtree(cloud_dir, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
