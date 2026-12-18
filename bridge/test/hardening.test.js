// The cloud's walls (t552): its processes reach no network and read nothing private; the screenshot browser
// reaches nothing but its own page, runs within limits and is shared; the stand-alone host counts requests
// by an address a client cannot choose. Needs no `npm install`: all of it is Node's own, with stand-ins.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const Module = require('node:module');
const { pathToFileURL } = require('node:url');
const { spawn, execFileSync } = require('node:child_process');
const { createCloud, permissionFlags, networkCheck, guardRoot, wrapper, privateFromEnv } = require('../cloud/pool.js');
const { assets, chromeArgs, notRoot, limiter, tree, watch, scrub, render } = require('../cloud/render.js');

const root = path.resolve(__dirname, '..', '..');
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `corecad-t552-${name}-`));
// Node 25 and newer: the permission model has a network permission (--allow-net) and denies the network without it.
const nodeHasNet = process.allowedNodeEnvironmentFlags.has('--allow-net');
const WAYS = ['tcp', 'udp', 'dns', 'unix', ...(process.platform === 'linux' ? ['abstract'] : [])];
// These tests are about the Node that runs them (nodeHasNet), so each createCloud names it: otherwise it would take
// CORECAD_NODE, as a host such as vibedit sets for its cloud tabs.

/** A stand-in for a sandbox command, in Node (so it runs anywhere): answers the isolation probe as a closed host
 * would, and runs anything else as a child, passing its IPC both ways. Logs what it ran. */
function standInWrapper(dir, probeReply) {
  const file = path.join(dir, 'wrap.js'),
    log = path.join(dir, 'log');
  const reply = probeReply ?? {
    tcp: 'ERR_ACCESS_DENIED',
    udp: 'ERR_ACCESS_DENIED',
    dns: 'ERR_ACCESS_DENIED',
    unix: 'ERR_ACCESS_DENIED',
    abstract: process.platform === 'linux' ? 'ERR_ACCESS_DENIED' : 'none',
  };
  fs.writeFileSync(file, `const fs = require('fs'), { spawn } = require('child_process');
const [log, ...cmd] = process.argv.slice(2);
if (cmd.includes('-e')) { console.log(JSON.stringify(${JSON.stringify(reply)})); process.exit(0); }
fs.appendFileSync(log, cmd.join(' ') + '\\n');
const c = spawn(cmd[0], cmd.slice(1), { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], env: process.env });
c.on('message', (m) => process.send?.(m));
process.on('message', (m) => c.connected && c.send(m));
process.on('disconnect', () => c.kill());
c.on('exit', (code) => process.exit(code ?? 0));
`);
  return { wrap: [process.execPath, file, log], log };
}

/** A stand-in cloud tab, inside the checkout (the processes may read only that): answers each call with `reply`. */
function standInChild(reply) {
  const entry = path.join(root, 'bridge', 'test', `.t552-child-${process.pid}-${Math.random().toString(36).slice(2)}.mjs`);
  fs.writeFileSync(entry, `process.on('message', (m) => m?.type === 'call' && process.send({ type: 'result', id: m.id, ...(${JSON.stringify(reply)}) }));\nprocess.on('disconnect', () => process.exit(0));\n`);
  return entry;
}

/** Makes a symbolic link, or says why this machine cannot (Windows without the right): never hides another error. */
function canLink(dir) {
  try {
    fs.symlinkSync(path.join(dir, 'nowhere'), path.join(dir, '.probe-link'));
    fs.unlinkSync(path.join(dir, '.probe-link'));
    return true;
  } catch (e) {
    if (process.platform === 'win32' && (e.code === 'EPERM' || e.code === 'EACCES')) return false;
    throw e;
  }
}

// ---- pool.js: the network and other ways out

test("the isolation check: only Node's own permission model closes every way out, and createCloud refuses otherwise", () => {
  const r = networkCheck(process.execPath, permissionFlags(root));
  if (nodeHasNet) {
    assert.equal(r.closed, true, JSON.stringify(r));
    assert.deepEqual(r.open, []);
    const cloud = createCloud({ node: process.execPath, wrap: [], allowNetwork: false });
    assert.equal(cloud.network, 'node');
    cloud.close();
    return;
  }
  // Node 20-24: --permission leaves all of these open (the findings of t552 and t559).
  assert.equal(r.closed, false, JSON.stringify(r));
  assert.deepEqual(r.open, WAYS, JSON.stringify(r));
  assert.throws(() => createCloud({ node: process.execPath, wrap: [], allowNetwork: false }), (e) => /would reach the host/.test(e.message) && /Node 25 or newer/.test(e.message) && /runs on without a cloud/.test(e.message));
  const cloud = createCloud({ node: process.execPath, wrap: [], allowNetwork: true });
  assert.equal(cloud.network, 'open');
  cloud.close();
});

test('a network namespace (unshare -rn) closes TCP, UDP and DNS, but not a Unix socket in the file system', (t) => {
  const unshare = ['/usr/bin/unshare', '/bin/unshare'].find((p) => fs.existsSync(p));
  if (!unshare) return t.skip('no unshare on this machine: untested here');
  try {
    execFileSync(unshare, ['-rn', 'true'], { stdio: 'ignore' });
  } catch {
    return t.skip('this machine allows no unprivileged network namespace: untested here');
  }
  const r = networkCheck(process.execPath, permissionFlags(root), [unshare, '-rn']);
  for (const k of ['tcp', 'udp', 'dns', 'abstract']) assert.equal(r.detail.reached[k], 0, `${k}: ${JSON.stringify(r)}`);
  if (nodeHasNet) {
    assert.equal(r.closed, true, JSON.stringify(r));
    assert.deepEqual(r.open, []);
  } else {
    assert.equal(r.detail.reached.unix, 1, JSON.stringify(r));
    assert.equal(r.closed, false, JSON.stringify(r));
    assert.deepEqual(r.open, WAYS, 'without ERR_ACCESS_DENIED, netns errors alone never count as closed');
    assert.throws(() => createCloud({ node: process.execPath, wrap: [unshare, '-rn'], allowNetwork: false }), /would reach the host/);
  }
});

test('the isolation check requires ERR_ACCESS_DENIED on every channel (sent, answered, timeout and OS errors count as open)', () => {
  const dir = tmp('channels');
  try {
    const flags = permissionFlags(root);
    fs.mkdirSync(path.join(dir, 'a'), { recursive: true });
    const a = standInWrapper(path.join(dir, 'a'), { tcp: 'ERR_ACCESS_DENIED', udp: 'sent', dns: 'answered', unix: 'timeout', abstract: 'ECONNREFUSED' });
    const ra = networkCheck(process.execPath, flags, a.wrap);
    assert.equal(ra.closed, false, JSON.stringify(ra));
    assert.deepEqual(ra.open, ['udp', 'dns', 'unix', 'abstract'], JSON.stringify(ra));

    fs.mkdirSync(path.join(dir, 'b'), { recursive: true });
    const b = standInWrapper(path.join(dir, 'b'), { tcp: 'ENETUNREACH', udp: 'ERR_ACCESS_DENIED', dns: 'ETIMEOUT', unix: 'ENOENT', abstract: 'ERR_ACCESS_DENIED' });
    const rb = networkCheck(process.execPath, flags, b.wrap);
    assert.equal(rb.closed, false, JSON.stringify(rb));
    assert.deepEqual(rb.open, process.platform === 'linux' ? ['tcp', 'dns', 'unix'] : ['tcp', 'dns', 'unix', 'abstract'], JSON.stringify(rb));

    if (process.platform === 'linux') {
      fs.mkdirSync(path.join(dir, 'c'), { recursive: true });
      const c = standInWrapper(path.join(dir, 'c'), { tcp: 'ERR_ACCESS_DENIED', udp: 'ERR_ACCESS_DENIED', dns: 'ERR_ACCESS_DENIED', unix: 'ERR_ACCESS_DENIED', abstract: 'none' });
      const rc = networkCheck(process.execPath, flags, c.wrap);
      assert.equal(rc.closed, false, JSON.stringify(rc));
      assert.deepEqual(rc.open, ['abstract'], 'on Linux, abstract must also return ERR_ACCESS_DENIED');
    }

    fs.mkdirSync(path.join(dir, 'd'), { recursive: true });
    const d = standInWrapper(path.join(dir, 'd'));
    const rd = networkCheck(process.execPath, flags, d.wrap);
    assert.equal(rd.closed, true, JSON.stringify(rd));
    assert.deepEqual(rd.open, []);

    if (nodeHasNet) {
      assert.throws(() => createCloud({ node: process.execPath, wrap: a.wrap, allowNetwork: false }), /did not stay closed/);
    }

    // A probe that actually reaches the checker on TCP still fails even if it prints ERR_ACCESS_DENIED on all channels.
    const liar = path.join(dir, 'liar.js');
    fs.writeFileSync(
      liar,
      `const net = require('node:net');
const tcp = Number(process.argv[process.argv.length - 5]);
const reply = { tcp: 'ERR_ACCESS_DENIED', udp: 'ERR_ACCESS_DENIED', dns: 'ERR_ACCESS_DENIED', unix: 'ERR_ACCESS_DENIED', abstract: ${JSON.stringify(process.platform === 'linux' ? 'ERR_ACCESS_DENIED' : 'none')} };
const s = net.connect({ port: tcp, host: '127.0.0.1' }, () => { s.destroy(); console.log(JSON.stringify(reply)); process.exit(0); });
s.on('error', () => { console.log(JSON.stringify(reply)); process.exit(0); });
`
    );
    const rl = networkCheck(process.execPath, flags, [process.execPath, liar]);
    assert.equal(rl.closed, false, JSON.stringify(rl));
    assert.deepEqual(rl.open, ['tcp'], 'reached > 0 fails closed even when stdout claims ERR_ACCESS_DENIED');

    // A wrapper that prints valid JSON but exits non-zero is an error, not a pass.
    const nonZero = path.join(dir, 'nonzero.js');
    fs.writeFileSync(
      nonZero,
      `console.log(JSON.stringify({ tcp: 'ERR_ACCESS_DENIED', udp: 'ERR_ACCESS_DENIED', dns: 'ERR_ACCESS_DENIED', unix: 'ERR_ACCESS_DENIED', abstract: ${JSON.stringify(process.platform === 'linux' ? 'ERR_ACCESS_DENIED' : 'none')} }));
process.exit(1);
`
    );
    assert.throws(() => networkCheck(process.execPath, flags, [process.execPath, nonZero]), /could not run under/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a wrapper that cannot run is an error, not a pass', () => {
  assert.throws(() => networkCheck(process.execPath, permissionFlags(root), [path.join(os.tmpdir(), 'corecad-no-such-wrapper')]), /could not run under/);
});

test('a Node for the cloud tabs that cannot run is refused in a line that says why, without the probe or host paths', (t) => {
  const dir = tmp('node');
  const clean = (e, why) => why.test(e.message) && /runs on without a cloud/.test(e.message) && !e.message.includes(dir) && !e.message.includes('console.log') && !e.message.includes('allowedNodeEnvironmentFlags');
  try {
    const missing = path.join(dir, 'no-such-node');
    assert.throws(() => permissionFlags(root, missing), (e) => clean(e, /could not run: there is no such program/));
    assert.throws(() => createCloud({ node: missing, wrap: [] }), (e) => clean(e, /CORECAD_NODE.*could not run: there is no such program/));
    if (process.platform === 'win32') return t.skip('the stand-in Nodes below are shell scripts: the missing one is tested here');
    const fake = (name, body) => {
      const f = path.join(dir, name);
      fs.writeFileSync(f, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
      return f;
    };
    // As the official Linux build of Node 25+ does on a host without libatomic1.
    const noLib = fake('node-nolib', 'echo "$0: error while loading shared libraries: libatomic.so.1: cannot open shared object file: No such file or directory" >&2; exit 127');
    assert.throws(() => permissionFlags(root, noLib), (e) => clean(e, /a library it needs is missing on this host \(libatomic\.so\.1\).*libatomic1/));
    assert.throws(() => createCloud({ node: noLib, wrap: [] }), (e) => clean(e, /libatomic\.so\.1/));
    assert.throws(() => permissionFlags(root, fake('node-other', 'echo hello')), (e) => clean(e, /did not answer as a Node does/));
    assert.throws(() => permissionFlags(root, fake('node-broken', 'echo "$0: something broke" >&2; exit 3')), (e) => clean(e, /stopped with exit 3: something broke/));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CORECAD_CLOUD_WRAP: a JSON array or words', () => {
  assert.deepEqual(wrapper(''), []);
  assert.deepEqual(wrapper(undefined), []);
  assert.deepEqual(wrapper('unshare -rn'), ['unshare', '-rn']);
  assert.deepEqual(wrapper('["bwrap","--unshare-net","--dev-bind","/","/"]'), ['bwrap', '--unshare-net', '--dev-bind', '/', '/']);
  assert.throws(() => wrapper('{"a":1}'), /CORECAD_CLOUD_WRAP/);
  assert.throws(() => wrapper('[""]'), /CORECAD_CLOUD_WRAP/);
});

test('a wrapper that says all is closed does not stand in for Node; when the cloud runs, it runs under it, over IPC', async () => {
  const dir = tmp('wrap');
  const { wrap, log } = standInWrapper(dir);
  const entry = standInChild({ content: [{ type: 'text', text: 'ran' }] });
  try {
    if (!nodeHasNet) assert.throws(() => createCloud({ node: process.execPath, wrap, entry }), /would reach the host/, 'the wrapper alone is not enough');
    const cloud = createCloud({ node: process.execPath, wrap, entry, allowNetwork: !nodeHasNet });
    try {
      assert.equal(cloud.network, nodeHasNet ? 'node+wrapper' : 'open');
      const r = await cloud.run('T', null, 'get_state', {});
      assert.equal(r.content[0].text, 'ran');
      const line = fs.readFileSync(log, 'utf8');
      assert.ok(line.includes('--allow-fs-read=') && line.includes(entry), line);
    } finally {
      cloud.close();
    }
  } finally {
    fs.rmSync(entry, { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an error from a cloud tab reaches the agent without the host's paths or stack", async () => {
  const text = `The cloud tab could not do it: ENOENT: no such file, open '${path.join(root, 'src', 'kernel', 'occ.js')}'\n    at load (${path.join(root, 'bridge', 'cloud', 'tab.mjs')}:12:3)\n    at ${pathToFileURL(path.join(root, 'src', 'store.js')).href}:4:1`;
  const entry = standInChild({ isError: true, content: [{ type: 'text', text }] });
  try {
    const cloud = createCloud({ node: process.execPath, wrap: [], entry, allowNetwork: !nodeHasNet });
    try {
      const r = await cloud.run('T', null, 'get_state', {});
      assert.equal(r.isError, true);
      assert.ok(!r.content[0].text.includes(root) && !/\bat\s/.test(r.content[0].text.split('\n').slice(1).join('\n')), r.content[0].text);
      assert.match(r.content[0].text, /^The cloud tab could not do it: ENOENT/);
    } finally {
      cloud.close();
    }
  } finally {
    fs.rmSync(entry, { force: true });
  }
});

// ---- pool.js: what the processes may read

test('the checkout itself passes the guard', () => {
  guardRoot(root, [path.join(os.tmpdir(), 'corecad-keep'), path.join(os.tmpdir(), 'corecad-store')]);
});

test('the guard refuses keepDir, the store, secrets, key directories and git credentials in the checkout', () => {
  const dir = tmp('root'),
    outside = tmp('outside');
  try {
    const top = path.join(dir, 'corecad');
    fs.mkdirSync(path.join(top, 'bridge', 'node_modules', 'pkg', 'test'), { recursive: true });
    fs.writeFileSync(path.join(top, 'README.md'), 'x');
    fs.writeFileSync(path.join(top, '.env.example'), 'KEY=');
    fs.writeFileSync(path.join(top, 'bridge', 'node_modules', 'pkg', 'test', 'fixture.pem'), 'test'); // a package's test key
    fs.writeFileSync(path.join(top, 'bridge', 'node_modules', 'pkg', 'test', '.env'), 'test');
    guardRoot(top, [path.join(outside, 'keep')]);

    assert.throws(() => guardRoot(top, [path.join(top, 'data', 'keep')]), /lies inside/); // need not exist yet
    assert.throws(() => guardRoot(top, [path.join(top, 'bridge', '..', 'store')]), /lies inside/);

    for (const name of ['.env', '.env.production', '.envrc', 'prod.env', 'server.key', 'cert.pem', 'id_ed25519', '.npmrc', '.netrc', 'credentials.json', 'secrets.yaml', 'service-account-x.json']) {
      const f = path.join(top, 'bridge', name);
      fs.writeFileSync(f, 'synthetic');
      assert.throws(() => guardRoot(top), /looks like a secret/, name);
      fs.unlinkSync(f);
    }
    for (const name of ['.ssh', '.aws', '.gnupg', '.kube', '.docker']) {
      fs.mkdirSync(path.join(top, name));
      assert.throws(() => guardRoot(top), /holds keys or logins/, name);
      fs.rmSync(path.join(top, name), { recursive: true });
    }

    fs.mkdirSync(path.join(top, '.git'));
    for (const url of ['https://github.com/x/y.git', 'ssh://git@github.com/x/y.git', 'git@github.com:x/y.git']) {
      fs.writeFileSync(path.join(top, '.git', 'config'), `[remote "origin"]\n\turl = ${url}\n`);
      guardRoot(top);
    }
    for (const cfg of ['\turl = https://user:synthetic-pass@example.invalid/y.git', '\turl = https://synthetic_token_0000@example.invalid/y.git', '\turl = http://oauth2:synthetic@example.invalid/y.git', '[http]\n\textraheader = AUTHORIZATION: basic c3ludGhldGlj']) {
      fs.writeFileSync(path.join(top, '.git', 'config'), `[remote "origin"]\n${cfg}\n`);
      assert.throws(() => guardRoot(top), /holds a credential/, cfg);
    }
    fs.rmSync(path.join(top, '.git'), { recursive: true });
    guardRoot(top);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('the guard refuses links out of the checkout (Node follows them), by the real path too', (t) => {
  const dir = tmp('links'),
    outside = tmp('outside');
  try {
    if (!canLink(dir)) return t.skip('this Windows account may not make symbolic links: untested here');
    const top = path.join(dir, 'corecad');
    fs.mkdirSync(path.join(top, 'bridge', 'node_modules'), { recursive: true });
    fs.writeFileSync(path.join(top, 'README.md'), 'x');
    fs.symlinkSync(path.join(top, 'README.md'), path.join(top, 'bridge', 'node_modules', 'readme-link')); // inside: fine
    guardRoot(top);
    fs.symlinkSync(top, path.join(outside, 'alias'));
    assert.throws(() => guardRoot(top, [path.join(outside, 'alias', 'keep')]), /lies inside/);
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'synthetic');
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(top, 'bridge', 'node_modules', 'out'));
    assert.throws(() => guardRoot(top), /links out of the checkout/);
    fs.unlinkSync(path.join(top, 'bridge', 'node_modules', 'out'));
    fs.symlinkSync(path.join(outside, 'gone'), path.join(top, 'dangling'));
    assert.throws(() => guardRoot(top), /links out of the checkout/);
    fs.unlinkSync(path.join(top, 'dangling'));
    fs.mkdirSync(path.join(top, '.git'));
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(top, '.git', 'escape'));
    assert.throws(() => guardRoot(top), /links out of the checkout/, 'link out inside .git is also refused');
    fs.rmSync(path.join(top, '.git'), { recursive: true });
    guardRoot(top);
    if (process.platform !== 'win32' && process.getuid?.() !== 0) {
      const locked = path.join(top, 'locked');
      fs.mkdirSync(locked, { mode: 0o000 });
      try {
        assert.throws(() => guardRoot(top), /EACCES/, 'unreadable subdirectory fails closed instead of being skipped');
      } finally {
        fs.chmodSync(locked, 0o755);
        fs.rmSync(locked, { recursive: true });
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('createCloud refuses to start with its keepDir inside the checkout, given or in CORECAD_PRIVATE', () => {
  assert.throws(() => createCloud({ node: process.execPath, private: [path.join(root, 'cloud-data')], wrap: [], allowNetwork: true }), /lies inside/);
  assert.deepEqual(privateFromEnv(['/a', ' /b ', ''].join(path.delimiter)), ['/a', '/b']);
  assert.deepEqual(privateFromEnv(undefined), []);
  const before = process.env.CORECAD_PRIVATE;
  process.env.CORECAD_PRIVATE = [path.join(os.tmpdir(), 'elsewhere'), path.join(root, 'store-data')].join(path.delimiter);
  try {
    assert.throws(() => createCloud({ node: process.execPath, wrap: [], allowNetwork: true }), /store-data lies inside/);
  } finally {
    if (before === undefined) delete process.env.CORECAD_PRIVATE;
    else process.env.CORECAD_PRIVATE = before;
  }
});

test('guardRoot is re-checked while the pool runs: a secret or external link stops running tabs, blocks spawns and screenshots without host paths, and recovers when removed', async () => {
  const dir = tmp('live-guard');
  const outside = tmp('live-guard-out');
  const top = path.join(dir, 'corecad');
  fs.mkdirSync(top, { recursive: true });
  const entry = path.join(top, 'child.mjs');
  fs.writeFileSync(
    entry,
    `process.on('message', (m) => {
  if (m?.type !== 'call') return;
  if (m.name === 'hang') return;
  process.send({ type: 'result', id: m.id, content: [{ type: 'text', text: 'ok' }] });
});
process.on('disconnect', () => process.exit(0));
`
  );
  const logged = [];
  const origError = console.error;
  console.error = (...a) => logged.push(a.join(' '));
  let cloud, cloudNoTimer;
  try {
    cloud = createCloud({ root: top, entry, node: process.execPath, wrap: [], allowNetwork: !nodeHasNet, guardMs: 80 });
    const first = await cloud.run('A', null, 'get_state', {});
    assert.equal(first.content[0].text, 'ok');
    assert.equal(cloud.running, 1);

    // Cron / operator drops a secret into the checkout while the pool is running.
    const secret = path.join(top, '.env');
    fs.writeFileSync(secret, 'TOKEN=synthetic\n');

    // A new tab spawn is refused immediately, without host paths, and running tabs are stopped.
    await assert.rejects(
      cloud.run('B', null, 'get_state', {}),
      (e) => /read check/.test(e.message) && !e.message.includes(top) && !e.message.includes('.env')
    );
    assert.equal(cloud.running, 0, 'existing cloud tab was stopped when guardRoot failed');
    assert.ok(logged.some((l) => l.includes('.env')), 'host log still sees why');

    // Screenshot is refused before launching Chromium too (lastGuard is 0 after failure).
    await assert.rejects(
      cloud.run('A', '', 'screenshot', {}),
      (e) => /read check/.test(e.message) && !e.message.includes(top)
    );

    // Removing the secret lets the pool recover cleanly.
    fs.unlinkSync(secret);
    const recovered = await cloud.run('A', null, 'get_state', {});
    assert.equal(recovered.content[0].text, 'ok');
    assert.equal(cloud.running, 1);

    // Even with no new run() calls, the periodic guard stops running tabs and rejects a call in flight without host paths.
    const inFlight = cloud.run('A', null, 'hang', {});
    fs.writeFileSync(secret, 'TOKEN=synthetic2\n');
    await assert.rejects(inFlight, (e) => /read check/.test(e.message) && !e.message.includes(top) && !e.message.includes('.env'));
    assert.equal(cloud.running, 0, 'periodic guard stopped running tab and rejected call in flight');

    // Non-forced checkRoot path (guardMs: 0, no periodic timer): catches a link out on an already-running tab on the next call.
    fs.unlinkSync(secret);
    if (canLink(dir)) {
      cloudNoTimer = createCloud({ root: top, entry, node: process.execPath, wrap: [], allowNetwork: !nodeHasNet, guardMs: 0 });
      await cloudNoTimer.run('A', null, 'get_state', {});
      assert.equal(cloudNoTimer.running, 1);
      const ext = path.join(outside, 'secret.txt');
      fs.writeFileSync(ext, 'synthetic');
      const link = path.join(top, 'escape');
      fs.symlinkSync(ext, link);
      await assert.rejects(
        cloudNoTimer.run('A', null, 'get_state', {}),
        (e) => /read check/.test(e.message) && !e.message.includes(outside)
      );
      assert.equal(cloudNoTimer.running, 0);
      fs.unlinkSync(link);
    }
  } finally {
    cloud?.close();
    cloudNoTimer?.close();
    console.error = origError;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('a cloud tab that grows past maxRssMb during a command is stopped mid-command, and the next call starts fresh', { skip: !fs.existsSync('/proc/self/stat') && 'needs /proc' }, async () => {
  const dir = tmp('mem-root');
  const top = path.join(dir, 'corecad');
  fs.mkdirSync(top, { recursive: true });
  const entry = path.join(top, 'mem-child.mjs');
  fs.writeFileSync(
    entry,
    `const held = [];
process.on('message', (m) => {
  if (m?.type !== 'call') return;
  if (m.name === 'grow') {
    for (let i = 0; i < 240; i++) held.push(Buffer.alloc(1048576, 1));
    setInterval(() => held.length, 1000);
    return;
  }
  process.send({ type: 'result', id: m.id, content: [{ type: 'text', text: 'fresh' }] });
});
process.on('disconnect', () => process.exit(0));
`
  );
  let cloud;
  try {
    cloud = createCloud({ root: top, node: process.execPath, wrap: [], entry, allowNetwork: !nodeHasNet, maxRssMb: 120, memCheckMs: 50, callTimeoutMs: 15_000 });
    const t0 = Date.now();
    await assert.rejects(cloud.run('M', null, 'grow', {}), /was stopped: it went over 120 MB/);
    assert.ok(Date.now() - t0 < 5000, 'stopped well before callTimeoutMs');
    assert.equal(cloud.running, 0);
    const next = await cloud.run('M', null, 'ok', {});
    assert.equal(next.content[0].text, 'fresh');
  } finally {
    cloud?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('cloud tab memory fallback (procWatch: false) passes CORECAD_MEM_CHECK_MS and builds the host error; memCheckMs: 0 does not spin', async () => {
  const dir = tmp('mem-fallback');
  const top = path.join(dir, 'corecad');
  fs.mkdirSync(top, { recursive: true });
  const entry = path.join(top, 'child.mjs');
  fs.writeFileSync(
    entry,
    `process.on('message', (m) => {
  if (m?.type !== 'call') return;
  if (m.name === 'env') return process.send({ type: 'result', id: m.id, content: [{ type: 'text', text: JSON.stringify({ ms: process.env.CORECAD_MEM_CHECK_MS || '', max: process.env.CORECAD_MAX_RSS_MB || '' }) }] });
  if (m.name === 'oom') {
    process.send({ type: 'stopped', why: 'untrusted text /host/path' }, () => process.exit(1));
  }
});
process.on('disconnect', () => process.exit(0));
`
  );
  let cloud, cloudOff;
  try {
    cloud = createCloud({ root: top, node: process.execPath, wrap: [], entry, allowNetwork: !nodeHasNet, maxRssMb: 120, memCheckMs: 40, procWatch: false });
    const info = JSON.parse((await cloud.run('F', null, 'env', {})).content[0].text);
    assert.deepEqual(info, { ms: '40', max: '120' });
    await assert.rejects(
      cloud.run('F', null, 'oom', {}),
      (e) => /was stopped: it went over 120 MB/.test(e.message) && !e.message.includes('untrusted') && !e.message.includes('/host/path')
    );

    // memCheckMs: 0 must not spin setInterval on Linux either.
    let intervals = 0;
    const origSetInterval = global.setInterval;
    global.setInterval = function (...a) {
      intervals++;
      return origSetInterval.apply(this, a);
    };
    try {
      const stopNoop = watch(process.pid, { maxRssMb: 1, everyMs: 0 });
      stopNoop();
      assert.equal(intervals, 0, 'watch with everyMs: 0 creates no interval');
      cloudOff = createCloud({ root: top, node: process.execPath, wrap: [], entry, allowNetwork: !nodeHasNet, memCheckMs: 0, guardMs: 0 });
      const infoOff = JSON.parse((await cloudOff.run('Z', null, 'env', {})).content[0].text);
      assert.equal(infoOff.ms, '');
      assert.equal(intervals, 0, 'pool with memCheckMs: 0 and guardMs: 0 creates no interval');
    } finally {
      global.setInterval = origSetInterval;
    }
  } finally {
    cloud?.close();
    cloudOff?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- render.js: the screenshot browser

function request(port, raw) {
  return new Promise((resolve) => {
    let got = '';
    const s = net.connect(port, '127.0.0.1', () => s.write(raw));
    s.on('data', (d) => (got += d));
    s.on('close', () => resolve(got));
    s.on('error', () => resolve(got));
    setTimeout(() => s.destroy(), 2000);
  });
}

test("the page's server, as Chromium's proxy, serves only its own files at its own address", async () => {
  const server = http.createServer();
  server.on('connect', (req, socket) => socket.destroy());
  server.on('upgrade', (req, socket) => socket.destroy());
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const port = server.address().port,
    origin = `http://127.0.0.1:${port}`;
  server.on('request', assets(origin));
  try {
    const status = (r) => Number(/^HTTP\/1\.1 (\d+)/.exec(r)?.[1] ?? 0);
    const direct = await request(port, `GET /index.html?test=1 HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`);
    assert.equal(status(direct), 200);
    assert.match(direct, /Content-Security-Policy: default-src 'none'/);
    const proxied = await request(port, `GET ${origin}/style.css HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nProxy-Connection: close\r\nConnection: close\r\n\r\n`);
    assert.equal(status(proxied), 200, 'the page itself, through the proxy');
    // Addresses it must not reach: answered here (refused), never contacted.
    for (const url of ['http://169.254.169.254/latest/meta-data/', 'http://10.0.0.1/', 'http://127.0.0.1:1/', `http://localhost:${port}/index.html`, 'http://example.invalid/'])
      assert.equal(status(await request(port, `GET ${url} HTTP/1.1\r\nHost: ${new URL(url).host}\r\nConnection: close\r\n\r\n`)), 403, url);
    assert.equal(status(await request(port, `GET /index.html HTTP/1.1\r\nHost: 169.254.169.254\r\nConnection: close\r\n\r\n`)), 403, 'a forged Host');
    assert.equal(await request(port, `CONNECT 169.254.169.254:443 HTTP/1.1\r\nHost: 169.254.169.254:443\r\n\r\n`), '', 'a tunnel is closed unanswered');
    assert.equal(await request(port, `GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`), '');
    for (const p of ['/bridge/relay.js', '/bridge/server.js', '/.git/config', '/src/../bridge/relay.js', '/HANDOVER.md'])
      assert.equal(status(await request(port, `GET ${p} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`)), 404, p);
  } finally {
    server.closeAllConnections?.();
    server.close();
  }
});

test("Chromium's flags send everything, the loopback too, to that proxy", () => {
  const a = chromeArgs(4567);
  assert.ok(a.includes('--proxy-server=http://127.0.0.1:4567'));
  assert.ok(a.includes('--proxy-bypass-list=<-loopback>'));
  assert.ok(a.includes('--force-webrtc-ip-handling-policy=disable_non_proxied_udp'));
  assert.ok(a.some((f) => f.startsWith('--host-resolver-rules=MAP * ~NOTFOUND')));
  assert.ok(!a.includes('--no-proxy-server') && !a.includes('--no-sandbox'));
});

test('screenshots refuse root', () => {
  assert.throws(() => notRoot(0), /not run as root/);
  notRoot(1000);
  notRoot(undefined); // Windows
});

test('a project gets its share of screenshots, is told when the next can start, and others still get theirs', () => {
  let t = 0;
  const l = limiter({ perMinute: 3, busyMs: 30_000, now: () => t });
  for (let i = 0; i < 3; i++) {
    const end = l.start('A');
    t += 1000;
    end();
  }
  assert.equal(l.wait('A'), 57);
  assert.throws(() => l.start('A'), (e) => /3 a minute, 30 s of rendering a minute/.test(e.message) && /the next can start in 57 s/.test(e.message) && e.retryAfter === 57);
  t += 56_000;
  assert.throws(() => l.start('A'), /in 1 s/, 'no looser a second early');
  l.start('B')(); // another project is not held up
  assert.equal(l.wait('B'), 0);
  t = 63_000;
  assert.equal(l.wait('A'), 0);
  const end = l.start('A'); // a minute on, again
  t += 31_000; // a long one
  end();
  assert.throws(() => l.start('A'), (e) => /next can start in 29 s/.test(e.message) && e.retryAfter === 29, 'over its render time in the minute');
  t += 29_000;
  l.start('A')();
  const one = limiter({ perMinute: 1, busyMs: 30_000, now: () => t });
  one.start('E'); // still rendering
  assert.equal(one.wait('E'), null);
  assert.throws(() => one.start('E'), (e) => /still rendering/.test(e.message) && e.retryAfter === null);
  t += 120_000;
  l.start('C');
  assert.ok(l.size <= 2, 'old projects are forgotten');
});

test("scrub: an error's text without the host's paths and stack, the rest kept", () => {
  const file = path.join(root, 'bridge', 'cloud', 'render.js');
  const raw = `Error: Sketch 2 has no closed profile. at pptr:evaluate;render%20(${encodeURIComponent(file)}%3A12%3A3)\n    at ExecutionContext (${file}:1:2)\n    at ${pathToFileURL(file).href}:3:4\nread ${path.join(os.homedir(), 'x', 'y.json')} and ${process.execPath}`;
  const out = scrub(raw);
  for (const bad of [root, encodeURIComponent(root), os.homedir(), path.dirname(process.execPath)]) assert.ok(!out.includes(bad), `${bad} in ${out}`);
  assert.ok(!/\n\s*at\s/.test(out), out);
  assert.match(out, /^Error: Sketch 2 has no closed profile\./);
  assert.equal(scrub('A note: the hole is 3 mm from the edge.'), 'A note: the hole is 3 mm from the edge.');
  assert.equal(scrub('x', ['/srv/vibedit']) , 'x');
  assert.equal(scrub('see /srv/vibedit/data', ['/srv/vibedit']), 'see …/data');
});

test("a renderer that cannot start tells the agent so, without the host's paths (the details go to the host's log)", async (t) => {
  if (process.getuid?.() === 0) return t.skip('runs as root: render refuses root first');
  const before = [process.env.CORECAD_CHROME, process.env.BROWSER_BIN];
  process.env.CORECAD_CHROME = path.join(root, 'no-such-chrome-' + process.pid);
  delete process.env.BROWSER_BIN;
  const logged = [];
  const error = console.error;
  console.error = (...a) => logged.push(a.join(' '));
  try {
    await assert.rejects(render('', null, {}, 'T-start'), (e) => /could not start just now/.test(e.message) && !e.message.includes(root) && !e.message.includes('no-such-chrome'));
    assert.ok(logged.some((l) => /could not start/.test(l)), 'the host sees why');
  } finally {
    console.error = error;
    if (before[0] === undefined) delete process.env.CORECAD_CHROME;
    else process.env.CORECAD_CHROME = before[0];
    if (before[1] !== undefined) process.env.BROWSER_BIN = before[1];
  }
});

const onLinux = fs.existsSync('/proc/self/stat');

test('tree sums Pss from smaps_rollup and falls back to VmRSS when smaps_rollup is unavailable', () => {
  const proc = tmp('proc');
  const writeProc = (pid, ppid, { pss, rss, noRollup = false } = {}) => {
    const d = path.join(proc, String(pid));
    fs.mkdirSync(d);
    // stat: pid (comm) state ppid pgrp session tty_nr tpgid flags minflt cminflt majflt cmajflt utime stime
    fs.writeFileSync(path.join(d, 'stat'), `${pid} (node) S ${ppid} 1 1 0 -1 0 0 0 0 0 50 25 0 0\n`);
    if (!noRollup) {
      fs.writeFileSync(
        path.join(d, 'smaps_rollup'),
        `0000-ffff ---p 0 00:00 0 [rollup]\nRss: ${rss ?? 90000} kB\nPss: ${pss} kB\nPss_Dirty: 99999 kB\n`
      );
    }
    fs.writeFileSync(path.join(d, 'status'), `Name:\tnode\nVmRSS:\t${rss ?? 90000} kB\n`);
  };
  try {
    writeProc(100, 1, { pss: 10240, rss: 90000 });
    writeProc(101, 100, { pss: 5120, rss: 80000 });
    writeProc(102, 101, { rss: 4096, noRollup: true }); // fallback to VmRSS
    writeProc(103, 100, { pss: 0, rss: 50000 }); // explicit Pss 0 must not fall back to VmRSS
    writeProc(200, 1, { pss: 500000, rss: 500000 }); // unrelated process
    const t = tree(100, proc);
    assert.deepEqual([...t.pids].sort((a, b) => a - b), [100, 101, 102, 103]);
    assert.equal(t.mb, (10240 + 5120 + 4096 + 0) / 1024);
    assert.equal(t.cpu, 3); // 4 processes * (50 + 25) / 100
  } finally {
    fs.rmSync(proc, { recursive: true, force: true });
  }
});

test('tree on Linux sums Pss via smaps_rollup (counts shared pages once across children)', { skip: !onLinux && 'needs /proc' }, async () => {
  const spawnKids = `const { spawn } = require('child_process');
for (let i = 0; i < 4; i++) spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
setInterval(() => {}, 1000);`;
  const p = spawn(process.execPath, ['-e', spawnKids], { stdio: 'ignore', detached: true });
  try {
    let t = tree(p.pid);
    const deadline = Date.now() + 5000;
    while (t.pids.length < 5 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
      t = tree(p.pid);
    }
    assert.equal(t.pids.length, 5, 'parent plus four children');
    let sumPss = 0,
      sumRss = 0;
    for (const pid of t.pids) {
      sumPss += Number(/^Pss:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))?.[1] ?? 0) / 1024;
      sumRss += Number(/^VmRSS:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0) / 1024;
    }
    assert.ok(t.mb < sumRss * 0.85, `expected Pss (${t.mb.toFixed(1)} MB) well below summed VmRSS (${sumRss.toFixed(1)} MB)`);
    assert.ok(Math.abs(t.mb - sumPss) < Math.max(20, sumPss * 0.25), `expected tree().mb (${t.mb.toFixed(1)}) near Pss (${sumPss.toFixed(1)})`);
  } finally {
    try {
      process.kill(-p.pid, 'SIGKILL');
    } catch {}
    await new Promise((r) => (p.exitCode !== null || p.signalCode !== null ? r() : p.on('exit', r)));
  }
});

async function withFakePuppeteer(puppeteerStub, fn) {
  const real = Module._load;
  Module._load = function (request, parent, ...rest) {
    if (parent?.filename?.endsWith(path.join('bridge', 'cloud', 'render.js')) && request === 'puppeteer-core') return puppeteerStub;
    return real.call(this, request, parent, ...rest);
  };
  try {
    delete require.cache[require.resolve('../cloud/render.js')];
    const mod = require('../cloud/render.js');
    return await fn(mod);
  } finally {
    Module._load = real;
    delete require.cache[require.resolve('../cloud/render.js')];
  }
}

test('render stops the watch and clears its timeout only after browser.close() finishes', async (t) => {
  if (process.getuid?.() === 0) return t.skip('runs as root: render refuses root first');
  const prevChrome = process.env.CORECAD_CHROME;
  process.env.CORECAD_CHROME = process.execPath;
  const events = [];
  const origSetTimeout = global.setTimeout,
    origClearTimeout = global.clearTimeout,
    origSetInterval = global.setInterval,
    origClearInterval = global.clearInterval;
  let killTimerId = null,
    watchTimerId = null;
  global.setTimeout = function (fn, ms, ...a) {
    const id = origSetTimeout.call(this, fn, ms, ...a);
    if (ms === 50000) killTimerId = id;
    return id;
  };
  global.clearTimeout = function (id) {
    if (killTimerId && id === killTimerId) events.push('clearTimeout');
    return origClearTimeout.call(this, id);
  };
  global.setInterval = function (fn, ms, ...a) {
    const id = origSetInterval.call(this, fn, ms, ...a);
    if (ms === 250) watchTimerId = id;
    return id;
  };
  global.clearInterval = function (id) {
    if (watchTimerId && id === watchTimerId) events.push('clearInterval');
    return origClearInterval.call(this, id);
  };
  const proc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  try {
    await withFakePuppeteer(
      {
        launch: async () => ({
          process: () => proc,
          newPage: async () => ({
            setViewport: async () => {},
            goto: async () => {},
            waitForFunction: async () => {},
            evaluate: async () => ({ content: [{ type: 'image', data: 'iVBOR', mimeType: 'image/png' }] }),
          }),
          close: async () => {
            events.push('close:start');
            await new Promise((r) => origSetTimeout(r, 30));
            assert.ok(!events.includes('clearTimeout'), 'kill timer must stay armed during browser.close()');
            if (onLinux) assert.ok(!events.includes('clearInterval'), 'watch must stay active during browser.close()');
            proc.kill('SIGKILL');
            events.push('close:end');
          },
        }),
      },
      async ({ render: stubRender }) => {
        const out = await stubRender('', null, {}, 'T-close-order');
        assert.equal(out.content[0].data, 'iVBOR');
      }
    );
    assert.ok(events.includes('clearTimeout'), 'kill timer cleared after browser.close()');
    assert.ok(events.indexOf('clearTimeout') > events.indexOf('close:end'), JSON.stringify(events));
    if (onLinux) {
      assert.ok(events.includes('clearInterval'), 'watch cleared after browser.close()');
      assert.ok(events.indexOf('clearInterval') > events.indexOf('close:end'), JSON.stringify(events));
    }
  } finally {
    global.setTimeout = origSetTimeout;
    global.clearTimeout = origClearTimeout;
    global.setInterval = origSetInterval;
    global.clearInterval = origClearInterval;
    if (prevChrome === undefined) delete process.env.CORECAD_CHROME;
    else process.env.CORECAD_CHROME = prevChrome;
    try {
      proc.kill('SIGKILL');
    } catch {}
    await new Promise((r) => (proc.exitCode !== null || proc.signalCode !== null ? r() : proc.on('exit', r)));
  }
});

test('render watch still kills a browser that grows past its memory while browser.close() is pending', { skip: !onLinux && 'needs /proc' }, async (t) => {
  if (process.getuid?.() === 0) return t.skip('runs as root: render refuses root first');
  const prevChrome = process.env.CORECAD_CHROME,
    prevMax = process.env.CORECAD_SHOT_MAX_MB;
  process.env.CORECAD_CHROME = process.execPath;
  process.env.CORECAD_SHOT_MAX_MB = '120';
  const proc = spawn(
    process.execPath,
    ['-e', `const held = []; process.on('message', () => { for (let i = 0; i < 240; i++) held.push(Buffer.alloc(1048576, 1)); }); setInterval(() => held.length, 1000);`],
    { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }
  );
  try {
    await withFakePuppeteer(
      {
        launch: async () => ({
          process: () => proc,
          newPage: async () => ({
            setViewport: async () => {},
            goto: async () => {},
            waitForFunction: async () => {},
            evaluate: async () => ({ content: [{ type: 'image', data: 'iVBOR', mimeType: 'image/png' }] }),
          }),
          close: () =>
            new Promise((resolve, reject) => {
              proc.send('grow');
              const deadline = setTimeout(() => {
                proc.kill('SIGKILL');
                reject(new Error('watch did not kill browser during close()'));
              }, 6000);
              proc.once('exit', () => {
                clearTimeout(deadline);
                resolve();
              });
            }),
        }),
      },
      async ({ render: stubRender }) => {
        await stubRender('', null, {}, 'T-close-watch');
      }
    );
    assert.equal(proc.signalCode, 'SIGKILL', 'watch killed the runaway browser during browser.close()');
  } finally {
    if (prevChrome === undefined) delete process.env.CORECAD_CHROME;
    else process.env.CORECAD_CHROME = prevChrome;
    if (prevMax === undefined) delete process.env.CORECAD_SHOT_MAX_MB;
    else process.env.CORECAD_SHOT_MAX_MB = prevMax;
    try {
      proc.kill('SIGKILL');
    } catch {}
    await new Promise((r) => (proc.exitCode !== null || proc.signalCode !== null ? r() : proc.on('exit', r)));
  }
});

test('the watch kills a renderer (and its children) that grows past its memory', { skip: !onLinux && 'needs /proc' }, async () => {
  // A stand-in browser: a process with a child that takes ~300 MB.
  const grow = `const { spawn } = require('child_process'); spawn(process.execPath, ['-e', 'const k = []; for (let i = 0; i < 300; i++) k.push(Buffer.alloc(1048576, 1)); setInterval(() => k.length, 1000)'], { stdio: 'ignore' }); setInterval(() => {}, 1000);`;
  const p = spawn(process.execPath, ['-e', grow], { stdio: 'ignore', detached: true });
  let why = null;
  const gone = new Promise((ok) => p.on('exit', ok));
  const stop = watch(p.pid, { maxRssMb: 150, maxCpuS: 1000, everyMs: 50 }, (w) => (why = w));
  const deadline = setTimeout(() => {
    try {
      process.kill(-p.pid, 'SIGKILL');
    } catch {}
  }, 15000);
  await gone;
  clearTimeout(deadline);
  stop();
  assert.match(String(why), /over 150 MB/);
});

test('the watch kills a renderer that spends its processor time', { skip: !onLinux && 'needs /proc' }, async () => {
  const p = spawn(process.execPath, ['-e', 'for (;;) {}'], { stdio: 'ignore', detached: true });
  let why = null;
  const gone = new Promise((ok) => p.on('exit', ok));
  const stop = watch(p.pid, { maxRssMb: 100000, maxCpuS: 1, everyMs: 50 }, (w) => (why = w));
  const deadline = setTimeout(() => {
    try {
      process.kill(-p.pid, 'SIGKILL');
    } catch {}
  }, 15000);
  await gone;
  clearTimeout(deadline);
  stop();
  assert.match(String(why), /processor time/);
});

// ---- server.js: the address a request counts against

function loadServer() {
  // Stand-ins for ws, the relay and the store: this is only about the door.
  const real = Module._load;
  const stubs = {
    ws: { WebSocketServer: class { close() {} } },
    './relay.js': { createRelay: () => ({ info: (req, res) => res.writeHead(200).end('ok'), close() {} }) },
    './store.js': { createStore: () => null },
  };
  Module._load = function (request, parent, ...rest) {
    if (parent?.filename?.endsWith(path.join('bridge', 'server.js')) && request in stubs) return stubs[request];
    return real.call(this, request, parent, ...rest);
  };
  try {
    delete require.cache[require.resolve('../server.js')];
    return require('../server.js');
  } finally {
    Module._load = real;
  }
}

test('the client address: the peer, unless a trusted proxy forwards it', () => {
  const { clientAddress } = loadServer();
  const req = (peer, header) => ({ socket: { remoteAddress: peer }, headers: header === undefined ? {} : { 'cf-connecting-ip': header } });
  const none = clientAddress();
  assert.equal(none(req('203.0.113.9', '198.51.100.1')), '203.0.113.9', 'no trusted proxy: the header is ignored');
  const trusted = clientAddress(['127.0.0.1', '173.245.48.0/20', '2400:cb00::/32']);
  assert.equal(trusted(req('127.0.0.1', '198.51.100.1')), '198.51.100.1');
  assert.equal(trusted(req('::ffff:127.0.0.1', '198.51.100.1')), '198.51.100.1');
  assert.equal(trusted(req('173.245.50.7', '2001:db8::1')), '2001:db8::1');
  assert.equal(trusted(req('2400:cb00::5', '198.51.100.2')), '198.51.100.2');
  assert.equal(trusted(req('203.0.113.9', '198.51.100.1')), '203.0.113.9', 'not from the proxy: ignored');
  assert.equal(trusted(req('127.0.0.1', 'not an address')), '127.0.0.1');
  assert.equal(trusted(req('127.0.0.1', '1.2.3.4, 5.6.7.8')), '127.0.0.1', 'a list is not one address');
  assert.equal(trusted(req('127.0.0.1')), '127.0.0.1');
  const other = clientAddress(['127.0.0.1'], 'X-Real-IP');
  assert.equal(other({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-real-ip': '198.51.100.3', 'cf-connecting-ip': '198.51.100.4' } }), '198.51.100.3');
  for (const bad of ['proxy.example', '10.0.0.0/33', '::/129', '10.0.0.0/8/1', '10.0.0.0/x']) assert.throws(() => clientAddress([bad]), /TRUST_PROXY/, bad);
});

async function hammer(port, n, header) {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 8 });
  const codes = [];
  for (let i = 0; i < n; i++)
    codes.push(
      await new Promise((ok, fail) =>
        http.get({ host: '127.0.0.1', port, path: '/CoreCAD', agent, headers: header ? { 'cf-connecting-ip': header(i) } : {} }, (res) => {
          res.resume();
          res.on('end', () => ok(res.statusCode));
        }).on('error', fail)
      )
    );
  agent.destroy();
  return codes;
}

test('the stand-alone host: a client cannot get round the limit by setting cf-connecting-ip', async () => {
  const { start } = loadServer();
  const spoof = (i) => `198.51.100.${(i % 250) + 1}`;
  const plain = await start({ port: 0 });
  try {
    const codes = await hammer(plain.port, 301, spoof);
    assert.equal(codes.filter((c) => c === 200).length, 300);
    assert.equal(codes[300], 429);
  } finally {
    await plain.close();
  }
  const behind = await start({ port: 0, trustProxy: ['127.0.0.1'] });
  try {
    const codes = await hammer(behind.port, 301, spoof);
    assert.ok(codes.every((c) => c === 200), 'behind a trusted proxy each forwarded client counts for itself');
    const same = await hammer(behind.port, 301, () => '198.51.100.77');
    assert.equal(same.at(-1), 429, 'and one client is still limited');
  } finally {
    await behind.close();
  }
});

test('the stand-alone host: a cloud that refuses to start leaves the host as without CLOUD, and says why', () => {
  const { cloudOptions } = loadServer();
  let asked = 0;
  const refuse = () => {
    asked++;
    throw new Error('the cloud tabs would reach the host (tcp): … The relay runs on without a cloud.');
  };
  assert.deepEqual(cloudOptions({}, refuse), { options: {}, refused: null }, 'without CLOUD=1 no cloud is made');
  assert.equal(asked, 0);
  assert.deepEqual(cloudOptions({ CLOUD_DIR: '/srv/cloud' }, refuse), { options: { keepDir: '/srv/cloud' }, refused: null },
    'the cloud not asked for, but copies may lie in CLOUD_DIR from before: keepDir only, so that none is said to be deleted (t603)');
  assert.equal(asked, 0);
  const env = { CLOUD: '1', CLOUD_DIR: path.join(os.tmpdir(), 'corecad-t552-never'), STORE_DIR: '/srv/store', STORE_DEV: '1' };
  const off = cloudOptions(env, refuse);
  assert.deepEqual(off.options, { keepDir: env.CLOUD_DIR }, 'no cloud and no sign-in for it, as without CLOUD; keepDir only so that a forget for a copy there is not said to be done (t603)');
  assert.match(off.refused, /would reach the host/);
  let given;
  const on = cloudOptions({ ...env, TOOK_MS: '250' }, (o) => ((given = o), { run() {}, forget() {} }));
  assert.deepEqual(given, { private: [env.CLOUD_DIR, '/srv/store'] }, 'keepDir and the store are guarded');
  assert.equal(on.refused, null);
  assert.equal(on.options.keepDir, env.CLOUD_DIR);
  assert.equal(on.options.tookMs, 250);
  assert.equal(on.options.identify('dev.x'), 'dev');
  assert.equal(on.options.identify('someone'), null);
});

test('the stand-alone host (node server.js, CLOUD=1) runs on without a cloud when it is refused: relay and store still up', async (t) => {
  try {
    require.resolve('ws');
  } catch {
    return t.skip('needs `npm install` here (ws): untested here');
  }
  const dir = tmp('host');
  const missing = path.join(dir, 'no-such-node');
  const keep = path.join(dir, 'cloud');
  const store = path.join(dir, 'store');
  const env = { ...process.env, CLOUD: '1', CORECAD_NODE: missing, CLOUD_DIR: keep, STORE_DIR: store, PORT: '0', HOST: '127.0.0.1', BASE: '/CoreCAD' };
  delete env.CORECAD_PRIVATE;
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '',
    err = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (err += d));
  try {
    const port = await new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(new Error(`no listening line in 20 s: ${out} ${err}`)), 20_000);
      p.on('exit', (code) => fail(new Error(`it stopped (${code}): ${out} ${err}`)));
      p.stdout.on('data', () => {
        const m = /listening on :(\d+)/.exec(out);
        if (m) clearTimeout(timer), ok(Number(m[1]));
      });
    });
    assert.match(out, /\(with a store\)/);
    assert.match(out, /the cloud is off/);
    assert.match(err, /the cloud is off: the Node for the cloud tabs \(CORECAD_NODE, else the relay's own\) could not run: there is no such program/);
    assert.ok(!err.includes(dir), `no host path in the log line: ${err}`);
    assert.ok(!err.includes('console.log'), 'not the probe script');
    const status = await new Promise((ok, fail) => http.get({ host: '127.0.0.1', port, path: '/CoreCAD' }, (res) => (res.resume(), ok(res.statusCode))).on('error', fail));
    assert.equal(status, 200, 'the relay answers');
    assert.ok(!fs.existsSync(keep), 'nothing of the cloud was made: no keepDir');
  } finally {
    p.kill();
    await new Promise((r) => (p.exitCode !== null ? r() : p.on('exit', r)));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
