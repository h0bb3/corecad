// Cloud tabs for the relay (relay.js, options.cloud): when a CoreCAD tab is away, an agent's commands
// are done here, by CoreCAD's own code (child.mjs, tab.mjs) in a process for each project.
//
// A process writes nothing to disk and reads only this checkout (Node's permission model: a Node without
// one is refused); it is given no environment of the host. createCloud refuses to start when the
// checkout holds what a process must not read (the relay's kept projects, the store, a .env, a key, a
// git credential, a link out of it: guardRoot), and when a process could reach anything outside
// itself: at the start a stand-in process, started exactly as the cloud tabs are, tries the host by
// TCP, UDP and DNS on the loopback, by a Unix socket (a named pipe on Windows) outside this checkout
// and, on Linux, by an abstract socket (networkCheck). Only Node's own permission model closes all of
// these: Node 25 or newer, without --allow-net. Node 20-24 leave node:net, node:http, node:dgram and
// node:dns open, and a network namespace does not close Unix sockets in the file system, so a cloud on
// such a Node is refused; CORECAD_NODE names a newer Node for the processes alone. CORECAD_CLOUD_WRAP
// (a command the processes run under, e.g. a sandbox) may add a wall, never replace that one.
// CORECAD_CLOUD_NET=open lets a development machine or a test run without, said in its log; never on
// a host. It stops when it has been idle a while, when it takes too long over a command, or when it
// grows too big; the next command starts a new one from the project as the relay keeps it. At most
// `max` run at once.
'use strict';
const { fork, spawn: spawnProcess, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { scrub, watch, killTree } = require('./render.js');

/** The version of the Node at `node`. */
function nodeVersion(node) {
  try {
    return execFileSync(node, ['-p', 'process.version'], { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
}

/** Why `node` could not run, in a line for the host's log: never the script it was given, and no host paths. */
function whyNot(e, node) {
  const err = String(e?.stderr ?? '');
  const lib = /error while loading shared libraries: ([^\s:]+)/.exec(err)?.[1] ?? /Library not loaded: (?:\S*\/)?([^\s/]+)/.exec(err)?.[1];
  if (lib) return `a library it needs is missing on this host (${lib})${/^libatomic\b/.test(lib) ? '; the official Linux builds of Node 25 and newer need it (Debian and Ubuntu: the package libatomic1)' : ''}`;
  if (e?.code === 'ENOENT') return 'there is no such program';
  if (e?.code === 'EACCES') return 'it may not be run here';
  if (e?.code === 'ETIMEDOUT' || e?.signal) return `it did not finish (${e.signal || 'timeout'})`;
  if (e instanceof SyntaxError) return 'it did not answer as a Node does';
  let line = err.split(/\r?\n/).map((s) => s.trim()).find(Boolean) ?? '';
  if (line.startsWith(node + ':')) line = line.slice(node.length + 1).trim();
  return `it stopped with exit ${e?.status ?? '?'}${line ? `: ${scrub(line, [path.dirname(node)]).slice(0, 200)}` : ''}`;
}

/** Runs `node` with `args` and returns what it printed as JSON; a failure is an Error that says `what` could not run, and why. */
function askNode(node, args, timeout, what) {
  try {
    return JSON.parse(execFileSync(node, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] }));
  } catch (e) {
    throw new Error(`${what} could not run: ${whyNot(e, node)}. The relay runs on without a cloud.`);
  }
}

/** Node's permission model, in the Node that runs the cloud tabs: what a cloud tab may do. Throws where that Node has none, or cannot run. */
function permissionFlags(root, node = process.execPath) {
  const probe = `console.log(JSON.stringify({ v: process.version, f: ['--permission', '--experimental-permission', '--allow-worker', '--disable-warning'].filter((f) => process.allowedNodeEnvironmentFlags.has(f)) }))`;
  const { v, f } = askNode(node, ['-e', probe], 30_000, 'the Node for the cloud tabs (CORECAD_NODE, else the relay\'s own)');
  if (typeof v !== 'string' || !Array.isArray(f)) throw new Error('the Node for the cloud tabs (CORECAD_NODE, else the relay\'s own) could not run: it did not answer as a Node does. The relay runs on without a cloud.');
  const has = (x) => f.includes(x);
  const on = has('--permission') ? '--permission' : has('--experimental-permission') ? '--experimental-permission' : null;
  if (!on || !has('--allow-worker'))
    throw new Error(`the cloud needs Node 20 or newer (22 or newer is best), for its permission model: ${node} is ${v}. CORECAD_NODE may name another Node for the cloud tabs.`);
  return [on, `--allow-fs-read=${root}`, '--allow-worker', ...(has('--disable-warning') ? ['--disable-warning=PERM0006'] : [])];
}

/** The command the cloud tabs run under (CORECAD_CLOUD_WRAP: a JSON array, or words split at spaces), or []. */
function wrapper(value = process.env.CORECAD_CLOUD_WRAP) {
  if (!value || !value.trim()) return [];
  let words;
  try {
    words = JSON.parse(value);
  } catch {
    words = value.trim().split(/\s+/);
  }
  if (!Array.isArray(words) || !words.length || !words.every((w) => typeof w === 'string' && w))
    throw new Error('CORECAD_CLOUD_WRAP: a command, as a JSON array of strings or as words');
  return words;
}

// Started like a cloud tab: tries the host through what the checker below listens on: TCP and UDP on the
// loopback, DNS (a resolver pointed at the checker's UDP port), a Unix socket or named pipe outside the
// checkout, and on Linux an abstract socket. Contacts nothing else.
const PROBE = `const [tcp, udp, dnsPort, pipe, abstract] = process.argv.slice(1), out = {}, keys = ['tcp', 'udp', 'dns', 'unix', 'abstract'];
const done = (k, v) => { if (k in out) return; out[k] = v; if (keys.every((x) => x in out)) { console.log(JSON.stringify(out)); process.exit(0); } };
const stream = (k, to) => { try { const s = require('node:net').connect(to); s.on('connect', () => { done(k, 'open'); s.destroy(); }); s.on('error', (e) => done(k, e.code || 'error')); } catch (e) { done(k, e.code || 'error'); } };
stream('tcp', { port: Number(tcp), host: '127.0.0.1' });
stream('unix', { path: pipe });
if (abstract) stream('abstract', { path: '\\0' + abstract }); else done('abstract', 'none');
try { const d = require('node:dgram').createSocket('udp4'); d.on('error', (e) => done('udp', e.code || 'error')); d.send(Buffer.from('corecad'), Number(udp), '127.0.0.1', (e) => { done('udp', e ? e.code || 'error' : 'sent'); try { d.close(); } catch {} }); } catch (e) { done('udp', e.code || 'error'); }
try { const r = new (require('node:dns').Resolver)({ timeout: 1000, tries: 1 }); r.setServers(['127.0.0.1:' + dnsPort]); r.resolve4('probe.invalid', (e) => done('dns', e ? e.code || 'error' : 'answered')); } catch (e) { done('dns', e.code || 'error'); }
setTimeout(() => keys.forEach((k) => done(k, 'timeout')), 5000);`;

// Runs in the host's Node, unrestricted: listens, starts the probe, and says what reached it.
const CHECKER = `const net = require('node:net'), dgram = require('node:dgram'), { spawn } = require('node:child_process');
const [cmd, env, pipe, abstract] = [JSON.parse(process.argv[1]), JSON.parse(process.argv[2]), process.argv[3], process.argv[4]];
const reached = { tcp: 0, udp: 0, dns: 0, unix: 0, abstract: 0 };
const listen = (k, ...at) => new Promise((ok, fail) => { const s = net.createServer((c) => { reached[k]++; c.destroy(); }); s.once('error', fail); s.listen(...at, () => ok(s)); });
(async () => {
  const servers = [await listen('tcp', 0, '127.0.0.1'), await listen('unix', pipe)];
  if (abstract) servers.push(await listen('abstract', '\\0' + abstract));
  const udp = (k) => new Promise((ok) => { const u = dgram.createSocket('udp4'); u.on('message', () => reached[k]++); u.bind(0, '127.0.0.1', () => ok(u)); });
  const u = await udp('udp'), d = await udp('dns');
  let out = '', err = '', ended = false;
  const c = spawn(cmd[0], [...cmd.slice(1), String(servers[0].address().port), String(u.address().port), String(d.address().port), pipe, abstract], { stdio: ['ignore', 'pipe', 'pipe'], env, timeout: 20000 });
  c.stdout.on('data', (d) => (out += d));
  c.stderr.on('data', (d) => (err += d));
  const end = (code) => { if (ended) return; ended = true; setTimeout(() => { servers.forEach((s) => s.close()); u.close(); d.close(); process.stdout.write(JSON.stringify({ code, out: out.trim().split('\\n').pop(), err: err.slice(-400), reached }) + '\\n', () => process.exit(0)); }, 300); };
  c.on('error', (e) => { err += e.message; end(null); });
  c.on('close', end);
})().catch((e) => { process.stdout.write(JSON.stringify({ code: null, out: '', err: 'checker: ' + e.message, reached }) + '\\n', () => process.exit(0)); });`;

/**
 * What a process started as the cloud tabs are (this Node, these flags, under this wrapper) reaches of the host:
 * { closed, open: [the ways it got through], detail }. Throws when the probe could not run at all (a wrapper that fails).
 */
function networkCheck(node, flags, wrap = []) {
  const env = process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {};
  const tag = `corecad-probe-${process.pid}-${randomBytes(6).toString('hex')}`;
  const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\${tag}` : path.join(os.tmpdir(), `${tag}.sock`);
  const abstract = process.platform === 'linux' ? tag : '';
  const cmd = [...wrap, node, ...flags, '-e', PROBE];
  const r = askNode(node, ['-e', CHECKER, JSON.stringify(cmd), JSON.stringify(env), pipe, abstract], 40_000, "the cloud's isolation check");
  let seen = null;
  try {
    seen = JSON.parse(r.out);
  } catch {}
  if (r.code !== 0 || !seen || typeof seen !== 'object' || Array.isArray(seen) || typeof seen.tcp !== 'string')
    throw new Error(`the cloud's isolation check could not run${wrap.length ? ` under ${wrap.join(' ')}` : ''}: ${scrub(r.err || `exit ${r.code}`)}`);
  // Fail closed: every tested channel must be denied by Node's permission model (ERR_ACCESS_DENIED) and reach nothing.
  const isClosed = (k) => r.reached?.[k] === 0 && (k === 'abstract' && !abstract ? seen[k] === 'none' : seen[k] === 'ERR_ACCESS_DENIED');
  const open = ['tcp', 'udp', 'dns', 'unix', 'abstract'].filter((k) => !isClosed(k));
  return { closed: !open.length, open, detail: { ...seen, reached: r.reached } };
}

const SECRET = [
  /^\.env(?!\.(?:example|sample|template|dist)$)(?:\..+)?$/i,
  /^\.envrc$/i,
  /^.+\.env$/i,
  /\.(?:pem|key|p12|pfx|jks|keystore|kdbx)$/i,
  /^id_(?:rsa|dsa|ecdsa|ed25519)$/,
  /^\.(?:npmrc|netrc|pgpass|htpasswd|git-credentials)$/,
  /^(?:credentials|secrets?)(?:\.(?:json|ya?ml|toml|ini|env|txt))?$/i,
  /^service[-_]?account.*\.json$/i,
];
// Directories of keys and logins (ssh, cloud command lines, containers).
const SECRET_DIR = /^\.(?:ssh|gnupg|aws|azure|gcloud|kube|docker|password-store)$/i;
// A credential in a git address (user:password@, or a token alone over http) or an extra header.
const GIT_CREDENTIAL = [/:\/\/[^/\s@:]+:[^/\s@]+@/, /\bhttps?:\/\/[^/\s@]+@/i, /extraheader/i];
const inside = (dir, p) => {
  const rel = path.relative(dir, p);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
/** The real path of p, or of its nearest existing parent with the rest added (p need not exist yet). */
function real(p) {
  const rest = [];
  for (let at = path.resolve(p); ; at = path.dirname(at)) {
    try {
      return path.join(fs.realpathSync(at), ...rest.reverse());
    } catch {
      if (path.dirname(at) === at) return path.resolve(p);
      rest.push(path.basename(at));
    }
  }
}

/**
 * Throws when the checkout the cloud tabs may read (`root`) holds what they must not: one of `privateDirs`
 * (the relay's keepDir, the store's directory), a file that looks like a secret (outside node_modules),
 * a git configuration with a credential, or a link that leads out of it (Node's permission model follows links).
 */
function guardRoot(root, privateDirs = []) {
  const top = real(root);
  for (const d of privateDirs.filter(Boolean))
    if (inside(top, real(d)) || inside(path.resolve(root), path.resolve(d)))
      throw new Error(`${d} lies inside ${root}, which the cloud tabs may read: keep it outside the checkout`);
  const found = [];
  const walk = (dir, modules) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      if (dir !== top && (err?.code === 'ENOENT' || err?.code === 'ENOTDIR')) return;
      throw err;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) {
        let to;
        try {
          to = fs.realpathSync(p);
        } catch {
          try {
            to = path.resolve(dir, fs.readlinkSync(p));
          } catch (err) {
            if (err?.code === 'ENOENT') continue;
            throw err;
          }
        }
        if (!inside(top, to)) found.push(`${p} links out of the checkout`);
      } else if (e.isDirectory()) {
        if (e.name === '.git' && !modules) {
          try {
            for (const ge of fs.readdirSync(p, { withFileTypes: true })) {
              if (!ge.isSymbolicLink()) continue;
              const gp = path.join(p, ge.name);
              let to;
              try {
                to = fs.realpathSync(gp);
              } catch {
                try {
                  to = path.resolve(p, fs.readlinkSync(gp));
                } catch (err) {
                  if (err?.code === 'ENOENT') continue;
                  throw err;
                }
              }
              if (!inside(top, to)) found.push(`${gp} links out of the checkout`);
            }
          } catch (err) {
            if (err?.code !== 'ENOENT' && err?.code !== 'ENOTDIR') throw err;
          }
          try {
            const config = fs.readFileSync(path.join(p, 'config'), 'utf8');
            if (GIT_CREDENTIAL.some((r) => r.test(config))) found.push(`${p}/config holds a credential`);
          } catch {}
          continue;
        }
        if (!modules && SECRET_DIR.test(e.name)) {
          found.push(`${p} holds keys or logins`);
          continue;
        }
        walk(p, modules || e.name === 'node_modules');
      } else if (!modules && SECRET.some((r) => r.test(e.name))) found.push(`${p} looks like a secret`);
      if (found.length >= 5) return;
    }
  };
  walk(top, false);
  if (found.length) throw new Error(`the cloud tabs may read ${root}, and it holds what they must not: ${found.join('; ')}. Move it out of the checkout.`);
}

/** Directories named in CORECAD_PRIVATE (separated as in PATH): for a host that cannot pass options.private. */
function privateFromEnv(value = process.env.CORECAD_PRIVATE) {
  return String(value ?? '').split(path.delimiter).map((s) => s.trim()).filter(Boolean);
}

/**
 * @param {object} [options]
 * @param {number} [options.max]            cloud tabs at once
 * @param {number} [options.idleMs]         a cloud tab with nothing to do stops after this
 * @param {number} [options.callTimeoutMs]  a command that takes longer stops its cloud tab
 * @param {number} [options.maxRssMb]       a cloud tab that grows bigger is stopped while running (watch on Linux, interval elsewhere) and after its answer
 * @param {number} [options.memCheckMs]     how often a cloud tab's memory is checked while running (0 turns periodic watching off)
 * @param {number} [options.guardMs]        how often the checkout read guard is re-checked while cloud tabs run (also checked before every spawn; 0 checks on every call with no periodic timer)
 * @param {boolean} [options.procWatch]     use Linux /proc watching when available (default true; false uses the in-process interval fallback in child.mjs)
 * @param {string[]} [options.private]      directories the cloud tabs must not read (keepDir, the store's): refused inside the
 *                                          checkout; with those in CORECAD_PRIVATE
 * @param {string[]} [options.wrap]         a command the processes also run under (default CORECAD_CLOUD_WRAP): a wall more
 * @param {boolean} [options.allowNetwork]  start even where the processes reach the host (default CORECAD_CLOUD_NET=open; development)
 * Throws when the Node for the cloud tabs has no permission model (see permissionFlags), when the checkout
 * holds what they must not read (guardRoot), or when they would reach the host (networkCheck): nothing is
 * started then, and the relay can go on without a cloud.
 */
function createCloud(options = {}) {
  const opt = { entry: path.join(__dirname, 'child.mjs'), root: path.resolve(__dirname, '..', '..'), node: process.env.CORECAD_NODE || process.execPath, max: 3, idleMs: 2 * 60_000, callTimeoutMs: 85_000, maxRssMb: 1536, memCheckMs: 250, guardMs: 15_000, procWatch: true, private: [], allowNetwork: process.env.CORECAD_CLOUD_NET === 'open', ...options };
  const wrap = opt.wrap ?? wrapper();
  const flags = permissionFlags(opt.root, opt.node);
  const privateDirs = () => [...opt.private, ...privateFromEnv()];
  guardRoot(opt.root, privateDirs());
  // Node's own walls first: they must close everything by themselves. A wrapper is checked as well, and must run and stay closed.
  const own = networkCheck(opt.node, flags);
  if (!own.closed && !opt.allowNetwork)
    throw new Error(`the cloud tabs would reach the host (${own.open.join(', ')}): their Node, ${opt.node} (${nodeVersion(opt.node)}), has no network permission that closes it. Set CORECAD_NODE to Node 25 or newer for the cloud tabs; a network namespace alone (CORECAD_CLOUD_WRAP) leaves Unix sockets open. CORECAD_CLOUD_NET=open runs them anyway, on a development machine only. The relay runs on without a cloud.`);
  const wrapped = wrap.length ? networkCheck(opt.node, flags, wrap) : own;
  if (!wrapped.closed && !opt.allowNetwork)
    throw new Error(`the cloud tabs did not stay closed under ${wrap.join(' ')} (${wrapped.open.join(', ')}). The relay runs on without a cloud.`);
  if (!own.closed) console.warn(`CoreCAD: CORECAD_CLOUD_NET=open: the cloud tabs can reach the host (${own.open.join(', ')}). Development only.`);
  const network = { how: own.closed ? (wrap.length ? 'node+wrapper' : 'node') : 'open', open: own.open, wrapped: wrapped.open };
  const useProcWatch = opt.procWatch !== false && fs.existsSync('/proc/self/stat');
  /** key (the relay's, for a project) -> { child, calls: Map id -> { resolve, reject, timer }, seq, idle, last, unwatch, stopped, stopReason } */
  const tabs = new Map();
  let lastGuard = Date.now(),
    lastGuardLogAt = 0,
    lastGuardLogMsg = '',
    guardTimer = null;
  const GUARD_ERR = 'the cloud is off just now: the host checkout failed its read check; try again later, or open the CoreCAD tab';

  function syncGuardTimer() {
    if (tabs.size && !guardTimer && opt.guardMs > 0) {
      guardTimer = setInterval(() => {
        try {
          checkRoot(true);
        } catch {}
      }, opt.guardMs);
      guardTimer.unref?.();
    } else if (!tabs.size && guardTimer) {
      clearInterval(guardTimer);
      guardTimer = null;
    }
  }

  /** Re-checks the checkout (cron or an operator can change it while the pool runs). On failure, stops all running tabs and throws without host paths. */
  function checkRoot(force = false) {
    if (!force && lastGuard > 0 && opt.guardMs > 0 && Date.now() - lastGuard < opt.guardMs) return;
    try {
      guardRoot(opt.root, privateDirs());
      lastGuard = Date.now();
      lastGuardLogMsg = '';
    } catch (e) {
      lastGuard = 0;
      const msg = String(e?.message ?? e);
      const now = Date.now();
      if (msg !== lastGuardLogMsg || now - lastGuardLogAt >= Math.max(opt.guardMs, 10_000)) {
        lastGuardLogMsg = msg;
        lastGuardLogAt = now;
        console.error('CoreCAD: cloud checkout failed read guard; stopping cloud tabs:', msg);
      }
      for (const k of [...tabs.keys()]) stop(k, GUARD_ERR, true);
      throw new Error(GUARD_ERR);
    }
  }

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
    if (!useProcWatch && opt.memCheckMs > 0) env.CORECAD_MEM_CHECK_MS = String(opt.memCheckMs);
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot; // Windows needs it
    const execArgv = [...flags, '--max-old-space-size=768'];
    const child = wrap.length
      ? spawnProcess(wrap[0], [...wrap.slice(1), opt.node, ...execArgv, opt.entry], { env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
      : fork(opt.entry, [], { execPath: opt.node, execArgv, env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    const t = { child, calls: new Map(), seq: 0, idle: null, last: Date.now(), unwatch: () => {}, stopped: null, stopReason: null };
    if (useProcWatch && opt.maxRssMb > 0 && opt.memCheckMs > 0) {
      // Unwrapped cloud tabs have no --allow-child-process, so watching only child.pid avoids scanning all of /proc every tick.
      t.unwatch = watch(child.pid, { maxRssMb: opt.maxRssMb, maxCpuS: Infinity, everyMs: opt.memCheckMs, singlePid: !wrap.length }, (why) => {
        t.stopped = why;
      });
    }
    const finish = () => {
      t.unwatch();
      if (tabs.get(code) === t) tabs.delete(code);
      clearTimeout(t.idle);
      syncGuardTimer();
      const msg = t.stopped ? `the cloud tab was stopped: it went ${t.stopped}` : t.stopReason || 'the cloud tab stopped before it answered';
      for (const c of t.calls.values()) {
        clearTimeout(c.timer);
        c.reject(new Error(msg));
      }
      t.calls.clear();
    };
    child.on('message', (m) => {
      if (m?.type === 'stopped') {
        t.stopped = `over ${opt.maxRssMb} MB`;
        return;
      }
      if (m?.type === 'store') {
        share(t, m).catch(() => t.child.kill());
        return;
      }
      const c = m?.type === 'result' && t.calls.get(m.id);
      if (!c) return;
      t.calls.delete(m.id);
      clearTimeout(c.timer);
      const { type, id, ...reply } = m;
      // An error from inside may name the host's paths: the agent gets it without them.
      if (reply.isError && Array.isArray(reply.content))
        reply.content = reply.content.map((x) => (x?.type === 'text' && typeof x.text === 'string' ? { ...x, text: scrub(x.text, [opt.root, path.dirname(opt.node)]) } : x));
      c.resolve(reply);
      rest(code, t);
    });
    child.on('exit', finish);
    child.on('error', () => {
      if (!child.pid) finish();
    });
    tabs.set(code, t);
    syncGuardTimer();
    return t;
  }
  function rest(code, t) {
    clearTimeout(t.idle);
    if (t.calls.size) return;
    t.idle = setTimeout(() => stop(code), opt.idleMs);
    t.idle.unref?.();
  }
  function stop(code, reason = null, force = false) {
    const t = tabs.get(code);
    if (!t) return;
    tabs.delete(code);
    clearTimeout(t.idle);
    syncGuardTimer();
    if (reason && !t.stopReason) t.stopReason = reason;
    if (t.child.exitCode !== null || t.child.signalCode !== null) {
      t.unwatch();
      return;
    }
    if (force || wrap.length) killTree(t.child);
    else t.child.kill();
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
      if (name === 'screenshot') {
        try {
          checkRoot(false);
        } catch (e) {
          return Promise.reject(e);
        }
        return require('./render').render(doc, context.scene, args, code);
      }
      let t = tabs.get(code);
      try {
        checkRoot(!t);
      } catch (e) {
        return Promise.reject(e);
      }
      t = tabs.get(code);
      if (!t) {
        if (!place()) return Promise.reject(new Error('the cloud is full just now: try again in a few minutes, or open the CoreCAD tab'));
        t = spawn(code);
      }
      clearTimeout(t.idle);
      t.last = Date.now();
      return new Promise((resolve, reject) => {
        const id = ++t.seq;
        const timer = setTimeout(() => {
          t.calls.delete(id);
          reject(new Error(`no answer within ${Math.round(opt.callTimeoutMs / 1000)} s`));
          if (tabs.get(code) === t) stop(code, null, true);
        }, opt.callTimeoutMs);
        t.calls.set(id, { resolve, reject, timer, name });
        t.child.send({ type: 'call', id, name, arguments: args, doc, context });
      });
    },
    /** The cloud tab for this code stops (the person's tab has the project again). */
    forget: (code) => stop(code),
    get running() {
      return tabs.size;
    },
    /** How the processes are closed off: 'node' (its permission model), 'node+wrapper' (and CORECAD_CLOUD_WRAP), or 'open'. */
    get network() {
      return network.how;
    },
    close() {
      for (const code of [...tabs.keys()]) stop(code);
      if (guardTimer) {
        clearInterval(guardTimer);
        guardTimer = null;
      }
    },
  };
}

module.exports = { createCloud, permissionFlags, networkCheck, guardRoot, wrapper, privateFromEnv };
