// An isolated instance of the real page for one snapshot. Only static application files
// are served here. No model, profile, credentials or DevTools endpoint on the HTTP port.
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

const root = path.resolve(__dirname, '../..');
const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', wasm: 'application/wasm', woff2: 'font/woff2' };
function assets(req, res) {
  const name = req.url.split('?')[0];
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
}

let active = false;
async function render(doc, scene, args) {
  if (active) throw Error('A screenshot is already rendering. Try again shortly.');
  const executablePath = process.env.CORECAD_CHROME || process.env.BROWSER_BIN;
  if (!executablePath) throw Error('The host must configure CORECAD_CHROME for screenshots.');
  active = true;
  const server = http.createServer(assets);
  let browser, timer;
  try {
    await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
    browser = await puppeteer.launch({
      executablePath, pipe: true, headless: true, timeout: 15000, protocolTimeout: 45000,
      env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP } : { HOME: '/tmp', LANG: 'C.UTF-8' },
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server',
        '--enable-unsafe-swiftshader', '--js-flags=--max-old-space-size=512', '--disable-extensions'],
    });
    timer = setTimeout(() => browser.process()?.kill('SIGKILL'), 50000);
    const page = await browser.newPage();
    await page.setViewport({ width: 1560, height: 1000 });
    await page.goto('http://127.0.0.1:' + server.address().port + '/index.html?test=1', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.corecad && window.corecadReady, { timeout: 10000 });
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
  } finally {
    clearTimeout(timer);
    await browser?.close().catch(() => browser.process()?.kill('SIGKILL'));
    server.close();
    server.closeAllConnections?.();
    active = false;
  }
}
module.exports = { render };
