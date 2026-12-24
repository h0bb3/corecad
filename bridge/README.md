# The CoreCAD bridge

Lets an MCP client (Claude) work in a CoreCAD browser tab.

```
Claude  --MCP over HTTPS-->  the relay  <--WebSocket--  the CoreCAD tab
        POST {base}/mcp/<code>          WS {base}/ws, then { type: 'hello', code, tools }
```

A tab can also be **watched**: another page (a headset, a phone) connects
with the same code and shows what the tab shows.

```
the watching page  --WebSocket, { type: 'watch', code }-->  the relay  <--  the CoreCAD tab
```

A browser tab cannot be an MCP server, because nothing can connect to it. So
the tab connects out to this relay and names a code, the MCP client connects
to the address that ends in the same code, and the relay passes tool calls to
the tab and the answers back. The relay knows nothing about CAD: the tab
announces its tools (`corecad.tools`, see `docs/COMMANDS.md`) and the relay
hands them on, plus one of its own, `corecad_status`.

## For a person

1. Open CoreCAD. An empty project (**New**: a first visit opens with an
   example) opens on the connection, with the
   address of the tab: **Copy for your agent** copies it with a note that
   says what it is and connects the tab (**Connect only** connects without
   copying; or **Connect** in the bar above, then **Connect** in the
   dialog). Keep the tab open.
2. Paste it into your agent's chat. The relay is a remote MCP server over
   HTTP (Streamable HTTP) and asks for no sign-in, so an agent that can add
   one itself does; in a chat app the agent says where the address goes.
3. Ask the agent to build something. Every change appears in the tab and is
   an undo step there.

**While an agent is at work** the view in the tab has an orange frame and a
line at its lower left: what the agent is doing while a command runs ("An
agent is changing the model · extrude", or "is looking at the model" for a
command that only reads), and after it what it did last. The Connect button
reads **Agent working**. Twenty seconds after the last command they go away:
an agent thinks between commands, so a short silence is not the end of its
work. The line opens the Connect dialog, which lists the latest commands with
their times and marks the ones that were refused.

**On a headset or a phone.** Once the tab is connected, the Connect dialog
shows a QR code and an address: the page `view.html` with the tab's code
behind a `#`. A device that opens it shows the model of the tab, live, and in
a headset at its real size in the room. It can point, choose, measure, cut
the model open and see through it; what it points at is "this" for an agent.
It cannot change the model. Up to four devices may watch one tab. The address
holds the tab's code: treat it like the address for Claude.

A device that cannot scan a code by itself (a Quest without the system's
scanner) opens `view.html` with no code: the page asks which tab, and reads
the code through a camera of the device (**Scan the code**; click the code in
the dialog first to make it big), or takes a pasted address. It remembers the
tab it watched last, so a bookmark of the bare page is enough the next time.
The picture of the camera is looked at in the page and goes nowhere.

**Disconnect** stops this tab from using the address. **New address** gives
it a different one. Both request deletion of the old cloud copy, as does
signing out of this tab. You may need to sign back in to finish. The old
address may still work if the copy remains or returns. The tab reconnects on
reload if left connected and stays off if switched off.

**New commands that the client does not show.** The tab says which tools it
has when it connects, and the relay answers `tools/list` with those, afresh
each time. A client keeps the list it read: after CoreCAD has been updated,
reload the tab (its **Update** button, or the `reload_app` tool) and then
reconnect the server in the client. The relay has no open connection to a
client, so it cannot announce a changed list (`notifications/tools/list_changed`).

## What the code protects, and what it does not

- The code is 144 random bits made in the browser and kept in that browser's
  storage. It is the whole key: whoever has the address can use the tab's
  commands while the tab is connected and use an active cloud copy while away.
  Treat the address like a password.
- A holder of the code can read and change **the CAD model in that tab**
  through the announced commands. They cannot run script in the page, reach
  other tabs, or touch anything else in the browser.
- The relay sees MCP arguments and results, including the secret in any
  sharing link supplied to a tool. This also applies with the cloud off.
- A signed-out tab creates no cloud copy. Copies awaiting deletion may
  remain on the host. Cloud work is on by default for signed-in users.
  The host can read the project and private cloud exports. Both are
  stored unencrypted. The project is compressed with gzip, encoded as
  base64 and kept under
  `keepDir` in a file named by the SHA-256 of the code.
- To stop keeping a cloud copy, clear **Keep working when this tab is away**
  under **Connect**. The tab queues removal until the relay replies.
  If the relay runs without the cloud service while the file is on its
  disk, it closes with 1013 instead (0.6.1): the tab keeps the request and
  tries again until the service is back. A resting address also retains its copy.
- Check **Your cloud copies** after reconnecting. The list includes
  addresses the browser has lost. Since 0.6.1 the name follows cloud edits.
  Links saved to an account are separate from these copies.
- The relay accepts tabs only from the pages listed in `origins`, refuses
  codes shorter than 20 characters, and bounds everything: tabs at once,
  message size, calls waiting, time per call.
- A watching page needs the same code and the same `origins`. It has no
  tools: the relay passes what it sends to the tab as `input` and nothing
  else, and the tab takes only pointing, choosing, a cut and see-through
  from it (`checkInput` in `src/api/mirror.js`). Whoever has the code could
  use the MCP address as well, so a watching page is no weaker a key. Four
  viewers a code, 64 KB a message from one.

## The cloud: the work goes on while the tab is away

A tab is away when it is closed, when the computer sleeps, or when a phone
freezes it in the background. With a cloud (`options.cloud`; `CLOUD=1` for
`server.js`) an agent's commands then go on in a **cloud tab**: CoreCAD's own
store, commands and kernel (`src/`, the same files the page loads) run in
Node, on the project as the tab last sent it.

- Only for a person signed in: the tab sends its sign-in (the one its
  folders use) as `auth` in its hello, and the host's `options.identify`
  says who that is (vibedit.app: a `corecad-store` token; `server.js`:
  `dev` with `STORE_DEV=1`). `ready` says `cloud` (the relay has one) and
  `standIn` (for this tab). A sign-in or sign-out in the page sends a new
  hello. A person keeps 10 projects and 32 MB at most (new writes are refused at quota), all
  together 500 and 128 MB.
- Such a tab sends its project (gzip, base64) with each answer and a moment
  after each change by hand, and says `took` as soon as a call comes.
  Since 0.6.2 `ready` says `asks` (ms: the smaller of the two hand-over
  times below), and a page that knows it says `took` with `ask: true` and
  runs the call only when the relay answers `go`: the call is still the
  tab's. `gone` says the cloud has it (the tab was frozen with it) or it is
  over. A `go` that comes later than half of `asks` after the tab asked may
  have waited out a freeze, so the tab asks again (t608). A `go` is a lease:
  the relay gives no call to the cloud until half of `asks` (and 250 ms)
  after its last `go`. A tab that asks about the same call a fifth time
  hears `gone`, and the call goes to the cloud.
- With `keepDir` (`CLOUD_DIR` for `server.js`) each kept project is also a
  file, `<sha256 of the code>.json` ({ v, doc, identity, epoch, fresh,
  base, calls, at, tools, instructions, opened, scene, files }), atomically replaced before success and
  read back when the relay starts, so a restart loses nothing.
- The relay hands over when the tab is gone, or does not say `took` within
  8 s, or (hidden) does not answer within 30 s. It tells the tab `away`,
  and the calls not answered go to the cloud tab, in order. The first answer
  from the cloud starts with a note that says so.
- The host binds its store with cloud.setStore(store). list_shared and
  save_shared use a supplied link through the same encrypted client and
  store checks. Only node/create/save cross IPC. No account keys are sent.
  The host can read the model and links sent through MCP. Projects and
  exports on disk are unencrypted. Keep CLOUD_DIR outside this checkout.
- MCP inline exports stop at 64 KiB. With download, an away export returns
  a private fileId and SHA-256. GET or DELETE the same secret MCP endpoint
  with the ID in X-CoreCAD-File. Limits are 32 MiB per export, 100 per
  project, 128 MiB per owner and 1 GiB overall. Deleting the copy removes them.
- Screenshot uses the actual app in a fresh sandboxed Chromium profile
  (CORECAD_CHROME or BROWSER_BIN), local packages and a loopback-only
  static server. That server is also Chromium's only proxy
  (`--proxy-server` with `--proxy-bypass-list=<-loopback>`): every request,
  to an IP literal such as 169.254.169.254 or 10.x and to the loopback as
  well, reaches it, and it answers only for its own address and closes
  tunnels and WebSockets. Names do not resolve, and WebRTC sends no UDP
  outside the proxy. It refuses to run as root. On Linux the memory (`Pss`
  from `/proc/<pid>/smaps_rollup`, falling back to `VmRSS`) and
  processor time of all of Chromium's processes are watched while it renders
  and closes, and it is killed over `CORECAD_SHOT_MAX_MB` (2048, together) or
  `CORECAD_SHOT_MAX_CPU_S` (120). That is a watch, not a hard limit, so the
  host should also run the relay under a cgroup (systemd `MemoryMax=`,
  `CPUQuota=`). One render at a time, and a project (its code) may start at
  most `CORECAD_SHOT_PER_MIN` (4) of them and use `CORECAD_SHOT_BUSY_MS`
  (30 000) of render time in any minute, so one cannot hold the renderer.
  A refusal says when the next can start (`the next can start in 29 s`).
  The agent learns no path of the host: a renderer that cannot start says
  only that (the reason goes to the host's log), and what the page said
  comes without paths or stack. get_selection says there is no tab.
- When the tab is back (it connects again, or wakes and says `back`), it
  gets the project as the cloud left it (`cloud`), as one step that Undo
  takes back, and the calls are its own again. A count of handovers
  (`epoch`) keeps a copy sent before that from counting. The relay retries
  delivery until the browser acknowledges the exact packed revision. On
  divergence the previous local copy remains downloadable under Connect.
- `cloud/pool.js` runs a process for each project being worked on (three at
  once; one idle for 2 minutes stops, as starting one from the kept project
  takes a second; one that takes over 85 s over a
  command, or grows past 1.5 GB — watched while commands run via fast `VmRSS`
  first and `Pss` only over the limit on Linux, or an in-process interval
  elsewhere, with `memCheckMs: 0` turning polling off, as well as checked
  after each answer — stops, and the next command starts a new
  one from the kept project). A process is started with none of the host's
  environment and, under Node's permission model, may read this checkout
  and nothing else, write nothing and start no process. Before Node 25 the
  permission model does not close the network: `node:net`, `node:http`,
  `node:dgram` and `node:dns` still work, Unix sockets as well, and
  `cloud/env.mjs` only takes the global `fetch` and `WebSocket` away. So
  `createCloud` first starts a stand-in process exactly as it starts the
  cloud tabs. That process tries the host by TCP, UDP and DNS on the
  loopback, by a Unix socket outside the checkout (a named pipe on
  Windows) and, on Linux, by an abstract socket. Unless every tested
  channel is denied with `ERR_ACCESS_DENIED` and reaches nothing,
  `createCloud` refuses to start, and the relay runs on without a
  cloud. Only Node's own permission model closes all of them: Node 25 or
  newer, given in `CORECAD_NODE` for the cloud tabs alone. A network
  namespace (`unshare -rn`) closes the network but leaves Unix sockets in
  the file system open, so it does not count. `CORECAD_CLOUD_WRAP` (words,
  or a JSON array) may name a sandbox the processes also run under, as one
  wall more. It is checked as well and must run and stay closed.
  `CORECAD_CLOUD_NET=open` runs them anyway on a development machine and
  says so in the log. It is never for a host. The tests and
  `tools/e2e_bridge.py` need it on a Node older than 25.
- `createCloud` also refuses to start — and re-checks before every spawn,
  periodically while tabs run (`guardMs`, default 15 s; `0` checks on every
  call with no timer) and cached within `guardMs` for screenshots and
  existing tabs — when the checkout it lets the
  processes read holds what they must not read: `options.private` (the
  relay's `keepDir` and the store's directory; `server.js` passes
  `CLOUD_DIR` and `STORE_DIR`, and any host can list more in
  `CORECAD_PRIVATE`, separated as in PATH), a file that looks like a secret
  (`.env*`, `.envrc`, `*.env`, `*.key`, `*.pem`, `.npmrc` and the like,
  outside `node_modules`), a directory of keys or logins (`.ssh`, `.aws`,
  `.gnupg`, `.kube`, `.docker` and the like), a credential in `.git/config`
  (`user:password@`, a token alone over http(s), an extra header), a
  link that leads out of the checkout (including directly under `.git/`, as
  the permission model follows links), or an unreadable subdirectory. A failure while running logs on the host, stops all running cloud
  tabs and rejects calls without host paths. An error from a cloud tab reaches the agent without the host's
  paths or stack.
- The processes need Node 25 or newer, whose permission model closes the
  network: `createCloud` throws on an older one rather than run them
  without it (and on one older than 20, which has no permission model at
  all). They run on the relay's Node, or on the one `CORECAD_NODE` names
  (a path), so a relay on an older Node can still have the cloud. When
  that Node cannot run at all, the refusal says why in a line, without
  the probe or host paths: no such program, or a library it needs that is
  missing on the host (the official Linux builds of Node 25 and newer need
  `libatomic.so.1`, on Debian and Ubuntu the package `libatomic1`; check
  with `ldd <node> | grep atomic`).
- `server.js` with `CLOUD=1` does the same as a host should: when
  `createCloud` refuses, it logs `the cloud is off: <why>` and runs on as
  without `CLOUD` (relay and store, no cloud, no `keepDir`), and its
  listening line says `(the cloud is off: see above)`.
- It needs `npm install` here: the kernel's packages (`replicad`,
  `replicad-opencascadejs`) at exactly the versions `src/kernel/occ.js`
  loads from the CDN (`cloud/tab.mjs` refuses others). A host that runs the
  cloud must keep its checkout of CoreCAD close to the published page: a
  project saved by a newer page may not open in an older cloud tab (it then
  says so, and the tab is needed).

## The pieces

- `relay.js`: the relay, with no server of its own. A host gives it accepted
  WebSockets (`acceptBrowser(ws, req)`) and MCP requests
  (`handleMcp(req, res, code)`). It uses the official MCP SDK in its
  stateless mode: one request, one answer, no sessions.
  Since 0.6.4 it also carries other pages (`product`, `about`, `firstTool`):
  [Vesper](https://github.com/h0bb3/vesper) connects at `vibedit.app/Vesper`,
  to a relay of its own made from the same file, without a cloud. There
  `shareTools: false` lists a tab's tools under that tab's address only.
- `server.js`: a small stand-alone host (`PORT=8787 BASE=/CoreCAD node
  server.js`; `ALLOW_LOCAL=1` lets pages on localhost connect). Put it behind
  TLS. It allows 300 requests a minute per client address: the address the
  request comes from, unless that is a proxy named in `TRUST_PROXY`
  (addresses or CIDR ranges, comma-separated: `127.0.0.1` for a reverse
  proxy on the machine, Cloudflare's ranges when it connects directly). Only
  then is the address in `CLIENT_IP_HEADER` (`cf-connecting-ip`) used, since
  a client can send that header itself. The proxy must set that header
  itself and never pass the client's on. Behind a proxy without
  `TRUST_PROXY`, all clients share the proxy's 300.
- `test/relay.test.js`: `npm test`, with the SDK's own MCP client on one side
  and a stand-in tab on the other. `test/cloud.test.js`: the handovers, with
  a stand-in cloud; `test/cloud-tab.test.js`: the real cloud tab.
  `test/hardening.test.js`: the cloud's network and read checks, the
  screenshot proxy, watch and share, and the client address (Node only, no
  `npm install`).
- `cloud/`: the cloud tab. `pool.js` (what the relay is given), `child.mjs`
  (one process), `tab.mjs` (CoreCAD's commands with no screen), `env.mjs`
  and `worker-boot.mjs` (what the page's code expects of a browser),
  `hooks.mjs` (the kernel from `node_modules` instead of the CDN).
- `store.js`: the store of shared folders and files (see below), with no
  server of its own either: a host gives it requests (`handle(req, res, op)`).
  `server.js` mounts it at `{BASE}/store` when `STORE_DIR` is set
  (`STORE_DEV=1`: `Authorization: Bearer dev` counts as signed in, for
  tickets). `test/store.test.js` tests it through the page's own client.
- `../src/api/bridge.js`: the tab's end. `../tools/e2e_bridge.py`: the whole
  chain with the real page and the real kernel.
- `../src/api/mirror.js`: what a tab shows a watching page and what comes
  back. `../view.html` and `../src/viewer.js`: the watching page.
  `../tools/e2e_view.py`: a tab and a watching page through this relay.

The public CoreCAD connects to the relay mounted at `vibedit.app/CoreCAD`
(the same `relay.js`, in that server). `?bridge=ws://localhost:8787/CoreCAD/ws`
points a page at a relay on your own machine instead; only localhost is
accepted there.

Relay 0.3.0 takes 128 tools from a tab (64 before): CoreCAD has 75 commands
where it has shared folders.

## The store: shared folders and files

`store.js` keeps folders and files for CoreCAD pages that hold their links
(`docs/COMMANDS.md`, "Shared folders and files"). The sharing client
(`src/share/crypto.js`) encrypts names, file versions and keys and sends a
token derived from the link secret. The store keeps the token's hash.
While the tab is away the client runs on the same host as the relay and
store, where the model and the complete link are readable. What the store
decides is who may do what:

- A request names a link (the id of the folder or file it opens) and its
  token. It reaches that folder or file and what is under it, never above.
- `view` reads; `edit` also makes folders and files, saves versions, renames,
  and uses the bin; `owner` also makes links of any kind and takes off any
  link at or under it. Any link makes view links to what it reaches; they go
  when it goes. A top folder keeps one owner link at least.
- Every save is a new version, and names the version it was made from: it is
  refused (409) when someone saved since. The bin keeps things 30 days.
- A top folder needs a ticket, which only a signed-in person of the host gets
  (`identify(req)`); what is under it counts for that person (by default
  200 MB, 5000 folders and files, 20 top folders), who can also delete a top
  folder of theirs for good (`mine`, `mine-delete`).
- Since 0.2.0 a signed-in person keeps **places**: the links they hold, so
  that every browser they sign in from has their folders (`places`,
  `places-add`, `places-remove`; 1000 at most). **The store can read these
  links**, and so open what they open: the owner chose that over a
  passphrase. The page signs in through the host (at vibedit.app: `/CoreCAD/folders?signin=<state>`,
  a key for the store only, sent to `signed-in.html`).

| `POST {BASE}/store/…` | Body | Answer |
|---|---|---|
| `ticket` | (signed in) | `{ ticket, expires, used, quota, topFolders, maxTopFolders }` |
| `root` | `{ ticket, node: { id, name }, link: { h, wrap, note? } }` | a top folder with its owner link |
| `node` | `{ link, token, node }` | the path from the link's folder to it, sealed; its children or versions; its links |
| `read` | `{ link, token, node, version }` | the sealed bytes |
| `create` | `{ link, token, parent, node: { id, kind, name, wrap } }` | a folder or an empty file |
| `save` | a line of JSON `{ link, token, node, base }`, then the sealed bytes | `{ version }`, or 409 with the newest |
| `rename`, `delete` | `{ link, token, node, name }`, `{ …, deleted }` | |
| `link-add`, `link-remove` | `{ link, token, node, add: { h, kind, wrap, note? } }`, `{ …, id }` | |
| `mine`, `mine-delete` | (signed in), `{ id }` | the person's top folders and space |
| `places` | (signed in) | `{ places: [{ address, name, kind, access, added }], used, quota, … }` |
| `places-add`, `places-remove` | (signed in) `{ places: [{ address, name, kind, access }] }`, `{ address }` | `{ places }` |

## The messages between tab and relay

| From | Message |
|---|---|
| tab | `{ type: 'hello', code, tools: [{ name, description, inputSchema }], instructions }` |
| relay | `{ type: 'ready', version }` |
| relay | `{ type: 'call', id, name, arguments }` (from its arrival to the tab's answer the tab counts an agent as busy) |
| tab | `{ type: 'result', id, content: [...], isError? }` (MCP tool-result content) |
| relay | `{ type: 'seen', what }` an MCP client listed the tools |
| relay | `{ type: 'replaced' }` another tab connected with the same code |
| relay | `{ type: 'ready', version, viewers: [id] }` since 0.2.0: who watches already |
| relay | `{ type: 'viewer', id, on }` a page has begun or stopped watching |
| tab | `{ type: 'show', data, to? }` for its viewers (for one of them): passed on as it is |
| relay | `{ type: 'input', from, data }` what a viewer sent |
| tab | `{ type: 'forget' }` requests removal of the kept copy and private exports |
| relay | `{ type: 'forgot' }` the copy and its exports are gone; the tab clears the pending request |
| tab | `{ type: 'took', id, ask? }` it has the call; since 0.6.2 with `ask: true` it waits for the answer below |
| relay | `{ type: 'go', id }` or `{ type: 'gone', id }`, since 0.6.2 and only to `ask`: run it, or do not (the cloud has it, or it is over) |
| relay | close 1013 instead, since 0.6.1: the cloud is off and the copy is still on the relay's disk; nothing is deleted, and the tab keeps the code and tries again |
| relay | `{ type: 'deleted' }`, then close 4410: since 0.6.0, its owner deleted this copy elsewhere; the tab takes a new address. Since 0.6.1 also in answer to a `hello` under such an address, and to the `hello` of a queued `forget` (which the tab then counts as done) |

Between a watching page and the relay:

| From | Message |
|---|---|
| page | `{ type: 'watch', code }` |
| relay | `{ type: 'watching', version, host }` host: whether the tab is there |
| relay | `{ type: 'host', on }` the tab has come or gone; the page waits |
| relay | `{ type: 'show', data }` what the tab shows (`src/api/mirror.js` says what is in it) |
| page | `{ type: 'input', data }` |

A relay before 0.2.0 closes a `watch` with 4401; the tab sees no `viewers` in
`ready` and says in its dialog that the relay is an older one.

The relay closes a tab with a reason: 4400 bad hello, 4401 no valid code,
4403 page not allowed, 4408 no hello in time, 4409 replaced, 4413 message too
large, 4429 full.

## Cloud copies by sign-in (relay 0.6.0)

A signed-in person reaches their kept projects without a code: a socket to
`{base}/ws` whose first message is `owner` (from an allowed page, like a
tab's hello) asks one question, gets one answer, and is closed. A copy is
named by an `id` that is not the code (a hash of the kept key), and only the
identity that kept a project sees or touches it.

| From | Message |
|---|---|
| page | `{ type: 'owner', auth, op: 'list' }` |
| relay | `{ type: 'copies', dormantAfterMs, copies: [{ id, name, at, bytes, exports, connected, fresh, resting }] }` |
| page | `{ type: 'owner', auth, op: 'get', id }` |
| relay | `{ type: 'copy', id, name, doc }` the packed project (gzip, base64), to download or open |
| page | `{ type: 'owner', auth, op: 'delete', id }` |
| relay | `{ type: 'deleted', id }` the relay reports removal of the stored copy. The code can be reused |

The relay closes an `owner` socket with 4403 when the sign-in is missing or
not valid (or the relay keeps no cloud copies, or its cloud is off), 4404 when the id is not a
copy of this person's, 4400 for an `op` other than list, get or delete, and
4413 when the copy cannot be deleted. A tab connected under a deleted copy's
address, elsewhere, hears `deleted` and is closed with 4410.

**A deleted address stays deleted (0.6.1).** The relay remembers the key of
each address whose copy its owner deleted (`keepDir/<key>.deleted`, empty:
neither the code nor the person), at most `maxDeleted` (20 000; the oldest
go first). A tab that still has such a code, asleep or offline at the time
or a page from before 0.6.0 reloading, gets `deleted` and 4410 at its hello
instead of making the copy again, and `corecad_status` and calls to it say
that its owner deleted it. A delete whose mark cannot be written deletes
nothing (4413); one cut short after its mark is finished when the relay
starts. One person deletes at most `maxDeletesPerHour` (60) copies an hour
(4429; counted in memory only). Exports go before the project, so a delete
that stops halfway is not done. The cloud tab says the project's `name` with a
changed `doc`, so the list shows the name the cloud left (from an older
cloud tab the relay reads it from the project). Deleting a cloud copy
leaves the local project intact.

**Addresses rest.** A kept project's address rests after `dormantAfterMs`
without a tab or a call (`DORMANT_DAYS` for `server.js`: default 30, 0 never).
A resting address refuses work in the cloud: tool calls answer with an error
that says so, `corecad_status` says it rests, and GET or DELETE of an export
answers 423. A code and a file id do not wake it; only its tab connecting
again does. Nothing is deleted by time: the project stays for its owner, who
sees `resting` in the list.
