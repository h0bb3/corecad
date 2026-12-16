// The tab's own end (src/api/bridge.js) against the real relay: New address, Disconnect and turning the cloud
// off delete the relay's copy also when the tab is not connected at that moment. The code waits in the
// browser's list until the relay has taken the `forget`; then the old address finds no tab and no copy.
// Synthetic codes, projects and sign-ins only.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const WS = require('ws');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { start } = require('../server.js');

const ORIGIN = 'https://h0bb3.github.io';
const keyOf = (code) => createHash('sha256').update(code).digest('hex');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms = 20000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('waited in vain');
    await wait(20);
  }
};
const textOf = (r) => r.content.map((c) => c.text ?? `[${c.type}]`).join(' ');

// What a browser gives the page: storage, and a WebSocket that says where the page comes from.
const storage = new Map();
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
};
globalThis.WebSocket = class extends WS {
  constructor(url) {
    super(url, { headers: { Origin: ORIGIN } });
  }
};

let createBridge;
test.before(async () => {
  ({ createBridge } = await import(pathToFileURL(path.join(__dirname, '../../src/api/bridge.js')).href));
});

function fakeCloud() {
  const c = { forgotten: [] };
  c.run = async (code, doc, name) => ({ content: [{ type: 'text', text: `cloud ${name} on ${doc}` }], doc: `${doc}+${name}` });
  c.forget = (key) => c.forgotten.push(key);
  return c;
}
/** The relay with a cloud and a keepDir; `port` to start it again where it was. */
async function host(dir, port = 0) {
  const cloud = fakeCloud();
  const identify = (t) => ({ good: 'ann', other: 'bob' })[t] ?? null;
  const h = await start({ port, relayOptions: { cloud, identify, keepDir: dir, tookMs: 200, hiddenAnswerMs: 300, callTimeoutMs: 3000, pingMs: 100 } });
  h.cloud = cloud;
  return h;
}
let n = 0;
/** A tab: its bridge, signed in as `who.token` (null: signed out). */
function tab(port, who) {
  const b = createBridge({
    run: async (name) => ({ ok: true, result: { tab: name } }),
    tools: [{ name: 'extrude', description: 'Extrudes a sketch.', input: { type: 'object', properties: {} } }],
    url: `ws://127.0.0.1:${port}/CoreCAD/ws`,
    keySuffix: `.forgettest${++n}`,
    doc: () => 'synthetic-project',
    pack: async (d) => d,
    onCloud: async () => true,
    auth: () => who.token,
  });
  return b;
}
async function ask(port, code) {
  const c = new Client({ name: 'test-client', version: '1.0.0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/CoreCAD/mcp/${code}`)));
  try {
    return await c.callTool({ name: 'extrude', arguments: {} });
  } finally {
    await c.close();
  }
}
const keptFile = (dir, code) => fs.existsSync(path.join(dir, keyOf(code) + '.json'));
/** A tab connected and stood in for, with its copy on the relay's disk. */
async function connected(dir, port, who) {
  const b = tab(port, who);
  b.connect();
  await until(() => b.state.status === 'on' && b.state.standIn);
  await until(() => keptFile(dir, b.state.code));
  return b;
}

async function scene(t, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-forget-'));
  let h = await host(dir);
  const port = h.port;
  const ctx = {
    dir,
    port,
    get h() {
      return h;
    },
    down: async () => h.close(),
    up: async () => (h = await host(dir, port)),
  };
  try {
    await body(ctx);
  } finally {
    await h.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('New address while the bridge is down: the old address stops working once it is back', async (t) =>
  scene(t, async (s) => {
    const who = { token: 'good' };
    const b = await connected(s.dir, s.port, who);
    const old = b.state.code;
    await s.down();
    await until(() => b.state.status === 'retrying');
    b.renew();
    assert.notEqual(b.state.code, old);
    assert.equal(b.state.forgetting, 1, 'the deletion waits, and the dialog can say so');
    assert.ok(keptFile(s.dir, old), 'nothing could be deleted while the bridge was down');
    await s.up();
    await until(() => b.state.forgetting === 0);
    assert.ok(!keptFile(s.dir, old), 'the copy under the old code is gone from disk');
    assert.ok(s.h.cloud.forgotten.includes(keyOf(old)), 'and its cloud tab stopped');
    const r = await ask(s.port, old);
    assert.ok(r.isError);
    assert.match(textOf(r), /No CoreCAD tab is connected/, 'the old address finds nothing');
    await until(() => b.state.status === 'on');
    assert.equal(textOf(await ask(s.port, b.state.code)), JSON.stringify({ tab: 'extrude' }), 'the new address works');
    b.disconnect();
    await until(() => b.state.forgetting === 0);
  }));

test('Disconnect while the bridge is down: the copy goes when it is back, though the tab stays off', async (t) =>
  scene(t, async (s) => {
    const who = { token: 'good' };
    const b = await connected(s.dir, s.port, who);
    const code = b.state.code;
    await s.down();
    await until(() => b.state.status === 'retrying');
    b.disconnect();
    assert.equal(b.state.status, 'off');
    assert.ok(b.state.forgettingThis);
    await s.up();
    await until(() => b.state.forgetting === 0);
    assert.equal(b.state.status, 'off', 'deleting does not connect the tab');
    assert.ok(!keptFile(s.dir, code));
    const r = await ask(s.port, code);
    assert.match(textOf(r), /No CoreCAD tab is connected/);
    // Connect again: the same address, a fresh copy
    b.connect();
    await until(() => b.state.status === 'on' && b.state.standIn);
    assert.equal(b.state.code, code);
    await until(() => keptFile(s.dir, code));
    b.disconnect();
    await until(() => b.state.forgetting === 0 && !keptFile(s.dir, code));
  }));

test('the cloud turned off while the bridge is down: the tab connects again only after the copy is gone', async (t) =>
  scene(t, async (s) => {
    const who = { token: 'good' };
    const b = await connected(s.dir, s.port, who);
    const code = b.state.code;
    await s.down();
    await until(() => b.state.status === 'retrying');
    b.setCloud(false);
    assert.ok(b.state.forgettingThis);
    assert.match(b.state.note, /Deleting the cloud copy of this address first/);
    await s.up();
    await until(() => b.state.status === 'on');
    assert.equal(b.state.forgetting, 0);
    assert.ok(!b.state.standIn);
    assert.ok(!keptFile(s.dir, code), 'no copy, and none made again');
    b.disconnect();
  }));

test('signed out or as someone else: the deletion waits for the owner, and goes after the sign-in', async (t) =>
  scene(t, async (s) => {
    const who = { token: 'good' };
    const b = await connected(s.dir, s.port, who);
    const old = b.state.code;
    await s.down();
    await until(() => b.state.status === 'retrying');
    b.disconnect();
    who.token = null; // signed out while away
    await s.up();
    await until(() => b.state.forgetWhy === 'signin');
    assert.equal(b.state.forgetting, 1, 'refused without the owner: still waiting');
    assert.ok(keptFile(s.dir, old));
    who.token = 'other';
    b.relink();
    await wait(300);
    await until(() => !b.state.forgetWhy || b.state.forgetWhy === 'signin');
    assert.equal(b.state.forgetting, 1, 'nor by another person');
    assert.ok(keptFile(s.dir, old));
    who.token = 'good';
    b.relink();
    await until(() => b.state.forgetting === 0);
    assert.ok(!keptFile(s.dir, old));
    assert.match(textOf(await ask(s.port, old)), /No CoreCAD tab is connected/);
  }));

test('the waiting list outlasts a reload: a new page delivers it', async (t) =>
  scene(t, async (s) => {
    const who = { token: 'good' };
    const b = await connected(s.dir, s.port, who);
    const old = b.state.code,
      suffix = `.forgettest${n}`;
    await s.down();
    await until(() => b.state.status === 'retrying');
    b.renew();
    b.disconnect();
    const list = JSON.parse(localStorage.getItem('corecad.bridge.forget' + suffix));
    assert.ok(list.includes(old));
    await s.up();
    // the page again: a bridge on the same storage, as after a reload
    const again = createBridge({
      run: async () => ({ ok: true }),
      tools: [{ name: 'extrude', description: 'Extrudes a sketch.', input: { type: 'object' } }],
      url: `ws://127.0.0.1:${s.port}/CoreCAD/ws`,
      keySuffix: suffix,
      auth: () => who.token,
    });
    again.resume();
    await until(() => again.state.forgetting === 0);
    assert.ok(!keptFile(s.dir, old));
  }));

test('connected: the forget is answered, and nothing waits', async (t) =>
  scene(t, async (s) => {
    const who = { token: 'good' };
    const b = await connected(s.dir, s.port, who);
    const old = b.state.code;
    b.renew();
    await until(() => b.state.forgetting === 0 && b.state.status === 'on');
    assert.ok(!keptFile(s.dir, old));
    assert.match(textOf(await ask(s.port, old)), /No CoreCAD tab is connected/);
    b.disconnect();
    await until(() => b.state.forgetting === 0);
  }));
