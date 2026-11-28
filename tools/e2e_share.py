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
from e2e_api import COMMANDS  # noqa: E402

SHARED = 'add_shared_folder list_shared open_shared save_shared edit_shared share_link remove_link update_import'.split()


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
    assert sorted(names) == sorted(COMMANDS + SHARED), sorted(set(names) ^ set(COMMANDS + SHARED))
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

    # ---- by hand: the Shared dialog
    call('new_document', name='By hand')
    plate(20, 20, 20, 'Cube')
    p.click('#shared-button')
    p.wait('!!document.querySelector("[data-modal^=place]")')
    assert 'Library' in p.js('document.getElementById("modal-root").textContent'), 'the owner link is remembered'
    assert all(p.js('[...document.querySelectorAll("#modal-root button, #modal-root input")].map((e) => !!e.title)')), 'every control explains itself'
    p.js('[...document.querySelectorAll("[data-modal^=place]")].find((b) => b.textContent === "Library").click()')
    p.wait('document.querySelector(".share-path")?.textContent.includes("Library")')
    p.click('[data-modal="child:0"]')
    p.wait('document.querySelector(".share-path")?.textContent.includes("Fasteners")')
    p.js('document.getElementById("share-name").value = "Cube"')
    p.click('[data-modal="save-here"]')
    p.wait('[...document.querySelectorAll(".share-name")].some((b) => b.textContent === "Cube")')
    (ROOT / '.scratch').mkdir(exist_ok=True)
    p.screenshot(ROOT / '.scratch' / 'share_folder.png')
    assert p.js('document.getElementById("save-state").textContent').startswith('Shared file Cube · v1')
    row = p.js('[...document.querySelectorAll("[data-modal^=import]")].map((b) => b.dataset.modal)')
    p.click(f'[data-modal="{row[0]}"]')
    p.wait('!document.querySelector("#modal-root .modal")')
    assert sum(1 for x in call('get_state')['parts'] if x['kind'] == 'linked import') == 1
    p.click('#shared-button')
    p.wait('!!document.querySelector("[data-modal^=place]")')
    p.js('[...document.querySelectorAll("[data-modal^=place]")].find((b) => b.textContent === "Library").click()')
    p.wait('!!document.querySelector("[data-modal=link-view]")')
    p.click('[data-modal="link-view"]')
    made = p.wait('document.getElementById("share-made")?.value')
    p.screenshot(ROOT / '.scratch' / 'share_links.png')
    assert '#shared=' in made, made
    p.click('[data-modal="close"]')
    step('by hand: the dialog lists the places, goes into a folder, saves the project there, imports it linked, makes a view link')

    # ---- the page opened with a link
    # a link names the page without this test's ?store=: here it is put back in front of the #shared=
    p.goto(f'index.html?test=1&store={base}#shared=' + made.split('#shared=')[1])
    p.wait('window.corecadReady && window.corecad')
    p.wait('document.querySelector(".share-path")?.textContent.includes("Library")', timeout=20)
    assert '#shared' not in p.js('location.href'), 'the link is not left in the address bar'
    assert 'look only' in p.js('document.getElementById("modal-root").textContent')
    p.screenshot(ROOT / '.scratch' / 'share_arrived.png')
    p.click('[data-modal="close"]')
    step('the page opened with a link shows what it opens, and takes it out of the address bar')

    # ---- nothing readable in the store
    blob = b''.join(f.read_bytes() for f in Path(store_dir).rglob('*') if f.is_file())
    for word in ['Library', 'Fasteners', 'Plate library', 'Machine', 'the workshop', 'Extrude', 'corecad']:
        assert word.encode() not in blob, f'"{word}" is in the store'
    secret = owner.split('#shared=')[1].split('.')[1]
    assert secret.encode() not in blob, 'a link secret is in the store'
    step('the store holds no name, no model, no note and no link')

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
