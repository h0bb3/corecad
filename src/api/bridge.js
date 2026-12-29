// The tab's end of the CoreCAD bridge (bridge/relay.js): lets an MCP client such as
// Claude use the commands of THIS tab.
//
// A tab cannot be connected TO, so it connects out, to the relay, and names a code.
// The MCP client connects to the address that ends in the same code. The code is made
// here, from 144 random bits, and kept in this browser: it is the key to this tab's
// commands (and to nothing else), until "New address" replaces it.
//
// Nothing is sent anywhere until the person chooses Connect.
//
// The cloud (bridge/relay.js, "THE CLOUD"): where the relay offers it, the person is signed in (their
// sign-in goes in the hello) and has not turned it off, the tab sends its project (packed) with each
// answer and after changes by hand, and says `took` as soon as a call comes. A tab that is away (closed, asleep, frozen in the background) is then stood in
// for by a cloud tab on that project, and gets its work back (`cloud`) when it is there again. A relay that says
// `asks` (0.6.2) answers each `took` with `go` or `gone`, and the tab runs a call only on a `go` that came soon after
// it asked: a tab frozen with a call in hand finds the cloud did it, and does not do it again (t608).
//
// Deleting that copy (New address, Disconnect, the cloud turned off, signing out) must not depend on the
// tab being connected at that moment. The code goes in a list in this browser (KEY_FORGET) and stays
// there until the relay has taken the `forget`: the tab says hello with that code (and the sign-in the
// relay asks of its owner), then `forget`, then closes. A relay with t554 answers `forgot`; an older one
// echoes a clean close. Both clear the queue. A relay whose cloud is off while the copy is still on its disk
// closes with 1013 instead (0.6.1, t603): nothing is deleted yet. A code whose copy its owner deleted meanwhile
// (Your cloud copies) is refused with 4410 (0.6.1, t604): that is done too. Until
// then the tab tries again (after an outage, on `online`, after a sign-in, when the page is opened), and
// the Connect dialog says that the deletion waits. A code still in the list is not connected again.

const DEFAULT_URL = 'wss://vibedit.app/CoreCAD/ws';

export const INSTRUCTIONS =
  'CoreCAD is a parametric CAD program open in the user\'s browser tab; these tools work in that tab, on the model the user sees. ' +
  'The relay sees complete links passed through MCP. With cloud work on, the host stores the model and private cloud exports unencrypted. A resting address keeps its copy. The tab requests deletion of its copy when you disconnect, choose New address, sign out or turn off cloud work. If the cloud service is down, the deletion waits until it is back. Another tab with the same address can upload its local project under it again, except after a delete under Your cloud copies. ' +
  'While the tab is away, there is no live selection. Screenshots render on the server, export with download returns a private fileId (required over 64 KiB), and list_shared/save_shared use a supplied link. ' +
  'Units are millimetres, Z is up. Start with get_state. A project is made of parts; each part has its own history of features and its own place. ' +
  'The project, each part and group and each feature has a description: what it is, what it is for and why it is made so, as comments are in code. Read them in get_state before changing a model; write one for each thing you make (edit_document, edit_part, edit_feature with "description"), and keep them true when you change it: they are how the next agent, or the user, knows what the model is meant to do. ' +
  'There is one way to do each thing, and a solid is made in these steps: add_part (an empty part), add_sketch (an empty sketch on a plane of it, or on a flat face), add_to_sketch (shapes), then extrude, revolve, sweep (along a path sketch) or loft (through sketches at offsets); fillet and chamfer its edges, shell hollows it, mirror makes a half whole. ' +
  'A box is a rectangle extruded, a cylinder a circle extruded, a hole a circle cut from its face, a ball a half disc revolved. ' +
  'A thread is one tooth revolved with a rise (one feature for all its turns, never a stack of slices): draw the tooth beside the axis line so that it reaches a little into the body, and give revolve a rise and 360 degrees for each turn. ' +
  'A new part stands at the origin: edit_part names it, move_part places it, copy_part repeats it (linked: the copy follows the original), combine joins another part to it or cuts one out of it. ' +
  'add_group makes a container (a place and no shape: moving, turning, hiding, colouring or exporting it does that to what is in it); move_part puts parts into it. ' +
  'A mechanism is made with joints: put the moving part under what it moves on (move_part with parent), then add_joint: "revolute" turns it about an axis (a door, a lid, a lever, a wheel), "slider" slides it along one (a button, a piston, a drawer), the axis taken from a hole, a pin, an edge or a face; edit_joint moves it within its limits; follow_joint makes joints move together (gears, a rack), pin_part closes a loop (a crank and its rod). ' +
  'Everything stays editable: set_dimension changes a sketch, edit_feature a feature, and what is built on it follows; a size given as a formula of named numbers (set_number: wall, clearance) follows them. ' +
  'Every change answers with the bodies\' volumes and any problems: read them, and use screenshot to look at the result (set_view turns the camera). ' +
  'A command that cannot be built changes nothing and says why. Changes are undo steps in the user\'s page (undo). ' +
  'When the user says "this", "here" or "that": they have clicked something in the page or hold their mouse on it. get_selection tells what; ' +
  'and the word "this" can be given wherever a command takes a face, edges, a part or a feature id. ' +
  'measure tells how big something is and how far apart two things are; check_interference reports any overlapping solids in the assembled model with their overlap volume in mm³ and world bounds; check_clearance finds parts closer to each other than a printing gap, with the least distance in mm and the nearest points; check_thickness measures local wall thickness for 3D printing and reports thin areas per part; check_draft measures draft angles against a mould\'s pull direction and reports walls that are too steep and undercuts; recommend_orientation ranks the six ways to lay the model on a 3D printer\'s plate by overhang, plate contact and height. ' +
  'inspect_section measures area, perimeter, loops and extents through the visible solids. Use export with section for the same cut. ' +
  'inspect_holes lists every cylindrical hole with diameter, depth, axis, position and the metric screw it is near, for a drill table. ' +
  'center_of_mass checks whether the visible assembly balances on its base and reports its mass and signed margin in mm. ' +
  'get_bom lists visible parts with sizes, colors and material totals at 100% infill. Set a part’s material with edit_part. ' +
  'The person can also mark a part, a face, an edge or a point and write a note on it, a speech bubble in the page: when they say "fix what I marked", "my note" or "the notes", list_notes gives each with its text, the part, what it marks and the point (in space and in the part\'s own frame, mm), and "use" to give to a command; get_state says how many are open. When you have done what one asks, edit_note replies in its thread with what you did and resolves it. add_note puts a note of your own on the model, to show the person something there. ' +
  'To look inside a model, set_section cuts it open along a plane and set_xray draws it see-through; both change the picture, not the model, and screenshot shows them. ' +
  'The user has the same in the page, and get_selection says how they are looking ("looking"): what they point at may be inside. ' +
  'import brings in a STEP solid, a closed STL mesh as a faceted solid in mm, or the parts of another CoreCAD project with their histories. ' +
  'Where the page has shared folders (list_shared is among the tools), projects are kept by link: list_shared looks, open_shared and save_shared open and save, and import with a link brings a shared file in as a linked import, kept as its file has it until update_import. A link is a key: pass on only links made for that (share_link). ' +
  'set_color colours a part or single faces. For Blender and 3D viewers, export as "glb" with named parts and face colours. For printing, export as "3mf": every part is then an object of its own in the slicer, with its name and colours. For laser cutting or 2.5D CNC, export a flat face, sketch or section as 1:1 mm "dxf" or "svg". ' +
  'CoreCAD is updated often: get_state says under "app" when a newer one is published, and reload_app loads it.';

/** Where the relay is. ?bridge=ws://localhost:… overrides it, for development only: never another host. */
export function relayUrl(search = location.search) {
  const given = new URLSearchParams(search).get('bridge');
  if (given) {
    try {
      const u = new URL(given);
      if ((u.protocol === 'ws:' || u.protocol === 'wss:') && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return u.href;
    } catch {
      /* not an address: the default */
    }
  }
  return DEFAULT_URL;
}

/** The address an MCP client is given: the relay's /mcp/ with the code. */
export const addressFor = (wsUrl, code) => wsUrl.replace(/^ws/, 'http').replace(/\/ws\/?$/, '/mcp/') + code;

export function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
}

/** What corecad.run answered, as the content of an MCP tool result. A screenshot goes as a picture. */
export function toContent(answer) {
  if (!answer?.ok) return { isError: true, content: [{ type: 'text', text: String(answer?.error ?? 'The command failed.') }] };
  const r = answer.result,
    prefix = 'data:image/png;base64,';
  if (r?.format && r.filename && !r.downloaded && r.bytes > 65536 && (r.text || r.base64))
    return toContent({ ok: false, error: 'The inline export limit is 64 KiB. Ask for download: true.' });
  if (r && typeof r.png === 'string' && r.png.startsWith(prefix)) {
    const { png, ...rest } = r;
    return { content: [{ type: 'image', data: png.slice(prefix.length), mimeType: 'image/png' }, { type: 'text', text: JSON.stringify(rest) }] };
  }
  return { content: [{ type: 'text', text: JSON.stringify(r ?? null) }] };
}

/** How long after its last command an agent still counts as being at work: it thinks between commands. */
export const QUIET_MS = 20000;

/**
 * What to tell the person at the page about an agent that uses the tab, from the bridge's state:
 * null when none is at work; else `busy` (a command is running now), a sentence, and `until`
 * (when the sentence stops being true by itself, in ms; null while a command runs).
 * @param {object} b       the bridge's state
 * @param {Set<string>} reads   the commands that look at the model and do not change it
 */
export function activity(b, reads, now = Date.now()) {
  if (b?.status !== 'on') return null;
  if (b.busy > 0) return { busy: true, text: `An agent is ${reads.has(b.running) ? 'looking at' : 'changing'} the model · ${b.running}`, until: null };
  if (b.last && now - b.last.at < QUIET_MS)
    return { busy: false, text: `An agent is at work · last: ${b.last.name}${b.last.ok ? '' : ' (refused)'}`, until: +b.last.at + QUIET_MS };
  return null;
}

const RETRY_S = [1, 2, 5, 10, 30, 60];
const MAX_ANSWER = 6e6; // the relay takes 8 MB; leave room

/**
 * @param {object} o
 * @param {(name: string, args: object, origin: object) => Promise<{ok: boolean}>} o.run   corecad.run
 * @param {{name: string, description: string, input: object}[]} o.tools  corecad.tools
 * @param {(state: object) => void} [o.onChange]
 * @param {string} [o.url]        the relay's WebSocket address
 * @param {string} [o.keySuffix]  keeps test runs out of the real settings
 * @param {() => object} [o.doc]   the project as it is now
 * @param {(doc: object) => Promise<string>} [o.pack]   the project packed (gzip, base64), for the cloud
 * @param {(work: { doc?: string, calls: number }) => void} [o.onCloud]   the cloud's work, while this tab was away
 * @param {() => string | null} [o.auth]   the person's sign-in, when they are signed in: the cloud stands in only then
 */
/** onViewer(id, on): a page has begun or stopped watching this tab; onInput(id, data): what it sent (api/mirror.js). */
export function createBridge({ run, tools, onChange = () => {}, onViewer = () => {}, onInput = () => {}, url = relayUrl(), keySuffix = '', doc = () => null, pack = async () => '', onCloud = () => {}, context = () => ({}), auth = () => null }) {
  const KEY_CODE = 'corecad.bridge.code' + keySuffix,
    KEY_ON = 'corecad.bridge.on' + keySuffix,
    KEY_CLOUD = 'corecad.bridge.cloud' + keySuffix,
    KEY_FORGET = 'corecad.bridge.forget' + keySuffix, // codes whose cloud copy is to go: until the relay has taken it
    KEY_KEPT = 'corecad.bridge.kept' + keySuffix; // codes the cloud stood in for: the relay may keep a copy under them
  const read = (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  };
  const write = (k, v) => {
    try {
      v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v);
    } catch {
      /* a browser without storage: the code lives as long as the tab */
    }
  };
  const CODE = /^[A-Za-z0-9_-]{20,64}$/;
  const codes = (k) => {
    try {
      const a = JSON.parse(read(k) ?? '[]');
      return Array.isArray(a) ? a.filter((c) => CODE.test(String(c))) : [];
    } catch {
      return [];
    }
  };
  const writeCodes = (k, a) => write(k, a.length ? JSON.stringify([...new Set(a)].slice(-64)) : null);
  const madeHere = new Set(); // codes this page made that no relay has said ready to: no copy can be under them
  let code = read(KEY_CODE);
  if (!CODE.test(code ?? '')) {
    code = newCode();
    madeHere.add(code);
    write(KEY_CODE, code);
  }
  let ws = null,
    session = null,
    wanted = false,
    attempt = 0,
    timer = null;
  // busy: commands that were asked and are not answered yet; running: the one that is being done;
  // recent: the last dozen, oldest first: { name, ok, at, ms }.
  // viewing: the relay passes what this tab shows on to pages that watch it; viewers: how many do.
  // cloud: the person lets the cloud stand in (on unless turned off); offered: the relay has a cloud, for those signed in;
  // standIn: it stands in for this tab (signed in, and on); away: it has this project now.
  const state = { status: 'off', note: '', calls: 0, last: null, seenAt: null, busy: 0, running: null, recent: [], viewing: false, viewers: 0, cloud: true, offered: false, standIn: false, away: false, forgetting: 0, forgetWhy: '' },
    asked = [],
    watching = new Set();
  const changed = () => onChange(view());
  const view = () => ({ ...state, forgetting: forgetList().length, forgettingThis: forgetList().includes(code), forgetBusy: !!flushing, code, url, address: addressFor(url, code), wanted });
  const watched = (id, on) => {
    if (on === watching.has(id)) return;
    on ? watching.add(id) : watching.delete(id);
    state.viewers = watching.size;
    onViewer(id, on);
  };

  state.cloud = read(KEY_CLOUD) !== '0';
  // asks: the relay answers `took` (0.6.2), and a `go` counts only if it came within goMs of asking (t608). The relay
  // holds off any handover until goMs after its last `go`, so a `go` that counts is never one the cloud does too.
  let asks = false,
    goMs = 0;
  const waiting = new Map(); // call id -> { m, at }: calls this tab asked to run, on this socket
  let epoch = 0, // handovers to the cloud, as the relay counts them: a project sent is of the latest one
    sentContext = null,
    sentDoc = null, // the project as last sent
    docTimer = null;
  /** What goes with the project: the page's context, and its name (for the person's list of cloud copies). */
  const extras = () => ({ ...context(), name: String(doc()?.meta?.name ?? '').slice(0, 120) });
  const sending = () => state.standIn && !state.away && ws?.readyState === WebSocket.OPEN;
  const say = (m) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m));
  /** The project packed, when it is not the one last sent (else null); '' when it is too big to send. */
  async function packed() {
    const d = doc();
    if (!d || d === sentDoc) return null;
    const socket = ws, current = epoch;
    const p = await pack(d);
    if (socket !== ws || current !== epoch || !sending() || doc() !== d) return null;
    sentDoc = d;
    return p.length < MAX_ANSWER ? p : '';
  }
  async function upload(received) {
    const socket = ws, current = epoch;
    clearTimeout(docTimer);
    if (!sending()) return;
    const p = await packed();
    if (!sending() || socket !== ws || current !== epoch) return;
    const extra = extras();
    if (p !== null) say({ type: 'doc', doc: p || null, epoch, received, ...extra });
    else if (JSON.stringify(extra) !== sentContext) say({ type: 'context', epoch, ...extra });
    sentContext = JSON.stringify(extra);
  }
  // a tab in the background may be frozen at any moment: what it has goes now, and the relay is told
  if (typeof document !== 'undefined')
    document.addEventListener('visibilitychange', () => {
      if (!state.standIn) return;
      say({ type: 'hidden', on: document.hidden });
      if (document.hidden) upload();
      else if (state.away) say({ type: 'back' });
    });

  // ---- Deleting the relay's copy under a code, reliably (see the top of this file) ----
  const OPEN = 1;
  let flushing = null,
    forgetTimer = null,
    forgetTry = 0;
  const pendingHere = new Set(); // what the browser refused to store: this page keeps it while it is open
  const forgetList = () => [...new Set([...codes(KEY_FORGET), ...pendingHere])];
  const keptAdd = (c) => codes(KEY_KEPT).includes(c) || writeCodes(KEY_KEPT, [...codes(KEY_KEPT), c]);
  /** The relay may keep a copy under `c`: the cloud stood in for it, or the relay refused it as another
   *  sign-in's (4403), or the cloud stands in now; or may (a copy made before this list was kept: signed in
   *  with the cloud on, under a code this page did not just make). A forget with no copy behind it costs little. */
  const mayKeep = (c) =>
    codes(KEY_KEPT).includes(c) || (c === code && (state.standIn || (state.cloud && !!auth() && !madeHere.has(c))));
  const queue = (c) => {
    writeCodes(KEY_FORGET, [...codes(KEY_FORGET), c]);
    if (!codes(KEY_FORGET).includes(c)) pendingHere.add(c); // only where the browser would not keep it
  };
  const done = (c) => {
    pendingHere.delete(c);
    writeCodes(KEY_FORGET, codes(KEY_FORGET).filter((x) => x !== c));
    writeCodes(KEY_KEPT, codes(KEY_KEPT).filter((x) => x !== c));
  };
  /** Says `forget` for code `c`: on `socket` (this tab's own, past its hello) or, when there is none (or it
   *  went meanwhile), on a socket of its own. 'ok' only when the relay has taken it; else 'offline',
   *  'signin' (4403: the owner's sign-in is needed), 'refused', or 'unsynced' (the cloud's work on this
   *  tab's own project could not be brought in: the copy stays, so that nothing is lost). */
  function deliver(c, socket = null) {
    return new Promise((resolve) => {
      let sent = false,
        got = false,
        over = false,
        unsynced = false,
        awaitWork = false,
        guard = null;
      const finish = (r) => {
        if (over) return;
        over = true;
        clearTimeout(guard);
        resolve(r);
      };
      const say = () => {
        if (over) return;
        if (!forgetList().includes(c)) {
          // another tab of this browser has delivered it meanwhile (and may have made a new copy since)
          socket.close(1000);
          return finish('gone');
        }
        sent = true;
        socket.send(JSON.stringify({ type: 'forget' }));
        socket.close(1000); // after the forget: the relay echoes the close only when it has read what came before
      };
      const end = (e) => {
        const n = e?.code ?? 0;
        if (sent && (got || (e?.wasClean && n === 1000))) return finish('ok');
        if (n === 4410) return finish('ok'); // its owner deleted the copy and its address already (relay 0.6.1)
        if (unsynced) return finish('unsynced');
        // 1013 (relay 0.6.1): its cloud is off and the copy is still on its disk, so nothing is deleted yet (t603)
        finish(n === 1013 ? 'later' : n === 4403 ? 'signin' : n >= 4400 && n < 4500 && ![4408, 4409, 4429].includes(n) ? 'refused' : 'offline');
      };
      const heard = (e) => {
        let m;
        try {
          m = JSON.parse(e.data);
        } catch {
          return;
        }
        if (m.type === 'forgot') got = true;
        else if (m.type === 'ready' && !sent) {
          // The cloud worked on this tab's own project while it was away: that work comes in first (as
          // when the tab connects), and only then does the copy go. Under an old address it is let go.
          if (m.away && c === code) awaitWork = true;
          else say();
        } else if (m.type === 'cloud' && awaitWork && !sent) {
          awaitWork = false;
          if (!m.doc) return say();
          Promise.resolve()
            .then(() => onCloud(m))
            .then(
              (applied) => (applied ? say() : ((unsynced = true), socket.close())),
              () => ((unsynced = true), socket.close())
            );
        }
        // anything else (a call for the old address) is not for this socket: it ends when the copy goes
      };
      // a guard of its own: a socket that never closes cleanly must not hold up the list for ever
      const arm = () =>
        (guard = setTimeout(() => {
          try {
            socket.close();
          } catch {
            /* closed already */
          }
          finish(unsynced ? 'unsynced' : 'offline');
        }, 20000));
      if (socket && socket.readyState !== OPEN) socket = null; // it went meanwhile: a socket of its own then
      if (socket) {
        socket.onmessage = heard;
        socket.onclose = end;
        socket.onerror = () => {};
        arm();
        return say();
      }
      try {
        socket = new WebSocket(url);
      } catch {
        return finish('offline');
      }
      arm();
      socket.onopen = () => {
        // The relay lets only its owner's sign-in delete a copy, so the sign-in goes along even with the
        // cloud turned off; this socket asks for nothing else.
        const a = auth();
        socket.send(
          JSON.stringify({
            type: 'hello',
            code: c,
            app: 'corecad',
            instructions: INSTRUCTIONS,
            tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.input })),
            ...(a ? { cloud: true, auth: a } : {}),
          })
        );
      };
      socket.onmessage = heard;
      socket.onclose = end;
      socket.onerror = () => {};
    });
  }
  /** Delivers every waiting `forget`; `main`: {code, socket}, this tab's own connection for that code. Tries
   *  again after an outage; after a refusal it waits for a sign-in, Connect, Try again or the next page load. */
  function flush(main = null) {
    clearTimeout(forgetTimer);
    if (flushing) return main ? flushing.then(() => flush(main)) : flushing;
    flushing = (async () => {
      const whys = new Set(),
        list = forgetList();
      if (main && !list.includes(main.code)) list.push(main.code);
      for (const c of list) {
        if (c !== main?.code && !forgetList().includes(c)) continue; // delivered by another tab meanwhile
        const r = await deliver(c, main?.code === c ? main.socket : null);
        if (r === 'ok') done(c);
        else if (r === 'gone') pendingHere.delete(c);
        else whys.add(r);
      }
      if (main && main.socket.readyState !== 3) main.socket.close();
      state.forgetWhy = ['unsynced', 'signin', 'refused', 'later', 'offline'].find((w) => whys.has(w)) ?? '';
      if (!whys.size) forgetTry = 0;
      if (whys.has('offline') || whys.has('later')) {
        const wait = RETRY_S[Math.min(forgetTry++, RETRY_S.length - 1)];
        forgetTimer = setTimeout(flush, wait * 1000);
      }
    })().finally(() => {
      flushing = null;
      changed();
      // a connection that waited for the deletion of its own code's copy
      if (wanted && !ws && !forgetList().includes(code) && state.status !== 'on') open();
    });
    changed();
    return flushing;
  }
  /** This tab's connection, when it is connected under code `c` and has no cloud work coming in: taken
   *  from the bridge, to say `forget` on. Else null: a socket of its own does it, and brings that work in. */
  function hand(c) {
    if (c !== code || state.status !== 'on' || state.away || ws?.readyState !== OPEN) return null;
    const socket = ws;
    ws = null;
    for (const id of [...watching]) watched(id, false);
    state.viewing = false;
    state.away = false;
    state.standIn = false;
    return { code: c, socket };
  }
  if (typeof window !== 'undefined') window.addEventListener?.('online', () => forgetList().length && flush());

  function open() {
    clearTimeout(timer);
    if (forgetList().includes(code)) {
      // the copy under this code is to go first: a connection now would make it again
      state.status = 'retrying';
      state.note = {
        signin: 'The cloud copy of this address waits to be deleted: sign in under Folders as the account that made it.',
        refused: 'The bridge refused to delete the cloud copy of this address. Try again under Connect.',
        unsynced: "The cloud's work on this project could not be brought into this tab, so its cloud copy is kept. Try again under Connect.",
        later: "The server's cloud is off just now, so the cloud copy of this address cannot be deleted yet. It is deleted when the cloud is back.",
      }[state.forgetWhy] ?? 'Deleting the cloud copy of this address first. Waiting for the server to reply.';
      changed();
      if (!flushing) flush();
      return;
    }
    state.status = attempt ? 'retrying' : 'connecting';
    changed();
    let socket;
    try {
      socket = new WebSocket(url);
    } catch (e) {
      return closed(socket, { code: 0, reason: String(e?.message ?? e) });
    }
    ws = socket;
    socket.onopen = () =>
      socket.send(
        JSON.stringify({
          type: 'hello',
          code,
          app: 'corecad',
          instructions: INSTRUCTIONS,
          tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.input })),
          ...(state.cloud && auth() ? { cloud: true, auth: auth() } : {}),
        })
      );
    socket.onmessage = async (e) => {
      if (socket !== ws) return;
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.type === 'ready') {
        attempt = 0;
        session = Symbol(); // separate history even on an immediate reconnect to the same address
        state.status = 'on';
        state.note = '';
        state.viewing = Array.isArray(m.viewers); // an older relay does not say, and does not pass anything on
        for (const id of m.viewers ?? []) watched(id, true);
        state.offered = !!m.cloud;
        state.standIn = !!m.standIn;
        asks = Number(m.asks) > 0;
        goMs = Number(m.asks) / 2;
        waiting.clear();
        madeHere.delete(code);
        if (state.standIn) keptAdd(code);
        state.away = !!m.away; // the cloud worked while this tab was away: its work comes first
        epoch = Number(m.epoch) || 0;
        sentDoc = null;
        changed();
        if (state.standIn && typeof document !== 'undefined' && document.hidden) say({ type: 'hidden', on: true });
        upload();
      } else if (m.type === 'viewer') {
        watched(m.id, !!m.on);
        changed();
      } else if (m.type === 'input') {
        if (watching.has(m.from)) onInput(m.from, m.data);
      } else if (m.type === 'seen') {
        state.seenAt = new Date();
        changed();
      } else if (m.type === 'replaced') {
        // The same address was connected from another tab: that one has it now. Do not fight over it.
        wanted = false;
        state.note = 'This address is now connected from another CoreCAD tab.';
      } else if (m.type === 'away') {
        // the cloud has the project: this tab did not answer in time (it was asleep, or frozen)
        state.away = true;
        epoch = Number(m.epoch) || epoch;
        changed();
        if (typeof document === 'undefined' || !document.hidden) say({ type: 'back' });
      } else if (m.type === 'cloud') {
        epoch = Number(m.epoch) || 0;
        if (m.doc) {
          const applied = await onCloud(m);
          if (socket !== ws) return;
          if (!applied) {
            state.note = 'Sync paused. Your cloud changes are safe. Reconnect to retry.';
            wanted = false;
            socket.close();
            return;
          }
        }
        state.away = false;
        sentDoc = null;
        await upload(m.received);
        changed();
      } else if (m.type === 'call') {
        if (state.standIn && asks) {
          // run it when the relay says it is still ours: frozen with it, the cloud may have done it meanwhile
          waiting.set(m.id, { m, at: Date.now() });
          say({ type: 'took', id: m.id, ask: true });
          return;
        }
        if (state.standIn) say({ type: 'took', id: m.id });
        answer(socket, m);
      } else if (m.type === 'go' || m.type === 'gone') {
        const w = waiting.get(m.id);
        if (!w) return;
        // A `go` that waited out a freeze may be older than the relay's handover: ask again. Date.now, not a monotonic
        // clock, since that may stand still while the device sleeps. A `go` for a call behind one still waiting is
        // asked again too, so that calls are done in the order they came (the relay answers in order).
        if (m.type === 'go' && (Date.now() - w.at > goMs || waiting.keys().next().value !== m.id)) {
          w.at = Date.now();
          say({ type: 'took', id: m.id, ask: true });
          return;
        }
        waiting.delete(m.id);
        if (m.type === 'go') answer(socket, w.m);
      }
    };
    socket.onclose = (e) => closed(socket, e);
    socket.onerror = () => {};
  }

  // One call at a time, each after the one before it has been answered. A call whose connection is over by its turn
  // is not started: the relay has given it to the cloud, or told the agent (t608).
  let turn = Promise.resolve();
  function answer(socket, m) {
    asked.push(m);
    state.busy = asked.length;
    state.running = asked[0].name; // commands are done one at a time, in the order they were asked
    changed();
    const mine = turn.then(() => {
      if (socket === ws) return answerNow(socket, m);
      asked.splice(asked.indexOf(m), 1);
      state.busy = asked.length;
      state.running = asked[0]?.name ?? null;
      changed();
    });
    turn = mine.catch(() => {});
    return mine;
  }
  async function answerNow(socket, m) {
    const started = Date.now();
    let result;
    try {
      // Only the commands that were announced; run() refuses anything else by name anyway.
      result = toContent(tools.some((t) => t.name === m.name) ? await run(m.name, m.arguments ?? {}, { source: 'agent', session }) : { ok: false, error: `CoreCAD has no tool "${m.name}".` });
    } catch (e) {
      result = toContent({ ok: false, error: String(e?.message ?? e) });
    }
    const out = { type: 'result', id: m.id, ...result };
    // the project as the command left it, with the answer: the relay keeps it for the cloud
    let late = null;
    if (sending()) {
      const p = await packed();
      if (p !== null) Object.assign(out, { doc: p || null, epoch, ...extras() });
      else if (['set_view', 'set_section', 'set_xray', 'save_shared', 'open_shared'].includes(m.name)) await upload();
    }
    let payload = JSON.stringify(out);
    if (payload.length > MAX_ANSWER && 'doc' in out) {
      late = { type: 'doc', doc: out.doc, epoch, ...extras() };
      delete out.doc;
      payload = JSON.stringify(out);
    }
    if (payload.length > MAX_ANSWER)
      payload = JSON.stringify({
        type: 'result',
        id: m.id,
        ...toContent({ ok: false, error: `The answer is ${Math.round(payload.length / 1e6)} MB, too large to send. For an export, ask for download: true (it is saved in the user's browser).` }),
      });
    asked.splice(asked.indexOf(m), 1);
    state.busy = asked.length;
    state.running = asked[0]?.name ?? null;
    state.calls++;
    state.last = { name: m.name, ok: !result.isError, at: new Date() };
    state.recent = [...state.recent, { ...state.last, ms: Date.now() - started }].slice(-12);
    state.seenAt = state.last.at;
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(payload);
      if (late) socket.send(JSON.stringify(late));
    }
    changed();
  }

  function closed(socket, e) {
    if (socket !== ws && socket !== undefined) return; // an old socket: a newer one is in charge
    ws = null;
    waiting.clear();
    for (const id of [...watching]) watched(id, false);
    state.viewing = false;
    state.away = false;
    state.standIn = false;
    if (e?.code === 4410) {
      // Another tab requested owner deletion. From relay 0.6.1 a tab that missed it is refused too, at its hello (t604).
      writeCodes(KEY_KEPT, codes(KEY_KEPT).filter((x) => x !== code));
      code = newCode();
      madeHere.add(code);
      write(KEY_CODE, code);
      wanted = false;
      write(KEY_ON, null);
      state.status = 'off';
      attempt = 0;
      state.note = 'This address was deleted with its cloud copy, and it is not used again. The project is still in this tab. Choose Connect to use a new address.';
      return changed();
    }
    // 44xx: the relay refused this tab (the page is not allowed, the bridge is full): trying again will not help now.
    const refused = e?.code >= 4400 && e.code < 4500 && e.code !== 4408;
    // refused as the owner's (a copy made before the list of copies was kept, and the sign-in gone): one to delete
    if (e?.code === 4403 && /owner/i.test(e.reason ?? '')) keptAdd(code);
    if (refused && e.code !== 4409) state.note = 'The bridge refused the connection: ' + (e.reason || 'no reason given') + '.';
    if (!wanted || refused) {
      wanted = wanted && !refused;
      state.status = 'off';
      attempt = 0;
      return changed();
    }
    const wait = RETRY_S[Math.min(attempt, RETRY_S.length - 1)];
    attempt++;
    state.status = 'retrying';
    state.note = `The bridge is not answering. Trying again in ${wait} s.`;
    timer = setTimeout(open, wait * 1000);
    changed();
  }

  return {
    get state() {
      return view();
    },
    connect() {
      wanted = true;
      attempt = 0;
      state.note = '';
      write(KEY_ON, '1');
      ws?.close();
      ws = null;
      open();
    },
    disconnect() {
      // the person takes the agent away: no copy stays behind for the cloud, also when the bridge is not reached now
      if (mayKeep(code)) {
        queue(code);
        flush(hand(code));
      }
      wanted = false;
      attempt = 0;
      clearTimeout(timer);
      write(KEY_ON, null);
      state.note = '';
      const socket = ws;
      ws = null;
      socket?.close();
      state.status = 'off';
      for (const id of [...watching]) watched(id, false);
      state.viewing = false;
      changed();
    },
    /** For a page that hands its work over (src/moved.js): disconnects, with the running command done, the cloud's
     *  work brought in and its copy deleted. Resolves with '' or, when a copy may still be there (and with it work
     *  that this tab does not have), why (forgetWhy); 'busy' when a command is still running. */
    async leave(ms = 25000) {
      const end = Date.now() + ms,
        within = (p) => Promise.race([p, new Promise((r) => setTimeout(r, Math.max(0, end - Date.now())))]),
        earlier = flushing; // a round that began before this address was on its list
      this.disconnect();
      const over = await within(turn.then(() => true));
      await within(flushing);
      if (earlier && forgetList().includes(code)) await within(flush());
      return !over ? 'busy' : forgetList().length ? state.forgetWhy || 'offline' : '';
    },
    /** Switch codes and request deletion of any copy under the old address. */
    renew() {
      const old = code,
        keep = mayKeep(old);
      if (keep) queue(old);
      const main = keep ? hand(old) : null;
      code = newCode();
      madeHere.add(code);
      write(KEY_CODE, code);
      if (keep) flush(main);
      if (wanted) this.connect();
      else changed();
    },
    /** Shows the pages that watch this tab something (api/mirror.js); `to`: one of them only. False when it did not go. */
    show(data, to) {
      if (ws?.readyState !== WebSocket.OPEN || !watching.size) return false;
      const text = JSON.stringify({ type: 'show', data, ...(to === undefined ? {} : { to }) });
      if (text.length > MAX_ANSWER) return false;
      ws.send(text);
      return true;
    },
    /** The project changed: it goes to the relay a moment from now (for the cloud). */
    docChanged() {
      clearTimeout(docTimer);
      if (sending() && doc() !== sentDoc) docTimer = setTimeout(upload, 1000);
    },
    /** Turning off cloud work queues removal of the copy for this address. */
    setCloud(on) {
      const keep = !on && mayKeep(code);
      state.cloud = !!on;
      write(KEY_CLOUD, on ? null : '0');
      if (keep) {
        queue(code);
        flush(hand(code));
      }
      if (wanted) this.connect(); // the hello says it
      else changed();
    },
    /** The person signed in or out: the relay hears of it in a new hello. */
    relink() {
      if (!auth() && (state.standIn || codes(KEY_KEPT).includes(code))) {
        // signed out: a connection that is on still has the owner's sign-in, so the forget goes on it; else it
        // waits for that sign-in (the Connect dialog says so)
        queue(code);
        flush(hand(code));
      } else if (auth() && forgetList().length) flush(); // a sign-in may let a waiting deletion through
      if (wanted) this.connect();
      else changed();
    },
    /** Connects again if the person had it connected when the page was last open. */
    resume() {
      if (forgetList().length) flush(); // a deletion the person asked for, from an earlier visit
      if (read(KEY_ON) === '1') this.connect();
    },
    /** The signed-in person's cloud copies, also those of codes this browser no longer has (t551): `op` list, get
     *  (with `id`) or delete (with `id`). Resolves with the relay's answer; rejects with a sentence for the person. */
    copies(op, id) {
      return new Promise((resolve, reject) => {
        const a = auth();
        if (!a) return reject(Error('Sign in under Folders to see your cloud copies.'));
        let socket,
          answer = null;
        try {
          socket = new WebSocket(url);
        } catch {
          return reject(Error('The bridge cannot be reached.'));
        }
        const guard = setTimeout(() => socket.close(), 20000);
        socket.onopen = () => socket.send(JSON.stringify({ type: 'owner', op, ...(id ? { id } : {}), auth: a }));
        socket.onmessage = (e) => {
          try {
            answer = JSON.parse(e.data);
          } catch {
            /* not for us */
          }
        };
        socket.onclose = (e) => {
          clearTimeout(guard);
          if (answer) return resolve(answer);
          // a relay from before t551 takes the question for a hello without a code
          reject(Error(e.code === 4401 ? 'This server does not list cloud copies yet.' : e.code === 4404 ? 'The server could not find that cloud copy.' : e.reason ? e.reason : 'The bridge cannot be reached.'));
        };
        socket.onerror = () => {};
      });
    },
    /** The id the relay shows for this address's own copy (relay.js copyId), to mark it in the list. */
    async copyId() {
      const hex = async (t) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, '0')).join('');
      return (await hex('corecad-copy:' + (await hex(code)))).slice(0, 32);
    },
    /** Tries the waiting deletions again now (the Connect dialog's Retry). */
    retryForget() {
      forgetTry = 0;
      return flush();
    },
  };
}
