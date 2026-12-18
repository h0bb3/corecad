// An isolated instance of the real page for one snapshot. Only static application files
// are served here. No model, profile, credentials or DevTools endpoint on the HTTP port.
//
// Chromium's own network: every request it makes, to any address (an IP literal such as 169.254.169.254
// or 10.x as well, and the loopback), goes to that same static server as its proxy, which answers only
// for its own address and refuses the rest (CONNECT and WebSocket included); names do not resolve;
// WebRTC sends no UDP outside the proxy. It does not run as root (its sandbox needs that). While it
// renders, the memory and processor time of all its processes are watched (Linux, /proc) and it is
// killed over its limits; a host should also put the relay under a cgroup (systemd MemoryMax=,
// CPUQuota=). One render at a time, and a project (its code) may take only a share of them.
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
/**
 * An error's text without the host's paths (this checkout, the Node, the home directory, a path to a script) and
 * without stack lines: what an agent may be told. `extra`: more paths to hide.
 */
function scrub(text, extra = []) {
  let m = String(text ?? '');
  const hide = [...extra, root, path.dirname(process.execPath), os.homedir()].filter((p) => typeof p === 'string' && p.length > 3);
  hide.sort((a, b) => b.length - a.length);
  for (const p of hide) {
    let url = '';
    try {
      url = pathToFileURL(p).href;
    } catch {}
    for (const v of new Set([url, p, p.replaceAll('\\', '/'), encodeURIComponent(p), encodeURI(p)].filter(Boolean))) m = m.split(v).join('…');
  }
  m = m.split(/\r?\n/).filter((l) => !/^\s*at\s/.test(l)).join('\n');
  m = m.replace(/pptr:[^\s)'"]*/g, 'pptr').replace(/(?:[A-Za-z]:)?(?:[\\/][\w.@-]+)+\.(?:m?js|cjs|ts|wasm|json|node)\b/g, '…');
  return m.slice(0, 2000);
}

const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', wasm: 'application/wasm', woff2: 'font/woff2' };
/** The static server for the page at `origin` (http://127.0.0.1:<port>), also as Chromium's only proxy: anything else is refused. */
const assets = (origin) => (req, res) => {
  let url;
  try {
    url = new URL(req.url, origin);
  } catch {
    return res.writeHead(400).end();
  }
  if (url.origin !== origin || (req.headers.host && 'http://' + req.headers.host !== origin)) return res.writeHead(403).end();
  const name = url.pathname;
  const pkg = /^\/npm\/(three|replicad|replicad-opencascadejs)@[\d.]+\/((?:build|dist)\/[\w.-]+\.(?:js|wasm))$/.exec(name);
  const local = /^\/(?:index\.html|style\.css|(?:src\/|assets\/)[\w/-]+\.(?:css|js|woff2))$/.test(name);
  if (!pkg && !local) return res.writeHead(404).end();
  const file = pkg ? path.join(root, 'bridge/node_modules', pkg[1], pkg[2]) : path.join(root, name);
  fs.readFile(file, (err, body) => {
    if (err) return res.writeHead(404).end();
    const ext = name.split('.').pop();
    if (ext === 'html') body = body.toString().replace(/<script data-goatcounter=[^>]+><\/script>/, '').replaceAll('./assets/corecad.svg', 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E');
    if (ext === 'css') body = body.toString().replace(/^@import url\('https:\/\/fonts\.googleapis\.com\/.*$/m, '');
    if (ext === 'js' && !pkg) body = body.toString().replaceAll('https://cdn.jsdelivr.net/npm/', '/npm/');
    // OpenCascade's embind glue generates JS wrappers in the kernel worker only.
    // Keep the page itself free of eval and block external resources in both.
    const evalPolicy = name === '/src/kernel/worker.js' ? "'unsafe-eval'" : "'wasm-unsafe-eval'";
    res.writeHead(200, {
      'Content-Type': types[ext],
      'Content-Security-Policy': `default-src 'none'; script-src 'self' ${evalPolicy}; worker-src 'self'; connect-src 'self'; img-src data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'none'`,
    });
    res.end(body);
  });
};

/** Chromium's flags: no network but the page's own server, which is also its proxy (`port`). */
function chromeArgs(port) {
  return ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    `--proxy-server=http://127.0.0.1:${port}`, '--proxy-bypass-list=<-loopback>', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    '--enable-unsafe-swiftshader', '--js-flags=--max-old-space-size=512', '--disable-extensions'];
}

/** Refuses root: Chromium's sandbox does not run as root, and a renderer must not either. */
function notRoot(uid = process.getuid?.()) {
  if (uid === 0) throw Error('Screenshots do not run as root: run the relay as an ordinary user.');
}

const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
const LIMITS = {
  maxRssMb: num(process.env.CORECAD_SHOT_MAX_MB, 2048), // all of Chromium's processes together
  maxCpuS: num(process.env.CORECAD_SHOT_MAX_CPU_S, 120),
  perMinute: num(process.env.CORECAD_SHOT_PER_MIN, 4), // renders a project (its code) may start in a minute
  busyMs: num(process.env.CORECAD_SHOT_BUSY_MS, 30_000), // and the render time it may have taken in that minute
};

/** What a project may start: at most `perMinute` renders and `busyMs` of rendering in any 60 s, so that one cannot hold them all. */
function limiter({ perMinute = LIMITS.perMinute, busyMs = LIMITS.busyMs, now = Date.now } = {}) {
  const seen = new Map(); // code -> [{ at, ms }]
  const sweep = () => {
    const t = now();
    for (const [code, list] of seen) {
      const left = list.filter((r) => t - r.at < 60_000 || r.ms === null);
      if (left.length) seen.set(code, left);
      else seen.delete(code);
    }
  };
  return {
    /** A render for `code` starts (returns its end), or throws when it has had its share. */
    start(code) {
      sweep();
      const list = seen.get(code) ?? [],
        busy = list.reduce((s, r) => s + (r.ms ?? now() - r.at), 0);
      if (list.length >= perMinute || busy >= busyMs) {
        const s = this.wait(code);
        const e = Error(`This project has had its share of screenshots (${perMinute} a minute, ${Math.round(busyMs / 1000)} s of rendering a minute): ${s === null ? 'one of its screenshots is still rendering; try again when it is done.' : `the next can start in ${s} s.`}`);
        e.retryAfter = s;
        throw e;
      }
      const r = { at: now(), ms: null };
      list.push(r);
      seen.set(code, list);
      return () => (r.ms = now() - r.at);
    },
    /** Seconds until `code` may start a render again (0: now), or null while one of its renders runs. */
    wait(code) {
      sweep();
      const t = now(),
        list = seen.get(code) ?? [];
      if (list.some((r) => r.ms === null)) return null;
      const done = [...list].sort((a, b) => a.at - b.at);
      let w = 0;
      if (done.length >= perMinute) w = done[done.length - perMinute].at + 60_000 - t;
      let busy = done.reduce((s, r) => s + r.ms, 0);
      for (const r of done) {
        if (busy < busyMs) break;
        busy -= r.ms;
        w = Math.max(w, r.at + 60_000 - t);
      }
      return w > 0 ? Math.ceil(w / 1000) : 0;
    },
    get size() {
      return seen.size;
    },
  };
}

/** Linux: fast VmRSS (MB) of process `pid` from /proc/<pid>/status (avoids walking page tables when below limit). */
function procRssMb(pid, proc = '/proc') {
  try {
    return Number(/^VmRSS:\s+(\d+)/m.exec(fs.readFileSync(`${proc}/${pid}/status`, 'utf8'))?.[1] ?? 0) / 1024;
  } catch {
    return 0;
  }
}

/** Linux: memory (MB) of process `pid`: Pss from smaps_rollup (counts shared pages once across a tree), falling back to VmRSS. */
function procMemMb(pid, proc = '/proc') {
  try {
    const m = /^Pss:\s+(\d+)/m.exec(fs.readFileSync(`${proc}/${pid}/smaps_rollup`, 'utf8'));
    if (m) return Number(m[1]) / 1024;
  } catch {}
  return procRssMb(pid, proc);
}

/** Linux: the processes `pid` and its descendants, with their memory (MB, Pss via smaps_rollup) and processor time (s, at 100 ticks a second). */
function tree(pid, proc = '/proc', { rssOnly = false } = {}) {
  const all = new Map();
  for (const d of fs.readdirSync(proc)) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = fs.readFileSync(`${proc}/${d}/stat`, 'utf8'),
        f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      all.set(Number(d), { ppid: Number(f[1]), cpu: (Number(f[11]) + Number(f[12])) / 100 });
    } catch {}
  }
  const mine = new Set([pid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [p, e] of all) if (!mine.has(p) && mine.has(e.ppid)) mine.add(p), (grew = true);
  }
  let mb = 0,
    cpu = 0;
  const pids = [];
  for (const p of mine) {
    if (!all.has(p)) continue;
    pids.push(p);
    cpu += all.get(p).cpu;
    mb += rssOnly ? procRssMb(p, proc) : procMemMb(p, proc);
  }
  return { pids, mb, cpu };
}

/** Kills `proc` (ChildProcess or pid) and, on Linux (/proc), all of its descendants with SIGKILL. */
function killTree(proc) {
  const pid = typeof proc === 'number' ? proc : proc?.pid;
  if (pid && fs.existsSync('/proc/self/stat')) {
    try {
      for (const p of tree(pid, '/proc', { rssOnly: true }).pids.reverse()) {
        try {
          process.kill(p, 'SIGKILL');
        } catch {}
      }
    } catch {}
  }
  try {
    if (typeof proc === 'object') proc?.kill?.('SIGKILL');
    else if (pid) process.kill(pid, 'SIGKILL');
  } catch {}
}

/**
 * Watches `pid` and its descendants; kills them all (SIGKILL) over `maxRssMb` or `maxCpuS`. Calls `over(why)` once.
 * No-op without /proc or when `everyMs` is not positive. Checks fast VmRSS first (Pss <= VmRSS) and reads smaps_rollup
 * only when VmRSS exceeds `maxRssMb`. With `singlePid` (and infinite `maxCpuS`), avoids scanning all of /proc.
 */
function watch(pid, { maxRssMb = LIMITS.maxRssMb, maxCpuS = LIMITS.maxCpuS, everyMs = 250, singlePid = false } = {}, over = () => {}) {
  if (!pid || !(everyMs > 0) || !fs.existsSync('/proc/self/stat')) return () => {};
  const timer = setInterval(() => {
    if (singlePid && !Number.isFinite(maxCpuS)) {
      if (procRssMb(pid) <= maxRssMb) return;
      if (procMemMb(pid) <= maxRssMb) return;
      clearInterval(timer);
      try {
        over(`over ${maxRssMb} MB`);
      } finally {
        killTree(pid);
      }
      return;
    }
    let t;
    try {
      t = tree(pid, '/proc', { rssOnly: true });
    } catch {
      return;
    }
    let why = t.cpu > maxCpuS ? `over ${maxCpuS} s of processor time` : null;
    if (!why && t.mb > maxRssMb) {
      const pssMb = t.pids.reduce((s, p) => s + procMemMb(p), 0);
      if (pssMb > maxRssMb) why = `over ${maxRssMb} MB`;
    }
    if (!why) return;
    clearInterval(timer);
    try {
      over(why);
    } finally {
      for (const p of t.pids.reverse()) {
        try {
          process.kill(p, 'SIGKILL');
        } catch {}
      }
    }
  }, everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

// The longest a render can take: Chromium's start (15 s) and the kill after it (50 s).
const LONGEST_MS = 65_000;
let active = false,
  since = 0;
const share = limiter();
/**
 * A screenshot of the project `doc` (packed) for the project `code` (its share; a caller that gives none shares one
 * with all others like it, which is stricter, never looser). Errors say nothing of the host: what went wrong in
 * Chromium's start goes to the host's log, what the page said goes to the agent without paths.
 */
async function render(doc, scene, args, code = '') {
  if (active) throw Error(`A screenshot is already rendering: try again in a few seconds (it takes at most ${Math.max(1, Math.ceil((since + LONGEST_MS - Date.now()) / 1000))} s more).`);
  const executablePath = process.env.CORECAD_CHROME || process.env.BROWSER_BIN;
  if (!executablePath) throw Error('The host must configure CORECAD_CHROME for screenshots.');
  notRoot();
  const end = share.start(String(code));
  active = true;
  since = Date.now();
  const server = http.createServer();
  // Anything but a plain request for the page's own files (a tunnel, a WebSocket) is closed.
  server.on('connect', (req, socket) => socket.destroy());
  server.on('upgrade', (req, socket) => socket.destroy());
  let browser, timer, unwatch = () => {}, stopped = null, stage = 'start';
  try {
    const puppeteer = require('puppeteer-core');
    await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
    const origin = 'http://127.0.0.1:' + server.address().port;
    server.on('request', assets(origin));
    browser = await puppeteer.launch({
      executablePath, pipe: true, headless: true, timeout: 15000, protocolTimeout: 45000,
      env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP } : { HOME: '/tmp', LANG: 'C.UTF-8' },
      args: chromeArgs(server.address().port),
    });
    timer = setTimeout(() => killTree(browser.process()), 50000);
    unwatch = watch(browser.process()?.pid, undefined, (why) => (stopped = why));
    const page = await browser.newPage();
    await page.setViewport({ width: 1560, height: 1000 });
    await page.goto(origin + '/index.html?test=1', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.corecad && window.corecadReady, { timeout: 10000 });
    stage = 'page';
    return await page.evaluate(async (packed, scene, args) => {
      const { gunzipText } = await import('./src/core/pack.js');
      const { toContent } = await import('./src/api/bridge.js');
      const api = window.corecad;
      const run = async (name, a) => {
        const answer = await api.run(name, a);
        if (!answer.ok) throw Error(answer.error);
      };
      await run('load_document', { document: JSON.parse(await gunzipText(packed)) });
      if (api.errors || !api.build) throw Error('The cloud renderer could not build this project.');
      if (scene?.camera) {
        const { target, quat, dist, fov, ortho } = scene.camera;
        if (Array.isArray(target) && target.length === 3 && Array.isArray(quat) && quat.length === 4 &&
            [...target, ...quat, dist, fov].every(Number.isFinite)) Object.assign(api.viewport, { target, quat, dist, fov, ortho: !!ortho });
      }
      await run('set_view', scene?.view ? { view: scene.view } : {});
      if (scene?.section) await run('set_section', scene.section);
      if (scene?.xray) await run('set_xray', { on: true });
      return toContent(await api.run('screenshot', args));
    }, doc, scene, args);
  } catch (e) {
    if (stopped) throw Error(`The screenshot was stopped: it went ${stopped}.`);
    if (stage === 'page') throw Error(scrub(String(e?.message ?? e).split(/\r?\n/)[0]) || 'The cloud renderer could not take this screenshot.');
    console.error('CoreCAD: the screenshot renderer could not start:', e?.message ?? e);
    throw Error('The cloud renderer could not start just now: try again later, or open the CoreCAD tab.');
  } finally {
    try {
      await browser?.close().catch(() => killTree(browser.process()));
    } finally {
      unwatch();
      clearTimeout(timer);
      end();
      server.close();
      server.closeAllConnections?.();
      active = false;
    }
  }
}
module.exports = { render, assets, chromeArgs, notRoot, limiter, tree, watch, killTree, scrub };
