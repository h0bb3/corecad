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
const net = require('node:net');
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
let storageFull = false; // a browser whose storage is full, or refused
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => {
    if (storageFull) throw new Error('QuotaExceededError');
    storage.set(k, String(v));
  },
  removeItem: (k) => storage.delete(k),
};
// The page's sockets, newest last. `frozen` holds what comes in, as a browser holds a frozen tab's messages, until
// `thaw()`; `freezeAfterTook` freezes it right after the tab says `took`, and `holdTook` also keeps that `took` from
// the relay until `release()`, as a slow network would (t608).
const sockets = [];
globalThis.WebSocket = class extends WS {
  constructor(url) {
    super(url, { headers: { Origin: ORIGIN } });
    this.frozen = false;
    this.held = [];
    this.freezeAfterTook = false;
    this.holdTook = false;
    this.out = [];
    sockets.push(this);
  }
  get onmessage() {
    return super.onmessage;
  }
  set onmessage(f) {
    super.onmessage = (ev) => (this.frozen ? this.held.push(() => f(ev)) : f(ev));
  }
  send(data, ...rest) {
    if (this.holdTook && /"type":"took"/.test(data)) {
      this.holdTook = false;
      this.frozen = true;
      return void this.out.push(data);
    }
    super.send(data, ...rest);
    if (this.freezeAfterTook && /"type":"took"/.test(data)) (this.freezeAfterTook = false), (this.frozen = true);
  }
  release() {
    for (const data of this.out.splice(0)) super.send(data);
  }
  thaw() {
    this.frozen = false;
    for (const deliver of this.held.splice(0)) deliver();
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
async function host(dir, port = 0, { off = false } = {}) {
  const cloud = off ? null : fakeCloud(); // off: as a host whose cloud refused to start, keepDir still given
  const identify = (t) => ({ good: 'ann', other: 'bob' })[t] ?? null;
  const h = await start({ port, relayOptions: { cloud, identify, keepDir: dir, tookMs: 200, hiddenAnswerMs: 300, callTimeoutMs: 3000, pingMs: 100 } });
  h.cloud = cloud;
  return h;
}
let n = 0;
/** A tab: its bridge, signed in as `who.token` (null: signed out). */
function tab(port, who, extra = {}) {
  const b = createBridge({
    run: async (name) => ({ ok: true, result: { tab: name } }),
    tools: [{ name: 'extrude', description: 'Extrudes a sketch.', input: { type: 'object', properties: {} } }],
    url: `ws://127.0.0.1:${port}/CoreCAD/ws`,
    keySuffix: `.forgettest${++n}`,
    doc: () => 'synthetic-project',
    pack: async (d) => d,
    onCloud: async () => true,
    auth: () => who.token,
    ...extra,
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
async function connected(dir, port, who, extra) {
  const b = tab(port, who, extra);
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
    upOff: async () => (h = await host(dir, port, { off: true })),
  };
  try {
    await body(ctx);
  } finally {
    await h.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('a tab frozen with a call: the cloud does it, and the thawed tab does not do it again (t608)', async (t) =>
  scene(t, async (s) => {
    let runs = 0;
    const b = await connected(s.dir, s.port, { token: 'good' }, { run: async (name) => (runs++, { ok: true, result: { tab: name } }) });
    const code = b.state.code,
      sock = sockets.at(-1);
    assert.equal(sock.readyState, WS.OPEN);
    // frozen before it read the call: the relay gives it to the cloud after tookMs
    sock.frozen = true;
    assert.match(textOf(await ask(s.port, code)), /^Note: the CoreCAD tab is away/);
    sock.thaw();
    await until(() => b.state.status === 'on' && !b.state.away);
    await wait(300);
    assert.equal(runs, 0, 'the call the cloud did is not done again in the tab');
    // awake: the next call is the tab's own, asked and done once
    assert.match(textOf(await ask(s.port, code)), /"tab":"extrude"/);
    assert.equal(runs, 1);
    // frozen after it asked, hidden: the relay's `go` waits out the freeze, the cloud takes the call meanwhile,
    // and the thawed tab asks again before it acts on that old `go`: `gone`
    sock.send(JSON.stringify({ type: 'hidden', on: true }));
    sock.freezeAfterTook = true;
    assert.match(textOf(await ask(s.port, code)), /^Note: the CoreCAD tab is away/);
    sock.thaw();
    await until(() => b.state.status === 'on' && !b.state.away);
    await wait(300);
    assert.equal(runs, 1, 'not done again');
    // frozen after it asked, in view: nothing hands over, and the old `go` is asked again and done once
    sock.send(JSON.stringify({ type: 'hidden', on: false }));
    sock.freezeAfterTook = true;
    const pending = ask(s.port, code);
    await until(() => sock.frozen);
    await wait(400);
    sock.thaw();
    assert.match(textOf(await pending), /"tab":"extrude"/);
    assert.equal(runs, 2);
    b.disconnect();
    await until(() => b.state.forgetting === 0); // its forget done, so no retry outlives the relay
  }));

test('two calls while frozen after asking about the first: done once each, in the order they came (t608)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-order-'));
  const identify = (t) => ({ good: 'ann' })[t] ?? null;
  const h = await start({ port: 0, relayOptions: { cloud: fakeCloud(), identify, keepDir: dir, tookMs: 2000, hiddenAnswerMs: 3000, callTimeoutMs: 20_000, pingMs: 100 } });
  const order = [];
  try {
    const b = await connected(dir, h.port, { token: 'good' }, { run: async (name, args) => (order.push(args.n), { ok: true, result: { n: args.n } }) });
    const sock = sockets.at(-1);
    const call = async (n) => {
      const c = new Client({ name: 'test-client', version: '1.0.0' });
      await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${h.port}/CoreCAD/mcp/${b.state.code}`)));
      try {
        return textOf(await c.callTool({ name: 'extrude', arguments: { n } }));
      } finally {
        await c.close();
      }
    };
    // A's `took` is slow to reach the relay and the tab freezes meanwhile; B comes in before A's `go`
    sock.holdTook = true;
    const a = call('A');
    await until(() => sock.frozen);
    const second = call('B');
    await until(() => sock.held.length === 1);
    await wait(1300); // longer than goMs (1 s), shorter than tookMs (2 s): nothing hands over
    sock.release();
    await until(() => sock.held.length === 2); // then A's `go`, behind B's call
    sock.thaw(); // B's `took` goes out before A is asked about again: the relay says go to B first
    assert.deepEqual([await a, await second].map((x) => JSON.parse(x).n), ['A', 'B']);
    assert.deepEqual(order, ['A', 'B']);
    b.disconnect();
    await until(() => b.state.forgetting === 0); // its forget done, so no retry outlives the relay
  } finally {
    await h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a call waiting behind a slow one is not started once its connection is gone (t608)', async (t) =>
  scene(t, async (s) => {
    const order = [];
    let open;
    const gate = new Promise((r) => (open = r));
    const b = await connected(s.dir, s.port, { token: 'good' }, { run: async (name, args) => (order.push(args.n), args.n === 'A' && (await gate), { ok: true, result: { n: args.n } }) });
    const sock = sockets.at(-1);
    const call = async (n) => {
      const c = new Client({ name: 'test-client', version: '1.0.0' });
      await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${s.port}/CoreCAD/mcp/${b.state.code}`)));
      try {
        return textOf(await c.callTool({ name: 'extrude', arguments: { n } }));
      } finally {
        await c.close();
      }
    };
    const a = call('A');
    await until(() => order.length === 1);
    const second = call('B');
    await until(() => b.state.busy === 2); // B has its `go` and waits behind A
    sock.terminate(); // the connection breaks: the relay gives A and B to the cloud
    assert.match(await second, /^Note: the CoreCAD tab is away|cloud extrude/);
    await a;
    open();
    await wait(300);
    assert.deepEqual(order, ['A'], 'B, the cloud\'s now, is not done in the tab too');
    b.disconnect();
    await until(() => b.state.forgetting === 0); // its forget done, so no retry outlives the relay
  }));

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
    await until(() => b.state.forgetting === 0 && !b.state.forgetBusy);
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
    await until(() => b.state.forgetBusy);
    await until(() => !b.state.forgetBusy);
    assert.equal(b.state.forgetWhy, 'signin');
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
    await b.retryForget(); // the first page, still open: nothing left for it
    assert.equal(b.state.forgetting, 0);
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

// ---- between the tab and the relay, a line that can be held up or cut, as a network does
function proxy(target) {
  const p = { stall: false, socks: new Set(), held: [] };
  p.server = net.createServer((c) => {
    c.on('error', () => {});
    if (p.stall) return p.held.push(c);
    const u = net.connect(target, '127.0.0.1');
    u.on('error', () => {});
    c.pipe(u);
    u.pipe(c);
    p.socks.add(c);
    p.socks.add(u);
    c.on('close', () => u.destroy());
    u.on('close', () => c.destroy());
  });
  p.cut = () => {
    for (const x of p.socks) x.destroy();
    p.socks.clear();
  };
  p.release = () => {
    for (const x of p.held) x.destroy();
    p.held = [];
    p.stall = false;
  };
  p.close = () => (p.cut(), p.release(), p.server.close());
  return new Promise((r) => p.server.listen(0, '127.0.0.1', () => ((p.port = p.server.address().port), r(p))));
}
async function lined(t, body) {
  return scene(t, async (s) => {
    const p = await proxy(s.port);
    try {
      await body({ ...s, p, h: s.h });
    } finally {
      p.close();
    }
  });
}
const offline = async (s, b) => {
  s.p.stall = true;
  s.p.cut();
  await until(() => b.state.status === 'retrying');
};

test('signed out while offline: the copy waits for the owner, and goes after the sign-in', async (t) =>
  lined(t, async (s) => {
    const who = { token: 'good' };
    const b = await connected(s.dir, s.p.port, who);
    const code = b.state.code;
    await offline(s, b);
    who.token = null;
    b.relink();
    assert.ok(b.state.forgettingThis, 'queued, though the tab was not connected');
    s.p.release();
    await until(() => b.state.forgetWhy === 'signin');
    assert.ok(keptFile(s.dir, code));
    who.token = 'good';
    b.relink();
    await until(() => b.state.forgetting === 0);
    assert.ok(s.h.cloud.forgotten.includes(keyOf(code)), 'deleted (signed in again with the cloud on, the tab then makes a new copy)');
    b.disconnect();
    await until(() => b.state.forgetting === 0 && !b.state.forgetBusy);
  }));

test('a copy made before the list was kept: refused as the owner\'s, it is still deleted by New address', async (t) =>
  lined(t, async (s) => {
    const who = { token: 'good' };
    const b = await connected(s.dir, s.p.port, who);
    const code = b.state.code;
    b.disconnect();
    await until(() => b.state.forgetting === 0);
    // the same code connected again, as before t554: then the list of copies is forgotten and the sign-in expires
    storage.set('corecad.bridge.code' + `.forgettest${n}`, code);
    const legacy = createBridge({ run: async () => ({ ok: true }), tools: [{ name: 'extrude', description: 'x', input: { type: 'object' } }], url: `ws://127.0.0.1:${s.p.port}/CoreCAD/ws`, keySuffix: `.forgettest${n}`, doc: () => 'synthetic-project', pack: async (d) => d, auth: () => who.token });
    legacy.connect();
    await until(() => legacy.state.standIn && keptFile(s.dir, code));
    storage.delete('corecad.bridge.kept' + `.forgettest${n}`);
    who.token = null;
    legacy.connect(); // signed out: refused as the owner's
    await until(() => legacy.state.status === 'off');
    legacy.renew();
    assert.equal(legacy.state.forgetting, 1, 'the refusal marked it as a copy to delete');
    who.token = 'good';
    legacy.relink();
    await until(() => legacy.state.forgetting === 0);
    assert.ok(!keptFile(s.dir, code));
    assert.match(textOf(await ask(s.port, code)), /No CoreCAD tab is connected/);
  }));

test('a browser that refuses to store the list: a connected New address still deletes the copy', async (t) =>
  lined(t, async (s) => {
    const who = { token: 'good' };
    const b = await connected(s.dir, s.p.port, who);
    const old = b.state.code;
    storageFull = true;
    try {
      b.renew();
      await until(() => b.state.forgetting === 0 && !keptFile(s.dir, old));
    } finally {
      storageFull = false;
    }
    assert.match(textOf(await ask(s.port, old)), /No CoreCAD tab is connected/);
    b.disconnect();
    await until(() => b.state.forgetting === 0 && !b.state.forgetBusy);
  }));

test('the cloud worked while the tab was away: its work comes in before the copy goes', async (t) =>
  lined(t, async (s) => {
    const who = { token: 'good' },
      work = [];
    const b = await connected(s.dir, s.p.port, who, { onCloud: async (m) => (work.push(m.doc), true) });
    const code = b.state.code;
    await offline(s, b);
    assert.match(textOf(await ask(s.port, code)), /cloud extrude/, 'the agent goes on in the cloud');
    b.setCloud(false);
    s.p.release();
    await until(() => b.state.forgetting === 0 && b.state.status === 'on');
    assert.deepEqual(work, ['synthetic-project+extrude'], 'the cloud\'s work was brought in, once');
    assert.ok(!keptFile(s.dir, code));
    b.disconnect();
    await until(() => b.state.forgetting === 0 && !b.state.forgetBusy);
  }));

test('work that cannot be brought in keeps the copy, and says so', async (t) =>
  lined(t, async (s) => {
    const who = { token: 'good' };
    let take = false;
    const b = await connected(s.dir, s.p.port, who, { onCloud: async () => take });
    const code = b.state.code;
    await offline(s, b);
    await ask(s.port, code);
    b.disconnect();
    s.p.release();
    await until(() => b.state.forgetWhy === 'unsynced');
    assert.ok(keptFile(s.dir, code), 'nothing lost');
    take = true;
    await b.retryForget();
    assert.equal(b.state.forgetting, 0);
    assert.ok(!keptFile(s.dir, code));
  }));

test('the connection goes while an earlier deletion is being delivered: nothing hangs', async (t) =>
  lined(t, async (s) => {
    const who = { token: 'good' };
    const b = await connected(s.dir, s.p.port, who);
    const old = b.state.code;
    storage.set('corecad.bridge.forget' + `.forgettest${n}`, JSON.stringify(['EarlierCodeEarlierCode12345']));
    s.p.stall = true; // the earlier code's own socket is held up
    b.renew();
    await wait(200);
    s.p.cut(); // and the tab's own connection, handed over for the old code, dies meanwhile
    await wait(500);
    s.p.release();
    await until(() => b.state.forgetting === 0 && !keptFile(s.dir, old), 60000);
    assert.ok(!b.state.forgetBusy);
    assert.match(textOf(await ask(s.port, old)), /No CoreCAD tab is connected/);
    b.disconnect();
    await until(() => b.state.forgetting === 0 && !b.state.forgetBusy);
  }));

test('a copy left behind before t554, with the tab off: New address without connecting deletes it', async (t) =>
  scene(t, async (s) => {
    const code = 'LeftBehindCodeLeftBehind1234';
    // a tab of the old kind made the copy, and its forget was lost: nothing in this browser says so
    const ws = new globalThis.WebSocket(`ws://127.0.0.1:${s.port}/CoreCAD/ws`);
    await new Promise((resolve) => {
      ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', code, tools: [{ name: 'extrude', description: 'x', inputSchema: { type: 'object' } }], cloud: true, auth: 'good' })));
      ws.on('message', (d) => JSON.parse(String(d)).type === 'ready' && (ws.send(JSON.stringify({ type: 'doc', doc: 'synthetic-project', epoch: 0 })), resolve()));
    });
    await until(() => keptFile(s.dir, code));
    ws.close();
    const suffix = `.forgettest${++n}`;
    storage.set('corecad.bridge.code' + suffix, code);
    const b = createBridge({ run: async () => ({ ok: true }), tools: [{ name: 'extrude', description: 'x', input: { type: 'object' } }], url: `ws://127.0.0.1:${s.port}/CoreCAD/ws`, keySuffix: suffix, auth: () => 'good' });
    b.renew();
    assert.equal(b.state.forgetting, 1, 'signed in with the cloud on: the code it had may hold a copy');
    await until(() => b.state.forgetting === 0 && !b.state.forgetBusy);
    assert.ok(!keptFile(s.dir, code));
    assert.match(textOf(await ask(s.port, code)), /No CoreCAD tab is connected/);
    b.renew();
    assert.equal(b.state.forgetting, 0, 'a code this page just made, never connected, holds nothing');
  }));

test('its owner deletes this address\'s copy from another tab: this tab is told, and takes a new address', async (t) =>
  scene(t, async (s) => {
    const who = { token: 'good' };
    const b = await connected(s.dir, s.port, who);
    const old = b.state.code;
    const ownerAsk = (m) =>
      new Promise((resolve) => {
        const ws = new globalThis.WebSocket(`ws://127.0.0.1:${s.port}/CoreCAD/ws`);
        let answer = null;
        ws.on('open', () => ws.send(JSON.stringify({ type: 'owner', auth: 'good', ...m })));
        ws.on('message', (d) => (answer = JSON.parse(String(d))));
        ws.on('close', () => resolve(answer));
      });
    const [copy] = (await ownerAsk({ op: 'list' })).copies;
    assert.ok(copy.connected);
    await ownerAsk({ op: 'delete', id: copy.id });
    await until(() => b.state.status === 'off');
    assert.notEqual(b.state.code, old, 'a new address');
    assert.match(b.state.note, /deleted with its cloud copy/);
    assert.equal(b.state.forgetting, 0);
    assert.ok(!keptFile(s.dir, old));
    assert.match(textOf(await ask(s.port, old)), /No CoreCAD tab is connected/);
  }));

test('Disconnect while the cloud is off: the deletion is not said to be done, and goes when the cloud is back (t603)', async (t) =>
  scene(t, async (s) => {
    const b = await connected(s.dir, s.port, { token: 'good' });
    const code = b.state.code;
    await s.down();
    await s.upOff();
    await until(() => b.state.status === 'on' && !b.state.standIn);
    b.disconnect();
    await until(() => b.state.forgetWhy === 'later' && !b.state.forgetBusy); // the cloud is off: it waits, and says why
    assert.ok(b.state.forgettingThis, 'still owed');
    assert.ok(keptFile(s.dir, code), 'and still there');
    await s.down();
    await s.up();
    await until(() => b.state.forgetting === 0);
    assert.ok(!keptFile(s.dir, code));
    assert.equal(b.state.status, 'off');
  }));

/** One owner question to the relay itself (not through the line): its answer. */
const ownerAsk = (port, m) =>
  new Promise((resolve) => {
    const ws = new globalThis.WebSocket(`ws://127.0.0.1:${port}/CoreCAD/ws`);
    let answer = null;
    ws.on('open', () => ws.send(JSON.stringify({ type: 'owner', auth: 'good', ...m })));
    ws.on('message', (d) => (answer = JSON.parse(String(d))));
    ws.on('close', () => resolve(answer));
  });
/** The owner deletes the copy under `code` (from another tab) once the relay has seen its tab go. */
async function deleteAway(port, code) {
  const id = createHash('sha256').update('corecad-copy:' + keyOf(code)).digest('hex').slice(0, 32);
  for (let i = 0; i < 400; i++) {
    const copy = (await ownerAsk(port, { op: 'list' })).copies.find((c) => c.id === id);
    if (copy && !copy.connected) return assert.deepEqual(await ownerAsk(port, { op: 'delete', id }), { type: 'deleted', id });
    await wait(50);
  }
  throw new Error('its tab did not go');
}

test('its owner deletes this address\'s copy while this tab is offline: back, it is told and takes a new address (t604)', async (t) =>
  lined(t, async (s) => {
    const b = await connected(s.dir, s.p.port, { token: 'good' });
    const old = b.state.code;
    await offline(s, b);
    await deleteAway(s.port, old);
    s.p.release();
    await until(() => b.state.status === 'off');
    assert.notEqual(b.state.code, old, 'a new address');
    assert.match(b.state.note, /deleted with its cloud copy/);
    assert.equal(b.state.forgetting, 0);
    await wait(300);
    assert.ok(!keptFile(s.dir, old), 'the copy was not made again');
    b.connect(); // a new connection, on purpose: the new address, a new copy
    await until(() => b.state.status === 'on' && b.state.standIn);
    await until(() => keptFile(s.dir, b.state.code));
    b.disconnect();
    await until(() => b.state.forgetting === 0);
  }));

test('a deletion this tab owes for an address its owner deleted meanwhile: done, not refused (t604)', async (t) =>
  lined(t, async (s) => {
    const b = await connected(s.dir, s.p.port, { token: 'good' });
    const old = b.state.code;
    await offline(s, b);
    b.renew(); // New address while offline: the old copy is owed
    assert.equal(b.state.forgetting, 1);
    await deleteAway(s.port, old);
    s.p.release();
    await until(() => b.state.forgetting === 0 && b.state.status === 'on');
    assert.equal(b.state.forgetWhy, '', 'nothing said to be refused');
    assert.ok(!keptFile(s.dir, old));
    b.disconnect();
    await until(() => b.state.forgetting === 0);
  }));
