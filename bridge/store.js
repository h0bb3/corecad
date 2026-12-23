// The CoreCAD store: shared folders and files, kept for CoreCAD pages that hold their links.
//
// The store keeps sealed names, keys, versions and token hashes. A separate service on the
// same host runs cloud tabs. That host sees the model and any links passed through MCP.
//
// What it decides is who may do what:
//   - A request names a link (the id of the folder or file the link opens) and its token. The
//     link may reach what is at or under that folder, never above it.
//   - "view" reads; "edit" also makes folders and files, saves versions, renames, and puts things
//     in the bin and takes them out; "owner" also makes links of any kind and takes off any link
//     at or under it. Any link may make view links to what it reaches: they hang from it and go
//     when it goes. A top folder keeps at least one owner link.
//   - Every save is a new version and the old ones are kept. A save names the version it was made
//     from, and is refused when someone saved since (409).
//   - The bin: a folder or file in it is kept for 30 days and can be taken out, then it is gone.
//   - A top folder is made only with a ticket, which a signed-in person of the host gets (the host
//     says who is signed in: `identify`). Everything under it counts for that person, up to a
//     quota. Inside, everything goes by link.
//   - A signed-in person's places: the links they keep, so that every browser they sign in from
//     has their folders. These the store CAN read (the owner chose that over a passphrase, for
//     signing in anywhere and having everything there): whoever holds the store's files can open
//     what those links open. Links nobody put in a keyring stay as above, out of its reach.
//
// This file has no server of its own. A host gives it:
//   handle(req, res, op)   an HTTP request for {base}/store/<op> (req.body: parsed JSON, or absent)
// bridge/server.js is a small stand-alone host; an Express app mounts the same.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const VERSION = '0.2.1';
const MB = 1024 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const SEALED_RE = /^[A-Za-z0-9_-]{24,}$/;
const OWNER_RE = /^[A-Za-z0-9_-]{1,64}$/;
const RANK = { view: 0, edit: 1, owner: 2 };
const ADDRESS_RE = /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}(\/[A-Za-z0-9_-]{22})?$/;
/** What a folder or a file counts for, besides the bytes of its versions. */
const NODE_BYTES = 4096;

class Refusal extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
const refuse = (status, message, extra) => {
  throw new Refusal(status, message, extra);
};
const sha = (text) => crypto.createHash('sha256').update(text).digest('base64url');

/**
 * @param {object} options
 * @param {string} options.dir                 where it keeps everything (made if missing)
 * @param {(req) => string | null} [options.identify]  who is signed in, for tickets: an id of 1 to 64 URL-safe characters
 * @param {string[]} [options.origins]         pages that may call it from a browser (their Origin header)
 * @param {boolean} [options.allowLocalOrigins] also http://localhost:* and http://127.0.0.1:*
 */
function createStore(options = {}) {
  const opt = {
    origins: ['https://corecad.vibedit.app', 'https://h0bb3.github.io'],
    allowLocalOrigins: false,
    identify: () => null,
    maxBytesPerOwner: 200 * MB,
    maxNodesPerOwner: 5000,
    maxRootsPerOwner: 20,
    maxFileBytes: 16 * MB,
    maxSealed: 4096,
    maxLinks: 1000, // a linked import makes one on its file: a library file may be imported often
    maxChildren: 2000,
    maxDepth: 32,
    maxTickets: 5,
    maxPlaces: 1000,
    ticketMs: 10 * 60_000,
    binMs: 30 * 86_400_000,
    sweepMs: 6 * 3_600_000,
    now: () => Date.now(),
    ...options,
  };
  if (!opt.dir) throw Error('The store needs a directory.');
  const dirs = { nodes: path.join(opt.dir, 'nodes'), blobs: path.join(opt.dir, 'blobs'), owners: path.join(opt.dir, 'owners'), places: path.join(opt.dir, 'places') };
  for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });

  /** ticket -> { owner, until } */
  const tickets = new Map();
  const time = () => new Date(opt.now()).toISOString();

  // ------------------------------------------------------------------ on disk
  function writeAtomic(file, data) {
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  }
  const nodeFile = (id) => path.join(dirs.nodes, id + '.json');
  function load(id) {
    if (!ID_RE.test(id ?? '')) return null;
    try {
      return JSON.parse(fs.readFileSync(nodeFile(id), 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  }
  const put = (n) => writeAtomic(nodeFile(n.id), JSON.stringify(n));
  const blobFile = (id, n) => path.join(dirs.blobs, id, n + '.bin');
  const ownerFile = (owner) => path.join(dirs.owners, owner + '.json');
  function account(owner) {
    try {
      return JSON.parse(fs.readFileSync(ownerFile(owner), 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return { roots: [], bytes: 0, nodes: 0 };
      throw e;
    }
  }
  const keepAccount = (owner, a) => writeAtomic(ownerFile(owner), JSON.stringify(a));
  const placesFile = (owner) => path.join(dirs.places, owner + '.json');
  function placesOf(owner) {
    try {
      return JSON.parse(fs.readFileSync(placesFile(owner), 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
  }
  const keepPlaces = (owner, list) => writeAtomic(placesFile(owner), JSON.stringify(list));
  /** A place as a page sends it: the link, and what the page last read of it (its name, kind and access). */
  function placeEntry(x) {
    if (!x || typeof x !== 'object' || !ADDRESS_RE.test(x.address ?? '')) refuse(400, 'A place is { address, name, kind, access }, its address a link as CoreCAD writes it.');
    if (!['folder', 'file'].includes(x.kind)) refuse(400, '"kind" is "folder" or "file".');
    if (!(x.access in RANK)) refuse(400, '"access" is "view", "edit" or "owner".');
    const name = String(x.name ?? '');
    if (name.length > 200) refuse(400, 'A name has 200 characters at most.');
    return { address: x.address, name, kind: x.kind, access: x.access };
  }
  const ownerOf = (n) => (n.parent === null ? n.owner : load(n.root)?.owner);
  function room(owner, bytes, nodes = 0) {
    const a = account(owner);
    if (a.nodes + nodes > opt.maxNodesPerOwner) refuse(507, `The owner of this top folder has ${a.nodes} folders and files, the most there may be.`);
    if (a.bytes + bytes > opt.maxBytesPerOwner)
      refuse(507, `There is no room: the owner of this top folder uses ${(a.bytes / MB).toFixed(1)} MB of ${(opt.maxBytesPerOwner / MB).toFixed(0)} MB. Things in the bin count until they are gone.`);
    return a;
  }

  // ------------------------------------------------------------------ who may
  function access(b) {
    if (!ID_RE.test(b.link ?? '') || !TOKEN_RE.test(b.token ?? '')) refuse(400, 'Give "link" and "token" as CoreCAD makes them.');
    const at = load(b.link),
      h = sha(b.token),
      entry = at?.links.find((l) => l.h === h);
    if (!entry) refuse(404, 'This link opens nothing: it was never made, or it has been taken off, or what it opened is gone.');
    return { at, entry, h };
  }
  /** The folders from the link's own down to `id`, which must be at or under it. */
  function reach(a, id) {
    if (!ID_RE.test(id ?? '')) refuse(400, 'Give "node": the id of a folder or file.');
    const chain = [];
    for (let n = id === a.at.id ? a.at : load(id); n; n = n.parent && chain.length <= opt.maxDepth ? load(n.parent) : null) {
      chain.unshift(n);
      if (n.id === a.at.id) return chain;
    }
    refuse(404, 'That is not there, or not under this link.');
  }
  function need(a, kind) {
    if (RANK[a.entry.kind] >= RANK[kind]) return;
    refuse(403, kind === 'edit' ? 'This link is for looking only: it cannot change anything.' : 'Only an owner link can do that.');
  }
  /** Whether it, or a folder above it, is in the bin. */
  function binned(n) {
    for (let q = n, i = 0; q && i <= opt.maxDepth + 1; q = q.parent ? load(q.parent) : null, i++) if (q.deleted) return true;
    return false;
  }
  const depthOf = (n) => {
    let d = 0;
    for (let q = n; q?.parent && d <= opt.maxDepth; q = load(q.parent)) d++;
    return d;
  };
  const sealed = (v, what, optional = false) => {
    if (optional && (v === undefined || v === null)) return null;
    if (typeof v !== 'string' || !SEALED_RE.test(v) || v.length > opt.maxSealed) refuse(400, `"${what}" is not sealed as CoreCAD seals it.`);
    return v;
  };
  function linkEntry(x, kind, via) {
    if (!x || typeof x !== 'object') refuse(400, 'Give the link to add.');
    if (!TOKEN_RE.test(x.h ?? '')) refuse(400, 'A link is given by the hash of its token.');
    return { h: x.h, kind, wrap: sealed(x.wrap, 'wrap'), note: sealed(x.note, 'note', true), created: time(), via };
  }

  // ------------------------------------------------------------------ taking away for good
  function subtree(n) {
    const out = [n];
    for (let i = 0; i < out.length; i++) for (const c of out[i].children ?? []) {
      const k = load(c);
      if (k) out.push(k);
    }
    return out;
  }
  function purge(n) {
    const all = subtree(n),
      owner = ownerOf(n);
    let bytes = 0;
    for (const k of all) {
      bytes += NODE_BYTES + (k.versions ?? []).reduce((s, v) => s + v.size, 0);
      fs.rmSync(path.join(dirs.blobs, k.id), { recursive: true, force: true });
      fs.rmSync(nodeFile(k.id), { force: true });
    }
    if (n.parent) {
      const p = load(n.parent);
      if (p) put({ ...p, children: p.children.filter((c) => c !== n.id) });
    }
    if (owner && OWNER_RE.test(owner)) {
      const a = account(owner);
      keepAccount(owner, { roots: a.roots.filter((r) => r !== n.id), bytes: Math.max(0, a.bytes - bytes), nodes: Math.max(0, a.nodes - all.length) });
    }
    return { nodes: all.length, bytes };
  }
  /** What has been in the bin longer than binMs goes. */
  function sweep() {
    const now = opt.now();
    let gone = 0;
    for (const f of fs.readdirSync(dirs.nodes)) {
      if (!f.endsWith('.json')) continue;
      const n = load(f.slice(0, -5));
      if (n?.deleted && now - Date.parse(n.deleted) > opt.binMs) gone += purge(n).nodes;
    }
    return gone;
  }
  const sweeper = setInterval(() => {
    try {
      sweep();
    } catch (e) {
      console.error('corecad store: the bin could not be emptied:', e.message);
    }
  }, opt.sweepMs);
  sweeper.unref?.();

  // ------------------------------------------------------------------ what it does
  const ops = {
    /** A ticket for one top folder, for the person who is signed in. */
    ticket(b, req) {
      const owner = signedIn(req),
        a = account(owner),
        now = opt.now();
      for (const [t, x] of tickets) if (x.until < now) tickets.delete(t);
      if (a.roots.length >= opt.maxRootsPerOwner) refuse(403, `You have ${a.roots.length} top folders, the most there may be.`);
      if ([...tickets.values()].filter((x) => x.owner === owner).length >= opt.maxTickets) refuse(429, 'You have tickets that are not used yet: use one, or wait ten minutes.');
      const ticket = crypto.randomBytes(16).toString('base64url');
      tickets.set(ticket, { owner, until: now + opt.ticketMs });
      return { ticket, expires: new Date(now + opt.ticketMs).toISOString(), ...usage(owner, a) };
    },
    /** The signed-in person's top folders, and how much they use. */
    mine(b, req) {
      const owner = signedIn(req),
        a = account(owner);
      return {
        ...usage(owner, a),
        roots: a.roots.map(load).filter(Boolean).map((r) => {
          const all = subtree(r);
          return { id: r.id, created: r.created, modified: r.modified, deleted: r.deleted ?? null, nodes: all.length, bytes: all.reduce((s, k) => s + (k.versions ?? []).reduce((t, v) => t + v.size, 0), 0) };
        }),
      };
    },
    /** A top folder of the signed-in person, and everything in it, taken away for good. */
    'mine-delete'(b, req) {
      const owner = signedIn(req),
        r = load(b.id);
      if (!r || r.parent !== null || r.owner !== owner) refuse(404, 'You have no top folder with that id.');
      const kept = placesOf(owner),
        left = kept.filter((x) => !x.address.startsWith(r.id + '.'));
      if (left.length !== kept.length) keepPlaces(owner, left);
      return { deleted: purge(r) };
    },
    /** The signed-in person's places (the links they keep), and how much they use. */
    places(b, req) {
      const owner = signedIn(req);
      return { places: placesOf(owner), ...usage(owner) };
    },
    /** Places added to the signed-in person's, or brought up to date (by address). */
    'places-add'(b, req) {
      const owner = signedIn(req);
      if (!Array.isArray(b.places) || !b.places.length || b.places.length > 100) refuse(400, 'Give "places": 1 to 100 of { address, name, kind, access }.');
      const add = b.places.map(placeEntry),
        list = placesOf(owner),
        now = time();
      for (const x of add) {
        const i = list.findIndex((y) => y.address === x.address);
        if (i >= 0) list[i] = { ...list[i], ...x };
        else list.push({ ...x, added: now });
      }
      if (list.length > opt.maxPlaces) refuse(507, `A person keeps ${opt.maxPlaces} places at most: forget some first.`);
      keepPlaces(owner, list);
      return { places: list };
    },
    /** A place forgotten: the link still opens what it opens, wherever else it is kept. */
    'places-remove'(b, req) {
      const owner = signedIn(req),
        list = placesOf(owner),
        left = list.filter((x) => x.address !== b.address);
      if (left.length === list.length) refuse(404, 'There is no such place among yours.');
      keepPlaces(owner, left);
      return { places: left };
    },
    root(b) {
      const t = typeof b.ticket === 'string' ? tickets.get(b.ticket) : null;
      if (!t || t.until < opt.now()) refuse(403, 'This ticket is not valid (it was used, or is older than ten minutes): get a new one at vibedit.app/CoreCAD/folders.');
      const id = b.node?.id;
      if (!ID_RE.test(id ?? '')) refuse(400, 'Give the new folder\'s "id": 22 URL-safe characters.');
      if (load(id)) refuse(409, 'That id is taken.');
      const a = room(t.owner, NODE_BYTES, 1);
      if (a.roots.length >= opt.maxRootsPerOwner) refuse(403, `This person has ${a.roots.length} top folders, the most there may be.`);
      tickets.delete(b.ticket);
      const now = time();
      put({ id, kind: 'folder', parent: null, root: id, owner: t.owner, created: now, modified: now, name: sealed(b.node.name, 'name'), wrap: null, links: [linkEntry(b.link, 'owner', null)], children: [], deleted: null });
      keepAccount(t.owner, { roots: [...a.roots, id], bytes: a.bytes + NODE_BYTES, nodes: a.nodes + 1 });
      return { id };
    },
    node(b) {
      const a = access(b),
        chain = reach(a, b.node),
        n = chain.at(-1),
        out = {
          access: a.entry.kind,
          link: { id: a.h.slice(0, 12), wrap: a.entry.wrap },
          path: chain.map((k, i) => ({ id: k.id, kind: k.kind, name: k.name, wrap: i ? k.wrap : null, deleted: k.deleted ?? null })),
          node: { id: n.id, kind: n.kind, created: n.created, modified: n.modified, deleted: n.deleted ?? null, binned: binned(n) },
        };
      if (n.kind === 'folder')
        out.node.children = n.children.map(load).filter(Boolean).map((c) => ({
          id: c.id,
          kind: c.kind,
          name: c.name,
          wrap: c.wrap,
          modified: c.modified,
          deleted: c.deleted ?? null,
          ...(c.kind === 'file' ? { version: c.versions.at(-1)?.n ?? 0 } : {}),
        }));
      else out.node.versions = n.versions;
      // the links on it: all of them for an owner, else the ones this link made (and itself)
      const shown = a.entry.kind === 'owner' ? n.links : n.links.filter((l) => l.via === a.h || l.h === a.h);
      out.node.links = shown.map((l) => ({ id: l.h.slice(0, 12), kind: l.kind, note: l.note, created: l.created, ...(l.h === a.h ? { mine: true } : {}) }));
      return out;
    },
    read(b, req, res) {
      const a = access(b),
        n = reach(a, b.node).at(-1);
      if (n.kind !== 'file') refuse(400, 'That is a folder.');
      const v = n.versions.find((x) => x.n === b.version);
      if (!v) refuse(404, `There is no version ${b.version}.`);
      const bytes = fs.readFileSync(blobFile(n.id, v.n));
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length, 'Cache-Control': 'no-store', ...cors(req.headers.origin) });
      res.end(bytes);
      return undefined;
    },
    create(b) {
      const a = access(b);
      need(a, 'edit');
      const p = reach(a, b.parent).at(-1),
        x = b.node ?? {};
      if (p.kind !== 'folder') refuse(400, 'Things go in a folder, not in a file.');
      if (binned(p)) refuse(409, 'That folder is in the bin: take it out first.');
      if (!ID_RE.test(x.id ?? '')) refuse(400, 'Give the new "id": 22 URL-safe characters.');
      if (!['folder', 'file'].includes(x.kind)) refuse(400, '"kind" is "folder" or "file".');
      if (load(x.id)) refuse(409, 'That id is taken.');
      if (p.children.length >= opt.maxChildren) refuse(507, `A folder holds ${opt.maxChildren} things at most.`);
      if (depthOf(p) + 1 > opt.maxDepth) refuse(400, `Folders go ${opt.maxDepth} deep at most.`);
      const owner = ownerOf(p),
        acc = room(owner, NODE_BYTES, 1),
        now = time();
      put({
        id: x.id,
        kind: x.kind,
        parent: p.id,
        root: p.root,
        created: now,
        modified: now,
        name: sealed(x.name, 'name'),
        wrap: sealed(x.wrap, 'wrap'),
        links: [],
        ...(x.kind === 'folder' ? { children: [] } : { versions: [] }),
        deleted: null,
      });
      put({ ...p, children: [...p.children, x.id], modified: now });
      keepAccount(owner, { ...acc, bytes: acc.bytes + NODE_BYTES, nodes: acc.nodes + 1 });
      return { id: x.id };
    },
    save(b, req, res, bytes) {
      const a = access(b);
      need(a, 'edit');
      const n = reach(a, b.node).at(-1);
      if (n.kind !== 'file') refuse(400, 'A folder has no versions: save a file in it.');
      if (binned(n)) refuse(409, 'That file is in the bin: take it out first.');
      const newest = n.versions.at(-1)?.n ?? 0;
      if (b.base !== newest) refuse(409, `Someone saved a newer version (${newest}) since version ${b.base} was opened.`, { version: newest });
      if (!bytes || !bytes.length) refuse(400, 'There is nothing to save.');
      const owner = ownerOf(n),
        acc = room(owner, bytes.length),
        v = { n: newest + 1, size: bytes.length, time: time() };
      fs.mkdirSync(path.join(dirs.blobs, n.id), { recursive: true });
      writeAtomic(blobFile(n.id, v.n), bytes);
      put({ ...n, versions: [...n.versions, v], modified: v.time });
      keepAccount(owner, { ...acc, bytes: acc.bytes + bytes.length });
      return { version: v.n };
    },
    rename(b) {
      const a = access(b);
      need(a, 'edit');
      const n = reach(a, b.node).at(-1);
      put({ ...n, name: sealed(b.name, 'name'), modified: time() });
      return { ok: true };
    },
    delete(b) {
      const a = access(b);
      need(a, 'edit');
      if (typeof b.deleted !== 'boolean') refuse(400, '"deleted" is true (into the bin) or false (out of it).');
      const n = reach(a, b.node).at(-1);
      put({ ...n, deleted: b.deleted ? time() : null });
      return { deleted: b.deleted };
    },
    'link-add'(b) {
      const a = access(b),
        n = reach(a, b.node).at(-1),
        owner = a.entry.kind === 'owner',
        kind = b.add?.kind;
      if (!(kind in RANK)) refuse(400, 'A link is "view", "edit" or "owner".');
      if (!owner && kind !== 'view') refuse(403, 'Only an owner link makes edit and owner links. Any link makes view links.');
      if (n.links.length >= opt.maxLinks) refuse(507, `Something has ${opt.maxLinks} links at most: take one off first.`);
      const e = linkEntry(b.add, kind, owner ? null : a.h);
      if (n.links.some((l) => l.h === e.h)) refuse(409, 'That link is there already.');
      put({ ...n, links: [...n.links, e] });
      return { id: e.h.slice(0, 12) };
    },
    'link-remove'(b) {
      const a = access(b),
        n = reach(a, b.node).at(-1),
        id = String(b.id ?? '');
      const l = id.length >= 8 ? n.links.find((x) => x.h.startsWith(id)) : null;
      if (!l) refuse(404, 'There is no such link on it.');
      if (!(a.entry.kind === 'owner' || l.via === a.h || l.h === a.h)) refuse(403, 'Only an owner link, or the link that made it, takes a link off.');
      if (n.parent === null && l.kind === 'owner' && n.links.filter((x) => x.kind === 'owner').length < 2) refuse(409, 'A top folder keeps one owner link at least: make another first.');
      // it goes, and the view links that hang from it (or from those), wherever they are under it
      const gone = new Set([l.h]),
        nodes = subtree(n);
      for (let more = true; more; ) {
        more = false;
        for (const k of nodes)
          for (const x of k.links)
            if (!gone.has(x.h) && x.via && gone.has(x.via)) {
              gone.add(x.h);
              more = true;
            }
      }
      for (const k of nodes) {
        const keep = k.links.filter((x) => !gone.has(x.h));
        if (keep.length !== k.links.length) put({ ...k, links: keep });
      }
      return { removed: gone.size };
    },
  };

  function signedIn(req) {
    const who = opt.identify(req);
    if (!who || !OWNER_RE.test(String(who))) refuse(401, 'Sign in first (vibedit.app/login): top folders are made by people who are signed in.');
    return String(who);
  }
  function usage(owner, a = account(owner)) {
    return { used: a.bytes, quota: opt.maxBytesPerOwner, topFolders: a.roots.length, maxTopFolders: opt.maxRootsPerOwner };
  }

  // ------------------------------------------------------------------ HTTP
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
  const allowed = (origin) => opt.origins.includes(origin) || (opt.allowLocalOrigins && local.test(origin));
  function reply(res, status, body, origin) {
    if (res.writableEnded) return;
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(origin) });
    res.end(JSON.stringify(body));
  }
  const cors = (origin) => (origin && allowed(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {});
  function readBody(req, limit) {
    // The host's own parser has read it already: waiting for its end would be for ever.
    if (req.readableEnded) refuse(415, 'A save is sent as application/octet-stream.');
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > limit) {
          reject(new Refusal(413, 'That is too big.'));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  async function handle(req, res, op = '') {
    const origin = req.headers.origin;
    if (origin && !allowed(origin)) return reply(res, 403, { error: 'This page may not use the CoreCAD store.' });
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...cors(origin), 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '600' });
      return res.end();
    }
    try {
      if (!op) {
        if (req.method !== 'GET') refuse(405, 'GET this, or POST to one of its operations.');
        return reply(res, 200, { store: 'corecad', version: VERSION, quota: opt.maxBytesPerOwner, maxFile: opt.maxFileBytes, folders: 'https://vibedit.app/CoreCAD/folders' }, origin);
      }
      if (!Object.hasOwn(ops, op)) refuse(404, 'There is no such operation.');
      if (req.method !== 'POST') refuse(405, 'POST to it.');
      let body = req.body,
        bytes = null;
      if (op === 'save') {
        const raw = Buffer.isBuffer(body) ? body : await readBody(req, opt.maxFileBytes + 64 * 1024),
          cut = raw.indexOf(10);
        if (cut < 0 || cut > 4096) refuse(400, 'A save is a line of JSON and then the sealed bytes.');
        try {
          body = JSON.parse(raw.subarray(0, cut).toString('utf8'));
        } catch {
          refuse(400, 'A save is a line of JSON and then the sealed bytes.');
        }
        bytes = raw.subarray(cut + 1);
        if (bytes.length > opt.maxFileBytes) refuse(413, `A version is ${opt.maxFileBytes / MB} MB at most.`);
      } else if (!body || typeof body !== 'object' || Buffer.isBuffer(body)) {
        const raw = Buffer.isBuffer(body) ? body : await readBody(req, 256 * 1024);
        try {
          body = JSON.parse(raw.toString('utf8') || '{}');
        } catch {
          refuse(400, 'The body is not JSON.');
        }
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) refuse(400, 'The body is a JSON object.');
      const out = ops[op](body, req, res, bytes);
      if (out !== undefined) reply(res, 200, out, origin);
    } catch (e) {
      if (e instanceof Refusal) return reply(res, e.status, { error: e.message, ...e.extra }, origin);
      console.error('corecad store:', e);
      reply(res, 500, { error: 'The store failed to do that.' }, origin);
    }
  }

  return { handle, sweep, version: VERSION, close: () => clearInterval(sweeper) };
}

module.exports = { createStore, VERSION };
