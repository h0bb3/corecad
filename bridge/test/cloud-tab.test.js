// The real cloud tab (cloud/pool.js, child.mjs, tab.mjs): CoreCAD's own commands and kernel in a process of
// their own, without network or disk. Skipped where the kernel's packages are not installed (npm install).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createCloud, permissionFlags } = require('../cloud/pool.js');

const installed = fs.existsSync(path.join(__dirname, '..', 'node_modules', 'replicad-opencascadejs', 'package.json'));
const textOf = (r) => r.content.map((c) => c.text ?? `[${c.type}]`).join(' ');

test('a cloud tab may read this checkout and nothing else, and may start no process', () => {
  const root = path.resolve(__dirname, '..', '..');
  const outside = path.join(os.tmpdir(), `corecad-outside-${process.pid}.txt`);
  fs.writeFileSync(outside, 'not for the cloud');
  try {
    const probe = `const fs = require('fs'), r = [];
      for (const f of process.argv.slice(1)) try { fs.readFileSync(f); r.push('read'); } catch (e) { r.push(e.code); }
      try { require('child_process').execFileSync(process.execPath, ['-v']); r.push('ran'); } catch (e) { r.push(e.code); }
      console.log(JSON.stringify(r));`;
    const out = execFileSync(process.execPath, [...permissionFlags(root), '-e', probe, path.join(root, 'README.md'), outside], { encoding: 'utf8' });
    assert.deepEqual(JSON.parse(out), ['read', 'ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED']);
  } finally {
    fs.unlinkSync(outside);
  }
});

test('a cloud tab builds a part; a new one goes on from the project it was given; what needs the tab says so', { skip: !installed && 'npm install in bridge/ first' }, async () => {
  const cloud = createCloud({ idleMs: 60_000 });
  try {
    let doc = null;
    const run = async (name, args = {}) => {
      const r = await cloud.run('T', doc, name, args);
      if (r.doc) doc = r.doc;
      return r;
    };
    for (const [name, args] of [
      ['add_part', {}],
      ['add_sketch', { plane: 'XY' }],
      ['add_to_sketch', { shapes: [{ type: 'rectangle', corner: [0, 0], width: 60, height: 40 }] }],
      ['extrude', { distance: 12 }],
    ]) {
      const r = await run(name, args);
      assert.ok(!r.isError, `${name}: ${textOf(r)}`);
    }
    assert.ok(doc && Buffer.from(doc, 'base64')[0] === 0x1f, 'the project comes back packed (gzip)');
    if (process.env.CORECAD_CHROME || process.env.BROWSER_BIN) {
      const shot = await run('screenshot');
      assert.ok(shot.content.some((c) => c.type === 'image' && c.data.startsWith('iVBOR')), textOf(shot));
    }
    const shared = await run('list_shared');
    assert.match(textOf(shared), /Supply a shared link/);
    const selection = await run('get_selection');
    assert.match(textOf(selection), /No browser tab/);
    assert.equal(cloud.running, 1);
    cloud.forget('T');
    assert.equal(cloud.running, 0);
    const state = JSON.parse(textOf(await run('get_state')));
    assert.equal(state.parts.length, 1);
    assert.match(JSON.stringify(state), /"volume":28800\b/, 'a new cloud tab has the box from the project');
  } finally {
    cloud.close();
  }
});

test('child.mjs non-Linux memory fallback (procWatch: false) stops a cloud tab over maxRssMb during a call', { skip: !installed && 'npm install in bridge/ first' }, async () => {
  const cloud = createCloud({ idleMs: 60_000, maxRssMb: 1, memCheckMs: 25, procWatch: false });
  try {
    await assert.rejects(cloud.run('OOM', null, 'get_state', {}), /was stopped: it went over 1 MB/);
    assert.equal(cloud.running, 0);
  } finally {
    cloud.close();
  }
});
