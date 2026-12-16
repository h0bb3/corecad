// A signed-in person and their kept projects, without a code (t551): `owner` lists, hands over and deletes
// them, only their own. And an address that rests: after dormantAfterMs without a tab or a call the cloud does
// nothing for it, while the project stays for its owner. Synthetic codes, projects and sign-ins only.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const { start } = require('../server.js');

const ORIGIN = 'https://h0bb3.github.io';
const TOOLS = [{ name: 'extrude', description: 'Extrudes a sketch.', inputSchema: { type: 'object', properties: {} } }];
let n = 0;
const newCode = () => `ownertestcode${String(++n).padStart(11, '0')}`;
const keyOf = (code) => createHash('sha256').update(code).digest('hex');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Resting is counted in the relay's own clock (Date.now). The tests move that clock on instead of sleeping, by
// far less than the limit or far more, so a busy machine or tests run side by side cannot tip the result.
// It only goes forward. Every other timer here (ping, took, the tests' own waits) runs in real time.
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
const later = (ms) => (skew += ms);
test.after(() => (Date.now = realNow));
const LIMIT = 60_000; // dormantAfterMs in these tests: a minute of the relay's clock
const SOON = 40_000; // well within it
const LONG = 80_000; // well past it
const until = async (check, ms = 20_000) => {
  const end = realNow() + ms;
  while (!check()) {
    if (realNow() > end) throw new Error('waited in vain');
    await wait(10);
  }
};
const textOf = (r) => r.content.map((c) => c.text ?? `[${c.type}]`).join(' ');
/** A project as the page packs it: its JSON, gzip, base64. */
const packed = (name) => zlib.gzipSync(JSON.stringify({ meta: { name }, parts: [] })).toString('base64');

// No test here is about a tab that goes quiet: the relay waits long for the test tabs, so a busy machine is
// not taken for a tab that left (relay.test.js and cloud.test.js test those timers).
const PATIENT = { tookMs: 20_000, hiddenAnswerMs: 20_000, callTimeoutMs: 30_000, pingMs: 60_000 };
async function host(options = {}) {
  const cloud = { forgotten: [] };
  // changes nothing (no work to give back); `asFile` makes an export, as a download would
  cloud.run = async (code, doc, name, args) =>
    args?.asFile ? { file: Buffer.from('synthetic export').toString('base64'), metadata: { format: 'step' } }
    : args?.rename !== undefined ? { content: [{ type: 'text', text: `cloud ${name}` }], doc: packed(args.rename), ...(args.says ? { name: args.rename } : {}) }
    : { content: [{ type: 'text', text: `cloud ${name}` }] };
  cloud.forget = (key) => cloud.forgotten.push(key);
  const identify = (t) => ({ good: 'ann', other: 'bob' })[t] ?? null;
  const h = await start({ port: 0, relayOptions: { cloud, identify, ...PATIENT, ...options } });
  h.cloud = cloud;
  return h;
}
/** A signed-in tab that sends its project and answers calls. */
function tab(h, { code, auth = 'good', doc, name, cloud = true }) {
  const ws = new WebSocket(`ws://127.0.0.1:${h.port}/CoreCAD/ws`, { headers: { Origin: ORIGIN } });
  const t = { ws, messages: [] };
  t.ready = new Promise((resolve, reject) => {
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', code, tools: TOOLS, ...(cloud ? { cloud: true, auth } : {}) })));
    ws.on('message', (data) => {
      const m = JSON.parse(String(data));
      t.messages.push(m);
      t.onMessage?.(m);
      if (m.type === 'ready') {
        if (m.standIn && !m.away) ws.send(JSON.stringify({ type: 'doc', doc, epoch: m.epoch, ...(name === undefined ? {} : { name }) }));
        resolve(t);
      }
      if (m.type === 'call') {
        ws.send(JSON.stringify({ type: 'took', id: m.id }));
        ws.send(JSON.stringify({ type: 'result', id: m.id, content: [{ type: 'text', text: `tab ${m.name}` }] }));
      }
    });
    ws.on('close', (c) => ((t.closedWith = c), reject(new Error('closed'))));
    ws.on('error', () => {});
  });
  t.ready.catch(() => {});
  t.close = () => new Promise((resolve) => (ws.readyState === WebSocket.CLOSED ? resolve() : (ws.once('close', resolve), ws.close())));
  return t;
}
/** A tab that says hello with `code` (an old page: without the cloud) and sends its project if asked: what it
 *  heard, and how it was closed. */
async function hello(h, code, doc, { cloud = true } = {}) {
  const t = tab(h, { code, doc, cloud });
  await t.ready.catch(() => {});
  if (t.closedWith === undefined) await t.close();
  return { messages: t.messages, closedWith: t.closedWith };
}
/** One owner question: its answer, or the close code and reason when the relay refuses. */
function owner(h, message, origin = ORIGIN) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${h.port}/CoreCAD/ws`, { headers: { Origin: origin } });
    let answer = null;
    ws.on('open', () => ws.send(JSON.stringify({ type: 'owner', ...message })));
    ws.on('message', (data) => (answer = JSON.parse(String(data))));
    ws.on('close', (code, reason) => resolve(answer ?? { closed: code, reason: String(reason) }));
    ws.on('error', () => {});
  });
}
async function ask(h, code, name = 'extrude', args = {}) {
  const c = new Client({ name: 'test-client', version: '1.0.0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${h.port}/CoreCAD/mcp/${code}`)));
  try {
    return await c.callTool({ name, arguments: args });
  } finally {
    await c.close();
  }
}
/** The id the owner's list shows for a code's copy (relay.js copyId). */
const copyIdOf = (code) => createHash('sha256').update('corecad-copy:' + keyOf(code)).digest('hex').slice(0, 32);
/** Until the relay keeps a copy under `code` for `auth` (the tab's project has been taken, not only sent), and with
 *  `gone`, until it has also seen that tab leave. Each look is a socket: slow enough not to meet the rate limit. */
async function keptFor(h, auth, code, gone = false) {
  for (const end = realNow() + 20_000; realNow() < end; await wait(50)) {
    const copy = (await owner(h, { auth, op: 'list' })).copies?.find((c) => c.id === copyIdOf(code));
    if (copy && !(gone && copy.connected)) return;
  }
  throw new Error(gone ? 'the relay did not see the tab leave' : 'the relay did not keep the copy');
}
/** A copy kept for `auth` under a new code, its tab gone. */
async function keptCopy(h, auth, name, doc = packed(name), said) {
  const code = newCode(),
    t = await tab(h, { code, auth, doc, name: said }).ready;
  await keptFor(h, auth, code);
  await t.close();
  await keptFor(h, auth, code, true); // its leave is a use: done before a test moves the clock on
  return code;
}

test('a person lists only their own copies, by an id that is neither the code nor its key', async () => {
  const h = await host();
  try {
    const a1 = await keptCopy(h, 'good', 'Bracket'),
      a2 = await keptCopy(h, 'good', 'Lid'),
      b1 = await keptCopy(h, 'other', 'Bob\'s gear');
    const list = await owner(h, { auth: 'good', op: 'list' });
    assert.equal(list.type, 'copies');
    assert.deepEqual(list.copies.map((c) => c.name).sort(), ['Bracket', 'Lid']);
    const ids = list.copies.map((c) => c.id);
    for (const code of [a1, a2, b1]) {
      assert.ok(!JSON.stringify(list).includes(code), 'no code in the answer');
      assert.ok(!JSON.stringify(list).includes(keyOf(code)), 'no key either');
    }
    assert.ok(ids.every((id) => /^[0-9a-f]{32}$/.test(id)));
    assert.ok(list.copies.every((c) => c.bytes > 0 && !c.connected && !c.resting && Number.isFinite(c.at)));
    assert.equal((await owner(h, { auth: 'other', op: 'list' })).copies.length, 1);
    assert.deepEqual(await owner(h, { op: 'list' }), { closed: 4403, reason: 'Sign in again to see your cloud copies.' }, 'signed out: nothing');
    assert.deepEqual(await owner(h, { auth: 'nobody', op: 'list' }), { closed: 4403, reason: 'Sign in again to see your cloud copies.' });
    assert.equal((await owner(h, { auth: 'good', op: 'list' }, 'https://example.com')).closed, 4403, 'only from an allowed page');
  } finally {
    await h.close();
  }
});

test('get hands over the project; delete removes it, its files and its address; neither for another person', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-owner-'));
  const h = await host({ keepDir: dir });
  try {
    const code = await keptCopy(h, 'good', 'Bracket');
    assert.ok(fs.existsSync(path.join(dir, keyOf(code) + '.json')));
    const [{ id }] = (await owner(h, { auth: 'good', op: 'list' })).copies;
    const got = await owner(h, { auth: 'good', op: 'get', id });
    assert.equal(got.type, 'copy');
    assert.equal(JSON.parse(zlib.gunzipSync(Buffer.from(got.doc, 'base64'))).meta.name, 'Bracket');
    assert.equal((await owner(h, { auth: 'other', op: 'get', id })).closed, 4404, 'not another person\'s');
    assert.equal((await owner(h, { auth: 'other', op: 'delete', id })).closed, 4404);
    assert.ok(fs.existsSync(path.join(dir, keyOf(code) + '.json')), 'still there');
    assert.match(textOf(await ask(h, code)), /^Note: the CoreCAD tab is away/, 'the address still works before the delete');
    assert.deepEqual(await owner(h, { auth: 'good', op: 'delete', id }), { type: 'deleted', id });
    assert.ok(!fs.existsSync(path.join(dir, keyOf(code) + '.json')), 'gone from disk');
    assert.ok(h.cloud.forgotten.includes(keyOf(code)));
    assert.match(textOf(await ask(h, code)), /No CoreCAD tab is connected/, 'the old address finds nothing');
    assert.equal((await owner(h, { auth: 'good', op: 'list' })).copies.length, 0);
    assert.equal((await owner(h, { auth: 'good', op: 'get', id })).closed, 4404);
    assert.equal((await owner(h, { auth: 'good', op: 'rename', id })).closed, 4404);
  } finally {
    await h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('deleting the copy of a tab that is connected elsewhere: that tab hears it, and the address goes', async () => {
  const h = await host();
  try {
    const code = newCode(),
      t = await tab(h, { code, doc: packed('Live') }).ready;
    await keptFor(h, 'good', code);
    const [c] = (await owner(h, { auth: 'good', op: 'list' })).copies;
    assert.ok(c.connected);
    // an edit the tab sends before it has the close: it reaches the relay while the room is still there
    t.onMessage = (m) => m.type === 'deleted' && t.ws.send(JSON.stringify({ type: 'doc', doc: packed('Late'), epoch: 0 }));
    await owner(h, { auth: 'good', op: 'delete', id: c.id });
    await until(() => t.closedWith === 4410);
    assert.ok(t.messages.some((m) => m.type === 'deleted'), 'told why');
    await wait(50);
    assert.deepEqual((await owner(h, { auth: 'good', op: 'list' })).copies, [], 'what it still sent keeps nothing');
    assert.match(textOf(await ask(h, code)), /No CoreCAD tab is connected/, 'the address finds nothing');
    const again = await hello(h, code, packed('Reloaded'));
    assert.equal(again.closedWith, 4410, 'the tab, reloaded, does not get the address back');
    assert.deepEqual((await owner(h, { auth: 'good', op: 'list' })).copies, []);
  } finally {
    await h.close();
  }
});

test('a deleted copy stays deleted: a tab that missed it, an old page reloading, a restart (t604)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-deleted-'));
  let h = await host({ keepDir: dir });
  try {
    const bobs = await keptCopy(h, 'other', 'Bob');
    const code = await keptCopy(h, 'good', 'Gone'); // its tab is away when the owner deletes it: asleep, offline
    const [{ id }] = (await owner(h, { auth: 'good', op: 'list' })).copies;
    assert.deepEqual(await owner(h, { auth: 'good', op: 'delete', id }), { type: 'deleted', id });
    // the tab comes back with the code it still has, its project as it is now: told, refused, nothing kept
    const back = await hello(h, code, packed('Came back'));
    assert.ok(back.messages.some((m) => m.type === 'deleted'), 'told why');
    assert.equal(back.closedWith, 4410);
    assert.deepEqual((await owner(h, { auth: 'good', op: 'list' })).copies, []);
    assert.ok(!fs.existsSync(path.join(dir, keyOf(code) + '.json')));
    // the same after a restart; an old page (no `deleted` known) reloading without the cloud is refused as well
    await h.close();
    h = await host({ keepDir: dir });
    assert.equal((await hello(h, code, packed('After a restart'))).closedWith, 4410);
    assert.equal((await hello(h, code, packed('Old page'), { cloud: false })).closedWith, 4410);
    assert.deepEqual((await owner(h, { auth: 'good', op: 'list' })).copies, []);
    // what is written for it names neither the code nor the person
    for (const f of fs.readdirSync(dir)) {
      const bytes = fs.readFileSync(path.join(dir, f), 'utf8');
      if (!f.startsWith(keyOf(bobs))) assert.ok(!bytes.includes(code) && !bytes.includes('ann'), f);
    }
    // a new address of the same person works; the other person's copy is untouched
    const fresh = await keptCopy(h, 'good', 'Fresh');
    assert.deepEqual((await owner(h, { auth: 'good', op: 'list' })).copies.map((c) => c.name), ['Fresh']);
    assert.deepEqual((await owner(h, { auth: 'other', op: 'list' })).copies.map((c) => c.name), ['Bob']);
    assert.match(textOf(await ask(h, fresh)), /cloud extrude/);
  } finally {
    await h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('what is remembered of deleted addresses is bounded; a delete that cannot be remembered deletes nothing (t604)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-bounded-'));
  const h = await host({ keepDir: dir, maxDeleted: 2 });
  try {
    const codes = [await keptCopy(h, 'good', 'One'), await keptCopy(h, 'good', 'Two'), await keptCopy(h, 'good', 'Three')];
    for (const code of codes) await owner(h, { auth: 'good', op: 'delete', id: copyIdOf(code) });
    const marks = () => fs.readdirSync(dir).filter((f) => f.endsWith('.deleted')).sort();
    await until(() => marks().length === 2);
    assert.deepEqual(marks(), codes.slice(1).map((c) => keyOf(c) + '.deleted').sort(), 'the oldest went');
    assert.equal((await hello(h, codes[2], packed('Three'))).closedWith, 4410);
    // a delete that fails after its mark (here the project's file cannot go: a folder in its place): the mark goes
    // again, so the address is not refused while its copy is there, and nothing is left to delete it at a restart
    const stuck = await keptCopy(h, 'good', 'Stuck');
    fs.rmSync(path.join(dir, keyOf(stuck) + '.json'));
    fs.mkdirSync(path.join(dir, keyOf(stuck) + '.json', 'in-the-way'), { recursive: true });
    assert.equal((await owner(h, { auth: 'good', op: 'delete', id: copyIdOf(stuck) })).closed, 4413);
    assert.ok(!fs.existsSync(path.join(dir, keyOf(stuck) + '.deleted')));
    const live = await hello(h, stuck, packed('Stuck'));
    assert.ok(!live.messages.some((m) => m.type === 'deleted'), 'not refused as deleted');
    fs.rmSync(path.join(dir, keyOf(stuck) + '.json'), { recursive: true });
    await owner(h, { auth: 'good', op: 'delete', id: copyIdOf(stuck) });
    // a mark that cannot be written (here a folder in its place, which stops root too): the copy stays, and says so
    const kept = await keptCopy(h, 'good', 'Kept');
    fs.mkdirSync(path.join(dir, keyOf(kept) + '.deleted', 'in-the-way'), { recursive: true });
    assert.equal((await owner(h, { auth: 'good', op: 'delete', id: copyIdOf(kept) })).closed, 4413);
    assert.deepEqual((await owner(h, { auth: 'good', op: 'list' })).copies.map((c) => c.name), ['Kept']);
    assert.ok(fs.existsSync(path.join(dir, keyOf(kept) + '.json')));
  } finally {
    await h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a delete cut short after its mark is finished at the start; the address says it was deleted (t604)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-cut-'));
  let h = await host({ keepDir: dir });
  try {
    const code = await keptCopy(h, 'good', 'Cut short');
    await ask(h, code, 'extrude', { asFile: true }); // an export of it on disk
    const key = keyOf(code), mine = () => fs.readdirSync(dir).filter((f) => f.startsWith(key)).sort();
    assert.equal(mine().filter((f) => f.endsWith('.bin')).length, 1);
    await h.close();
    fs.writeFileSync(path.join(dir, key + '.deleted'), ''); // the mark was written, then the host stopped
    h = await host({ keepDir: dir });
    assert.deepEqual(mine(), [key + '.deleted'], 'the project and its export are gone');
    assert.deepEqual((await owner(h, { auth: 'good', op: 'list' })).copies, []);
    assert.match(textOf(await ask(h, code, 'corecad_status')), /its owner deleted it/);
    assert.match(textOf(await ask(h, code)), /No CoreCAD tab is connected to this address: its owner deleted it/);
    assert.equal((await hello(h, code, packed('Back'))).closedWith, 4410);
  } finally {
    await h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('one person deletes at most maxDeletesPerHour copies an hour; the rest stay, and say why (t604)', async () => {
  const h = await host({ maxDeletesPerHour: 1 });
  try {
    const [a, b] = [await keptCopy(h, 'good', 'A'), await keptCopy(h, 'good', 'B')];
    const bobs = await keptCopy(h, 'other', 'Bob');
    assert.equal((await owner(h, { auth: 'good', op: 'delete', id: copyIdOf(a) })).type, 'deleted');
    assert.equal((await owner(h, { auth: 'good', op: 'delete', id: copyIdOf(b) })).closed, 4429);
    assert.deepEqual((await owner(h, { auth: 'good', op: 'list' })).copies.map((c) => c.name), ['B']);
    assert.equal((await owner(h, { auth: 'other', op: 'delete', id: copyIdOf(bobs) })).type, 'deleted', 'another person is not held up');
    later(LONG * 60); // an hour of the relay's clock
    assert.equal((await owner(h, { auth: 'good', op: 'delete', id: copyIdOf(b) })).type, 'deleted');
  } finally {
    await h.close();
  }
});

test('a page that renames and sends its project without a name: the list reads the name from the project (t604)', async () => {
  const h = await host();
  try {
    const code = newCode(),
      t = await tab(h, { code, doc: packed('Old'), name: 'Old' }).ready;
    await keptFor(h, 'good', code);
    t.ws.send(JSON.stringify({ type: 'doc', doc: packed('Renamed'), epoch: 0 }));
    for (const end = realNow() + 20_000; realNow() < end; await wait(50))
      if ((await owner(h, { auth: 'good', op: 'list' })).copies[0].name === 'Renamed') break;
    assert.equal((await owner(h, { auth: 'good', op: 'list' })).copies[0].name, 'Renamed');
    await t.close();
  } finally {
    await h.close();
  }
});

test('the list shows the name the cloud gave the project, also from a cloud tab that does not say it (t604)', async () => {
  const h = await host();
  try {
    const says = await keptCopy(h, 'good', 'Before');
    const reads = await keptCopy(h, 'good', 'Before too', undefined, 'Said by the tab');
    await ask(h, says, 'extrude', { rename: 'After', says: true });
    await ask(h, reads, 'extrude', { rename: 'After too' });
    assert.deepEqual((await owner(h, { auth: 'good', op: 'list' })).copies.map((c) => c.name).sort(), ['After', 'After too']);
  } finally {
    await h.close();
  }
});

test('the name is the one the tab says; a project too big to read for it has none', async () => {
  const h = await host();
  try {
    await keptCopy(h, 'good', '', 'not-a-packed-document', 'Said by the tab');
    const huge = zlib.gzipSync(JSON.stringify({ meta: { name: 'Hidden' }, pad: 'x'.repeat(6 * 1024 * 1024) })).toString('base64');
    await keptCopy(h, 'good', '', huge);
    assert.deepEqual((await owner(h, { auth: 'good', op: 'list' })).copies.map((c) => c.name).sort(), ['', 'Said by the tab']);
  } finally {
    await h.close();
  }
});

test('use is kept over a restart: calls, a tab that leaves, and copies from before resting addresses', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-used-'));
  const opts = { keepDir: dir, dormantAfterMs: LIMIT, usedWriteMs: 0 };
  let h = await host(opts);
  try {
    // a call (a read: it changes nothing) is a use, written
    const called = await keptCopy(h, 'good', 'Called');
    later(SOON);
    assert.match(textOf(await ask(h, called)), /cloud extrude/);
    later(SOON); // longer than the limit since it was kept, well within it since the call
    await h.close();
    h = await host(opts);
    assert.match(textOf(await ask(h, called)), /cloud extrude/, 'used shortly before the restart: awake');
    // a tab connected for longer than the limit: its leaving is a use, written
    const left = newCode(),
      t = await tab(h, { code: left, doc: packed('Left') }).ready;
    await keptFor(h, 'good', left); // its project saved now: the time after this is the tab's alone
    later(LONG);
    const gone = Date.now();
    await t.close();
    const file = path.join(dir, keyOf(left) + '.json');
    await until(() => JSON.parse(fs.readFileSync(file, 'utf8')).used >= gone); // the relay has seen it go
    await h.close();
    h = await host(opts);
    assert.match(textOf(await ask(h, left)), /cloud extrude/, 'its tab just left: awake');
    // a record from before t551 (no `used`), however old: counted from the restart
    const old = await keptCopy(h, 'good', 'Old');
    await h.close();
    const f = path.join(dir, keyOf(old) + '.json'),
      r = JSON.parse(fs.readFileSync(f, 'utf8'));
    delete r.used;
    fs.writeFileSync(f, JSON.stringify({ ...r, at: Date.now() - 90 * 86400000 }));
    h = await host(opts);
    await h.close();
    later(LONG);
    h = await host(opts); // restarted again after longer than the limit, with no use between
    assert.match(textOf(await ask(h, old)), /rests/, 'from before: counted from the first restart, once');
  } finally {
    await h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a resting address does not hand out or delete its exports, and they do not wake it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-restx-'));
  const h = await host({ keepDir: dir, dormantAfterMs: LIMIT });
  try {
    const code = await keptCopy(h, 'good', 'Exported');
    const made = JSON.parse(textOf(await ask(h, code, 'extrude', { asFile: true })).replace(/^Note:[^\n]*?\. (?=\{)/, '').match(/\{.*\}/s)[0]);
    const url = `http://127.0.0.1:${h.port}/CoreCAD/mcp/${code}`,
      headers = { 'X-CoreCAD-File': made.fileId };
    assert.equal((await fetch(url, { headers })).status, 200, 'awake: it is handed out');
    later(LONG);
    assert.equal((await fetch(url, { headers })).status, 423);
    assert.equal((await fetch(url, { method: 'DELETE', headers })).status, 423);
    assert.match(textOf(await ask(h, code)), /rests/, 'still resting');
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.bin')).length, 1, 'the export is kept');
  } finally {
    await h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an address rests when nothing used it: the cloud does nothing for it, the project stays, the tab wakes it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-rest-'));
  let h = await host({ keepDir: dir, dormantAfterMs: LIMIT });
  try {
    const code = await keptCopy(h, 'good', 'Hinge');
    assert.match(textOf(await ask(h, code)), /cloud extrude/, 'used: it works');
    later(SOON);
    assert.match(textOf(await ask(h, code)), /cloud extrude/);
    later(SOON);
    assert.match(textOf(await ask(h, code)), /cloud extrude/, 'each call is a use: longer than the limit since the first');
    later(LONG);
    const r = await ask(h, code);
    assert.ok(r.isError);
    assert.match(textOf(r), /rests: its project is kept for its owner/);
    assert.match(textOf(await ask(h, code, 'corecad_status')), /rests/);
    assert.ok(fs.existsSync(path.join(dir, keyOf(code) + '.json')), 'nothing deleted');
    const [c] = (await owner(h, { auth: 'good', op: 'list' })).copies;
    assert.ok(c.resting, 'the owner sees that it rests');
    assert.equal(JSON.parse(zlib.gunzipSync(Buffer.from((await owner(h, { auth: 'good', op: 'get', id: c.id })).doc, 'base64'))).meta.name, 'Hinge', 'and has it');
    // over a restart it still rests, by the time kept on disk
    await h.close();
    h = await host({ keepDir: dir, dormantAfterMs: LIMIT });
    assert.match(textOf(await ask(h, code)), /rests/);
    // the tab connects again: the address is awake
    const t = await tab(h, { code, doc: packed('Hinge') }).ready;
    assert.equal(textOf(await ask(h, code)), 'tab extrude');
    await t.close();
    assert.match(textOf(await ask(h, code)), /cloud extrude/, 'and the cloud works for it again');
  } finally {
    await h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('dormantAfterMs 0: an address never rests', async () => {
  const h = await host({ dormantAfterMs: 0 });
  try {
    const code = await keptCopy(h, 'good', 'Old');
    later(10 * 365 * 86_400_000);
    assert.match(textOf(await ask(h, code)), /cloud extrude/);
  } finally {
    await h.close();
  }
});
