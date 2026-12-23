// The store, through the page's own client (src/share/client.js): what each link may do, versions,
// the bin, tickets and quotas, and that nothing readable is kept.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { start } = require('../server.js');

const ORIGIN = 'https://corecad.vibedit.app';
let host, dir, share, clock;
const base = () => `http://127.0.0.1:${host.port}/CoreCAD/store`;
const post = (op, body, headers = {}) =>
  fetch(`${base()}/${op}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const ticket = async () => (await (await post('ticket', {}, { Authorization: 'Bearer dev' })).json()).ticket;
const rejects = async (promise, status, pattern) => {
  const e = await promise.then(
    () => null,
    (x) => x
  );
  assert.ok(e, 'it was refused');
  if (status) assert.equal(e.status, status, e.message);
  if (pattern) assert.match(e.message, pattern);
  return e;
};
const project = (name, extra = '') => JSON.stringify({ format: 'corecad', version: 2, meta: { id: 'p', name }, note: 'readable words ' + extra });

test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-store-'));
  clock = Date.parse('2026-11-28T12:00:00Z');
  host = await start({
    port: 0,
    storeOptions: { dir, identify: (req) => (req.headers.authorization === 'Bearer dev' ? 'dev' : null), now: () => clock, maxBytesPerOwner: 2 * 1024 * 1024 },
  });
  const { createShareClient } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'src', 'share', 'client.js')).href);
  share = createShareClient({ base: base() });
});
test.after(async () => {
  await host.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a top folder needs a signed-in person, and its ticket is used once', async () => {
  assert.equal((await post('ticket', {})).status, 401);
  const t = await ticket();
  assert.match(t, /^[A-Za-z0-9_-]{22}$/);
  const owner = await share.addRoot(t, 'Library');
  assert.match(owner, /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/);
  await rejects(share.addRoot(t, 'Again'), 403, /not valid/);
  const at = await share.look(owner);
  assert.equal(at.name, 'Library');
  assert.equal(at.kind, 'folder');
  assert.equal(at.access, 'owner');
  assert.deepEqual(at.children, []);
  assert.equal(at.links.length, 1);
  assert.equal(at.links[0].access, 'owner');
  assert.equal(at.links[0].yours, true);
});

test('folders, files and versions; a save made from an older version is refused', async () => {
  const owner = await share.addRoot(await ticket(), 'Work');
  const bolts = await share.addFolder(owner, 'Bolts');
  const file = await share.addFile(bolts, 'M8 bolt', project('M8'));
  assert.equal(file.version, 1);
  const top = await share.look(owner);
  assert.deepEqual(top.children.map((c) => [c.kind, c.name]), [['folder', 'Bolts']]);
  const inside = await share.look(bolts);
  assert.deepEqual(inside.children.map((c) => [c.kind, c.name, c.version]), [['file', 'M8 bolt', 1]]);
  assert.deepEqual(inside.path.map((p) => p.name), ['Work', 'Bolts']);
  const read = await share.read(file.address);
  assert.equal(read.text, project('M8'));
  assert.equal(await share.save(file.address, 1, project('M8', 'second')), 2);
  const late = await rejects(share.save(file.address, 1, project('M8', 'late')), 409, /newer version \(2\)/);
  assert.equal(late.data.version, 2);
  assert.equal((await share.read(file.address, 1)).text, project('M8'));
  assert.equal((await share.read(file.address)).text, project('M8', 'second'));
  assert.deepEqual((await share.look(file.address)).versions.map((v) => v.version), [1, 2]);
  await share.rename(file.address, 'Bolt M8');
  assert.equal((await share.look(file.address)).name, 'Bolt M8');
});

test('a view link reads and cannot change; links it makes go with it', async () => {
  const owner = await share.addRoot(await ticket(), 'Shared');
  const sub = await share.addFolder(owner, 'Parts');
  const file = await share.addFile(sub, 'Plate', project('Plate'));
  const view = await share.makeLink(owner, 'view', 'for the workshop');
  const seen = await share.look(view);
  assert.equal(seen.access, 'view');
  assert.equal(seen.name, 'Shared');
  // it browses down by the addresses it is given
  const parts = seen.children[0];
  const plate = (await share.look(parts.address)).children[0];
  assert.equal((await share.read(plate.address)).text, project('Plate'));
  await rejects(share.save(plate.address, 1, project('x')), 403, /looking only/);
  await rejects(share.addFolder(view, 'Mine'), 403, /looking only/);
  await rejects(share.rename(view, 'Mine'), 403);
  await rejects(share.setDeleted(view, true), 403);
  await rejects(share.makeLink(view, 'edit'), 403, /owner link/);
  // a view link of one file, made through it: it reaches that file and nothing above
  const one = await share.makeLink(plate.address, 'view');
  assert.equal((await share.read(one)).text, project('Plate'));
  const fileId = one.split('.')[0];
  await rejects(share.look(`${one.split('/')[0]}/${(await share.look(sub)).id}`), 404, /not under this link/);
  assert.equal(fileId, plate.id);
  // the owner sees both links on the file? the one made through the view link is on the file
  const onFile = await share.look(file.address);
  assert.equal(onFile.links.length, 1);
  // the view link sees only what it made
  const asView = await share.look(plate.address);
  assert.equal(asView.links.length, 1);
  // taking the view link off takes the one it made too
  const id = (await share.look(owner)).links.find((l) => l.note === 'for the workshop').id;
  await share.removeLink(owner, id);
  await rejects(share.look(view), 404, /opens nothing/);
  await rejects(share.look(one), 404, /opens nothing/);
  assert.equal((await share.look(file.address)).links.length, 0);
});

test('an edit link changes, and does not make links; the bin', async () => {
  const owner = await share.addRoot(await ticket(), 'Team');
  const edit = await share.makeLink(owner, 'edit');
  const file = await share.addFile(edit, 'Box', project('Box'));
  assert.equal(await share.save(file.address, 1, project('Box', 'more')), 2);
  await rejects(share.makeLink(edit, 'edit'), 403);
  await rejects(share.makeLink(edit, 'owner'), 403);
  // an edit link cannot take off the owner's link
  const ownerId = (await share.look(owner)).links.find((l) => l.access === 'owner').id;
  await rejects(share.removeLink(edit, ownerId), 403);
  // the bin: it is still seen and read, nothing new is saved in it, and it comes out again
  await share.setDeleted(file.address, true);
  const listed = (await share.look(owner)).children[0];
  assert.equal(listed.deleted, true);
  assert.equal((await share.look(file.address)).binned, true);
  await rejects(share.save(file.address, 2, project('Box', 'binned')), 409, /bin/);
  await share.setDeleted(file.address, false);
  assert.equal(await share.save(file.address, 2, project('Box', 'back')), 3);
  // a folder in the bin takes nothing new, and what is in it is in the bin too
  const folder = await share.addFolder(owner, 'Old');
  const inOld = await share.addFile(folder, 'Thing', project('Thing'));
  await share.setDeleted(folder, true);
  assert.equal((await share.look(inOld.address)).binned, true);
  await rejects(share.addFile(folder, 'More', project('More')), 409, /bin/);
});

test('a top folder keeps an owner link; a new owner link replaces the old one', async () => {
  const owner = await share.addRoot(await ticket(), 'Mine');
  const id = (await share.look(owner)).links[0].id;
  await rejects(share.removeLink(owner, id), 409, /one owner link/);
  const second = await share.makeLink(owner, 'owner');
  await share.removeLink(second, id);
  await rejects(share.look(owner), 404);
  assert.equal((await share.look(second)).access, 'owner');
});

test('nothing readable is kept: no name, no model, no link', async () => {
  const owner = await share.addRoot(await ticket(), 'Secret library');
  const f = await share.addFile(owner, 'Hidden bracket', project('Hidden bracket', 'unmistakable-words'));
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) (e.isDirectory() ? walk : (x) => files.push(x))(path.join(d, e.name));
  };
  walk(dir);
  const all = Buffer.concat(files.map((x) => fs.readFileSync(x)));
  for (const word of ['Secret library', 'Hidden bracket', 'unmistakable-words', 'corecad', owner.split('.')[1], f.address.split('.')[1].split('/')[0]])
    assert.equal(all.includes(Buffer.from(word)), false, `"${word}" is not in the store's files`);
});

test('what the store sends is checked: a name passed off as another\'s is not taken', async () => {
  const owner = await share.addRoot(await ticket(), 'One');
  const a = await share.addFolder(owner, 'A');
  const b = await share.addFolder(owner, 'B');
  const ida = (await share.look(a)).id,
    idb = (await share.look(b)).id;
  const fa = path.join(dir, 'nodes', ida + '.json'),
    fb = path.join(dir, 'nodes', idb + '.json');
  const na = JSON.parse(fs.readFileSync(fa, 'utf8')),
    nb = JSON.parse(fs.readFileSync(fb, 'utf8'));
  fs.writeFileSync(fb, JSON.stringify({ ...nb, name: na.name, wrap: na.wrap }));
  await rejects(share.look(owner), undefined, /could not be opened/);
  fs.writeFileSync(fb, JSON.stringify(nb));
  assert.deepEqual((await share.look(owner)).children.map((c) => c.name), ['A', 'B']);
});

test('quotas, the bin emptied after 30 days, and a signed-in person\'s own top folders', async () => {
  const owner = await share.addRoot(await ticket(), 'Big');
  const noise = require('node:crypto').randomBytes(300_000).toString('base64'); // does not pack small
  await rejects(
    (async () => {
      for (let i = 0; i < 40; i++) await share.addFile(owner, 'Noise ' + i, project('n' + i, noise + i));
    })(),
    507,
    /no room/
  );
  const before = await (await post('mine', {}, { Authorization: 'Bearer dev' })).json();
  assert.ok(before.used <= before.quota);
  assert.ok(before.roots.length >= 7);
  assert.equal(before.topFolders, before.roots.length);
  // into the bin: still counted; after 30 days, gone
  await share.setDeleted(owner, true);
  clock += 31 * 86_400_000;
  assert.ok(host.store.sweep() > 0);
  await rejects(share.look(owner), 404);
  const after = await (await post('mine', {}, { Authorization: 'Bearer dev' })).json();
  assert.ok(after.used < before.used);
  assert.equal(after.roots.length, before.roots.length - 1);
  // the escape hatch: a signed-in person takes a top folder of theirs away for good
  const id = after.roots[0].id;
  assert.equal((await post('mine-delete', { id })).status, 401);
  assert.equal((await post('mine-delete', { id }, { Authorization: 'Bearer dev' })).status, 200);
  const last = await (await post('mine', {}, { Authorization: 'Bearer dev' })).json();
  assert.equal(last.roots.some((r) => r.id === id), false);
});

test('only CoreCAD pages call it from a browser', async () => {
  const other = await post('node', {}, { Origin: 'https://example.com' });
  assert.equal(other.status, 403);
  const ours = await post('node', {}, { Origin: ORIGIN });
  assert.equal(ours.status, 400);
  assert.equal(ours.headers.get('access-control-allow-origin'), ORIGIN);
  const pre = await fetch(`${base()}/node`, { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' } });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-headers'), /Content-Type/);
  const info = await (await fetch(base())).json();
  assert.equal(info.store, 'corecad');
  assert.equal((await post('nothing', {})).status, 404);
});

test('a signed-in person keeps places: theirs alone, brought up to date by address', async () => {
  const me = share.account('dev');
  await rejects(share.account('nobody').places(), 401);
  const owner = await share.addRoot(await ticket(), 'Kept');
  const at = await share.look(owner);
  let r = await me.addPlaces([{ address: owner, name: at.name, kind: 'folder', access: 'owner' }]);
  assert.ok(r.places.some((x) => x.address === owner && x.name === 'Kept' && x.added));
  r = await me.addPlaces([{ address: owner, name: 'Renamed', kind: 'folder', access: 'owner' }]);
  assert.equal(r.places.filter((x) => x.address === owner).length, 1);
  assert.equal(r.places.find((x) => x.address === owner).name, 'Renamed');
  const got = await me.places();
  assert.ok(got.places.some((x) => x.address === owner) && got.quota > 0 && got.topFolders >= 1);
  await rejects(me.addPlaces([{ address: 'nope', kind: 'folder', access: 'owner' }]), 400);
  await rejects(me.addPlaces([{ address: owner, kind: 'folder', access: 'boss' }]), 400);
  await rejects(me.addPlaces([]), 400);
  r = await me.removePlace(owner);
  assert.ok(!r.places.some((x) => x.address === owner));
  await rejects(me.removePlace(owner), 404);
  // a top folder deleted for good takes its places along
  await me.addPlaces([{ address: owner, name: 'Kept', kind: 'folder', access: 'owner' }]);
  assert.equal((await post('mine-delete', { id: at.id }, { Authorization: 'Bearer dev' })).status, 200);
  assert.ok(!(await me.places()).places.some((x) => x.address === owner));
});

test('a save whose body the host has read already is refused, not waited for', async () => {
  const { createStore } = require('../store.js');
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-store-'));
  const store = createStore({ dir: own, identify: () => null });
  const server = require('node:http').createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      req.body = JSON.parse(Buffer.concat(chunks)); // as express.json() does
      store.handle(req, res, 'save');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const r = await fetch(`http://127.0.0.1:${server.address().port}/`, { method: 'POST', body: '{"a":1}', signal: AbortSignal.timeout(5000) });
  assert.equal(r.status, 415);
  store.close();
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(own, { recursive: true, force: true });
});
