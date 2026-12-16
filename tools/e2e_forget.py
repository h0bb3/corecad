"""New address and Disconnect while the bridge is down, in the real page against a local relay (t554).

Run with: python tools/e2e_forget.py (Node as for e2e_bridge.py). Signed in with the local store's
development sign-in, the tab connects with the cloud on, and the relay keeps its copy on disk. Then the relay
stops, the person makes a new address (and, in a second round, disconnects) through the Connect dialog,
and the dialog says that the deletion waits. When the relay is back the copy goes from its disk, the old
address finds no tab, and the dialog says nothing more of it. Also: the watching page's code is shown only
when asked for and hidden again when the dialog closes; signed out, the dialog speaks of no cloud.
Synthetic projects, a throwaway store and keepDir; nothing leaves this machine.
"""
import os
import pathlib
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT, chrome_path  # noqa: E402
from e2e_bridge import Mcp, code_key, node_path  # noqa: E402


def step(text):
    print('PASS ' + text)


class Relay:
    """The relay as a process that can be stopped and started again on the same port, with the same disk."""

    def __init__(self, node, port, store_dir, cloud_dir):
        self.node, self.port, self.proc = node, port, None
        self.env = {**os.environ, 'CORECAD_CHROME': os.environ.get('CORECAD_CHROME') or chrome_path(), 'PORT': str(port), 'ALLOW_LOCAL': '1',
                    'CLOUD': '1', 'TOOK_MS': '2500', 'STORE_DIR': store_dir, 'STORE_DEV': '1', 'CLOUD_DIR': cloud_dir}

    def up(self, cloud=True):
        # cloud=False: the cloud refuses to start (its Node is not there), as a host whose isolation check fails
        env = self.env if cloud else {**self.env, 'CORECAD_NODE': str(pathlib.Path(tempfile.gettempdir()) / 'no-such-node')}
        self.proc = subprocess.Popen([self.node, str(ROOT / 'bridge' / 'server.js')], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        line = self.proc.stdout.readline()
        if not cloud:
            assert 'the cloud is off' in line, 'the cloud started: ' + line
            line = self.proc.stdout.readline()
        assert 'listening' in line, 'the relay did not start: ' + line

    def down(self):
        if self.proc:
            self.proc.terminate()
            self.proc.wait(20)
            self.proc = None


def run(p, relay, cloud_dir):
    port = relay.port
    page = f'index.html?test=1&bridge=ws://127.0.0.1:{port}/CoreCAD/ws'
    page_in = page + f'&store=http://127.0.0.1:{port}/CoreCAD/store'
    kept = lambda: sorted(f.stem for f in pathlib.Path(cloud_dir).glob('*.json'))

    def wait_kept(want, timeout=15):
        end = time.time() + timeout
        while kept() != want and time.time() < end:
            time.sleep(0.2)
        assert kept() == want, (kept(), want)

    def dialog():
        if not p.js('!!document.getElementById("bridge-address")'):
            p.click('#connect-button')
        p.wait('!!document.getElementById("bridge-address")')

    def tap(sel):
        """Clicks a control of the dialog, scrolled into its view first (the dialog scrolls in its middle)."""
        p.js(f'document.querySelector({sel!r}).scrollIntoView({{block: "center"}})')
        p.click(sel)

    def close():
        tap('[data-modal="close"]')
        p.wait('!document.getElementById("bridge-address")')

    # ---- signed out: no cloud in the dialog's words, and the code for the watching page only when asked for
    p.goto(page)
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    p.js('corecad.run("new_document", {})')
    dialog()
    tap('[data-modal="toggle"]')
    p.wait('corecad.bridge.status === "on" && !!document.querySelector("[data-modal=show-qr]")', timeout=20)
    text = p.js('document.querySelector("#modal-root .panel-body").textContent')
    assert 'unless you use the cloud' not in text and 'if the cloud is on' not in text, 'signed out: no cloud in the steps'
    assert 'Keep this tab open while you work' in text and 'while this tab is connected' in text
    assert p.js('!!document.querySelector("[data-modal=signin]")'), 'the cloud is offered with a way to sign in, which says what it is'
    assert not p.js('!!document.getElementById("bridge-qr") || !!document.getElementById("bridge-second")'), 'no code until asked for'
    code = p.js('corecad.bridge.code')
    assert code not in p.js('document.querySelector(".bridge-second").innerHTML')
    tap('[data-modal="show-qr"]')
    p.wait('!!document.getElementById("bridge-qr") && document.getElementById("bridge-second").value.endsWith("#" + corecad.bridge.code)')
    assert all(p.js('[...document.querySelectorAll("#modal-root button, #modal-root input, #modal-root canvas")].map(e => !!e.title)')), 'every control explains itself'
    # the code comes into view where it was asked for, with Hide under the finger: not back to the dialog's top
    p.wait('document.activeElement?.dataset.modal === "hide-qr"')
    top, room = p.js('(() => { const v = document.querySelector("#modal-root .panel-body").getBoundingClientRect(), q = document.getElementById("bridge-qr").getBoundingClientRect(); return [q.top - v.top, v.bottom - q.top]; })()')
    assert top >= -1 and room > 120, f'the code is in view ({top:.0f}, {room:.0f})'
    p.screenshot(ROOT / '.scratch' / 'e2e_forget_qr_shown.png')
    tap('[data-modal="hide-qr"]')
    p.wait('!document.getElementById("bridge-qr")')
    tap('[data-modal="show-qr"]')
    p.wait('!!document.getElementById("bridge-qr") && document.getElementById("bridge-qr").width > 20', timeout=30)
    p.js('document.getElementById("bridge-qr").click()')
    p.wait('!!document.getElementById("qr-big")')
    p.call('Input.dispatchKeyEvent', type='keyDown', key='Escape', code='Escape', windowsVirtualKeyCode=27)
    p.call('Input.dispatchKeyEvent', type='keyUp', key='Escape', code='Escape', windowsVirtualKeyCode=27)
    p.wait('!document.getElementById("bridge-address")')
    assert not p.js('!!document.getElementById("qr-big")'), 'the big code goes with the dialog'
    dialog()
    assert not p.js('!!document.getElementById("bridge-qr")'), 'closed and opened again: hidden again'
    p.screenshot(ROOT / '.scratch' / 'e2e_forget_qr_hidden.png')
    tap('[data-modal="toggle"]')
    p.wait('corecad.bridge.status === "off"')
    close()
    step('signed out: the dialog speaks of no cloud; the watching page\'s code only when asked for, hidden again on close')

    # ---- signed in (the local store's development sign-in), the cloud on: the relay keeps a copy
    p.js("localStorage.setItem('corecad.signin.v1.test.dev', JSON.stringify({ token: 'dev.forget-e2e', expires: '2099-01-01T00:00:00Z', name: 'Tester' }))")
    p.goto(page_in)
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    p.js('corecad.run("new_document", {})')
    p.js('corecad.run("add_part", {})')
    dialog()
    tap('[data-modal="toggle"]')
    p.wait('corecad.bridge.status === "on" && corecad.bridge.standIn', timeout=20)
    old = p.js('corecad.bridge.code')
    old_address = p.js('corecad.bridge.address')
    wait_kept([code_key(old_address)])
    text = p.js('document.querySelector("#modal-root .panel-body").textContent')
    assert 'also while this tab is closed, because the cloud is on' in text, 'signed in with the cloud on: the words say so'
    assert not p.js('!!document.querySelector(".bridge-forget")')

    # ---- the relay goes down; New address in the dialog
    relay.down()
    p.wait('corecad.bridge.status === "retrying"', timeout=20)
    p.js('document.querySelector("#modal-root .panel-body").scrollTop = 1e4')  # read down to the cloud part
    tap('[data-modal="renew"]')
    assert not p.js('!!document.getElementById("bridge-qr")'), 'a new address: no code drawn'
    p.wait('corecad.bridge.code !== ' + repr(old))
    p.wait('!!document.querySelector(".bridge-forget") && document.querySelector(".bridge-forget").textContent.includes("not deleted yet") && (() => { const v = document.querySelector("#modal-root .panel-body").getBoundingClientRect(), f = document.querySelector(".bridge-forget").getBoundingClientRect(); return f.top >= v.top - 1 && f.bottom <= v.bottom + 1; })()', timeout=20)  # and in view
    line = p.js('document.querySelector(".bridge-forget").textContent')
    assert 'old address' in line and 'reaches the server' in line, line
    p.screenshot(ROOT / '.scratch' / 'e2e_forget_waiting.png')
    assert kept() == [code_key(old_address)], 'nothing could go while the relay was down'
    step('New address while the relay is down: the dialog says that the old copy waits to be deleted')

    # ---- the relay is back: the old copy goes, the old address finds nothing
    relay.up()
    p.wait('corecad.bridge.forgetting === 0 && corecad.bridge.status === "on" && corecad.bridge.standIn', timeout=60)
    fresh_address = p.js('corecad.bridge.address')
    wait_kept([code_key(fresh_address)])
    assert not p.js('!!document.querySelector(".bridge-forget")'), 'nothing more to say'
    r = Mcp(old_address).call('get_state')
    assert r.get('isError') and 'No CoreCAD tab' in r['content'][0]['text'], r
    assert not Mcp(fresh_address).call('get_state').get('isError')
    step('the relay back: the old copy is gone from its disk, and the old address gives "No CoreCAD tab"')

    # ---- the same with Disconnect: the tab stays off, the copy still goes
    relay.down()
    p.wait('corecad.bridge.status === "retrying"', timeout=20)
    p.js('document.querySelector("#modal-root .panel-body").scrollTop = 1e4')
    tap('[data-modal="toggle"]')
    p.wait('corecad.bridge.status === "off" && corecad.bridge.forgettingThis')
    p.wait('!!document.querySelector(".bridge-forget") && document.querySelector(".bridge-forget").textContent.includes("this address is not deleted yet") && (() => { const v = document.querySelector("#modal-root .panel-body").getBoundingClientRect(), f = document.querySelector(".bridge-forget").getBoundingClientRect(); return f.top >= v.top - 1 && f.bottom <= v.bottom + 1; })()', timeout=20)
    relay.up()
    p.wait('corecad.bridge.forgetting === 0', timeout=60)
    wait_kept([])
    assert p.js('corecad.bridge.status') == 'off', 'deleting does not connect the tab'
    r = Mcp(fresh_address).call('get_state')
    assert r.get('isError') and 'No CoreCAD tab' in r['content'][0]['text'], r
    close()
    step('Disconnect while the relay is down: the copy goes when it is back, and the tab stays off')

    # ---- the cloud off when the person disconnects (it refused to start): the copy is still on the relay's disk,
    # so the deletion is not done, and the tab keeps it and tries again; it goes once the cloud is back (t603)
    dialog()
    tap('[data-modal="toggle"]')
    p.wait('corecad.bridge.status === "on" && corecad.bridge.standIn', timeout=20)
    address = p.js('corecad.bridge.address')
    wait_kept([code_key(address)])
    relay.down()
    relay.up(cloud=False)
    p.wait('corecad.bridge.status === "on" && !corecad.bridge.standIn', timeout=60)
    p.js('document.querySelector("#modal-root .panel-body").scrollTop = 1e4')
    tap('[data-modal="toggle"]')
    p.wait('corecad.bridge.status === "off" && corecad.bridge.forgettingThis', timeout=20)
    p.wait('!!document.querySelector(".bridge-forget") && document.querySelector(".bridge-forget").textContent.includes("this address is not deleted yet")', timeout=20)
    time.sleep(3)  # the relay has answered meanwhile
    assert p.js('corecad.bridge.forgettingThis'), 'not let go: the relay could not delete it'
    assert kept() == [code_key(address)], kept()
    relay.down()
    relay.up()
    p.wait('corecad.bridge.forgetting === 0', timeout=90)
    wait_kept([])
    assert p.js('corecad.bridge.status') == 'off'
    close()
    step('Disconnect while the cloud is off: not said to be done; the copy goes when the cloud is back')

    errors = [e for e in p.errors() if 'WebSocket' not in e]
    assert not errors, errors
    print('ALL FORGET CHECKS PASSED')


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
                b.page.screenshot(ROOT / '.scratch' / 'e2e_forget_failure.png')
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
