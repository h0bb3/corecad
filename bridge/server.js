// A stand-alone host for the CoreCAD bridge (relay.js) and the store (store.js): for running your
// own, and for the tests.
//
//   PORT=8787 BASE=/CoreCAD node server.js
//
//   POST  {BASE}/mcp/<code>     the MCP endpoint a client connects to
//   WS    {BASE}/ws             where a CoreCAD tab connects
//   GET   {BASE}                one line about what this is
//   POST  {BASE}/store/<op>     shared folders and files (with STORE_DIR)
//
// ORIGINS: comma-separated pages that may connect as a tab (default: the public CoreCAD).
// ALLOW_LOCAL=1: also pages on localhost (development).
// STORE_DIR: where the store keeps its files; without it there is no store.
// CLOUD=1: commands go on in a cloud tab when a signed-in tab is away (cloud/pool.js; needs `npm install`
// here, with the CoreCAD checkout this is part of). Signed in, here: STORE_DEV=1 and a sign-in "dev" or
// "dev.<anything>". CLOUD_DIR: where the projects are kept (else in memory only). DORMANT_DAYS: a kept project's
// address rests after so many days without a tab or a call (default 30; 0: never); the project stays. Where the
// cloud refuses to start (its walls do not hold here: cloud/pool.js), the host says why and runs on as without CLOUD.
// STORE_DEV=1: "Authorization: Bearer dev" (or "Bearer dev.<anything>", a sign-in as the page keeps one) is a
// signed-in person (development, tests).
// TRUST_PROXY: comma-separated addresses or ranges (CIDR) of the proxy in front, e.g. 127.0.0.1 for a reverse
// proxy on this machine, or Cloudflare's ranges when it connects directly. Only a request from one of them
// is counted by the client address it forwards in CLIENT_IP_HEADER (default cf-connecting-ip); without it
// every request counts by the address it comes from, as a client can set that header itself. The proxy
// must set the header itself, never pass on the client's.
// Put it behind TLS (a reverse proxy): the code in the address is the key.
'use strict';

const http = require('node:http');
const net = require('node:net');
const { WebSocketServer } = require('ws');
const { createRelay } = require('./relay.js');
const { createStore } = require('./store.js');

/** Which address a request counts against: the peer's, or the one a trusted proxy (`trustProxy`) forwards in `header`. */
function clientAddress(trustProxy = [], header = 'cf-connecting-ip') {
  const trusted = new net.BlockList();
  for (const t of trustProxy) {
    const [a, bits, more] = String(t).trim().split('/');
    const type = net.isIPv4(a) ? 'ipv4' : net.isIPv6(a) ? 'ipv6' : null,
      max = type === 'ipv4' ? 32 : 128;
    if (!type || more !== undefined || (bits !== undefined && !(/^\d+$/.test(bits) && Number(bits) <= max)))
      throw new Error(`TRUST_PROXY: ${t} is not an address or a range (CIDR)`);
    if (bits === undefined) trusted.addAddress(a, type);
    else trusted.addSubnet(a, Number(bits), type);
  }
  const plain = (ip) => String(ip ?? '').trim().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');
  const name = String(header).toLowerCase();
  return (req) => {
    const peer = plain(req.socket?.remoteAddress),
      v = net.isIP(peer);
    if (trustProxy.length && v && trusted.check(peer, v === 6 ? 'ipv6' : 'ipv4')) {
      const sent = req.headers[name];
      const client = plain(Array.isArray(sent) ? '' : sent);
      if (net.isIP(client)) return client;
    }
    return peer;
  };
}

function start({ port = 8787, base = '/CoreCAD', host = '127.0.0.1', relayOptions = {}, storeOptions = null, trustProxy = [], clientIpHeader = 'cf-connecting-ip' } = {}) {
  const addressOf = clientAddress(trustProxy, clientIpHeader);
  const relay = createRelay(relayOptions);
  const store = storeOptions ? createStore(storeOptions) : null;
  relayOptions.cloud?.setStore?.(store);
  const prefix = base.replace(/\/+$/, '').toLowerCase();
  const wss = new WebSocketServer({ noServer: true, maxPayload: relayOptions.maxMessageBytes ?? 8 * 1024 * 1024 });

  // A plain limit per address: this is a public door.
  const seen = new Map();
  const tooMany = (req) => {
    const key = addressOf(req),
      now = Date.now(),
      e = seen.get(key);
    if (!e || now - e.t > 60_000) return seen.set(key, { t: now, n: 1 }), false;
    return ++e.n > 300;
  };
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, e] of seen) if (now - e.t > 60_000) seen.delete(k);
  }, 60_000);
  sweep.unref();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x'),
      path = url.pathname.replace(/\/+$/, '').toLowerCase();
    if (tooMany(req)) return res.writeHead(429, { 'Content-Type': 'application/json' }).end('{"error":"rate limit exceeded"}');
    if (path === prefix && req.method === 'GET') return relay.info(req, res);
    if (store && (path === prefix + '/store' || path.startsWith(prefix + '/store/'))) return store.handle(req, res, url.pathname.replace(/\/+$/, '').slice(prefix.length + '/store'.length).replace(/^\//, ''));
    if (!path.startsWith(prefix + '/mcp')) return res.writeHead(404, { 'Content-Type': 'application/json' }).end('{"error":"not found"}');
    const code = url.pathname.replace(/\/+$/, '').slice(prefix.length + '/mcp'.length).replace(/^\//, '') || url.searchParams.get('code');
    if (req.method !== 'POST') return relay.handleMcp(req, res, code);
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 2 * 1024 * 1024) {
        res.writeHead(413, { 'Content-Type': 'application/json' }).end('{"error":"body too large"}');
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (res.writableEnded) return;
      try {
        req.body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return res.writeHead(400, { 'Content-Type': 'application/json' }).end('{"jsonrpc":"2.0","error":{"code":-32700,"message":"Parse error"},"id":null}');
      }
      relay.handleMcp(req, res, code);
    });
  });
  server.on('upgrade', (req, socket, head) => {
    const path = new URL(req.url, 'http://x').pathname.replace(/\/+$/, '').toLowerCase();
    if (path !== prefix + '/ws' || tooMany(req)) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => relay.acceptBrowser(ws, req));
  });
  return new Promise((resolve) => {
    server.listen(port, host, () =>
      resolve({
        port: server.address().port,
        relay,
        store,
        close: () =>
          new Promise((done) => {
            relay.close();
            store?.close();
            clearInterval(sweep);
            wss.close();
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      })
    );
  });
}

/**
 * The relay's cloud options from the environment (CLOUD=1). When the cloud refuses to start (createCloud throws:
 * its walls do not hold here, see cloud/pool.js), the host runs as without CLOUD (no cloud, no sign-in for it), and
 * `refused` says why, for its log. Without the cloud (not asked for, or refused) only keepDir (CLOUD_DIR) stays: the
 * relay reads nothing from it then, but it does not say a copy kept there is deleted when it is not (t603).
 */
function cloudOptions(env = process.env, make = (o) => require('./cloud/pool.js').createCloud(o)) {
  if (env.CLOUD !== '1') return { options: env.CLOUD_DIR ? { keepDir: env.CLOUD_DIR } : {}, refused: null }; // copies may lie there from before
  let cloud;
  try {
    cloud = make({ private: [env.CLOUD_DIR, env.STORE_DIR] });
  } catch (e) {
    return { options: env.CLOUD_DIR ? { keepDir: env.CLOUD_DIR } : {}, refused: String(e?.message ?? e) };
  }
  return {
    options: {
      cloud,
      identify: (token) => (env.STORE_DEV === '1' && /^dev(\.[A-Za-z0-9_.-]+)?$/.test(token) ? 'dev' : null),
      ...(env.CLOUD_DIR ? { keepDir: env.CLOUD_DIR } : {}),
      ...(env.TOOK_MS ? { tookMs: Number(env.TOOK_MS) } : {}),
      ...(env.DORMANT_DAYS ? { dormantAfterMs: Math.max(0, Number(env.DORMANT_DAYS) || 0) * 86400000 } : {}),
    },
    refused: null,
  };
}

module.exports = { start, clientAddress, cloudOptions };

if (require.main === module) {
  const origins = (process.env.ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const trustProxy = (process.env.TRUST_PROXY || '').split(',').map((s) => s.trim()).filter(Boolean);
  const cloud = cloudOptions();
  if (cloud.refused) console.error(`CoreCAD bridge: the cloud is off: ${cloud.refused}`);
  start({
    trustProxy,
    ...(process.env.CLIENT_IP_HEADER ? { clientIpHeader: process.env.CLIENT_IP_HEADER } : {}),
    port: Number(process.env.PORT || 8787),
    host: process.env.HOST || '127.0.0.1',
    base: process.env.BASE || '/CoreCAD',
    relayOptions: {
      ...(origins.length ? { origins } : {}),
      allowLocalOrigins: process.env.ALLOW_LOCAL === '1',
      ...cloud.options,
    },
    storeOptions: process.env.STORE_DIR
      ? {
          dir: process.env.STORE_DIR,
          ...(origins.length ? { origins } : {}),
          allowLocalOrigins: process.env.ALLOW_LOCAL === '1',
          identify: (req) => (process.env.STORE_DEV === '1' && /^Bearer dev(\.[A-Za-z0-9_.-]+)?$/.test(req.headers.authorization ?? '') ? 'dev' : null),
        }
      : null,
  }).then((s) =>
    console.log(`CoreCAD bridge listening on :${s.port}${process.env.BASE || '/CoreCAD'}${s.store ? ' (with a store)' : ''}${cloud.options.cloud ? ' (with a cloud)' : cloud.refused ? ' (the cloud is off: see above)' : ''}`)
  );
}
