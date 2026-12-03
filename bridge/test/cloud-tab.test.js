// The real cloud tab (cloud/pool.js, child.mjs, tab.mjs): CoreCAD's own commands and kernel in a process of
// their own, without network or disk. Skipped where the kernel's packages are not installed (npm install).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createCloud } = require('../cloud/pool.js');

const installed = fs.existsSync(path.join(__dirname, '..', 'node_modules', 'replicad-opencascadejs', 'package.json'));
const textOf = (r) => r.content.map((c) => c.text ?? `[${c.type}]`).join(' ');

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
    const shot = await run('screenshot');
    assert.ok(shot.isError && /CoreCAD tab is away/.test(textOf(shot)), textOf(shot));
    const shared = await run('list_shared');
    assert.ok(shared.isError && /needs the CoreCAD tab/.test(textOf(shared)), textOf(shared));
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
