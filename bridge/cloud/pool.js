// Cloud tabs for the relay (relay.js, options.cloud): when a CoreCAD tab is away, an agent's commands
// are done here, by CoreCAD's own code (child.mjs, tab.mjs) in a process for each project.
//
// A process has no network, writes nothing to disk and reads only this checkout (Node's permission
// model: a Node without one is refused); it is given no environment of the host. The Node it runs on
// is the relay's own, or the one CORECAD_NODE names (so a host on an older Node can run the cloud). It stops when it has been
// idle a while, when it takes too long over a command, or when it grows too big; the next command
// starts a new one from the project as the relay keeps it. At most `max` run at once.
'use strict';
const { fork, execFileSync } = require('node:child_process');
const path = require('node:path');

/** Node's permission model, in the Node that runs the cloud tabs: what a cloud tab may do. Throws where that Node has none. */
function permissionFlags(root, node = process.execPath) {
  const probe = `console.log(JSON.stringify({ v: process.version, f: ['--permission', '--experimental-permission', '--allow-worker', '--disable-warning'].filter((f) => process.allowedNodeEnvironmentFlags.has(f)) }))`;
  const { v, f } = JSON.parse(execFileSync(node, ['-e', probe], { encoding: 'utf8', timeout: 30_000 }));
  const has = (x) => f.includes(x);
  const on = has('--permission') ? '--permission' : has('--experimental-permission') ? '--experimental-permission' : null;
  if (!on || !has('--allow-worker'))
    throw new Error(`the cloud needs Node 20 or newer (22 or newer is best), for its permission model: ${node} is ${v}. CORECAD_NODE may name another Node for the cloud tabs.`);
  return [on, `--allow-fs-read=${root}`, '--allow-worker', ...(has('--disable-warning') ? ['--disable-warning=PERM0006'] : [])];
}

/**
 * @param {object} [options]
 * @param {number} [options.max]            cloud tabs at once
 * @param {number} [options.idleMs]         a cloud tab with nothing to do stops after this
 * @param {number} [options.callTimeoutMs]  a command that takes longer stops its cloud tab
 * @param {number} [options.maxRssMb]       a cloud tab that grows bigger stops after its answer
 * Throws when the Node for the cloud tabs has no permission model (see permissionFlags).
 */
function createCloud(options = {}) {
  const opt = { entry: path.join(__dirname, 'child.mjs'), root: path.resolve(__dirname, '..', '..'), node: process.env.CORECAD_NODE || process.execPath, max: 3, idleMs: 2 * 60_000, callTimeoutMs: 85_000, maxRssMb: 1536, ...options };
  const flags = permissionFlags(opt.root, opt.node);
  /** key (the relay's, for a project) -> { child, calls: Map id -> { resolve, reject, timer }, seq, idle, last } */
  const tabs = new Map();

  // A share call can only use the same three link-authorised operations as the page.
  // Never forward a URL, cookie, identity or account token from the host.
  async function share(t, m) {
    const call = t.calls.get(m.id);
    if (!call || !['save_shared', 'list_shared'].includes(call.name) ||
        !(m.op === 'node' || (call.name === 'save_shared' && ['create', 'save'].includes(m.op)))) return;
    let status = 503, data = '{}';
    if (opt.store && typeof m.body === 'string' && m.body.length <= 24 * 1048576) {
      const req = { method: 'POST', headers: {}, body: Buffer.from(m.body, 'base64') };
      await opt.store.handle(req, { writeHead(n) { status = n; }, end(body) { data = String(body); } }, m.op);
    }
    if (t.child.connected) t.child.send({ type: 'store', status, data }, () => {});
  }

  function spawn(code) {
    const env = { CORECAD_MAX_RSS_MB: String(opt.maxRssMb) };
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot; // Windows needs it
    const child = fork(opt.entry, [], { execPath: opt.node, execArgv: [...flags, '--max-old-space-size=768'], env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    const t = { child, calls: new Map(), seq: 0, idle: null, last: Date.now() };
    child.on('message', (m) => {
      if (m?.type === 'store') {
        share(t, m).catch(() => t.child.kill());
        return;
      }
      const c = m?.type === 'result' && t.calls.get(m.id);
      if (!c) return;
      t.calls.delete(m.id);
      clearTimeout(c.timer);
      const { type, id, ...reply } = m;
      c.resolve(reply);
      rest(code, t);
    });
    child.on('exit', () => {
      if (tabs.get(code) === t) tabs.delete(code);
      clearTimeout(t.idle);
      for (const c of t.calls.values()) {
        clearTimeout(c.timer);
        c.reject(new Error('the cloud tab stopped before it answered'));
      }
      t.calls.clear();
    });
    child.on('error', () => {});
    tabs.set(code, t);
    return t;
  }
  function rest(code, t) {
    clearTimeout(t.idle);
    if (t.calls.size) return;
    t.idle = setTimeout(() => stop(code), opt.idleMs);
    t.idle.unref?.();
  }
  function stop(code) {
    const t = tabs.get(code);
    if (!t) return;
    tabs.delete(code);
    clearTimeout(t.idle);
    t.child.kill();
  }
  /** Room for one more: stops the one idle longest when all places are taken. */
  function place() {
    if (tabs.size < opt.max) return true;
    const idle = [...tabs.entries()].filter(([, t]) => !t.calls.size).sort((a, b) => a[1].last - b[1].last)[0];
    if (!idle) return false;
    stop(idle[0]);
    return true;
  }

  return {
    /** Runs a command on the project with this code. `doc`: the project as the relay keeps it (packed). */
    setStore(store) { opt.store = store; },
    run(code, doc, name, args, context = {}) {
      if (name === 'screenshot') return require('./render').render(doc, context.scene, args);
      let t = tabs.get(code);
      if (!t) {
        if (!place()) return Promise.reject(new Error('the cloud is full just now: try again in a few minutes, or open the CoreCAD tab'));
        t = spawn(code);
      }
      clearTimeout(t.idle);
      t.last = Date.now();
      return new Promise((resolve, reject) => {
        const id = ++t.seq;
        const timer = setTimeout(() => {
          reject(new Error(`no answer within ${Math.round(opt.callTimeoutMs / 1000)} s`));
          stop(code);
        }, opt.callTimeoutMs);
        t.calls.set(id, { resolve, reject, timer, name });
        t.child.send({ type: 'call', id, name, arguments: args, doc, context });
      });
    },
    /** The cloud tab for this code stops (the person's tab has the project again). */
    forget: stop,
    get running() {
      return tabs.size;
    },
    close() {
      for (const code of [...tabs.keys()]) stop(code);
    },
  };
}

module.exports = { createCloud, permissionFlags };
