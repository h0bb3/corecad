"""A signed-in person's cloud copies, in the real page against a local relay (t551).

Run with: python tools/e2e_copies.py (Node as for e2e_bridge.py). Signed in with the local store's development
sign-in, the tab connects with the cloud on. A second copy is made under an address this browser does not
have, as a lost one would be. "Your cloud copies" under Connect lists both, marks this address's own,
opens the lost one here (Undo takes it back) and deletes it: its file goes from the relay's disk and its
address finds nothing. Synthetic projects, a throwaway store and keepDir; nothing leaves this machine.
"""
import json
import pathlib
import shutil
import socket
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402
from e2e_bridge import Mcp, code_key, node_path  # noqa: E402
from e2e_forget import Relay  # noqa: E402

LOST = 'LostCodeLostCodeLost12345'
LONG = 'Lost one ' + 'Bracket' * 14  # a name with no place to break


def step(text):
    print('PASS ' + text)


def run(p, relay, cloud_dir):
    port = relay.port
    page_in = f'index.html?test=1&bridge=ws://127.0.0.1:{port}/CoreCAD/ws&store=http://127.0.0.1:{port}/CoreCAD/store'
    kept = lambda: sorted(f.stem for f in pathlib.Path(cloud_dir).glob('*.json'))

    def tap(sel):
        p.js(f'document.querySelector({sel!r}).scrollIntoView({{block: "center"}})')
        p.click(sel)

    p.goto('index.html?test=1')
    p.wait('!!window.corecad')
    p.js("localStorage.setItem('corecad.signin.v1.test.dev', JSON.stringify({ token: 'dev.copies-e2e', expires: '2099-01-01T00:00:00Z', name: 'Tester' }))")
    p.goto(page_in)
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    p.js('corecad.run("new_document", {})')
    p.js('corecad.run("add_part", {})')
    p.click('#connect-button')
    p.wait('!!document.querySelector("[data-modal=toggle]")')
    tap('[data-modal="toggle"]')
    p.wait('corecad.bridge.status === "on" && corecad.bridge.standIn', timeout=20)
    mine = p.js('corecad.bridge.address')

    # a copy under an address this browser does not have: as one made in a browser that was cleared since
    p.js("""(async () => {
        const d = (await corecad.run('get_document', {})).result.document ?? (await corecad.run('get_document', {})).result;
        d.meta = { ...d.meta, name: %s };
        const z = new Uint8Array(await new Response(new Blob([JSON.stringify(d)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
        let s = '';
        for (const b of z) s += String.fromCharCode(b);
        const ws = new WebSocket(new URLSearchParams(location.search).get('bridge'));
        await new Promise((ok) => {
            ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', code: %s, tools: [{ name: 'extrude', description: 'x', inputSchema: { type: 'object' } }], cloud: true, auth: 'dev.copies-e2e' }));
            ws.onmessage = (e) => { if (JSON.parse(e.data).type === 'ready') { ws.send(JSON.stringify({ type: 'doc', doc: btoa(s), epoch: 0 })); setTimeout(() => (ws.close(), ok()), 300); } };
        });
        window.__lostMade = true;
    })()""" % (json.dumps(LONG), json.dumps(LOST)))
    p.wait('window.__lostMade === true', timeout=20)
    end = time.time() + 10
    while len(kept()) < 2 and time.time() < end:
        time.sleep(0.2)
    assert sorted(kept()) == sorted([code_key(mine), code_key('x/' + LOST)]), kept()

    # ---- the list
    tap('[data-modal="copies"]')
    p.wait('document.querySelectorAll(".cloud-copy").length === 2', timeout=20)
    rows = p.js('[...document.querySelectorAll(".cloud-copy")].map(e => e.textContent)')
    assert any('Lost one' in r and 'Delete' in r for r in rows), rows
    assert any('this address' in r and 'go Back and uncheck' in r for r in rows), rows
    assert LOST not in p.js('document.getElementById("modal-root").innerHTML'), 'no code in the list'
    assert all(p.js('[...document.querySelectorAll("#modal-root button")].map(e => !!e.title)')), 'every control explains itself'
    assert p.js('(() => { const b = document.querySelector("#modal-root .panel-body"); return b.scrollWidth <= b.clientWidth + 1; })()'), 'a long name wraps'
    assert min(p.js('[...document.querySelectorAll(".copy-actions button")].map(e => e.getBoundingClientRect().height)')) >= 36, 'actions a finger can hit'
    assert any('go Back and uncheck' in r for r in rows), rows
    p.screenshot(ROOT / '.scratch' / 'e2e_copies_list.png')
    step('Your cloud copies: both listed, this address marked, the lost one deletable, no code shown')

    # ---- open the lost one here, and Undo takes it back
    p.js('window.confirm = () => true')
    lost_id = p.js('[...document.querySelectorAll("[data-modal^=copy-open-]")].find(b => b.closest("li").textContent.includes("Lost one")).dataset.modal.slice(10)')
    tap(f'[data-modal="copy-open-{lost_id}"]')
    p.wait('corecad.doc.meta.name.startsWith("Lost one")', timeout=20)
    p.js('corecad.run("undo", {})')
    p.wait('!corecad.doc.meta.name.startsWith("Lost one")')
    step('Open here: the lost project opens as one undo step')

    # ---- delete it
    p.click('#connect-button')
    p.wait('!!document.querySelector("[data-modal=copies]")')
    tap('[data-modal="copies"]')
    p.wait('document.querySelectorAll(".cloud-copy").length === 2', timeout=20)
    tap(f'[data-modal="copy-delete-{lost_id}"]')
    p.wait('document.querySelectorAll(".cloud-copy").length === 1', timeout=20)
    assert kept() == [code_key(mine)], kept()
    r = Mcp(f'http://127.0.0.1:{port}/CoreCAD/mcp/{LOST}').call('get_state')
    assert r.get('isError') and 'No CoreCAD tab' in r['content'][0]['text'], r
    assert not Mcp(mine).call('get_state').get('isError'), 'this address goes on'
    tap('[data-modal="back"]')
    p.wait('!!document.getElementById("bridge-address")')
    step('Delete: the lost copy goes from the relay\'s disk and its address finds nothing; this tab goes on')

    # ---- this tab is away (closed, asleep, offline) when its own copy is deleted elsewhere: when it is opened again it
    # must not make the copy anew with the address it still has; it is told, and takes a new address (t604)
    old = p.js('corecad.bridge.address')
    p.goto('README.md')  # the same site without CoreCAD: the tab's socket goes, as when it is closed
    p.js("""(async () => {
        const ask = (m) => new Promise((ok) => {
            const ws = new WebSocket(%s);
            ws.onopen = () => ws.send(JSON.stringify({ type: 'owner', auth: 'dev.copies-e2e', ...m }));
            ws.onmessage = (e) => ok(JSON.parse(e.data));
            ws.onclose = (e) => ok({ closed: e.code });
        });
        let list;
        for (let i = 0; i < 200; i++) {
            list = await ask({ op: 'list' });
            if (list.copies?.length === 1 && !list.copies[0].connected) break;
            await new Promise((r) => setTimeout(r, 100));
        }
        window.__deleted = await ask({ op: 'delete', id: list.copies[0].id });
    })()""" % json.dumps(f'ws://127.0.0.1:{port}/CoreCAD/ws'))
    p.wait('window.__deleted && window.__deleted.type === "deleted"', timeout=30)
    assert kept() == [], kept()
    p.goto(page_in)
    p.wait('window.corecad && corecad.bridge.status === "off" && /deleted/.test(corecad.bridge.note)', timeout=60)
    assert p.js('corecad.bridge.address') != old, 'a new address'
    time.sleep(1)
    assert kept() == [], 'the copy was not made again: ' + repr(kept())
    p.click('#connect-button')
    p.wait('!!document.querySelector("[data-modal=toggle]")')
    tap('[data-modal="toggle"]')
    p.wait('corecad.bridge.status === "on" && corecad.bridge.standIn', timeout=20)
    end = time.time() + 10
    while not kept() and time.time() < end:
        time.sleep(0.2)
    assert kept() == [code_key(p.js('corecad.bridge.address'))], kept()
    step('A tab away when its copy was deleted: opened again, it is told and takes a new address; nothing comes back')

    errors = [e for e in p.errors() if 'WebSocket' not in e]
    assert not errors, errors
    print('ALL COPIES CHECKS PASSED')


def main():
    node = node_path()
    if not node:
        print('This test needs Node for the relay: put it on the PATH or set NODE.')
        return 2
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    store_dir, cloud_dir = tempfile.mkdtemp(prefix='corecad-store-'), tempfile.mkdtemp(prefix='corecad-cloud-')
    relay = Relay(node, port, store_dir, cloud_dir)
    relay.up()
    try:
        with Browser(size=tuple(int(n) for n in __import__('os').environ.get('CORECAD_SIZE', '1400x900').split('x'))) as b:
            try:
                run(b.page, relay, cloud_dir)
            except Exception as e:
                b.page.screenshot(ROOT / '.scratch' / 'e2e_copies_failure.png')
                print('FAILED:', repr(e))
                for line in b.page.errors():
                    print('  ', line)
                return 1
        return 0
    finally:
        relay.down()
        shutil.rmtree(store_dir, ignore_errors=True)
        shutil.rmtree(cloud_dir, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
