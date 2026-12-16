// The relay with a cloud (options.cloud), for signed-in tabs (options.identify): such a tab sends its project; when it is away, the calls go
// to the cloud on that project, and the tab gets the work when it is back. Here the cloud is a stand-in that
// writes down what it was asked; test/cloud-tab.test.js runs the real one.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { start } = require('../server.js');

const ORIGIN = 'https://h0bb3.github.io';
const TOOLS = [{ name: 'extrude', description: 'Extrudes a sketch.', inputSchema: { type: 'object', properties: { distance: { type: 'number' } } } }];
let n = 0;
const newCode = () => `cloudtestcode${String(++n).padStart(11, '0')}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Where the relay keeps a code's project (and what it tells the cloud): the code's SHA-256. */
const keyOf = (code) => createHash('sha256').update(code).digest('hex');
const textOf = (r) => r.content.map((c) => c.text ?? `[${c.type}]`).join(' ');

/** A cloud that remembers: each call adds its name to the project. */
function fakeCloud() {
  const c = { runs: [], forgotten: [] };
  c.run = async (code, doc, name, args) => {
    c.runs.push({ code, doc, name, args });
    return { content: [{ type: 'text', text: `cloud ${name} on ${doc}` }], doc: `${doc}+${name}` };
  };
  c.forget = (code) => c.forgotten.push(code);
  return c;
}

async function host(options = {}) {
  const cloud = fakeCloud();
  // "good" is Ann signed in, "other" is Bob; anything else is nobody
  const identify = (t) => ({ good: 'ann', other: 'bob' })[t] ?? null;
  const h = await start({ port: 0, relayOptions: { cloud, identify, tookMs: 200, hiddenAnswerMs: 300, callTimeoutMs: 3000, pingMs: 100, ...options } });
  h.cloud = cloud;
  h.tab = (o) => tab(h, o);
  h.client = (code) => client(h, code);
  return h;
}

/** A signed-in tab: says `took`, and sends its project (a word) with each answer. `asleep`: takes nothing. */
function tab(h, { code, cloud = true, auth = 'good', doc = 'tab', asleep = false, ack = true } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${h.port}/CoreCAD/ws`, { headers: { Origin: ORIGIN } });
  const t = { ws, code, doc, messages: [], asleep, epoch: 0 };
  t.got = (type) => t.messages.filter((m) => m.type === type);
  t.ready = new Promise((resolve, reject) => {
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', code, tools: TOOLS, cloud, auth })));
    ws.on('message', (data) => {
      const m = JSON.parse(data.toString());
      t.messages.push(m);
      if (m.type === 'ready') {
        t.epoch = m.epoch;
        t.standIn = m.standIn;
        if (m.standIn && !m.away) t.send({ type: 'doc', doc: t.doc, epoch: t.epoch });
        resolve(t);
      }
      if (m.type === 'away') t.epoch = m.epoch;
      if (m.type === 'cloud') {
        t.epoch = m.epoch;
        if (m.doc) {
          t.doc = m.doc;
          if (ack) t.send({ type: 'doc', epoch: t.epoch, doc: t.doc, received: m.received });
        }
      }
      if (m.type === 'call' && !t.asleep) {
        t.send({ type: 'took', id: m.id });
        t.doc += `+${m.name}`;
        t.send({ type: 'result', id: m.id, content: [{ type: 'text', text: `tab ${m.name}` }], ...(t.standIn ? { doc: t.doc, epoch: t.epoch } : {}) });
      }
    });
    ws.on('close', () => reject(new Error('closed')));
    ws.on('error', () => {});
  });
  t.ready.catch(() => {});
  t.send = (m) => ws.send(JSON.stringify(m));
  t.close = () => new Promise((resolve) => (ws.readyState === WebSocket.CLOSED ? resolve() : (ws.once('close', resolve), ws.close())));
  return t;
}
async function client(h, code) {
  const c = new Client({ name: 'test-client', version: '1.0.0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${h.port}/CoreCAD/mcp/${code}`)));
  return c;
}
const until = async (check, ms = 2000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('waited in vain');
    await wait(10);
  }
};

test('a closed tab: the commands go on in the cloud on its project, and the tab gets the work when it is back', async () => {
  const h = await host(),
    code = newCode();
  try {
    const t = await h.tab({ code }).ready;
    const c = await h.client(code);
    assert.equal(textOf(await c.callTool({ name: 'extrude', arguments: { distance: 1 } })), 'tab extrude');
    await t.close();
    const r = await c.callTool({ name: 'extrude', arguments: { distance: 2 } });
    assert.ok(!r.isError);
    assert.match(textOf(r), /^Note: the CoreCAD tab is away.* cloud extrude on tab\+extrude$/, 'a word that the tab is away, and the project as the tab last sent it');
    assert.equal(textOf(await c.callTool({ name: 'extrude', arguments: { distance: 3 } })), 'cloud extrude on tab+extrude+extrude', 'the note comes once');
    assert.deepEqual(h.cloud.runs.map((x) => x.args.distance), [2, 3]);
    assert.match(textOf(await c.callTool({ name: 'corecad_status', arguments: {} })), /The CoreCAD tab is away\. Its project is in the cloud tab/);
    assert.deepEqual((await c.listTools()).tools.map((x) => x.name), ['corecad_status', 'extrude'], 'the tools of the tab, while it is away');
    // the tab again (a reload, the same code): it gets the project as the cloud left it, and the calls are its own again
    const back = await h.tab({ code, doc: 'stale' }).ready;
    await until(() => back.got('cloud').length);
    assert.deepEqual(back.got('cloud')[0], { type: 'cloud', epoch: 1, calls: 2, doc: 'tab+extrude+extrude+extrude', base: keyOf('tab+extrude'), received: keyOf('tab+extrude+extrude+extrude') });
    assert.equal(back.doc, 'tab+extrude+extrude+extrude');
    assert.deepEqual(h.cloud.forgotten, [keyOf(code)], 'its cloud tab stops');
    assert.equal(textOf(await c.callTool({ name: 'extrude', arguments: { distance: 4 } })), 'tab extrude');
    await c.close();
    await back.close();
  } finally {
    await h.close();
  }
});

test('a tab that does not take a call (asleep, frozen on a phone) hands over; it says back when it wakes', async () => {
  const h = await host(),
    code = newCode();
  try {
    const t = await h.tab({ code }).ready;
    const c = await h.client(code);
    t.asleep = true;
    const started = Date.now();
    const r = await c.callTool({ name: 'extrude', arguments: { distance: 5 } });
    assert.match(textOf(r), /cloud extrude on tab$/);
    assert.ok(Date.now() - started >= 200, 'after tookMs');
    assert.deepEqual(t.got('away'), [{ type: 'away', epoch: 1 }]);
    // a project it sends now is older than the cloud's work: not taken
    t.send({ type: 'doc', doc: 'stale', epoch: 0 });
    assert.equal(textOf(await c.callTool({ name: 'extrude', arguments: {} })), 'cloud extrude on tab+extrude');
    t.asleep = false;
    t.send({ type: 'back' });
    await until(() => t.got('cloud').length);
    assert.equal(t.doc, 'tab+extrude+extrude');
    assert.equal(textOf(await c.callTool({ name: 'extrude', arguments: {} })), 'tab extrude');
    await c.close();
    await t.close();
  } finally {
    await h.close();
  }
});

test('a hidden tab that took a call and does not answer it hands over too', async () => {
  const h = await host(),
    code = newCode();
  try {
    const t = await h.tab({ code }).ready;
    const c = await h.client(code);
    t.send({ type: 'hidden', on: true });
    t.asleep = true;
    t.ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      if (m.type === 'call') t.send({ type: 'took', id: m.id }); // and then nothing: frozen in the middle
    });
    assert.match(textOf(await c.callTool({ name: 'extrude', arguments: {} })), /cloud extrude on tab$/);
    await c.close();
    await t.close();
  } finally {
    await h.close();
  }
});

test('a tab that asks is answered: go while the call is its own, gone once the cloud took it; one that does not ask hears nothing (t608)', async () => {
  const h = await host(),
    code = newCode();
  try {
    const t = await h.tab({ code }).ready;
    assert.equal(t.got('ready')[0].asks, 200, 'how soon the relay may give a call it took to the cloud: min(tookMs, hiddenAnswerMs)');
    const c = await h.client(code);
    // a tab from before 0.6.2 says `took` without asking: nothing comes back to it, as before
    assert.equal(textOf(await c.callTool({ name: 'extrude', arguments: {} })), 'tab extrude');
    assert.deepEqual([...t.got('go'), ...t.got('gone')], []);
    // a tab that asks, in time: `go`, and it answers
    t.asleep = true;
    const asking = (d) => {
      const m = JSON.parse(d.toString());
      if (m.type === 'call') t.send({ type: 'took', id: m.id, ask: true });
      if (m.type === 'go') t.send({ type: 'result', id: m.id, content: [{ type: 'text', text: 'tab went' }] });
    };
    t.ws.on('message', asking);
    assert.equal(textOf(await c.callTool({ name: 'extrude', arguments: {} })), 'tab went');
    assert.equal(t.got('go').length, 1);
    // frozen with the call: the cloud does it after tookMs; thawed, the tab asks and hears `gone`
    t.ws.off('message', asking);
    const r = await c.callTool({ name: 'extrude', arguments: {} });
    assert.match(textOf(r), /cloud extrude/);
    const late = t.got('call').at(-1).id;
    t.send({ type: 'took', id: late, ask: true });
    await until(() => t.got('gone').length === 1);
    assert.deepEqual(t.got('gone'), [{ type: 'gone', id: late }]);
    assert.equal(h.cloud.runs.length, 1, 'done once, by the cloud');
    // and a call nobody asked for is gone too
    t.send({ type: 'took', id: 9999, ask: true });
    await until(() => t.got('gone').length === 2);
    await c.close();
    await t.close();
  } finally {
    await h.close();
  }
});

/** A tab that asks before each call and answers on `go` (after `slow` ms), as the page since 0.6.2. */
function asker(h, code, { slow = 0 } = {}) {
  const t = h.tab({ code, asleep: true });
  t.ran = [];
  t.answerGo = true;
  t.ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    if (m.type === 'call') (t.calls ??= new Map()).set(m.id, m);
    if (m.type === 'go' && t.answerGo)
      setTimeout(() => {
        t.ran.push(t.calls.get(m.id).arguments.n);
        t.send({ type: 'result', id: m.id, content: [{ type: 'text', text: `tab ${t.calls.get(m.id).arguments.n}` }] });
      }, slow);
  });
  return t;
}

test('a `go` is a lease: another call\'s handover waits for it, and the reason is checked again (t608)', async () => {
  const h = await host({ tookMs: 1000, hiddenAnswerMs: 30_000, callTimeoutMs: 20_000 }),
    code = newCode();
  try {
    const t = await asker(h, code).ready;
    const c = await h.client(code);
    const started = Date.now();
    const a = c.callTool({ name: 'extrude', arguments: { n: 'A' } });
    await wait(20);
    const b = c.callTool({ name: 'extrude', arguments: { n: 'B' } });
    await until(() => t.calls?.size === 2);
    // the tab thaws just inside A's tookMs, and asks about B just after B's: B's timer must not take A from it
    await wait(Math.max(0, 970 - (Date.now() - started)));
    const [ida, idb] = [...t.calls.keys()];
    t.send({ type: 'took', id: ida, ask: true });
    await wait(80);
    t.send({ type: 'took', id: idb, ask: true });
    assert.deepEqual([textOf(await a), textOf(await b)], ['tab A', 'tab B']);
    assert.deepEqual(h.cloud.runs, [], 'the cloud did neither');
    assert.deepEqual(t.got('away'), []);
    await c.close();
    await t.close();
  } finally {
    await h.close();
  }
});

test('a hidden tab that asks again gets its time to answer again: the first `go` does not hand it over (t608)', async () => {
  const h = await host({ tookMs: 1000, hiddenAnswerMs: 1500, callTimeoutMs: 20_000 }),
    code = newCode();
  try {
    const t = await asker(h, code, { slow: 500 }).ready; // it runs past the first `go`'s hiddenAnswerMs
    t.send({ type: 'hidden', on: true });
    const c = await h.client(code);
    t.answerGo = false; // it asks, gets `go`, and freezes before it reads it
    const a = c.callTool({ name: 'extrude', arguments: { n: 'A' } });
    await until(() => t.calls?.size === 1);
    const [id] = t.calls.keys();
    t.send({ type: 'took', id, ask: true });
    await until(() => t.got('go').length === 1);
    await wait(1300); // thawed near the end of hiddenAnswerMs: that `go` is old, so it asks again, and runs the new one
    t.answerGo = true;
    t.send({ type: 'took', id, ask: true });
    assert.equal(textOf(await a), 'tab A');
    assert.deepEqual(h.cloud.runs, []);
    await c.close();
    await t.close();
  } finally {
    await h.close();
  }
});

test('a hidden tab whose every `go` comes too late leaves the call to the cloud, not to its time-out (t608)', async () => {
  const h = await host({ tookMs: 1000, hiddenAnswerMs: 1500, callTimeoutMs: 20_000 }),
    code = newCode();
  try {
    const t = await asker(h, code).ready;
    t.send({ type: 'hidden', on: true });
    const c = await h.client(code);
    t.answerGo = false; // each `go` reaches it too late, so it asks again, and again
    const started = Date.now();
    const a = c.callTool({ name: 'extrude', arguments: { n: 'A' } });
    await until(() => t.calls?.size === 1);
    const [id] = t.calls.keys();
    const again = setInterval(() => t.send({ type: 'took', id, ask: true }), 700);
    try {
      assert.match(textOf(await a), /cloud extrude/);
    } finally {
      clearInterval(again);
    }
    assert.ok(Date.now() - started < 12_000, 'well before callTimeoutMs');
    assert.equal(h.cloud.runs.length, 1);
    await c.close();
    await t.close();
  } finally {
    await h.close();
  }
});

test('forget: the copy goes at once, and a tab that does not take part never hands over', async () => {
  const h = await host();
  try {
    const code = newCode(),
      t = await h.tab({ code }).ready;
    const c = await h.client(code);
    await c.callTool({ name: 'extrude', arguments: {} });
    t.send({ type: 'forget' });
    await until(() => h.cloud.forgotten.includes(keyOf(code)));
    await t.close();
    const r = await c.callTool({ name: 'extrude', arguments: {} });
    assert.ok(r.isError);
    assert.match(textOf(r), /No CoreCAD tab is connected/);
    await c.close();

    const old = newCode(),
      o = await h.tab({ code: old, cloud: false }).ready;
    const c2 = await h.client(old);
    o.asleep = true;
    const r2 = await c2.callTool({ name: 'extrude', arguments: {} });
    assert.match(textOf(r2), /did not answer within 3 s/, 'as without a cloud');
    assert.equal(h.cloud.runs.length, 0);
    await c2.close();
    await o.close();
  } finally {
    await h.close();
  }
});

test('a kept project outlasts the former expiry timer', async () => {
  const h = await host({ keepMs: 250 }),
    code = newCode();
  try {
    const t = await h.tab({ code }).ready;
    await wait(400);
    const c = await h.client(code);
    assert.equal(textOf(await c.callTool({ name: 'extrude', arguments: {} })), 'tab extrude', 'kept while the tab is connected');
    await t.close();
    await wait(500);
    const r = await c.callTool({ name: 'extrude', arguments: {} });
    assert.match(textOf(r), /cloud extrude/);
    assert.deepEqual(h.cloud.forgotten, []);
    await c.close();
  } finally {
    await h.close();
  }
});

test('only for a person signed in: a tab without a sign-in, or with one the host does not take, is a tab as before', async () => {
  const h = await host();
  try {
    for (const auth of [null, 'forged']) {
      const code = newCode(),
        t = await h.tab({ code, auth }).ready;
      assert.equal(t.got('ready')[0].cloud, true, 'the relay has a cloud');
      assert.equal(t.got('ready')[0].standIn, false, 'but not for this tab');
      const c = await h.client(code);
      assert.equal(textOf(await c.callTool({ name: 'extrude', arguments: {} })), 'tab extrude');
      await t.close();
      const r = await c.callTool({ name: 'extrude', arguments: {} });
      assert.match(textOf(r), /No CoreCAD tab is connected/);
      await c.close();
    }
    assert.equal(h.cloud.runs.length, 0);
  } finally {
    await h.close();
  }
});

test('kept on disk: a restart of the relay loses nothing, and no code is written down', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-kept-')),
    code = newCode();
  try {
    let h = await host({ keepDir: dir, dormantAfterMs: 0 });
    const t = await h.tab({ code }).ready;
    const c = await h.client(code);
    await c.callTool({ name: 'extrude', arguments: {} });
    await c.close();
    await t.close();
    await h.close(); // writes what is still to be written
    const files = fs.readdirSync(dir);
    assert.equal(files.length, 1);
    assert.match(files[0], /^[0-9a-f]{64}\.json$/);
    const kept = fs.readFileSync(path.join(dir, files[0]), 'utf8');
    assert.ok(!kept.includes(code) && !files[0].includes(code), 'the code is the key: it is not on disk');
    assert.equal(JSON.parse(kept).identity, 'ann');
    // 90 days old: kept as it was (with resting addresses off here; test/owner.test.js has them on)
    fs.writeFileSync(path.join(dir, files[0]), JSON.stringify({ ...JSON.parse(kept), at: Date.now() - 90 * 86400000 }));
    h = await host({ keepDir: dir, dormantAfterMs: 0 });
    try {
      const c2 = await h.client(code);
      assert.match(textOf(await c2.callTool({ name: 'extrude', arguments: {} })), /cloud extrude on tab\+extrude$/, 'after the restart, on the project as it was');
      const back = await h.tab({ code }).ready;
      await until(() => back.got('cloud').length);
      assert.equal(back.doc, 'tab+extrude+extrude');
      back.send({ type: 'forget' });
      await until(() => !fs.readdirSync(dir).length);
      await c2.close();
      await back.close();
    } finally {
      await h.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a person keeps so many projects: refuse a new project without evicting any', async () => {
  const h = await host({ maxKeptPerIdentity: 2 });
  try {
    const codes = [newCode(), newCode(), newCode()];
    for (const code of codes) {
      const t = await h.tab({ code }).ready;
      await wait(20);
      await t.close();
    }
    const bob = newCode(),
      b = await h.tab({ code: bob, auth: 'other' }).ready;
    await b.close();
    const answers = [];
    for (const code of [...codes, bob]) {
      const c = await h.client(code);
      answers.push(!(await c.callTool({ name: 'extrude', arguments: {} })).isError);
      await c.close();
    }
    assert.deepEqual(answers, [true, true, false, true], "Ann keeps both projects; Bob's is his own");
  } finally {
    await h.close();
  }
});

test('only the owner can replace a cloud tab and an interrupted sync is delivered again', async () => {
  const h = await host(), code = newCode();
  try {
    const t = await h.tab({ code }).ready;
    await until(() => h.relay.kept.projects === 1);
    for (const auth of ['other', 'invalid']) await assert.rejects(h.tab({ code, auth }).ready);
    assert.equal(t.ws.readyState, WebSocket.OPEN);
    await t.close();
    const c = await h.client(code);
    await c.callTool({ name: 'extrude', arguments: {} });
    const first = await h.tab({ code, ack: false }).ready;
    await until(() => first.got('cloud').length);
    first.send({ type: 'doc', doc: 'stale', epoch: first.epoch, received: 'wrong' });
    await first.close();
    const back = await h.tab({ code }).ready;
    await until(() => back.got('cloud').length);
    assert.equal(back.doc, 'tab+extrude');
    await back.close();
    await c.close();
  } finally {
    await h.close();
  }
});
