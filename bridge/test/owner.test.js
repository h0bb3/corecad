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
const until = async (check, ms = 5000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('waited in vain');
    await wait(10);
  }
};
const textOf = (r) => r.content.map((c) => c.text ?? `[${c.type}]`).join(' ');
/** A project as the page packs it: its JSON, gzip, base64. */
const packed = (name) => zlib.gzipSync(JSON.stringify({ meta: { name }, parts: [] })).toString('base64');

async function host(options = {}) {
  const cloud = { forgotten: [] };
  // changes nothing (no work to give back); `asFile` makes an export, as a download would
  cloud.run = async (code, doc, name, args) =>
    args?.asFile ? { file: Buffer.from('synthetic export').toString('base64'), metadata: { format: 'step' } } : { content: [{ type: 'text', text: `cloud ${name}` }] };
  cloud.forget = (key) => cloud.forgotten.push(key);
  const identify = (t) => ({ good: 'ann', other: 'bob' })[t] ?? null;
  const h = await start({ port: 0, relayOptions: { cloud, identify, tookMs: 200, hiddenAnswerMs: 300, callTimeoutMs: 3000, pingMs: 100, ...options } });
  h.cloud = cloud;
  return h;
}
/** A signed-in tab that sends its project and answers calls. */
function tab(h, { code, auth = 'good', doc, name }) {
  const ws = new WebSocket(`ws://127.0.0.1:${h.port}/CoreCAD/ws`, { headers: { Origin: ORIGIN } });
  const t = { ws, messages: [] };
  t.ready = new Promise((resolve, reject) => {
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', code, tools: TOOLS, cloud: true, auth })));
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
/** A copy kept for `auth` under a new code, its tab gone. */
async function keptCopy(h, auth, name, doc = packed(name), said) {
  const code = newCode(),
    t = await tab(h, { code, auth, doc, name: said }).ready;
  await wait(30);
  await t.close();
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
    await wait(30);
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
  const opts = { keepDir: dir, dormantAfterMs: 600, usedWriteMs: 0 };
  let h = await host(opts);
  try {
    // a call (a read: it changes nothing) is a use, written
    const called = await keptCopy(h, 'good', 'Called');
    await wait(500);
    assert.match(textOf(await ask(h, called)), /cloud extrude/);
    await wait(300);
    await h.close();
    h = await host(opts);
    assert.match(textOf(await ask(h, called)), /cloud extrude/, 'used 300 ms before the restart: awake');
    // a tab connected for longer than the limit: its leaving is a use, written
    const left = newCode(),
      t = await tab(h, { code: left, doc: packed('Left') }).ready;
    await wait(700);
    await t.close();
    await wait(30);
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
    await wait(700);
    h = await host(opts); // restarted again after longer than the limit, with no use between
    assert.match(textOf(await ask(h, old)), /rests/, 'from before: counted from the first restart, once');
  } finally {
    await h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a resting address does not hand out or delete its exports, and they do not wake it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-restx-'));
  const h = await host({ keepDir: dir, dormantAfterMs: 400 });
  try {
    const code = await keptCopy(h, 'good', 'Exported');
    const made = JSON.parse(textOf(await ask(h, code, 'extrude', { asFile: true })).replace(/^Note:[^\n]*?\. (?=\{)/, '').match(/\{.*\}/s)[0]);
    const url = `http://127.0.0.1:${h.port}/CoreCAD/mcp/${code}`,
      headers = { 'X-CoreCAD-File': made.fileId };
    assert.equal((await fetch(url, { headers })).status, 200, 'awake: it is handed out');
    await wait(550);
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
  let h = await host({ keepDir: dir, dormantAfterMs: 400 });
  try {
    const code = await keptCopy(h, 'good', 'Hinge');
    assert.match(textOf(await ask(h, code)), /cloud extrude/, 'used: it works');
    await wait(250);
    assert.match(textOf(await ask(h, code)), /cloud extrude/, 'each call is a use');
    await wait(500);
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
    h = await host({ keepDir: dir, dormantAfterMs: 400 });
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
    await wait(100);
    assert.match(textOf(await ask(h, code)), /cloud extrude/);
  } finally {
    await h.close();
  }
});
