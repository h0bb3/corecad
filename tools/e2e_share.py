"""Shared folders and files: the page and its commands -> a store (bridge/store.js, Node) on this computer.

Run with: python tools/e2e_share.py. It starts bridge/server.js with a store in a new folder
(STORE_DEV=1: "Bearer dev" is a signed-in person, for the ticket), opens the page with
?store= pointing at it, and goes the whole way: a top folder, a folder in it, a project saved
and saved again, a save from an old version refused, links for looking and for changing, a
linked import into another project that cannot be changed there, a newer version of its file
seen and brought in, a link taken off, the bin; then the same by hand in the Shared dialog, and
the page opened with a link. Last, that the store's files hold nothing readable.

Needs Node: on the PATH, or its path in the NODE environment variable.
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402
from e2e_api import COMMANDS, SHARED  # noqa: E402



def node_path():
    for c in (os.environ.get('NODE'), shutil.which('node')):
        if c and Path(c).exists():
            return c
    return None


def ticket(port):
    req = urllib.request.Request(f'http://127.0.0.1:{port}/CoreCAD/store/ticket', data=b'{}', method='POST',
                                 headers={'Content-Type': 'application/json', 'Authorization': 'Bearer dev'})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read())['ticket']


def run(p, port, store_dir):
    base = f'http://127.0.0.1:{port}/CoreCAD/store'
    p.goto(f'index.html?test=1&store={base}')
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)

    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        if not r['ok']:
            raise AssertionError(f'{command}{args}: {r["error"]}')
        return r['result']

    def fails(command, pattern, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        assert not r['ok'], f'{command}{args} should have failed, gave {str(r)[:300]}'
        assert pattern.lower() in r['error'].lower(), f'{command}: expected "{pattern}" in "{r["error"]}"'
        return r['error']

    def volume():
        return sum(b['volume'] for b in call('get_state')['bodies'])

    def near(a, b, tol=0.05, what=''):
        assert abs(a - b) <= tol, f'{what}: {a} is not {b}'

    def step(text):
        print('PASS ' + text)

    def plate(w, d, h, name):
        part = call('add_part')['part']['id']
        call('edit_part', part=part, name=name)
        s = call('add_sketch', plane='XY', part=part)
        call('add_to_sketch', sketch=s['id'], shapes=[{'type': 'rectangle', 'corner': [0, 0], 'width': w, 'height': d}])
        return part, call('extrude', distance=h)['id']

    names = [t['name'] for t in p.js('corecad.tools')]
    assert names == COMMANDS, sorted(set(names) ^ set(COMMANDS))
    assert 64 < len(names) <= 128, 'relay 0.3.0 takes 128 tools; 0.2.0 took 64, too few with a store: the store needs 0.3.0'
    assert not p.js('document.getElementById("shared-button").hidden')
    step(f'{len(names)} commands with a store: the {len(SHARED)} for shared folders are there, and the Shared button')

    # ---- a top folder, with a ticket from a signed-in person; a folder in it
    owner = call('add_shared_folder', **{'in': ticket(port), 'name': 'Library'})
    assert owner['access'] == 'owner' and '#shared=' in owner['link'], owner
    owner = owner['link']
    top = call('list_shared', link=owner)
    assert top['name'] == 'Library' and top['kind'] == 'folder' and top['contains'] == [] and top['access'] == 'owner', top
    fails('add_shared_folder', 'not valid', **{'in': 'abcdefghijklmnopqrstuv', 'name': 'Nope'})
    fasteners = call('add_shared_folder', **{'in': owner, 'name': 'Fasteners'})
    assert fasteners['name'] == 'Fasteners' and [x['name'] for x in fasteners['path']] == ['Library', 'Fasteners'], fasteners
    fasteners = fasteners['link']
    step('a top folder from a ticket (its owner link), a folder in it')

    # ---- a project saved as a file, saved again; a save from an older version is refused
    call('new_document', name='Plate library')
    part, ext = plate(60, 40, 10, 'Plate')
    near(volume(), 24000)
    fails('save_shared', 'give its "name"', to=fasteners)
    saved = call('save_shared', to=fasteners, name='Plate')['saved']
    assert saved['version'] == 1, saved
    filelink = saved['link']
    assert p.wait('document.getElementById("save-state").textContent').startswith('Shared file Plate · v1')
    call('edit_feature', id=ext, distance=20)
    assert call('save_shared', to=filelink)['saved']['version'] == 2
    listed = call('list_shared', link=filelink)
    assert [v['version'] for v in listed['versions']] == [1, 2] and listed['open_project'] == {'from_version': 2, 'saves_after': 2}, listed
    # someone else saves version 3 (another browser): the store's own client, as that page would
    p.js(f"""(async () => {{
      const {{ createShareClient }} = await import('./src/share/client.js');
      const c = createShareClient({{ base: {json.dumps(base)} }});
      const got = await c.read({json.dumps(filelink)});
      const doc = JSON.parse(got.text);
      doc.features.find((f) => f.type === 'extrude').extent.distance = 30;
      return c.save({json.dumps(filelink)}, 2, JSON.stringify(doc));
    }})()""")
    call('edit_feature', id=ext, distance=25)
    fails('save_shared', 'someone saved version 3', to=filelink)
    near(volume(), 60000, what='nothing of this project was lost')
    opened = call('open_shared', link=filelink)
    assert opened['opened']['version'] == 3 and opened['opened']['newest'] == 3, opened['opened']
    near(volume(), 72000, what='theirs: 30 mm')
    old = call('open_shared', link=filelink, version=1)
    near(volume(), 24000, what='version 1')
    assert old['opened'] == {'name': 'Plate', 'version': 1, 'newest': 3, 'link': filelink}, old['opened']
    call('open_shared', link=filelink)
    step('saved, saved again, someone else saved: a save from the older version is refused; versions 3 and 1 opened')

    # ---- links: one for looking, one for changing
    view = call('share_link', link=owner, access='view', note='the workshop')
    assert view['access'] == 'view' and view['note'] == 'the workshop'
    view = view['link']
    seen = call('list_shared', link=view)
    assert seen['access'] == 'view' and seen['contains'][0]['name'] == 'Fasteners' and 'links' in seen, seen
    plate_by_view = call('list_shared', link=seen['contains'][0]['link'])['contains'][0]
    assert plate_by_view['name'] == 'Plate' and plate_by_view['version'] == 3, plate_by_view
    fails('save_shared', 'looking only', to=plate_by_view['link'])
    fails('add_shared_folder', 'looking only', **{'in': view, 'name': 'Mine'})
    fails('share_link', 'owner link', link=view, access='edit')
    edit = call('share_link', link=fasteners, access='edit')['link']
    assert call('list_shared', link=edit)['access'] == 'edit'
    fails('share_link', 'owner link', link=edit, access='owner')
    ids = {l['note']: l['id'] for l in call('list_shared', link=owner)['links'] if 'note' in l}
    assert 'the workshop' in ids, ids
    step('a view link reads and changes nothing; an edit link; only an owner link makes those')

    # ---- a linked import into another project, through the view link
    call('new_document', name='Machine')
    frame, _ = plate(100, 100, 5, 'Frame')
    got = call('import', format='corecad', link=plate_by_view['link'])
    group = got['part']
    assert group['kind'] == 'linked import' and group['from_file'] == {'file': 'Plate', 'version': 3}, group
    assert got['linked'] == {'file': 'Plate', 'version': 3}
    near(volume(), 50000 + 72000)
    state = call('get_state')
    inner = next(x for x in state['parts'] if x.get('in_import') == group['id'])
    inner_ext = inner['features'][-1]
    fails('edit_feature', 'is part of "plate", a linked import of version 3', id=inner_ext, distance=5)
    fails('move_part', 'linked import', part=inner['id'], position=[0, 0, 50])
    fails('add_sketch', 'linked import', plane={'side': 'top', 'part': inner['id']}, part=inner['id'])
    fails('unlink_part', 'unlink that', part=inner['id'])
    call('move_part', part=group['id'], position=[0, 0, 5])
    near(volume(), 122000)
    fails('import', 'not both', format='corecad', link=view, content={})
    step('a linked import of version 3: nothing in it changes here; the import itself moves')

    # ---- a newer version of its file is seen, and brought in; ids are kept
    p.js(f"""(async () => {{
      const {{ createShareClient }} = await import('./src/share/client.js');
      const c = createShareClient({{ base: {json.dumps(base)} }});
      const got = await c.read({json.dumps(filelink)});
      const doc = JSON.parse(got.text);
      doc.features.find((f) => f.type === 'extrude').extent.distance = 40;
      return c.save({json.dumps(filelink)}, 3, JSON.stringify(doc));
    }})()""")
    p.js('location.reload()', wait=False)
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    newer = p.wait(f'corecad.run("get_state", {{}}).then((r) => r.result.parts.find((x) => x.id === {json.dumps(group["id"])}).from_file.newer)', timeout=20)
    assert newer == 4, newer
    p.click(f'[data-part="{group["id"]}"]')
    assert 'v4 is out' in p.wait(f'document.querySelector(\'[data-part="{group["id"]}"]\').title'), 'the person sees it'
    up = call('update_import', part=group['id'])
    assert up['version'] == 4 and (up['kept'], up['added'], up['removed']) == (1, 0, 0), up
    near(volume(), 50000 + 96000)
    assert next(x for x in call('get_state')['parts'] if x.get('in_import') == group['id'])['id'] == inner['id'], 'the plate keeps its id'
    back = call('update_import', part=group['id'], version=1)
    assert back['version'] == 1
    near(volume(), 50000 + 24000)
    call('undo')
    near(volume(), 50000 + 96000, what='undo')
    step('a newer version (4) seen after a reload, and brought in with its ids; back to 1, and undone')

    # ---- unlinked: the project's own
    call('unlink_part', part=group['id'])
    assert next(x for x in call('get_state')['parts'] if x['id'] == group['id'])['kind'] == 'group'
    call('edit_feature', id=inner_ext, distance=5)
    near(volume(), 50000 + 12000)
    call('undo')
    call('undo')
    assert next(x for x in call('get_state')['parts'] if x['id'] == group['id'])['kind'] == 'linked import'
    step('unlinked, it is changed like any part; undo makes it a linked import again')

    # ---- the view link taken off: the import that came through it no longer reaches its file
    call('remove_link', link=owner, id=ids['the workshop'])
    fails('list_shared', 'opens nothing', link=view)
    fails('update_import', 'opens nothing', part=group['id'])
    step('the view link taken off, and the link the import was given through it with it')

    # ---- the bin, and a new name
    inbin = call('edit_shared', link=filelink, deleted=True)
    assert inbin.get('deleted') is True
    assert call('list_shared', link=fasteners)['contains'][0].get('deleted') is True
    call('open_shared', link=filelink)
    fails('save_shared', 'bin', to=filelink)
    call('edit_shared', link=filelink, deleted=False, name='Plate 60x40')
    assert call('list_shared', link=fasteners)['contains'][0]['name'] == 'Plate 60x40'
    fails('edit_shared', 'give a new', link=filelink)
    step('into the bin and out of it, renamed')

    # ---- by hand: Folders, the explorer
    call('new_document', name='By hand')
    plate(20, 20, 20, 'Cube')
    fx = lambda js: p.js(js)  # noqa: E731
    row_of = lambda name: fx(f'[...document.querySelectorAll("#fx-list [data-fx^=row]")].findIndex((r) => r.textContent.includes({json.dumps(name)}))')  # noqa: E731
    assert p.js('document.getElementById("shared-button").textContent.trim()') == 'Folders'
    p.click('#shared-button')
    p.wait('!!document.querySelector("#fx .fx-side [data-fx^=place]")')
    # On a phone (<= 760 px), Folders (.modal.files) fills the screen edge-to-edge (t1190 review)
    p.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=1, mobile=True)
    fbox = fx('(() => { const r = document.querySelector("#modal-root .modal.files").getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width, height: r.height }; })()')
    assert abs(fbox['top']) <= 1 and abs(fbox['left']) <= 1 and abs(fbox['width'] - 390) <= 1 and abs(fbox['height'] - 844) <= 1, fbox
    p.screenshot(ROOT / '.scratch' / 'e2e-folders-390x844.png')
    p.call('Emulation.setDeviceMetricsOverride', width=1440, height=960, deviceScaleFactor=1, mobile=False)
    side = fx('document.querySelector("#fx .fx-side").textContent')
    assert 'Library' in side and 'Sign in' in side, side
    assert all(fx('[...document.querySelectorAll("#fx button, #fx input, #fx select")].map((e) => !!e.title)')), 'every control explains itself'
    fx('[...document.querySelectorAll(".fx-side [data-fx^=place]")].find((b) => b.textContent.includes("Library")).click()')
    p.wait('document.querySelector(".fx-crumbs")?.textContent.includes("Library")')
    # into Fasteners with the keys: down to it, Enter
    p.click('#fx-list .fx-head')
    for _ in range(row_of('Fasteners') + 1):
        p.key('ArrowDown')
    p.key('Enter')
    p.wait('document.querySelector(".fx-crumbs")?.textContent.includes("Fasteners")')
    # the open project saved here, by the form over the list
    p.click('[data-fx="form:save-here"]')
    p.wait('document.getElementById("fx-form-name")?.value === "By hand"')
    fx('document.getElementById("fx-form-name").value = "Cube"')
    p.click('[data-fx="form-ok"]')
    p.wait(f'{json.dumps("Cube")} && [...document.querySelectorAll("#fx-list .fx-name")].some((n) => n.textContent === "Cube")')
    assert p.js('document.getElementById("save-state").textContent').startswith('Shared file Cube · v1')
    assert 'open here' in fx('document.getElementById("fx-list").textContent')
    # chosen: its versions and links on the right; then a double click on the folder row goes nowhere here, Import does
    p.click(f'#fx-list [data-fx="row:{row_of("Cube")}"]')
    p.wait('document.querySelector(".fx-detail")?.textContent.includes("Versions")')
    (ROOT / '.scratch').mkdir(exist_ok=True)
    p.screenshot(ROOT / '.scratch' / 'share_folder.png')
    p.click('[data-fx="import"]')
    p.wait('!document.querySelector("#modal-root .modal")')
    assert sum(1 for x in call('get_state')['parts'] if x['kind'] == 'linked import') == 1
    # opened again, it is where it was; up a folder with Backspace; a view link of Library from the right
    p.click('#shared-button')
    p.wait('document.querySelector(".fx-crumbs")?.textContent.includes("Fasteners")')
    p.click('#fx-list .fx-head')
    p.key('Backspace')
    p.wait('document.querySelector(".fx-crumbs b")?.textContent === "Library"')
    fx('document.getElementById("fx-note").value = "for a friend"')
    p.click('[data-fx="make-link"]')
    made = p.wait('document.getElementById("fx-made")?.value')
    assert '#shared=' in made, made
    assert 'for a friend' in fx('document.querySelector(".fx-links").textContent')
    p.screenshot(ROOT / '.scratch' / 'share_links.png')
    # renamed with F2, into the bin with Delete, seen in the bin, restored from the menu of a right click
    p.click(f'#fx-list [data-fx="row:{row_of("Fasteners")}"]')
    p.key('F2')
    p.wait('document.activeElement?.id === "fx-form-name"')
    fx('document.getElementById("fx-form-name").value = "Hardware"')
    p.key('Enter')
    p.wait('[...document.querySelectorAll("#fx-list .fx-name")].some((n) => n.textContent === "Hardware")')
    p.click(f'#fx-list [data-fx="row:{row_of("Hardware")}"]')
    p.key('Delete')
    p.wait('!document.getElementById("fx-list").textContent.includes("Hardware")')
    p.click('[data-fx="bin-toggle"]')
    p.wait('document.getElementById("fx-list").textContent.includes("in the bin")')
    p.click(f'#fx-list [data-fx="row:{row_of("Hardware")}"]', button='right')
    p.wait('!!document.querySelector(".fx-menu [data-fx=restore]")')
    p.click('.fx-menu [data-fx="restore"]')
    p.wait('!document.getElementById("fx-list").textContent.includes("in the bin")')
    assert call('list_shared', link=fasteners)['name'] == 'Hardware'
    call('edit_shared', link=fasteners, name='Fasteners')
    # a file opened over a project that has something in it asks twice
    p.click('[data-fx="home"]')
    p.wait('document.querySelector(".fx-crumbs b") === null')
    fx('[...document.querySelectorAll(".fx-side [data-fx^=place]")].find((b) => b.textContent.includes("Library")).click()')
    p.wait('document.querySelector(".fx-crumbs b")?.textContent === "Library"')
    p.click(f'#fx-list [data-fx="row:{row_of("Fasteners")}"]', count=2)
    p.wait('document.querySelector(".fx-crumbs b")?.textContent === "Fasteners"')
    p.click(f'#fx-list [data-fx="row:{row_of("Plate")}"]')
    p.click('.fx-actions [data-fx="open"]')
    p.wait('document.querySelector(".fx-actions [data-fx=open]")?.textContent.includes("Replace")')
    assert call('get_document')['meta']['name'] == 'By hand', 'nothing is replaced on the first click'
    p.click('.fx-actions [data-fx="open"]')
    p.wait('!document.querySelector("#modal-root .modal")')
    assert p.js('document.getElementById("save-state").textContent').startswith('Shared file Plate')
    step('by hand, in Folders: the places, a folder by the keys, the project saved there, imported linked, a view link, renamed, the bin, a menu, a file opened (asked twice)')

    # ---- the page opened with a link
    # a link names the page without this test's ?store=: here it is put back in front of the #shared=
    p.goto(f'index.html?test=1&store={base}#shared=' + made.split('#shared=')[1])
    p.wait('window.corecadReady && window.corecad')
    p.wait('document.querySelector(".fx-crumbs")?.textContent.includes("Library")', timeout=20)
    assert '#shared' not in p.js('location.href'), 'the link is not left in the address bar'
    assert 'You can look at it' in p.js('document.querySelector(".fx-detail").textContent')
    p.screenshot(ROOT / '.scratch' / 'share_arrived.png')
    p.click('[data-fx="close"]')
    step('the page opened with a link shows what it opens, and takes it out of the address bar')

    # ---- nothing readable in the store (while nobody keeps places there)
    blob = b''.join(f.read_bytes() for f in Path(store_dir).rglob('*') if f.is_file())
    for word in ['Library', 'Fasteners', 'Plate library', 'Machine', 'the workshop', 'Extrude', 'corecad']:
        assert word.encode() not in blob, f'"{word}" is in the store'
    secret = owner.split('#shared=')[1].split('.')[1]
    assert secret.encode() not in blob, 'a link secret is in the store'
    step('the store holds no name, no model, no note and no link')

    # ---- signed in: the person's places are kept on the store, for every device they sign in on
    assert call('list_shared')['signed_in'] is None
    fails('add_shared_folder', 'nobody is signed in', name='Nope')
    token = 'dev.signed-in-for-this-test-0123456789'
    p.js("localStorage.setItem('corecad.signin.state', JSON.stringify({ state: 'not-this-one', key: 'corecad.signin.v1.test.dev', made: Date.now() }))")
    p.goto(f'signed-in.html#state=abc123&token={token}&expires=2099-01-01T00:00:00Z&name=Tester')
    p.wait('document.getElementById("head").textContent === "Not signed in"')
    assert not p.js("localStorage.getItem('corecad.signin.v1.test.dev')"), 'a sign-in nobody here asked for is not taken'
    p.js("localStorage.setItem('corecad.signin.state', JSON.stringify({ state: 'abc123', key: 'corecad.signin.v1.test.dev', made: Date.now() }))")
    p.goto(f'signed-in.html?again#state=abc123&token={token}&expires=2099-01-01T00:00:00Z&name=Tester')
    p.wait('document.getElementById("head").textContent === "Signed in"')
    assert '#' not in p.js('location.href') and not p.js("localStorage.getItem('corecad.signin.state')")
    p.goto(f'index.html?test=1&store={base}')
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    home = call('list_shared')
    assert home['signed_in']['name'] == 'Tester' and home['signed_in']['quota_mb'] > 0, home
    assert home['places'] and all(x['kept'] == 'for the person' for x in home['places']), home['places']
    kept = json.loads((Path(store_dir) / 'places' / 'dev.json').read_text())
    assert any(owner.split('#shared=')[1] == x['address'] for x in kept), 'the owner link is kept for the person (readable, as chosen)'
    top = call('add_shared_folder', name='Projects')
    assert top['access'] == 'owner', top
    assert any(x['name'] == 'Projects' for x in call('list_shared')['places'])
    # another device: nothing in this browser, the same sign-in
    p.js("localStorage.removeItem('corecad.shared.places.v1.test.dev')")
    p.goto(f'index.html?test=1&store={base}')
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    names_now = [x['name'] for x in call('list_shared')['places']]
    assert 'Library' in names_now and 'Projects' in names_now, names_now
    step('signed in (signed-in.html takes only a sign-in it asked for): the places kept for the person, a top folder without a ticket, the same places on another device')

    # by hand: who is signed in, their folders, a top folder from the bar over the list; signed out
    p.click('#shared-button')
    p.wait('!!document.querySelector(".fx-account.on")')
    assert 'Tester' in fx('document.querySelector(".fx-account").textContent')
    assert 'My folders' in fx('document.querySelector(".fx-side").textContent')
    p.click('[data-fx="home"]')
    p.wait('!!document.querySelector("[data-fx=\\"form:new-top\\"]")')
    p.click('[data-fx="form:new-top"]')
    fx('document.getElementById("fx-form-name").value = "Drawings"')
    p.click('[data-fx="form-ok"]')
    p.wait('[...document.querySelectorAll("#fx-list .fx-name")].some((n) => n.textContent === "Drawings")')
    p.screenshot(ROOT / '.scratch' / 'share_signed_in.png')
    p.click('[data-fx="sign-out"]')
    p.wait('!document.querySelector(".fx-account.on") && document.querySelector(".fx-account").textContent.includes("Sign in")')
    p.click('[data-fx="close"]')
    assert call('list_shared')['signed_in'] is None
    step('by hand: signed in, My folders, a top folder made from the explorer; signed out')

    errors = [e for e in p.errors() if 'status of 4' not in e]   # the store's refusals arrive as 403/404/409
    assert not errors, errors
    print('ALL SHARE CHECKS PASSED')


def main():
    node = node_path()
    if not node:
        print('This test needs Node for the store: put it on the PATH or set NODE.')
        return 2
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    store_dir = tempfile.mkdtemp(prefix='corecad-store-')
    server = subprocess.Popen([node, str(ROOT / 'bridge' / 'server.js')],
                              env={**os.environ, 'PORT': str(port), 'ALLOW_LOCAL': '1', 'STORE_DIR': store_dir, 'STORE_DEV': '1'},
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        line = server.stdout.readline()
        assert 'with a store' in line, 'the store did not start: ' + line + server.stdout.read()
        with Browser(size=(1400, 900)) as b:
            try:
                run(b.page, port, store_dir)
            except Exception as e:
                (ROOT / '.scratch').mkdir(exist_ok=True)
                b.page.screenshot(ROOT / '.scratch' / 'e2e_share_failure.png')
                print('FAILED:', e)
                for line in b.page.errors():
                    print('  ', line)
                return 1
        return 0
    finally:
        server.terminate()
        shutil.rmtree(store_dir, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
