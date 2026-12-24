// The CoreCAD bridge: lets an MCP client (Claude) work in a CoreCAD browser tab.
//
//   Claude  --MCP over HTTPS-->  this relay  <--WebSocket--  the CoreCAD tab
//
// A browser tab cannot be an MCP server: nothing can connect to it. So the tab
// connects OUT to this relay and names a code; the MCP client connects to the
// address that ends in the same code; the relay passes tool calls to the tab and
// the answers back. The relay knows nothing about CAD: the tab says which tools
// it has, and the relay hands them on.
//
// The code is the key. It is made in the browser from 144 random bits, and anyone
// who has it can use that tab's tools while the tab is connected (they can read
// and change the CAD model open in it; they cannot do anything else in the
// browser). It is never written to disk here and not logged.
//
// A signed-in person also reaches their kept projects without a code (t551): a socket whose first message
// is `owner` (with their sign-in, from an allowed page, like a tab's hello) lists them by an id that is not
// the code (`copies`), hands one over (`copy`: its packed project, to download or open), or deletes it
// (`deleted`). Only the identity that kept a project sees or touches it. And a kept project's address RESTS
// after `dormantAfterMs` without a tab or a call: the MCP address then refuses work in the cloud until the
// tab connects again, and the project stays for its owner. Nothing is deleted by time.
//
// A tab may also be WATCHED: another page (a headset, a phone) connects with the same code
// and says `watch`. What the tab shows goes to its viewers, and what a viewer points at goes
// to the tab. The relay does not read either: it only passes them on. A viewer has no tools.
//
// THE CLOUD (options.cloud, bridge/cloud/pool.js), for people signed in (options.identify, the host's: the
// tab sends its sign-in as `auth` in its hello). Such a tab sends its project (packed: gzip, base64) with
// each answer and after each change by hand. When the tab is away (it is closed, or does not say `took`
// within a few seconds of a call: asleep, or frozen in the background on a phone), the calls go to a cloud
// tab, CoreCAD's own code on the project as the tab last sent it. When the tab is there again it gets the
// project as the cloud left it. A tab that asks (`took` with `ask`, a page since relay 0.6.2) runs a call only
// when the relay answers `go`; `gone` says the cloud has it, or it is over, so a tab that thaws with a call it
// read too late does not do it a second time (t608). The host keeps projects and private exports unencrypted
// under keepDir, keyed by the SHA-256 of the code. A resting address retains its copy.
// The tab queues forget until the relay confirms removal. The relay sees links sent
// through MCP. While away, the sharing client runs here and sees the model before encryption.
//
// OTHER PAGES. The relay knows nothing about CAD, so it carries other tools that live in a browser tab too: Vesper,
// a molecular model kit, at vibedit.app/Vesper (options.product and the ones after it; the host makes a relay for
// each, with nothing in common). They have no cloud and no kept projects.
//
// This file has no server of its own. A host gives it:
//   acceptBrowser(ws, req)        an accepted WebSocket (the `ws` package) and its upgrade request
//   handleMcp(req, res, code)     an HTTP request (req.body: the parsed JSON, or absent) for /mcp/<code>
// bridge/server.js is a small stand-alone host; an Express app mounts the same two.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const zlib = require('node:zlib');

if (typeof globalThis.crypto === 'undefined' || typeof globalThis.crypto.randomUUID !== 'function') {
  globalThis.crypto = require('node:crypto').webcrypto; // the SDK's transport expects it
}
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');

const VERSION = '0.6.4';
/** A code: 20 to 64 URL-safe characters. Short codes are refused: they could be guessed. */
const CODE_RE = /^[A-Za-z0-9_-]{20,64}$/;
const TOOL_NAME_RE = /^[a-z][a-z0-9_]{0,63}$/;
// Only text is a code or a name. String() of an object from a message throws when its `toString` is not a function.
const isCode = (code) => typeof code === 'string' && CODE_RE.test(code);

const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });

/**
 * @param {object} [options]
 * @param {string[]} [options.origins]       pages that may connect as a tab (their Origin header)
 * @param {boolean} [options.allowLocalOrigins]  also http://localhost:* and http://127.0.0.1:* (development, tests)
 * @param {string} [options.homepage]        where a person opens CoreCAD (used in messages)
 * @param {string} [options.product]         the name of the page whose tabs connect here, in messages; in lower case
 *   also the server's name and the start of its status tool's
 * @param {string} [options.about]           what it is: "a CAD program"
 * @param {string} [options.firstTool]       the tool an agent starts with: the one that reads what is open
 * @param {boolean} [options.shareTools]     whether an address without a tab lists the tools of the tab that said hello
 *   last, whoever's it was; false: only those that a tab with the same code had (while the relay runs)
 * @param {number} [options.maxToolBytes]    the largest list of tools a tab may have, as JSON (0: only the message's own
 *   limit). Give one with `shareTools: false`, which keeps lists after their tabs have gone
 * @param {number} [options.callTimeoutMs]   how long a tab may take to answer a call
 * @param {number} [options.maxMessageBytes] largest message a tab may send
 * @param {number} [options.maxRooms]        how many tabs may be connected at once
 * @param {number} [options.maxViewers]      how many viewers one code may have
 * @param {number} [options.maxViewersTotal] how many viewers there may be in all
 * @param {number} [options.maxViewerMessageBytes] largest message a viewer may send
 * @param {{ run: (code: string, doc: string, name: string, args: object) => Promise<object>, forget: (code: string) => void, close?: () => void } | null} [options.cloud]
 *   where calls go while a tab is away (bridge/cloud/pool.js); none: they fail as without it
 * @param {(token: string) => string | null} [options.identify]  who a sign-in is (an id), or null; the cloud stands in
 *   only for a tab that is signed in (none: for no tab)
 * @param {string} [options.keepDir]          where kept projects are written, to outlast a restart (none: memory only)
 * @param {number} [options.maxKeptPerIdentity]       projects one person may have kept
 * @param {number} [options.maxKeptBytesPerIdentity]  and how much they may take
 * @param {number} [options.tookMs]          a tab that takes part must say `took` this soon after a call
 * @param {number} [options.hiddenAnswerMs]  a hidden tab that took a call must answer it this soon
 * @param {number} [options.maxKept]         how many projects may be kept
 * @param {number} [options.maxKeptBytes]    how much they may take in all
 * @param {number} [options.dormantAfterMs]  a kept project's address rests after this long without a tab or a call
 *   (0: never); the project stays
 * @param {number} [options.maxDeleted]      how many addresses whose copy its owner deleted are remembered (t604)
 * @param {number} [options.maxDeletesPerHour] how many copies one person may delete in an hour (in memory only)
 */
function createRelay(options = {}) {
  const opt = {
    // its own address, and the one it had: browsers that have not moved their work yet still connect from there
    origins: ['https://corecad.vibedit.app', 'https://h0bb3.github.io'],
    allowLocalOrigins: false,
    homepage: 'https://corecad.vibedit.app/',
    product: 'CoreCAD',
    about: 'a CAD program',
    firstTool: 'get_state',
    shareTools: true,
    maxToolBytes: 0,
    callTimeoutMs: 90_000, // under the 100 s after which a proxy such as Cloudflare gives up on a request
    helloTimeoutMs: 10_000,
    pingMs: 30_000,
    maxMessageBytes: 8 * 1024 * 1024,
    maxRooms: 200,
    maxPending: 8,
    maxTools: 128, // 64 before 0.3.0: CoreCAD has 64 commands with its shared folders
    maxViewers: 4,
    maxViewersTotal: 400,
    maxViewerMessageBytes: 64 * 1024,
    cloud: null,
    tookMs: 8_000,
    hiddenAnswerMs: 30_000,
    maxKept: 500,
    maxKeptBytes: 128 * 1024 * 1024,
    identify: null,
    keepDir: null,
    maxKeptPerIdentity: 10,
    maxKeptBytesPerIdentity: 32 * 1024 * 1024,
    dormantAfterMs: 30 * 24 * 3600 * 1000,
    usedWriteMs: 3600_000, // how often a use alone is written to disk
    maxDeleted: 20_000,
    maxDeletesPerHour: 60, // so that no one person can push the others' marks out (maxDeleted)
    ...options,
  };
  const NAME = opt.product,
    ID = NAME.toLowerCase();
  /** code -> { code, ws, tools, instructions, pending: Map, seq, alive, since } */
  const rooms = new Map();
  /** code -> Set of { ws, id, code, alive }: who watches the tab with this code. They wait when no tab is there. */
  const watchers = new Map();
  let viewerSeq = 0,
    viewerCount = 0;
  const watching = (code) => [...(watchers.get(code) ?? [])];
  // What tools/list answers while no tab is connected: the tools of the last tab that said hello.
  let knownTools = [];
  /** Without `shareTools`: key -> the tools a tab with that code had, as JSON (parsed they take many times the room), the
   *  latest last, at most maxRooms of them. */
  const ownTools = new Map();
  // ---- the cloud: the projects of signed-in tabs, for a cloud tab to work on while the tab is away
  const cloudOffered = !!(opt.cloud && opt.identify);
  /** Where a code's project is kept: the SHA-256 of the code, so that no code is written to disk. */
  const keyOf = (code) => createHash('sha256').update(String(code)).digest('hex');
  /** key -> { doc (packed, as the tab sent it), identity, epoch (handovers so far), fresh (the cloud changed it since the
   *  tab last had it), at, connected, busy, queue, calls, noted, tools, instructions } */
  const kept = new Map();
  let keptBytes = 0;
  const CLOUD_NOTE =
    'Note: the CoreCAD tab is away (closed, asleep or in the background), so this and the commands after it run in the cloud tab, on the same project. There is no live selection. Downloads return private file IDs; the person gets the work when they open it again.';
  /** This tab hands over to the cloud: the relay has one, the tab's person is signed in, and its project is kept. */
  const handsOver = (room) => !!opt.cloud && !!room.cloud && !!kept.get(room.key)?.doc;
  const blank = () => ({ doc: '', identity: null, epoch: 0, fresh: false, at: Date.now(), connected: false, busy: 0, queue: Promise.resolve(), calls: 0, noted: false, tools: [], instructions: '' });
  // Never evict another project to make room. Replace the file before publishing a change in memory.
  const fileOf = (key) => path.join(opt.keepDir, key + '.json');
  const blocked = new Set();
  function atomic(file, bytes) {
    fs.mkdirSync(opt.keepDir, { recursive: true, mode: 0o700 });
    const tmp = file + '.tmp';
    const fd = fs.openSync(tmp, 'w', 0o600);
    try {
      fs.writeFileSync(fd, bytes);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
  }
  /** What is written for a kept project: v1, with its name (as the tab gave it) and `used` (when a tab or a call
   *  last used it: a record without it is from before resting addresses, and starts counting at the restart). */
  const record = ({ doc, identity, epoch, fresh, base, calls, at, tools, instructions, opened, scene, files, name }) =>
    JSON.stringify({ v: 1, doc, identity, epoch, fresh, base, calls, at, used: at, tools, instructions, opened, scene, files, name });
  /** A use of a kept project (a call, its tab going): when it was, also on disk now and then, so that a restart
   *  does not make a used address rest. Not a write of the project: no quota is asked. */
  function used(key, k, now = false) {
    k.at = Date.now();
    if (!opt.keepDir || kept.get(key) !== k || (!now && k.at - (k.atWritten ?? 0) < opt.usedWriteMs)) return;
    try {
      atomic(fileOf(key), record(k));
      k.atWritten = k.at;
    } catch {
      /* the time is a hint; the project itself is safe */
    }
  }
  function save(key, k, changes) {
    const next = { ...k, ...changes, at: Date.now() };
    const { doc, identity } = next;
    const delta = doc.length - k.doc.length;
    const mine = [...kept.values()].filter((p) => p.identity === identity);
    if (!doc || doc.length >= 6e6 || (!kept.has(key) && (mine.length >= opt.maxKeptPerIdentity || kept.size >= opt.maxKept)) ||
        (delta > 0 && (keptBytes + delta > opt.maxKeptBytes || mine.reduce((n, p) => n + p.doc.length, delta) > opt.maxKeptBytesPerIdentity)))
      throw Error('Cloud storage is full or the project is too large. The previous copy is safe.');
    if (opt.keepDir) atomic(fileOf(key), record(next));
    next.atWritten = next.at;
    keptBytes += delta;
    Object.assign(k, next);
    kept.set(key, k);
  }
  function forget(key) {
    const k = kept.get(key);
    if (!k) return;
    // its exports first, then the project, before it is said to be gone: a deletion that stops halfway (an error, a
    // crash) leaves the project, so it is not done, and the next forget or delete finishes it
    if (opt.keepDir) {
      for (const id of Object.keys(k.files ?? {})) fs.rmSync(attachment(key, id), { force: true });
      fs.rmSync(fileOf(key), { force: true });
    }
    kept.delete(key);
    keptBytes -= k.doc.length;
    opt.cloud?.forget?.(key);
  }
  // Addresses whose copy its owner deleted (Your cloud copies, t604): a tab that still has the code (asleep or offline
  // then, or a page from before 0.6.0, which keeps it) would otherwise send its project again and make the copy anew.
  // Such a hello is refused (`deleted`, 4410) instead. Only the key is written (<key>.deleted, empty): neither the code
  // nor the person. The oldest go past `maxDeleted`, so that what is remembered stays bounded: a tab that comes back
  // with an address older than that is a tab with a new copy again, as before 0.6.1.
  const deleted = new Map(); // key -> when, oldest first
  const deletedFile = (key) => path.join(opt.keepDir, key + '.deleted');
  const DELETED = `No CoreCAD tab is connected to this address: its owner deleted it, with its cloud copy. A new address is under Connect in CoreCAD.`;
  /** Before an owner's delete: the mark, so that what goes is never made again. */
  function markDeleted(key) {
    if (opt.keepDir) atomic(deletedFile(key), '');
    deleted.delete(key);
    deleted.set(key, Date.now());
  }
  // A mark on disk is always one in memory too: its file goes first, and when it cannot go the mark stays, so that the
  // address is refused now as it would be after a restart (whose start finishes such a delete, below).
  function unmarkDeleted(key) {
    try {
      if (opt.keepDir) fs.rmSync(deletedFile(key), { force: true });
      deleted.delete(key);
    } catch {
      /* the mark stays: the address is refused, and deleting the copy again finishes it */
    }
  }
  /** After it: the oldest marks past maxDeleted go. */
  function boundDeleted() {
    for (const [old] of deleted) {
      if (deleted.size <= opt.maxDeleted) break;
      try {
        if (opt.keepDir) fs.rmSync(deletedFile(old), { force: true });
      } catch {
        break; // kept, in memory as on disk: tried again after the next delete
      }
      deleted.delete(old);
    }
  }
  if (opt.keepDir && fs.existsSync(opt.keepDir)) {
    const files = fs.readdirSync(opt.keepDir, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.name);
    for (const [key, at] of files
      .filter((f) => /^[0-9a-f]{64}\.deleted$/.test(f))
      .map((f) => [f.slice(0, 64), fs.statSync(path.join(opt.keepDir, f)).mtimeMs])
      .sort((a, b) => a[1] - b[1]))
      deleted.set(key, at);
    // A delete that stopped after its mark (a crash, a backup put back): it is finished now, before anything is read in,
    // with or without the cloud, so that a copy is never both refused as deleted and still there.
    for (const f of files)
      if (/^[0-9a-f]{64}(\.json|-[0-9a-f]{48}\.bin)$/.test(f) && deleted.has(f.slice(0, 64)))
        try {
          fs.rmSync(path.join(opt.keepDir, f), { force: true });
        } catch {
          blocked.add(f.slice(0, 64)); // the host runs on; the copy is out of reach until it can be removed
          console.error('CoreCAD: a deleted cloud project could not be removed.');
        }
  }
  const attachment = (key, id) => path.join(opt.keepDir, key + '-' + id + '.bin');
  function download(key, k, r) {
    if (!opt.keepDir) throw Error('This host has no file storage.');
    const data = Buffer.from(r.file, 'base64');
    let mine = 0, total = 0;
    for (const p of kept.values()) for (const size of Object.values(p.files ?? {})) {
      if (p.identity === k.identity) mine += size;
      total += size;
    }
    if (!data.length || data.length > 32 * 1048576 || mine + data.length > 128 * 1048576 || total + data.length > 1024 ** 3 || Object.keys(k.files ?? {}).length >= 100)
      throw Error('Export storage limit reached. Delete an earlier export using its file ID.');
    const fileId = require('node:crypto').randomBytes(24).toString('hex');
    atomic(attachment(key, fileId), data);
    try {
      save(key, k, { files: { ...k.files, [fileId]: data.length } });
    } catch (e) {
      fs.rmSync(attachment(key, fileId), { force: true });
      throw e;
    }
    return text(JSON.stringify({ ...r.metadata, fileId, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'),
      fetch: 'GET your configured CoreCAD MCP endpoint with header X-CoreCAD-File: <fileId>. DELETE with the same header removes this export. Keep the endpoint private.' }));
  }
  if (cloudOffered && opt.keepDir) {
    fs.mkdirSync(opt.keepDir, { recursive: true, mode: 0o700 });
    for (const f of fs.readdirSync(opt.keepDir).filter((f) => /^[0-9a-f]{64}\.json$/.test(f))) {
      const key = f.slice(0, 64);
      if (deleted.has(key)) continue; // its owner deleted it (what is left could not be removed above)
      try {
        const r = JSON.parse(fs.readFileSync(fileOf(key), 'utf8'));
        if (r?.v !== 1 || typeof r.doc !== 'string' || !r.doc || typeof r.identity !== 'string' || !r.identity ||
            Object.keys(r.files ?? {}).some((id) => !/^[a-f0-9]{48}$/.test(id))) throw Error('invalid project');
        kept.set(key, {
          ...blank(), doc: r.doc, identity: r.identity, epoch: Number(r.epoch) || 0, fresh: !!r.fresh, base: r.base,
          calls: Number(r.calls) || 0, at: r.used === undefined ? Date.now() : Number(r.used), tools: Array.isArray(r.tools) ? r.tools : [],
          instructions: String(r.instructions ?? ''), opened: r.opened, scene: r.scene, files: r.files,
          ...(typeof r.name === 'string' ? { name: r.name.slice(0, 120) } : {}),
        });
        keptBytes += r.doc.length;
        if (r.used === undefined) used(key, kept.get(key), true); // from before resting addresses: counting starts now, once
      } catch {
        blocked.add(key); // never overwrite an unreadable project or let a new identity claim it
        console.error('CoreCAD: a cloud project could not be restored.');
      }
    }
  }
  function takeDoc(room, m) {
    if (!room.cloud || room.away || rooms.get(room.code) !== room) return;
    const k = kept.get(room.key) ?? blank();
    if ((Number(m.epoch) || 0) !== k.epoch || (k.fresh && m.received !== keyOf(k.doc))) return;
    try {
      if (typeof m.doc !== 'string' || !m.doc) throw Error('Project too large to sync.');
      const context = JSON.stringify([m.scene, m.opened]);
      if (context.length > 16384) throw Error('Cloud view too large.');
      save(room.key, k, { doc: m.doc, identity: room.identity, tools: room.tools, instructions: room.instructions,
        name: typeof m.name === 'string' ? m.name.slice(0, 120) : undefined, // a page before t551 says none: read from the doc
        opened: m.opened, scene: m.scene, fresh: false, base: undefined, connected: true });
      room.syncing = false;
    } catch {
      send(room.ws, { type: 'syncError' });
      close(room.ws, 4413, 'Cloud save failed. Check project size and storage. The previous copy is safe.');
    }
  }
  /** A call for a tab that is away: done in the cloud tab, in order, on the project as it is kept. */
  function callCloud(key, name, args) {
    const k = opt.cloud ? kept.get(key) : null;
    if (!k?.doc) return Promise.resolve(text(deleted.has(key) ? DELETED : `No ${NAME} tab is connected to this address. ${HOW} Then try again.`, true));
    if (resting(k)) return Promise.resolve(text(RESTING, true));
    k.busy++;
    used(key, k); // a call is a use: the address does not rest while an agent works through it
    const job = k.queue.then(async () => {
      try {
        if (kept.get(key) !== k) throw Error('Disconnected');
        const r = await opt.cloud.run(key, k.doc, name, args, { scene: k.scene, opened: k.opened });
        if (kept.get(key) !== k) throw Error('Disconnected');
        if (r?.file) return download(key, k, r);
        const changes = { calls: k.calls + 1 };
        // its name as the cloud left it: said by the cloud tab, or (an older one) read from the project by nameOf
        if (r?.doc) Object.assign(changes, { doc: r.doc, base: k.fresh ? k.base : keyOf(k.doc), fresh: true,
          name: typeof r.name === 'string' ? r.name.slice(0, 120) : undefined });
        if (r?.scene) changes.scene = r.scene;
        if (r?.opened) Object.assign(changes, { opened: r.opened, base: k.fresh ? k.base : keyOf(k.doc), fresh: true });
        if (r?.doc || r?.scene || r?.opened) save(key, k, changes);
        else k.calls++;
        const fine = Array.isArray(r?.content) && r.content.length && r.content.every((c) => c && typeof c.type === 'string');
        const content = fine ? [...r.content] : [{ type: 'text', text: 'The cloud tab answered in a form the bridge does not understand.' }];
        if (!k.noted) {
          k.noted = true;
          content.unshift({ type: 'text', text: CLOUD_NOTE });
        }
        return { content, ...(r?.isError || !fine ? { isError: true } : {}) };
      } catch (e) {
        if (kept.get(key) === k) opt.cloud.forget?.(key);
        return text(`The cloud tab could not do it: ${e?.message ?? e}.`, true);
      } finally {
        k.busy--;
      }
    });
    k.queue = job.then(
      () => {},
      () => {}
    );
    return job;
  }
  /** The tab does not answer: the cloud takes over, with the calls the tab has not answered, in order. */
  // A `go` is a lease: the tab may start that call until goMs after it asked (the page's own clock), so no call is
  // given to the cloud before the last `go` plus that long has passed, or a call the tab was just told to run would be
  // done by both (t608). `still` says whether the reason to hand over holds when the lease is out.
  const goMs = () => Math.min(opt.tookMs, opt.hiddenAnswerMs) / 2;
  function handover(room, still = () => true) {
    if (room.away || !handsOver(room) || rooms.get(room.code) !== room) return;
    const lease = (room.leaseUntil ?? 0) - Date.now();
    if (lease > 0) return void setTimeout(() => still() && handover(room, still), lease).unref?.();
    room.away = true;
    const k = kept.get(room.key);
    k.epoch++;
    k.calls = 0;
    k.noted = false;
    send(room.ws, { type: 'away', epoch: k.epoch });
    for (const p of [...room.pending.values()]) p.move();
  }
  /** The tab is there again: when the cloud has done what it was asked, the tab gets the project as the cloud
   *  left it, and the calls go to the tab again. */
  function giveBack(room, k = kept.get(room.key)) {
    if (room.returning) return;
    room.returning = true;
    const finish = () => {
      if (rooms.get(room.code) !== room) return;
      room.returning = false;
      room.away = false;
      opt.cloud?.forget?.(room.key);
      // Keep offering this revision until the page confirms it has saved the result locally.
      room.syncing = !!k?.fresh && kept.get(room.key) === k; // a copy deleted meanwhile waits for nothing
      send(room.ws, { type: 'cloud', epoch: k?.epoch ?? 0, calls: k?.calls ?? 0,
        ...(k?.fresh ? { doc: k.doc, base: k.base, received: keyOf(k.doc), opened: k.opened } : {}) });
    };
    const idle = () => (!k?.busy ? finish() : k.queue.then(idle));
    idle();
  }
  const STATUS_TOOL = {
    name: ID + '_status',
    description: !opt.cloud && NAME !== 'CoreCAD' ? `Reports whether a ${NAME} tab is connected to this address. Use this first if another tool reports no connection.` : 'Reports whether the tab is connected, the cloud is handling calls or the address is resting. The relay can read sharing links supplied through MCP. Use this first if another tool reports no connection.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  };
  const HOW = `Open ${opt.homepage} in a browser, choose Connect, and keep that tab open.`;
  /** The address of a kept project rests when neither its tab nor an agent has used it for dormantAfterMs. */
  const resting = (k) => !!opt.dormantAfterMs && !k.connected && Number.isFinite(k.at) && Date.now() - k.at > opt.dormantAfterMs;
  const RESTING = `This address has not been used for a long time and rests: its project is kept for its owner, but nothing runs here until the CoreCAD tab connects again. ${HOW}`;

  function originAllowed(origin) {
    if (opt.origins.includes(origin)) return true;
    return !!opt.allowLocalOrigins && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  }
  const close = (ws, code, reason) => {
    try {
      ws.close(code, reason);
    } catch {
      /* already gone */
    }
  };
  const send = (ws, message) => {
    try {
      ws.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  };

  function leave(room, why) {
    if (rooms.get(room.code) === room) {
      rooms.delete(room.code);
      for (const v of watching(room.code)) send(v.ws, { type: 'host', on: false });
      const k = kept.get(room.key);
      if (k) {
        used(room.key, k, true);
        k.connected = false;
        // from here the cloud has the project: what the tab sent before is older than what it does
        if (handsOver(room) && !room.away) {
          k.epoch++;
          k.calls = 0;
          k.noted = false;
        }
      }
    }
    // what it had not answered: to the cloud, when it takes part; else it fails
    const cloud = handsOver(room);
    for (const p of [...room.pending.values()]) cloud ? p.move() : p.done(text(why, true));
    room.pending.clear();
  }

  /** A page that wants to watch a tab says so first: { type: 'watch', code }. */
  function sayWatch(ws, m) {
    if (!isCode(m.code)) return close(ws, 4401, 'a valid code is needed'), null;
    const set = watchers.get(m.code) ?? new Set();
    if (set.size >= opt.maxViewers || viewerCount >= opt.maxViewersTotal) return close(ws, 4429, 'too many viewers; try again later'), null;
    const viewer = { ws, id: ++viewerSeq, code: m.code, alive: true };
    set.add(viewer);
    watchers.set(m.code, set);
    viewerCount++;
    const room = rooms.get(m.code);
    send(ws, { type: 'watching', version: VERSION, host: !!room });
    if (room) send(room.ws, { type: 'viewer', id: viewer.id, on: true });
    return viewer;
  }
  function unwatch(viewer) {
    const set = watchers.get(viewer.code);
    if (!set?.delete(viewer)) return;
    viewerCount--;
    if (!set.size) watchers.delete(viewer.code);
    const room = rooms.get(viewer.code);
    if (room) send(room.ws, { type: 'viewer', id: viewer.id, on: false });
  }

  function sayHello(ws, m) {
    if (m?.type !== 'hello' || !isCode(m.code)) return close(ws, 4401, 'a hello with a valid code is needed'), null;
    const list = Array.isArray(m.tools) ? m.tools : null;
    const fine = (t) =>
      t && typeof t.name === 'string' && TOOL_NAME_RE.test(t.name) && t.name !== STATUS_TOOL.name && typeof t.description === 'string' && t.description.length <= 4000 &&
      t.inputSchema && typeof t.inputSchema === 'object' && !Array.isArray(t.inputSchema);
    if (!list || !list.length || list.length > opt.maxTools || !list.every(fine)) return close(ws, 4400, 'the list of tools is not valid'), null;
    if (opt.maxToolBytes && Buffer.byteLength(JSON.stringify(list)) > opt.maxToolBytes) return close(ws, 4400, 'the list of tools is too large'), null;
    if (deleted.has(keyOf(m.code))) {
      // its owner deleted this address with its copy: the tab hears it and takes a new address (src/api/bridge.js)
      send(ws, { type: 'deleted' });
      return close(ws, 4410, 'Its owner deleted this cloud copy and its address.'), null;
    }
    const old = rooms.get(m.code);
    if (!old && rooms.size >= opt.maxRooms) return close(ws, 4429, 'the bridge is full; try again later'), null;
    const room = {
      code: m.code,
      ws,
      tools: list.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
      instructions: typeof m.instructions === 'string' ? m.instructions.slice(0, 4000) : '',
      pending: new Map(),
      seq: 0,
      alive: true,
      since: Date.now(),
      key: keyOf(m.code), // where its project is kept
      identity: null, // who is signed in there, for the cloud
      cloud: false, // the cloud stands in for it: it says `took` and sends its project
      hidden: false,
      away: false, // the cloud has its project: calls go there
      returning: false,
    };
    if (m.cloud && cloudOffered && typeof m.auth === 'string' && m.auth.length <= 4096)
      try {
        room.identity = opt.identify(m.auth) || null;
      } catch {
        room.identity = null;
      }
    room.cloud = !!room.identity;
    const owner = kept.get(room.key)?.identity ?? old?.identity;
    if (blocked.has(room.key) || (owner && owner !== room.identity))
      return close(ws, 4403, 'Sign in as the owner of this cloud project to reconnect.'), null;
    if (old) {
      // The same code from another tab: the newer one takes over, as the person just asked for it there.
      send(old.ws, { type: 'replaced' });
      leave(old, `The ${NAME} tab was replaced by another tab with the same address. Try again.`);
      close(old.ws, 4409, 'replaced by another tab');
    }
    rooms.set(room.code, room);
    if (opt.shareTools) knownTools = room.tools;
    else {
      ownTools.delete(room.key);
      ownTools.set(room.key, JSON.stringify(room.tools));
      if (ownTools.size > opt.maxRooms) ownTools.delete(ownTools.keys().next().value);
    }
    const k = kept.get(room.key);
    if (k) {
      k.tools = room.tools;
      k.instructions = room.instructions;
      k.at = Date.now();
      k.connected = true;
    }
    // viewers: who watches this code already (they may have come first, or stayed through a reload of the tab)
    // the cloud worked on its project while it was away: it gets that first (`away`: send nothing before it)
    const giving = !!(k && (k.fresh || k.busy));
    // cloud: the relay has one (for those signed in); standIn: it stands in for this tab
    // asks: a tab that says `took` with `ask` is answered `go` or `gone`; the number is how soon the relay may give a
    // call it took to the cloud, so that a `go` older than about half of it is asked again (t608)
    send(ws, { type: 'ready', version: VERSION, viewers: watching(room.code).map((v) => v.id), cloud: cloudOffered, standIn: room.cloud, epoch: k?.epoch ?? 0, away: giving, asks: Math.min(opt.tookMs, opt.hiddenAnswerMs) });
    for (const v of watching(room.code)) send(v.ws, { type: 'host', on: true });
    if (giving) {
      room.away = true;
      giveBack(room, k);
    }
    return room;
  }

  /** The id a person sees for a kept project: from its key, so that neither the code nor the key is shown. */
  const copyId = (key) => createHash('sha256').update('corecad-copy:' + key).digest('hex').slice(0, 32);
  const names = new WeakMap();
  const deletes = new Map(); // identity -> when it deleted copies in the last hour: in memory only, never written
  /** The project's name, read from its packed document (gzip, base64), once for each version of it. */
  function nameOf(k) {
    const was = names.get(k);
    if (was?.doc === k.doc) return was.name;
    if (typeof k.name === 'string') return k.name;
    let name = ''; // a project kept before tabs said its name: read it, unless it is big (then it has none here)
    try {
      const d = JSON.parse(zlib.gunzipSync(Buffer.from(k.doc, 'base64'), { maxOutputLength: 4 * 1024 * 1024 }).toString('utf8'));
      name = String(d?.meta?.name ?? '').slice(0, 120);
    } catch {
      /* not a document the relay can read: no name */
    }
    names.set(k, { doc: k.doc, name });
    return name;
  }
  /** A signed-in person asks about their kept projects (t551): `op` list, get (with `id`) or delete (with `id`).
   *  One question a socket; the answer, then the relay closes it. */
  function sayOwner(ws, m) {
    let who = null;
    if (cloudOffered && typeof m.auth === 'string' && m.auth.length <= 4096)
      try {
        who = opt.identify(m.auth) || null;
      } catch {
        who = null;
      }
    if (!who)
      return close(ws, 4403, cloudOffered ? 'Sign in again to see your cloud copies.'
        : opt.keepDir ? 'The cloud is off here just now: cloud copies cannot be listed.' : 'This server keeps no cloud copies.');
    const mine = [...kept].filter(([, k]) => k.identity === who && k.doc);
    const found = typeof m.id === 'string' ? mine.find(([key]) => copyId(key) === m.id) : null;
    const done = (message) => {
      send(ws, message);
      close(ws, 1000, 'done');
    };
    if (m.op === 'list')
      return done({
        type: 'copies',
        dormantAfterMs: opt.dormantAfterMs || 0,
        copies: mine.map(([key, k]) => ({
          id: copyId(key),
          name: nameOf(k),
          at: k.at,
          bytes: k.doc.length,
          exports: Object.keys(k.files ?? {}).length,
          connected: !!k.connected,
          fresh: !!k.fresh, // the cloud changed it since a tab last had it
          resting: resting(k),
        })),
      });
    if (!found) return close(ws, 4404, 'No such cloud copy of yours.');
    const [key, k] = found;
    if (m.op === 'get') return done({ type: 'copy', id: m.id, name: nameOf(k), doc: k.doc });
    if (m.op === 'delete') {
      const room = [...rooms.values()].find((r) => r.key === key);
      const hour = Date.now() - 3600_000,
        recent = (deletes.get(who) ?? []).filter((t) => t > hour);
      if (recent.length >= opt.maxDeletesPerHour) return close(ws, 4429, 'Too many deletions in the last hour. Try again later.');
      try {
        markDeleted(key); // first: a copy that goes is never one a tab can make again
      } catch {
        return close(ws, 4413, 'Cannot delete the cloud copy.');
      }
      try {
        forget(key);
      } catch {
        unmarkDeleted(key);
        return close(ws, 4413, 'Cannot delete the cloud copy.');
      }
      for (const [id, times] of deletes) if (!times.some((t) => t > hour)) deletes.delete(id);
      deletes.set(who, [...recent, Date.now()]);
      boundDeleted();
      if (room) {
        // A tab is connected under that address, elsewhere: the owner deleted it, so the address goes too.
        // The tab hears why and takes a new address (src/api/bridge.js); what the cloud did is gone with the copy.
        room.cloud = false; // what the tab still sends before it hears this keeps nothing
        send(room.ws, { type: 'deleted' });
        close(room.ws, 4410, 'Its owner deleted this cloud copy and its address.');
      }
      return done({ type: 'deleted', id: m.id });
    }
    return close(ws, 4400, 'Ask for list, get or delete.');
  }

  /** A tab has connected. `ws` is an accepted socket of the `ws` package; `req` its upgrade request. */
  function acceptBrowser(ws, req) {
    // Before anything else: a malformed frame on a socket nobody listens to for errors ends the whole process,
    // also on one that is being refused.
    ws.on('error', () => {});
    if (!originAllowed(String(req?.headers?.origin ?? ''))) return close(ws, 4403, 'this page may not use the bridge');
    let room = null,
      viewer = null;
    const waiting = setTimeout(() => close(ws, 4408, 'no hello'), opt.helloTimeoutMs);
    ws.on('pong', () => {
      if (room) room.alive = true;
      if (viewer) viewer.alive = true;
    });
    ws.on('message', (data, isBinary) => {
      try {
        heard(data, isBinary);
      } catch {
        close(ws, 4400, 'not understood'); // one tab's message never ends the process
      }
    });
    function heard(data, isBinary) {
      const size = Array.isArray(data) ? data.reduce((n, d) => n + d.length, 0) : data.length ?? data.byteLength;
      if (isBinary || size > (viewer ? opt.maxViewerMessageBytes : opt.maxMessageBytes)) return close(ws, 4413, 'only text messages up to the size limit');
      let m;
      try {
        m = JSON.parse(Buffer.isBuffer(data) ? data.toString('utf8') : Buffer.concat([].concat(data).map((d) => Buffer.from(d))).toString('utf8'));
      } catch {
        return close(ws, 4400, 'not JSON');
      }
      if (viewer) {
        // What a viewer points at or asks to see: to the tab, which decides what it means.
        const host = rooms.get(viewer.code);
        if (m?.type === 'input' && host) send(host.ws, { type: 'input', from: viewer.id, data: m.data });
        return;
      }
      if (!room) {
        clearTimeout(waiting);
        if (m?.type === 'watch') viewer = sayWatch(ws, m);
        else if (m?.type === 'owner') sayOwner(ws, m);
        else room = sayHello(ws, m);
        return;
      }
      if (rooms.get(room.code) !== room) return;
      if (m?.type === 'show') {
        // What the tab shows: to its viewers (to one of them, when it says which), as it is.
        if (rooms.get(room.code) !== room) return;
        const out = JSON.stringify({ type: 'show', data: m.data });
        for (const v of watching(room.code))
          if (m.to === undefined || m.to === v.id)
            try {
              v.ws.send(out);
            } catch {
              /* its close event follows */
            }
        return;
      }
      if (m?.type === 'took') {
        // the tab has the call: it is awake. A tab that asks runs it only on `go`: while the call is still the tab's
        // to do. One the cloud took meanwhile (the tab was frozen with it), or that ran out, is `gone` (t608).
        // Asked again: its last `go` came too late for it. A few times that starts its time to answer again (it is
        // awake); after that the call is the cloud's (`gone`, and handed over once the last `go`'s lease is out), so a
        // tab whose every `go` comes too late leaves it to the cloud, not to the call's time-out.
        const p = room.pending.get(m.id),
          again = !!p && p.took && m.ask === true,
          spent = again && p.rearmed >= 3 && handsOver(room), // where no cloud can take it, the tab keeps trying
          go = !!p && !room.away && !spent;
        if (m.ask === true && go) room.leaseUntil = Math.max(room.leaseUntil ?? 0, Date.now() + goMs() + 250);
        if (m.ask === true) send(ws, { type: go ? 'go' : 'gone', id: m.id });
        if (spent && !room.away) handover(room, () => room.pending.get(m.id) === p);
        if (go && (!p.took || again)) {
          if (again) p.rearmed++;
          p.took = true;
          if (room.hidden) p.hurry();
        }
        return;
      }
      if (m?.type === 'hidden') {
        room.hidden = !!m.on;
        if (room.hidden) for (const p of room.pending.values()) if (p.took) p.hurry();
        return;
      }
      if (m?.type === 'context') {
        const k = kept.get(room.key);
        if (k && !k.fresh) takeDoc(room, { ...m, doc: k.doc, name: k.name });
        return;
      }
      if (m?.type === 'doc') return takeDoc(room, m);
      if (m?.type === 'back') {
        if (room.away) giveBack(room);
        return;
      }
      if (m?.type === 'forget') {
        // the person turned the cloud off, or disconnected: the copy goes now
        const k = kept.get(room.key);
        room.cloud = false;
        // The cloud is off here (none, or it refused to start), so the kept copies were not read in, but this one is
        // still on disk from when it ran. The relay cannot tell whose it is now, so it deletes nothing, and must not
        // say it did (t603): 1013 (try again later) keeps it in the tab's list, which tries again until the cloud is back.
        if (!k && !cloudOffered && opt.keepDir && fs.existsSync(fileOf(room.key)))
          return close(ws, 1013, 'The cloud is off here just now: its copy stays until it is back.');
        try { forget(room.key); } catch { return close(ws, 4413, 'Cannot delete the cloud copy.'); }
        send(ws, { type: 'forgot' }); // the tab keeps the code in its list of copies to delete until it hears this
        if (room.away) giveBack(room, k);
        return;
      }
      if (m?.type !== 'result') return;
      if (m.doc !== undefined) takeDoc(room, m);
      const p = room.pending.get(m.id);
      if (!p) return; // answered too late, or never asked
      const content = Array.isArray(m.content) && m.content.every((c) => c && typeof c.type === 'string') ? m.content : null;
      p.done(content ? { content, ...(m.isError ? { isError: true } : {}) } : text(`${NAME} answered in a form the bridge does not understand.`, true));
    }
    ws.on('close', () => {
      clearTimeout(waiting);
      if (room) leave(room, `The ${NAME} tab disconnected before it answered. ${HOW}`);
      if (viewer) unwatch(viewer);
    });
  }

  function call(room, name, args) {
    if (room.pending.size >= opt.maxPending) return Promise.resolve(text(`${NAME} is still working on earlier commands. Wait for them, then try again.`, true));
    return new Promise((resolve) => {
      const id = ++room.seq,
        timers = [];
      let hurried = null,
        armed = 0;
      const p = {
        took: false,
        rearmed: 0,
        done(result) {
          timers.forEach(clearTimeout);
          clearTimeout(hurried);
          room.pending.delete(id);
          resolve(result);
        },
        /** The tab has it but is hidden: it may be frozen before it answers. */
        hurry() {
          clearTimeout(hurried);
          const mine = ++armed; // a handover this arming put off for a lease does not outlive a newer arming
          if (handsOver(room)) hurried = setTimeout(() => handover(room, () => room.pending.get(id) === p && armed === mine), opt.hiddenAnswerMs);
        },
        /** The cloud does it instead. */
        move() {
          timers.forEach(clearTimeout);
          clearTimeout(hurried);
          room.pending.delete(id);
          callCloud(room.key, name, args).then(resolve);
        },
      };
      timers.push(
        setTimeout(
          () => p.done(text(`${NAME} did not answer within ${Math.round(opt.callTimeoutMs / 1000)} s. It may still be working: ask ${opt.firstTool} before trying again.`, true)),
          opt.callTimeoutMs
        )
      );
      // a tab that takes part says `took` at once; one that does not is asleep or frozen
      if (handsOver(room)) timers.push(setTimeout(() => !p.took && handover(room, () => room.pending.get(id) === p && !p.took), opt.tookMs));
      room.pending.set(id, p);
      if (!send(room.ws, { type: 'call', id, name, arguments: args })) handsOver(room) ? p.move() : p.done(text(`The ${NAME} tab could not be reached. ${HOW}`, true));
    });
  }
  /** What the status tool says. */
  function status(now, k, key) {
    if (now && !now.away)
      return (
        `A ${NAME} tab is connected (for ${Math.round((Date.now() - now.since) / 1000)} s) with ${now.tools.length} tools. Start with ${opt.firstTool}.` +
        (handsOver(now) ? ' Cloud work continues when the tab is away. The host keeps the model and private cloud exports unencrypted and sees sharing links sent through MCP. To request deletion, clear "Keep working when this tab is away" in Connect.' : '')
      );
    if (k?.doc && resting(k) && !now) return RESTING;
    if (k?.doc)
      return `The CoreCAD tab is away${now ? ' and coming back' : ''}. Its project is in the cloud tab, where the tools work on it as in the tab, including screenshots, private export downloads and list_shared/save_shared with a link. There is no live selection. The host keeps the model and private cloud exports unencrypted and sees sharing links sent through MCP. The project syncs when the tab returns. To request deletion, clear "Keep working when this tab is away" in Connect. A pending request can leave this address active.`;
    return deleted.has(key) ? DELETED : `No ${NAME} tab is connected to this address. ${HOW}`;
  }

  function buildServer(code) {
    const room = rooms.get(code);
    const server = new Server(
      { name: ID, version: VERSION },
      {
        capabilities: { tools: {} },
        instructions: room?.instructions || (cloudOffered && kept.get(keyOf(code))?.instructions) || `${NAME} is ${opt.about} that runs in the user's browser tab; this server passes commands to that tab. If no tab is connected: ${HOW}`,
      }
    );
    server.setRequestHandler(ListToolsRequestSchema, async () => {
      const now = rooms.get(code),
        k = cloudOffered ? kept.get(keyOf(code)) : null;
      if (now) send(now.ws, { type: 'seen', what: 'tools/list' });
      return { tools: [STATUS_TOOL, ...(now?.tools ?? (k?.doc ? k.tools : opt.shareTools ? knownTools : JSON.parse(ownTools.get(keyOf(code)) ?? '[]')))] };
    });
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const name = request.params.name,
        args = request.params.arguments ?? {},
        now = rooms.get(code),
        k = cloudOffered ? kept.get(keyOf(code)) : null;
      if (name === STATUS_TOOL.name) return text(status(now, k, keyOf(code)));
      const tools = now?.tools ?? (k?.doc ? k.tools : null);
      if (!tools) return text(deleted.has(keyOf(code)) ? DELETED : `No ${NAME} tab is connected to this address. ${HOW} Then try again.`, true);
      if (!tools.some((t) => t.name === name)) return text(`${NAME} has no tool "${name}".`, true);
      if (now?.syncing && !now.away) return text('The tab is saving the cloud changes. Try again when sync finishes.', true);
      if (now && !now.away) return call(now, name, args);
      return callCloud(keyOf(code), name, args);
    });
    return server;
  }

  /** An MCP request for the tab with this code. One request: a fresh server and transport, as the SDK's stateless mode wants. */
  async function handleMcp(req, res, code) {
    const fail = (status, message, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
    };
    if (!isCode(code)) return fail(404, `This is not a ${NAME} address. Copy the address from the Connect dialog in ${NAME}.`);
    const id = req.headers['x-corecad-file'];
    if (id && ['GET', 'DELETE'].includes(req.method)) {
      const key = keyOf(code), k = kept.get(key);
      if (!opt.keepDir || !/^[0-9a-f]{48}$/.test(id) || !k?.files?.[id]) return fail(404, 'No such export.');
      if (resting(k)) return fail(423, RESTING); // a code and a file id do not wake it: only its tab does
      try {
        if (req.method === 'DELETE') {
          const files = { ...k.files };
          delete files[id];
          save(key, k, { files });
          fs.rmSync(attachment(key, id), { force: true });
          res.writeHead(204);
          return res.end();
        }
        const data = fs.readFileSync(attachment(key, id));
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment',
          'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Length': data.length });
        return res.end(data);
      } catch {
        return fail(500, 'Export storage unavailable.');
      }
    }
    // No stream from here to the client (GET) and no sessions to end (DELETE): the specification's answer is 405.
    if (req.method !== 'POST') return fail(405, 'Method not allowed.', { Allow: 'POST' });
    const server = buildServer(code);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) fail(500, 'The bridge failed on this request.');
    } finally {
      try {
        await transport.close();
      } catch {
        /* closed */
      }
      try {
        await server.close();
      } catch {
        /* closed */
      }
    }
  }

  /** What a person sees who opens the bridge's address in a browser. */
  function info(req, res) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ name: ID + '-bridge', version: VERSION, about: `Connects an MCP client to a ${NAME} browser tab. ${HOW}` }));
  }

  // Tabs that went away without saying so (a closed laptop) are noticed by a ping they do not answer.
  const pinger = setInterval(() => {
    for (const room of rooms.values()) {
      if (!room.alive) {
        try {
          room.ws.terminate();
        } catch {
          /* gone */
        }
        leave(room, `The ${NAME} tab stopped answering. ${HOW}`);
        continue;
      }
      room.alive = false;
      try {
        room.ws.ping();
      } catch {
        /* the close event follows */
      }
    }
    for (const set of [...watchers.values()])
      for (const v of [...set]) {
        if (!v.alive) {
          try {
            v.ws.terminate();
          } catch {
            /* gone */
          }
          unwatch(v);
          continue;
        }
        v.alive = false;
        try {
          v.ws.ping();
        } catch {
          /* the close event follows */
        }
      }
  }, opt.pingMs);
  pinger.unref?.();

  return {
    acceptBrowser,
    handleMcp,
    info,
    /** How many tabs are connected (for the host's own monitoring; never which). */
    get connected() {
      return rooms.size;
    },
    /** How many viewers are watching (never whom). */
    get watching() {
      return viewerCount;
    },
    /** How many projects are kept for the cloud, and how big they are in all (never which). */
    get kept() {
      return { projects: kept.size, bytes: keptBytes };
    },
    close() {
      clearInterval(pinger);
      opt.cloud?.close?.();
      for (const set of [...watchers.values()]) for (const v of [...set]) close(v.ws, 1001, 'the bridge is shutting down');
      for (const room of [...rooms.values()]) {
        leave(room, 'The bridge is shutting down.');
        close(room.ws, 1001, 'the bridge is shutting down');
      }
    },
  };
}

module.exports = { createRelay, CODE_RE, VERSION };
