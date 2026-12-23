"""The old address (h0bb3.github.io/corecad) and the new one (corecad.vibedit.app), in one real browser.

Run with: python tools/e2e_move.py (Node as for e2e_bridge.py, and openssl on the PATH). Both addresses and
vibedit.app are played by this machine: Chrome is told to find them here, with a certificate made for the run,
so the pages run under their real origins, each with a storage of its own. Synthetic projects, a throwaway
store and keepDir; the relay and the store are the local ones (their development sign-in).

  - a browser with nothing at the old address goes straight on, with the rest of the address it came by
  - one with work is asked, says yes in the window at the new address, and finds the project, the earlier copy and
    the shared folder there, with what the cloud did while the tab was away; no code and no sign-in goes along,
    nothing is left behind, and the old MCP address opens nothing
  - a browser that has a project there already keeps it open, with the other beside it
  - a closed window, a no, and a page of another origin change nothing
"""
import json
import os
import pathlib
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, Page, Quiet, ROOT, Server, Socket  # noqa: E402
from e2e_bridge import Mcp, code_key, node_path  # noqa: E402
from e2e_forget import Relay  # noqa: E402

OLD = 'https://h0bb3.github.io/corecad/'
NEW = 'https://corecad.vibedit.app/'
LINK = 'AAAAAAAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB'
SHOTS = ROOT / '.scratch'


def step(text):
    print('PASS ' + text)


def ok(result):
    assert not result.get('isError'), result
    return json.loads(result['content'][-1]['text'])


class Sites(Quiet):
    """The two addresses: the project folder, under /corecad/ at the old one; anything else is another site."""

    def do_GET(self):
        host = self.headers.get('Host', '')
        if host.startswith('h0bb3.github.io'):
            if not self.path.startswith('/corecad/'):
                body = b'<!doctype html><title>another site</title>'
                self.send_response(200)
                self.send_header('Content-Type', 'text/html')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                return self.wfile.write(body)
            self.path = self.path[len('/corecad'):]
        super().do_GET()


def certificate(folder):
    exe = shutil.which('openssl')
    if not exe:
        raise SystemExit('openssl is needed on the PATH for the certificate of this run')
    subprocess.run([exe, 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-keyout', 'key.pem', '-out', 'cert.pem', '-subj', '/CN=corecad-e2e',
                    '-addext', 'subjectAltName=DNS:h0bb3.github.io,DNS:corecad.vibedit.app,DNS:vibedit.app'], cwd=folder, check=True, capture_output=True,
                   env={**os.environ, 'MSYS_NO_PATHCONV': '1', 'MSYS2_ARG_CONV_EXCL': '*'})
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(Path(folder) / 'cert.pem', Path(folder) / 'key.pem')
    return tls


class Front(Server):
    """TLS in front of a handler, or of a plain port on this machine (the relay)."""

    def __init__(self, tls, handler=None, port=None):
        super().__init__(('127.0.0.1', 0), handler or SimpleHTTPRequestHandler)
        self.tls, self.to = tls, port
        threading.Thread(target=self.serve_forever, daemon=True).start()

    def handle_error(self, request, client_address):
        pass  # a browser that hangs up in the middle

    def process_request_thread(self, request, client_address):
        try:
            request.settimeout(20)
            secure = self.tls.wrap_socket(request, server_side=True)
        except OSError:
            return request.close()
        if self.to is None:
            return super().process_request_thread(secure, client_address)
        import socket
        try:
            back = socket.create_connection(('127.0.0.1', self.to))
        except OSError:
            return secure.close()
        secure.settimeout(None)

        def pipe(a, b):
            try:
                while data := a.recv(65536):
                    b.sendall(data)
            except OSError:
                pass
            for s in (a, b):
                try:
                    s.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass

        one = threading.Thread(target=pipe, args=(back, secure), daemon=True)
        one.start()
        pipe(secure, back)
        one.join(5)
        secure.close()
        back.close()


def tab_at(b, prefix, timeout=20):
    """The page whose address begins so, in a window the page opened itself."""
    end = time.time() + timeout
    while time.time() < end:
        for t in json.load(urllib.request.urlopen(f'http://127.0.0.1:{b.port}/json')):
            if t['type'] == 'page' and t['url'].startswith(prefix):
                page = Page(Socket(t['webSocketDebuggerUrl']), '')
                page.call('Emulation.setFocusEmulationEnabled', enabled=True)  # as the window a person uses
                return page
        time.sleep(0.1)
    raise TimeoutError('no window at ' + prefix)


def gone(b, prefix, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        if not any(t['type'] == 'page' and t['url'].startswith(prefix) for t in json.load(urllib.request.urlopen(f'http://127.0.0.1:{b.port}/json'))):
            return
        time.sleep(0.1)
    raise AssertionError('the window did not close: ' + prefix)


def visit(p, url):
    p.call('Page.navigate', url=url)


keys = 'Object.keys(localStorage).filter(k => k.startsWith("corecad.")).sort()'
ready = 'window.corecadReady && window.corecad && !corecad.busy'


def run(b, relay, cloud_dir):
    p = b.page
    kept = lambda: sorted(f.stem for f in pathlib.Path(cloud_dir).glob('*.json'))

    def seed(at, **items):
        """Puts things in the storage of an address, from a page there that runs nothing of CoreCAD."""
        visit(p, at + 'assets/corecad.svg')
        p.wait(f'location.href === {at + "assets/corecad.svg"!r} && document.readyState === "complete"')
        p.js(f'(() => {{ localStorage.clear(); for (const [k, v] of Object.entries({json.dumps(items)})) localStorage.setItem(k, v); }})()')

    def arrives(url, timeout=20):
        p.wait(f'location.href === {url!r}', timeout=timeout)

    # ---- nothing there: on to the new address, with the link and the question it came by
    seed(NEW)
    seed(OLD, **{'corecad.theme': 'dark', 'corecad.bridge.code': 'c' * 24, 'corecad.shared.places.v1': '[]', 'corecad.view.code': 'v' * 24})
    visit(p, OLD + '?connect=1#shared=' + LINK)
    p.wait('location.origin === "https://corecad.vibedit.app"')
    assert p.js('location.search') == '?connect=1'
    p.wait(ready, timeout=120)
    p.wait('!!document.querySelector("#modal-root .modal")')  # the shared link was opened here (and is no real one)
    errors = [e for e in p.errors() if 'CoreCAD/store' not in e]
    assert not errors, errors
    visit(p, OLD + 'assets/corecad.svg')
    p.wait('location.origin === "https://h0bb3.github.io" && document.readyState === "complete"')
    assert p.js(keys) == ['corecad.shared.places.v1', 'corecad.theme'], p.js(keys)
    visit(p, OLD + 'view.html#' + 'w' * 24)
    arrives(NEW + 'view.html#' + 'w' * 24)
    step('a browser with nothing at the old address goes on to the new one with its link; no key is left there')

    # ---- work there, an agent connected and the cloud on
    before = '{"token":"dev.move-e2e","expires":"2099-01-01T00:00:00Z","name":"Tester"}'
    seed(NEW)
    seed(OLD, **{'corecad.signin.v1': before, 'corecad.bridge.on': '1', 'corecad.theme': 'light', 'corecad.view.code': 'v' * 24,
                 'corecad.shared.places.v1': json.dumps([{'address': LINK, 'name': 'Bolts & <b>nuts</b>', 'kind': 'folder', 'access': 'owner'}])})
    visit(p, OLD)
    p.wait(ready + ' && corecad.bridge.status === "on" && corecad.bridge.standIn', timeout=120)
    p.wait('document.querySelector("#moved h1")?.textContent === "CoreCAD has a new address"')
    address = p.js('corecad.bridge.address')
    agent = Mcp(address)
    agent.start()
    ok(agent.call('new_document'))
    ok(agent.call('edit_document', name='Bracket'))
    ok(agent.call('add_part'))
    p.js('(async () => { const { keepConflict } = await import("./src/persist.js"), { gzipText } = await import("./src/core/pack.js"); keepConflict("a".repeat(64), await gzipText(localStorage.getItem("corecad.autosave.v1"))); })()')
    end = time.time() + 15
    while kept() != [code_key(address)] and time.time() < end:
        time.sleep(0.1)
    assert kept() == [code_key(address)]
    # the tab goes away, and the cloud works on
    visit(p, 'about:blank')
    p.wait('location.href === "about:blank"')
    ok(agent.call('add_part'))
    visit(p, OLD + '#shared=' + LINK)
    p.wait('!!document.querySelector("#moved [data-moved=go]")', timeout=60)
    p.wait(ready, timeout=120)
    said = p.js('document.getElementById("moved").innerText')
    assert 'corecad.vibedit.app' in said and 'Bracket' in said and '1 earlier copy' in said and 'new MCP address' in said and 'sign in again' in said, said
    assert p.js('document.elementFromPoint(20, 20).closest("#moved") !== null && document.querySelector("header").inert'), 'nothing else can be used'
    assert p.js('[...document.querySelectorAll("#moved button, #moved a")].every(e => e.title)')
    p.screenshot(SHOTS / 'e2e_move_ask.png')

    # a no, and a closed window
    p.click('#moved [data-moved=go]')
    w = tab_at(b, NEW + 'move.html')
    w.wait('!document.getElementById("choice").hidden && !document.getElementById("yes").disabled')
    lines = w.js('[...document.querySelectorAll("#what li")].map(e => e.textContent)')
    assert lines == ['The project “Bracket”', '1 earlier copy of a project', 'Shared: Bolts & <b>nuts</b>'], lines
    assert LINK not in w.js('document.documentElement.outerHTML')
    w.screenshot(SHOTS / 'e2e_move_yes.png')
    w.click('#no')
    gone(b, NEW + 'move.html')
    p.wait('!!document.querySelector("#moved [data-moved=go]")')
    p.click('#moved [data-moved=go]')
    w = tab_at(b, NEW + 'move.html')
    w.wait('!document.getElementById("choice").hidden')
    assert w.js(keys) == [], 'nothing is kept before the yes'
    w.js('setTimeout(() => window.close(), 50)')
    p.wait('document.querySelector("#moved .moved-note")?.textContent.includes("was closed")')
    assert kept() == [code_key(address)] and p.js('corecad.bridge.status') == 'on', 'everything is as it was'
    step('it is asked, by name and without a link; a no and a closed window change nothing')

    # a page of another origin that says the right words is not listened to
    p.click('#moved [data-moved=go]')
    w = tab_at(b, NEW + 'move.html')
    w.wait('!document.getElementById("choice").hidden && !document.getElementById("yes").disabled')
    w.js('window.postMessage({ corecadMove: 1, step: "work", work: { project: null, places: [] } }, "*")')
    p.js('window.postMessage({ corecadMove: 1, step: "took", took: { project: true, copies: [], places: true, problems: [] } }, "*")')
    time.sleep(0.5)
    assert w.js(keys) == [] and 'corecad.autosave.v1' in p.js(keys)

    # yes: with what the cloud did, and without the keys
    w.click('#yes')
    p.wait('document.querySelector("#moved h1").textContent === "Your work is at the new address"', timeout=40)
    p.screenshot(SHOTS / 'e2e_move_done.png')
    said = p.js('document.getElementById("moved").innerText')
    assert 'Copy address' in said and 'Sign in' in said and 'may still keep a copy' not in said, said
    gone(b, NEW + 'move.html')
    assert p.js(keys) == [], p.js(keys)
    assert kept() == [], 'the cloud copy under the old address is gone'
    status, answer = agent.post({'jsonrpc': '2.0', 'id': 99, 'method': 'tools/call', 'params': {'name': 'get_state', 'arguments': {}}})
    assert 'No CoreCAD tab' in json.dumps(answer) or 'not connected' in json.dumps(answer).lower(), (status, answer)
    assert p.js('document.querySelector("#moved a.primary").href') == NEW + '#shared=' + LINK
    p.js('document.querySelector("#moved a.primary").click()')
    p.wait('location.origin === "https://corecad.vibedit.app"')
    p.wait(ready, timeout=120)
    assert p.js('corecad.doc.meta.name') == 'Bracket' and p.js('corecad.parts.length') == 2, p.js('[corecad.doc.meta.name, corecad.parts.length]')
    assert p.js('corecad.bridge.address') != address and p.js('corecad.bridge.status') == 'off'
    now = p.js(keys)
    assert not [k for k in now if 'signin' in k or k.endswith(('.on', '.kept', '.forget', 'view.code'))], now
    assert p.js('JSON.parse(localStorage.getItem("corecad.shared.places.v1"))[0].address') == LINK
    assert 'corecad.autosave.v1.conflict.' + 'a' * 64 in now
    visit(p, OLD)
    p.wait('location.origin === "https://corecad.vibedit.app"')
    step('yes: the project with what the cloud did, the earlier copy and the folder are there; the code and the sign-in are not; the old address is empty, its cloud copy deleted, and it goes on by itself')

    # ---- a new address of its own: an agent works there
    p.wait(ready, timeout=120)
    p.js('document.querySelector("#connect-button").click()')
    p.wait('!!document.querySelector("[data-modal=toggle]")')
    assert 'Earlier local copy 1' in p.js('document.querySelector("#modal-root").textContent')
    p.js('document.querySelector("[data-modal=toggle]").click()')
    p.wait('corecad.bridge.status === "on"', timeout=20)
    agent = Mcp(p.js('corecad.bridge.address'))
    agent.start()
    assert len(ok(agent.call('get_state'))['parts']) == 2
    step('an agent works at the new MCP address')

    # ---- a project is open there already, and another tab with nothing opens what arrives
    mine = p.js('localStorage.getItem("corecad.autosave.v1")')
    seed(OLD, **{'corecad.autosave.v1': mine.replace('"Bracket"', '"Second"')})
    visit(p, OLD)
    p.wait('!!document.querySelector("#moved [data-moved=go]")', timeout=60)
    p.click('#moved [data-moved=go]')
    w = tab_at(b, NEW + 'move.html')
    w.wait('!document.getElementById("yes").disabled && !document.getElementById("choice").hidden')
    w.click('#yes')
    p.wait('document.querySelector("#moved h1").textContent === "Your work is at the new address"', timeout=40)
    assert 'Another project was open there already' in p.js('document.getElementById("moved").innerText')
    visit(p, NEW)
    p.wait(ready, timeout=120)
    assert p.js('corecad.doc.meta.name') == 'Bracket'
    assert len([k for k in p.js(keys) if '.conflict.' in k]) == 3
    seed(NEW)
    seed(OLD, **{'corecad.autosave.v1': mine})
    empty = b.new_page()
    visit(empty, NEW)
    empty.wait(ready, timeout=120)
    assert empty.js('corecad.doc.meta.name') != 'Bracket'
    p.call('Page.bringToFront')
    visit(p, OLD)
    p.wait('!!document.querySelector("#moved [data-moved=go]")', timeout=60)
    p.click('#moved [data-moved=go]')
    w = tab_at(b, NEW + 'move.html')
    w.wait('!document.getElementById("yes").disabled && !document.getElementById("choice").hidden')
    w.click('#yes')
    p.wait('document.querySelector("#moved h1").textContent === "Your work is at the new address"', timeout=40)
    empty.wait('window.corecad && corecad.doc.meta.name === "Bracket"', timeout=60)
    step('a project that is open there stays, with the other beside it; an empty tab there opens what arrives')

    # ---- a file that cannot be read stays where it is, to download
    seed(NEW)
    seed(OLD, **{'corecad.autosave.v1': '{"broken": true}'})
    visit(p, OLD)
    p.wait('!!document.querySelector("#moved [data-moved=go]")', timeout=60)
    p.click('#moved [data-moved=go]')
    w = tab_at(b, NEW + 'move.html')
    w.wait('!document.getElementById("yes").disabled && !document.getElementById("choice").hidden')
    w.click('#yes')
    p.wait('document.querySelector("#moved h1").textContent === "Not everything came along"', timeout=40)
    assert p.js('localStorage.getItem("corecad.autosave.v1")') == '{"broken": true}' and p.js('!!document.querySelector("#moved [data-moved=download]")')
    w.js('setTimeout(() => window.close(), 50)')
    gone(b, NEW + 'move.html')
    step('a project that cannot be read is not let go of')

    # ---- something begun in a tab at the new address: it saves over what arrives, which is under Connect
    def begin(page=p):
        gone(b, NEW + 'move.html')  # the one of the step before
        visit(page, OLD)
        page.wait('!!document.querySelector("#moved [data-moved=go]")', timeout=60)
        page.click('#moved [data-moved=go]')
        w = tab_at(b, NEW + 'move.html')
        w.wait('!document.getElementById("yes").disabled && !document.getElementById("choice").hidden')
        return w

    title = 'document.querySelector("#moved h1").textContent'
    copies = '(async () => { const { gunzipText } = await import("./src/core/pack.js"); return Promise.all(Object.keys(localStorage).filter(k => k.includes(".conflict.")).map(async k => JSON.parse(await gunzipText(localStorage.getItem(k))).meta.name)); })()'
    seed(NEW)
    visit(empty, NEW)
    empty.call('Page.bringToFront')
    empty.wait(ready, timeout=120)
    empty.key('e')
    empty.wait('corecad.editing')
    assert 'corecad.autosave.v1' not in empty.js(keys)
    p.call('Page.bringToFront')
    seed(OLD, **{'corecad.autosave.v1': mine})
    begin().click('#yes')
    p.wait(title + ' === "Your work is at the new address"', timeout=40)
    assert empty.js('JSON.parse(localStorage.getItem("corecad.autosave.v1")).meta.name') == 'Bracket' and empty.js('corecad.editing')
    empty.js('corecad.run("cancel_edit", {}).then(() => corecad.run("add_part", {})).then(() => 1)')
    assert empty.js('JSON.parse(localStorage.getItem("corecad.autosave.v1")).meta.name') != 'Bracket'
    assert 'Bracket' in empty.js(copies), empty.js(copies)
    step('a tab at the new address that saves over what arrived does not lose it')

    # ---- a tab there with a project of its own, which then keeps a folder too: the ones that came are not lost
    at = lambda name, letter: [{'address': letter * 22 + '.' + 'B' * 22, 'name': name, 'kind': 'folder', 'access': 'owner'}]
    names = 'JSON.parse(localStorage.getItem("corecad.shared.places.v1") ?? "[]").map(p => p.name)'
    gone(b, NEW + 'move.html')
    seed(NEW, **{'corecad.autosave.v1': mine.replace('"Bracket"', '"Own"')})
    visit(empty, NEW)
    empty.wait(ready, timeout=120)
    share = 'const { createSharePage } = await import("./src/share/page.js"); window.share ??= createSharePage({ base: "https://vibedit.app/CoreCAD/store", page: location.href, doc: () => corecad.doc });'
    empty.js('(async () => { %s })()' % share)
    seed(OLD, **{'corecad.shared.places.v1': json.dumps(at('From old', 'E'))})
    begin().click('#yes')
    p.wait(title + ' === "Your work is at the new address"', timeout=40)
    empty.wait('share.places().some(p => p.name === "From old")')
    empty.js('share.remember(%s)' % json.dumps(at('Mine', 'F')[0]))
    assert empty.js(names) == ['From old', 'Mine'], empty.js(names)
    empty.js('localStorage.setItem("corecad.shared.places.v1", %s)' % json.dumps(json.dumps(at('Another tab', 'G') + at('Mine', 'F'))))
    empty.js('share.forget(%s)' % json.dumps(at('Mine', 'F')[0]['address']))
    assert empty.js(names) == ['Another tab'], empty.js(names)
    step('an open tab at the new address keeps the folders that arrive')

    # ---- another tab saves at the old address while the work moves: that stays, and is asked about
    seed(NEW)
    seed(OLD, **{'corecad.autosave.v1': mine})
    w = begin()
    w.js('window.addEventListener("message", (e) => { if (e.data?.step === "work") for (const t = Date.now(); Date.now() - t < 1500; ); })')
    p.js('''window.addEventListener("message", (e) => { if (e.data?.step === "yes") setTimeout(() => localStorage.setItem("corecad.autosave.v1", localStorage.getItem("corecad.autosave.v1").replace('"Bracket"', '"Newer"')), 500); })''')
    w.click('#yes')
    p.wait(title + ' === "Not everything came along"', timeout=40)
    assert '"Newer"' in p.js('localStorage.getItem("corecad.autosave.v1")') and p.js('!!document.querySelector("#moved [data-moved=go]")')
    step('what is saved at the old address meanwhile is not let go of')

    # ---- a page there that is not CoreCAD offers one thing and sends another
    gone(b, NEW + 'move.html')
    seed(NEW)
    seed(OLD)
    p.js('''(() => { const work = { project: null, copies: {}, places: [{ address: "%s", name: "My parts", kind: "folder", access: "owner" }], settings: {} };
        window.said = []; window.other = window.open("%smove.html", "corecad-move", "width=520,height=640");
        window.addEventListener("message", (e) => { said.push(e.data.step);
          if (e.data.step === "ready") other.postMessage({ corecadMove: 1, step: "offer", project: null, copies: 0, places: [], opened: null }, "*");
          if (e.data.step === "yes" && said.filter((s) => s === "yes").length === 1) other.postMessage({ corecadMove: 1, step: "work", work }, "*"); }); })()''' % (LINK, NEW))
    w = tab_at(b, NEW + 'move.html')
    w.wait('!document.getElementById("yes").disabled && !document.getElementById("choice").hidden')
    assert w.js('!document.getElementById("warn").hidden')
    w.click('#yes')
    w.wait('document.getElementById("head").textContent.startsWith("It changed")')
    assert w.js('document.getElementById("yes").disabled') and w.js('document.getElementById("what").textContent') == 'Shared: My parts' and w.js(keys) == []
    w.wait('!document.getElementById("yes").disabled')
    w.js('window.dispatchEvent(new Event("blur"))')
    assert w.js('document.getElementById("yes").disabled')
    w.click('#no')
    gone(b, NEW + 'move.html')
    step('what is kept is what was shown: anything else is asked about first')

    # ---- the cloud worked on, and its copy cannot be fetched: the sign-in is not valid any more, or no server
    def worked_away():
        seed(NEW)
        seed(OLD, **{'corecad.signin.v1': before, 'corecad.bridge.on': '1', 'corecad.autosave.v1': mine})
        visit(p, OLD)
        p.wait(ready + ' && corecad.bridge.status === "on" && corecad.bridge.standIn', timeout=120)
        agent = Mcp(p.js('corecad.bridge.address'))
        agent.start()
        ok(agent.call('edit_document', name='Shared work'))
        code = p.js('corecad.bridge.address')
        end = time.time() + 15  # the relay has this very version: the cloud goes on from it
        while not any('"Shared work"' in f.read_text(encoding='utf-8') for f in pathlib.Path(cloud_dir).glob(code_key(code) + '.json')) and time.time() < end:
            time.sleep(0.1)
        visit(p, 'about:blank')
        p.wait('location.href === "about:blank"')
        ok(agent.call('add_part'))
        return code

    address = worked_away()
    visit(p, OLD + 'assets/corecad.svg')
    p.wait('location.pathname.endsWith("corecad.svg") && document.readyState === "complete"')
    p.js('localStorage.setItem("corecad.signin.v1", localStorage.getItem("corecad.signin.v1").replace("dev.move-e2e", "gone.move"))')
    w = begin()
    w.click('#yes')
    p.wait(title + ' === "The server may have newer work"', timeout=60)
    p.screenshot(SHOTS / 'e2e_move_choice.png')
    assert w.js('document.getElementById("head").textContent') == 'One question' and w.js(keys) == []
    assert 'corecad.autosave.v1' in p.js(keys) and kept() == [code_key(address)]
    p.click('#moved [data-moved=back]')
    gone(b, NEW + 'move.html')
    # downloaded instead: the same question before anything is removed
    p.wait('!!document.querySelector("#moved [data-moved=download]")')
    p.click('#moved [data-moved=download]')
    p.wait(title + ' === "Look in your downloads"')
    p.click('#moved [data-moved=remove]')
    p.wait(title + ' === "The server may have newer work"', timeout=60)
    assert 'corecad.autosave.v1' in p.js(keys) and 'the files you downloaded' in p.js('document.getElementById("moved").innerText')
    w = begin()
    w.click('#yes')
    p.wait(title + ' === "The server may have newer work"', timeout=60)
    p.click('#moved [data-moved=anyway]')
    p.wait(title + ' === "Your work is at the new address"', timeout=40)
    said = p.js('document.getElementById("moved").innerText')
    assert 'Your cloud copies' in said and 'download it if you need it' in said and 'no longer works' not in said, said
    assert kept() == [code_key(address)] and p.js(keys) == [], 'the copy stays for its owner'
    step('work the cloud has and this tab cannot fetch: the person is asked, and the copy stays')

    for f in pathlib.Path(cloud_dir).glob('*'):
        f.unlink()
    relay.down()
    relay.up()
    address = worked_away()
    visit(p, OLD)
    p.wait('!!document.querySelector("#moved [data-moved=go]")', timeout=60)
    relay.down()
    w = begin()
    w.click('#yes')
    p.wait(title + ' === "The server may have newer work"', timeout=60)
    relay.up()
    p.click('#moved [data-moved=again]')
    p.wait(title + ' === "Your work is at the new address"', timeout=60)
    assert kept() == [] and p.js(keys) == []
    visit(p, NEW)
    p.wait(ready, timeout=120)
    assert p.js('corecad.parts.length') == 3, p.js('corecad.parts.length')
    step('no server: trying again brings the work of the cloud along')

    # ---- both changed: what came is not what was shown, so the yes is asked for once more
    address = worked_away()
    visit(p, OLD + 'assets/corecad.svg')
    p.wait('location.pathname.endsWith("corecad.svg") && document.readyState === "complete"')
    p.js('''localStorage.setItem("corecad.autosave.v1", localStorage.getItem("corecad.autosave.v1").replace('"Shared work"', '"Changed here"')); localStorage.removeItem("corecad.bridge.on")''')
    w = begin()
    w.click('#yes')
    w.wait('document.getElementById("head").textContent.startsWith("It changed")', timeout=40)
    p.wait('document.getElementById("moved-body").textContent.includes("changed since you said yes")')
    assert w.js('[...document.querySelectorAll("#what li")].map(e => e.textContent)') == ['The project “Shared work”', '1 earlier copy of a project'] and w.js(keys) == []
    w.wait('!document.getElementById("yes").disabled')
    w.click('#yes')
    p.wait(title + ' === "Your work is at the new address"', timeout=40)
    assert p.js(keys) == [] and kept() == []
    gone(b, NEW + 'move.html')
    visit(p, NEW)
    p.wait(ready, timeout=120)
    assert p.js('corecad.doc.meta.name') == 'Shared work' and 'Changed here' in p.js(copies)
    step('the cloud and this browser both changed it: both are kept, after a second yes')

    # ---- the cloud's work comes twice, since the relay did not hear that it came in; meanwhile another tab saved over
    # it, or it could not be saved the first time. It is saved before the relay lets go of its copy.
    saved = 'JSON.parse(localStorage.getItem("corecad.autosave.v1"))'
    address = worked_away()
    script = p.call('Page.addScriptToEvaluateOnNewDocument', source='''(() => {
        const send = WebSocket.prototype.send, set = Storage.prototype.setItem;
        window.sockets = [];
        WebSocket.prototype.send = function (d) {
          const m = JSON.parse(d);
          if (m.type === "hello") sockets.push(this);
          if (window.deaf !== false && m.received) return;
          return send.call(this, d);
        };
        Storage.prototype.setItem = function (k, v) {
          if (window.full && k === "corecad.autosave.v1") throw Error("the quota is exceeded");
          return set.call(this, k, v);
        }; })()''')['identifier']
    visit(p, OLD)
    p.wait(ready + ' && corecad.parts.length === 3 && corecad.bridge.standIn', timeout=120)
    p.js('localStorage.setItem("corecad.autosave.v1", localStorage.getItem("corecad.autosave.v1").replace(\'"Shared work"\', \'"Other tab"\'))')
    p.js('window.deaf = false; sockets.at(-1).close()')
    p.wait('sockets.length === 2 && ' + saved + '.meta.name === "Shared work"', timeout=20)
    assert p.js(saved + '.parts.length') == 3
    p.call('Page.removeScriptToEvaluateOnNewDocument', identifier=script)
    address = worked_away()
    script = p.call('Page.addScriptToEvaluateOnNewDocument', source='''(() => { const set = Storage.prototype.setItem; window.full = true;
        Storage.prototype.setItem = function (k, v) { if (window.full && k === "corecad.autosave.v1") throw Error("the quota is exceeded"); return set.call(this, k, v); }; })()''')['identifier']
    w = begin()
    p.wait('corecad.parts.length === 3', timeout=20)
    assert p.js(saved + '.parts.length') == 2
    p.js('window.full = false')
    w.click('#yes')
    p.wait(title + ' === "Your work is at the new address"', timeout=60)
    p.call('Page.removeScriptToEvaluateOnNewDocument', identifier=script)
    assert code_key(address) not in kept() and p.js(keys) == []
    gone(b, NEW + 'move.html')
    visit(p, NEW)
    p.wait(ready, timeout=120)
    assert p.js('corecad.parts.length') == 3
    step('the work of the cloud is saved here before the server lets go of it, also when it comes a second time')

    # ---- downloaded, and removed; and the tests' own page there touches nothing
    seed(OLD, **{'corecad.autosave.v1': mine, 'corecad.bridge.code': 'c' * 24, 'corecad.signin.v1': before})
    visit(p, OLD + '?test=1')
    p.wait('location.origin === "https://corecad.vibedit.app"')
    visit(p, OLD + 'assets/corecad.svg')
    p.wait('location.pathname.endsWith("corecad.svg") && document.readyState === "complete"')
    assert p.js(keys) == ['corecad.autosave.v1', 'corecad.bridge.code', 'corecad.signin.v1'], p.js(keys)
    visit(p, OLD)
    p.wait('!!document.querySelector("#moved [data-moved=download]")', timeout=60)
    p.js('window.files = []; HTMLAnchorElement.prototype.click = function () { files.push(this.download); }')
    p.click('#moved [data-moved=download]')
    p.wait(title + ' === "Look in your downloads"')
    assert p.js('files') == ['CoreCAD project.corecad']
    assert 'corecad.autosave.v1' in p.js(keys)
    p.click('#moved [data-moved=remove]')
    p.wait(title + ' === "Nothing is kept here any more"', timeout=60)
    assert p.js(keys) == [], p.js(keys)
    step('downloaded instead: then it can be removed, with the code and the sign-in')


def main():
    node = node_path()
    if not node:
        raise SystemExit('Node is needed: set NODE')
    tmp = tempfile.mkdtemp(prefix='corecad-move-')
    cloud_dir = os.path.join(tmp, 'cloud')
    os.makedirs(cloud_dir)
    os.makedirs(os.path.join(tmp, 'tls'))
    import socket
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    relay = Relay(node, port, os.path.join(tmp, 'store'), cloud_dir)
    tls = certificate(os.path.join(tmp, 'tls'))
    sites, front = Front(tls, partial(Sites, directory=str(ROOT))), Front(tls, port=port)
    here, there = sites.server_address[1], front.server_address[1]
    flags = ['--ignore-certificate-errors',
             '--disable-features=LocalNetworkAccessChecks',  # vibedit.app is this machine here, and a public address elsewhere
             f'--host-resolver-rules=MAP h0bb3.github.io 127.0.0.1:{here}, MAP corecad.vibedit.app 127.0.0.1:{here}, MAP vibedit.app 127.0.0.1:{there}']
    try:
        relay.up()
        with Browser(size=(1280, 860), flags=flags) as b:
            # Mcp() posts to https://vibedit.app: this machine's relay, by its plain port
            real = Mcp.__init__
            Mcp.__init__ = lambda self, address: real(self, address.replace('https://vibedit.app/', f'http://127.0.0.1:{port}/'))
            b.page.call('Network.setCacheDisabled', cacheDisabled=False)
            run(b, relay, cloud_dir)
    finally:
        relay.down()
        sites.shutdown()
        front.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)
    print('ALL PASSED')


if __name__ == '__main__':
    main()
