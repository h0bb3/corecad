// A relay whose cloud is off (none made, or it refused to start: bridge/server.js cloudOptions, vibedit's
// createCloud) does not read the kept projects in, but they are still on disk from when it ran. A tab's `forget`
// then must not be answered `forgot`: the tab would let its deletion go while the copy stays, and comes back
// with the cloud (t603). Synthetic codes, projects and sign-ins only.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const { start } = require('../server.js');

const ORIGIN = 'https://h0bb3.github.io';
const TOOLS = [{ name: 'extrude', description: 'Extrudes a sketch.', inputSchema: { type: 'object', properties: {} } }];
const keyOf = (code) => createHash('sha256').update(code).digest('hex');
const packed = (name) => zlib.gzipSync(JSON.stringify({ meta: { name }, parts: [] })).toString('base64');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms = 20_000) => {
  for (const end = Date.now() + ms; !check(); await wait(10)) if (Date.now() > end) throw new Error('waited in vain');
};
const identify = (t) => ({ good: 'ann', other: 'bob' })[t] ?? null;
const cloud = () => ({ run: async (code, doc, name) => ({ content: [{ type: 'text', text: `cloud ${name}` }] }), forget() {} });
const PATIENT = { tookMs: 20_000, hiddenAnswerMs: 20_000, callTimeoutMs: 30_000, pingMs: 60_000 };
const host = (options) => start({ port: 0, relayOptions: { identify, ...PATIENT, ...options } });

/** A signed-in tab: says hello with `code`, sends `doc` when the cloud stands in for it, and with `forget` then says
 *  forget and closes, as the page's bridge does (src/api/bridge.js deliver). What it heard, and how it was closed. */
function tab(h, code, { auth = 'good', doc = packed('P'), forget = false } = {}) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${h.port}/CoreCAD/ws`, { headers: { Origin: ORIGIN } });
    const heard = [];
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', code, tools: TOOLS, cloud: true, auth })));
    ws.on('message', (data) => {
      const m = JSON.parse(String(data));
      heard.push(m);
      if (m.type !== 'ready') return;
      if (forget) {
        ws.send(JSON.stringify({ type: 'forget' }));
        ws.close(1000);
      } else if (m.standIn) ws.send(JSON.stringify({ type: 'doc', doc, epoch: m.epoch }));
    });
    ws.on('close', (code) => resolve({ heard, closedWith: code }));
    ws.on('error', () => {});
    tab.last = ws;
  });
}
/** A tab that keeps its project with the cloud on, then goes. */
async function keep(h, code, auth, dir) {
  const done = tab(h, code, { auth });
  await until(() => fs.existsSync(path.join(dir, keyOf(code) + '.json')));
  tab.last.close();
  await done;
}

test('the cloud off: a forget for a copy still on disk is not said to be done; with the cloud back it is (t603)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corecad-off-'));
  let h = await host({ cloud: cloud(), keepDir: dir });
  try {
    const ann = 'cloudoffcode0000000000001', bob = 'cloudoffcode0000000000002';
    await keep(h, ann, 'good', dir);
    await keep(h, bob, 'other', dir);
    fs.writeFileSync(path.join(dir, 'not-a-copy.txt'), 'someone else\'s file');
    await h.close();
    // as vibedit runs when createCloud throws: the sign-in and keepDir, no cloud
    h = await host({ cloud: null, keepDir: dir });
    const off = await tab(h, ann, { forget: true });
    assert.ok(!off.heard.some((m) => m.type === 'forgot'), 'not said to be done');
    assert.equal(off.closedWith, 1013, 'the tab keeps it to try again (src/api/bridge.js: not 1000, not 44xx)');
    assert.ok(fs.existsSync(path.join(dir, keyOf(ann) + '.json')), 'nothing deleted that cannot be');
    const never = await tab(h, 'cloudoffcode0000000000003', { forget: true });
    assert.ok(never.heard.some((m) => m.type === 'forgot'), 'a code with nothing kept: done, as before');
    await h.close();
    // the cloud is back: the tab tries again, and now it is done
    h = await host({ cloud: cloud(), keepDir: dir });
    const back = await tab(h, ann, { forget: true });
    assert.ok(back.heard.some((m) => m.type === 'forgot'));
    assert.ok(!fs.existsSync(path.join(dir, keyOf(ann) + '.json')), 'gone');
    assert.ok(fs.existsSync(path.join(dir, keyOf(bob) + '.json')), 'another person\'s copy stays');
    assert.equal(fs.readFileSync(path.join(dir, 'not-a-copy.txt'), 'utf8'), 'someone else\'s file');
    await h.close();
    // after another restart it stays gone
    h = await host({ cloud: cloud(), keepDir: dir });
    assert.ok(!fs.existsSync(path.join(dir, keyOf(ann) + '.json')));
  } finally {
    await h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a relay that never kept anything (no cloud, no keepDir) says forgot, as before', async () => {
  const h = await host({ cloud: null });
  try {
    const r = await tab(h, 'cloudoffcode0000000000004', { forget: true });
    assert.ok(r.heard.some((m) => m.type === 'forgot'));
  } finally {
    await h.close();
  }
});
