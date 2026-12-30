// view.html#<code>: a page that watches a CoreCAD tab, for a headset or a phone. It shows what the
// tab shows, live, and points at it: what is pointed at and clicked here is what "this" means in the
// tab and to an agent that works there. It has no model of its own and no kernel: the tab sends the
// triangles (api/mirror.js) through the relay (bridge/relay.js), and does the picking with the
// camera this page looks with. In a headset the model stands in the room at its real size (view/xr.js).
// The joints the tab shows have handles here too (view/joint-handle.js; Joints: all of them): dragging
// one moves the part on its joint in the tab, as one step there.
import { createViewport } from './view/viewport.js';
import { relayUrl } from './api/bridge.js';
import { unpackMesh, unpackBodies } from './api/mirror.js';
import { codeFrom, createScanner } from './view/scan.js';
import { jointHandle, handleAt, takeHold, dragValue, drawJointHandle } from './view/joint-handle.js';
import { HANDS } from './view/xr.js';

const id = (x) => document.getElementById(x);
// The code of the tab that is watched: in the address behind the #, or the one this browser watched last.
const KEY = 'corecad.view.code';
const kept = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
let code = codeFrom(decodeURIComponent(location.hash.slice(1))) ?? codeFrom(kept());
const RETRY_S = [1, 2, 5, 10];
let ws = null,
  attempt = 0,
  timer = 0,
  hostOn = false,
  fitted = false,
  lastPoint = 0,
  list = [],
  joints = [], // every joint, as the tab says it stands, and whether the tab shows its handle
  jointsAll = false, // Joints: the handle of every one
  hold = null, // a joint's handle taken hold of: what view/joint-handle.js takeHold gave, and `value`
  hotJoint = null, // the part whose handle the mouse is on
  lastJoint = 0;
const meshes = new Map();

function say(text, kind = '') {
  id('status').textContent = text;
  id('status').className = 'status ' + kind;
}
const send = (data) => {
  if (ws?.readyState === WebSocket.OPEN && hostOn) ws.send(JSON.stringify({ type: 'input', data }));
};
const camAt = (p) => ({ view: view.view, vp: view.vp, p });
/** The handles shown here: those the tab shows, or all; a ring stays where it was taken hold of. */
function handles() {
  if (view.xr.active) return [];
  return joints.filter((j) => j.shown || jointsAll).map((j) => jointHandle(view.view, view.vp, hold?.part === j.part && j.type === 'revolute' ? { ...j, at: hold.at } : j));
}
const jointAt = (p) => handleAt(handles(), ...p);
/** Where the joint in hand is, to the tab: as it goes (not too often), and when it is let go. */
function sendJoint(done) {
  const now = performance.now();
  if (!done && now - lastJoint < 50) return;
  lastJoint = now;
  send({ kind: 'joint', part: hold.part, value: hold.value, done });
}

/** The joint that is held is put back where it was. */
function letGo() {
  if (!hold) return;
  hold.value = hold.value0; // put back where it was
  sendJoint(true);
  hold = null;
  view.dirty();
}
const view = createViewport(id('viewport'), {
  marks: true, // the numbers the tab sends are drawn here
  over: () => [...document.querySelectorAll('.bar > *, .hands, .ask')], // the view cube keeps out from under these
  viewer: true, // dragging turns the model, but for a joint's handle: that moves its part, in the tab
  touchDraws: (p) => !!jointAt(p),
  down: (p, e) => {
    const h = e.button === 0 ? jointAt(p) : null;
    hold = h ? takeHold(view.view, view.vp, h, ...p) : null;
    if (hold) {
      hold.value = hold.value0;
      view.canvas.style.cursor = 'grabbing';
    }
  },
  move: (p, e) => {
    if (hold) {
      const v = dragValue(view.view, view.vp, hold, ...p, e.ctrlKey);
      if (v !== null && v !== hold.value) {
        hold.value = v;
        sendJoint(false);
      }
      return;
    }
    const on = jointAt(p)?.part ?? null;
    if (on !== hotJoint) {
      hotJoint = on;
      view.canvas.style.cursor = on ? 'grab' : '';
      view.dirty();
    }
    view.hover(view.pick(...p));
    const now = performance.now();
    if (now - lastPoint > 80) {
      lastPoint = now;
      send({ kind: 'point', cam: camAt(p) });
    }
  },
  up: (p, e) => {
    if (!hold) return send({ kind: 'click', cam: camAt(p), shift: e.shiftKey });
    sendJoint(true);
    hold = null;
    view.canvas.style.cursor = '';
    view.dirty();
  },
  cancel: letGo,
  taken: letGo, // a headset took the view
  leave: () => {
    view.hover(null);
    send({ kind: 'point', cam: null });
  },
  error: (message) => say(message, 'bad'),
  errorBox: id('view-error'),
  ready: () =>
    view.xr.mode().then((mode) => {
      id('xr').hidden = !mode;
      id('xr-help').hidden = !!mode;
      // what the hands do there, to read before the headset shows the model (in it, the plate's ? has the same list)
      id('hands').replaceChildren(
        ...HANDS.map(([key, text]) => {
          const line = document.createElement('div'),
            name = document.createElement('b');
          name.textContent = key;
          line.append(name, ' ' + text);
          return line;
        })
      );
      id('hands').hidden = !mode;
      if (mode === 'immersive-ar') id('xr').textContent = 'Enter: the model in your room';
    }),
  xrPoint: (cam) => {
    view.hover(cam ? view.pick(...cam.p, 'all', false, cam) : null);
    send({ kind: 'point', cam });
  },
  xrClick: (cam, e) => send({ kind: 'click', cam, shift: !!e.shiftKey }),
  xrSection: (section) => send({ kind: 'section', section }),
  // B or Y, or a switch of the plate under the model
  xrButton: (name) => (name === 'xray' ? send({ kind: 'xray' }) : name === 'joints' && allJoints(!jointsAll)),
  xrJoint: (part, value, done) => send({ kind: 'joint', part, value, done }),
  xrEnded: () => {
    id('xr').classList.remove('active');
    id('xr').textContent = 'Enter headset view';
    view.dirty();
  },
});
// for the tests: what this page has been shown
const seen = { select: [], labels: [], half: null, xray: false, joints: [] };
view.planes(false); // the origin planes are the tab's business
// the joints' handles; where one stands is what the tab says (it keeps a joint inside its limits)
view.overlay((ctx) => {
  for (const h of handles().reverse()) {
    const hot = hold ? hold.part === h.part : hotJoint === h.part;
    drawJointHandle(ctx, view.view, view.vp, h, {
      hot,
      label: hot ? `${+h.value.toFixed(2)}${h.type === 'revolute' ? '°' : ' mm'}` : '',
      drag: hold?.part === h.part ? { ...hold, value: h.value } : null,
    });
  }
});
window.corecadView = {
  view,
  send,
  seen,
  get meshes() {
    return meshes.size;
  },
  get bodies() {
    return list.length;
  },
  get on() {
    return hostOn;
  },
  /** The joint handles shown here, where to take hold of each on the page (as corecad.jointHandles in the tab). */
  get jointHandles() {
    const r = view.canvas.getBoundingClientRect();
    return handles().map((h) => {
      const n = h.kind === 'ring' ? Math.round((h.ring.points.length - 1) * 0.12) : 0,
        at = h.kind === 'ring' ? h.ring.points[n] : [(h.arrow.a[0] + 3 * h.arrow.b[0]) / 4, (h.arrow.a[1] + 3 * h.arrow.b[1]) / 4],
        ahead = h.kind === 'ring' ? h.ring.points[n + 8] : null;
      return { part: h.part, kind: h.kind, own: h.own, x: at[0] + r.left, y: at[1] + r.top, ahead: ahead && [ahead[0] + r.left, ahead[1] + r.top], value: h.value };
    });
  },
};

/** What the tab shows (api/mirror.js). */
function show(d) {
  try {
    if (d.kind === 'mesh') meshes.set(d.key, unpackMesh(d.mesh));
    else if (d.kind === 'bodies') {
      list = Array.isArray(d.list) ? d.list : [];
      const keys = new Set(list.map((b) => b.key));
      for (const k of [...meshes.keys()]) if (!keys.has(k)) meshes.delete(k);
      view.setBodies(unpackBodies(list, meshes));
      if (!fitted && list.length) {
        view.fit();
        fitted = true;
      }
    } else if (d.kind === 'select') view.select((seen.select = Array.isArray(d.hits) ? d.hits : []));
    else if (d.kind === 'section') {
      view.section((seen.half = d.half ?? null));
      plate();
    } else if (d.kind === 'xray') {
      view.xray((seen.xray = !!d.on));
      id('xray').classList.toggle('active', !!d.on);
      plate();
    } else if (d.kind === 'labels') view.labels((seen.labels = Array.isArray(d.list) ? d.list : []));
    else if (d.kind === 'joints') {
      joints = seen.joints = (Array.isArray(d.list) ? d.list : []).filter((j) => typeof j?.part === 'string' && Array.isArray(j.at) && Array.isArray(j.along) && Number.isFinite(j.value));
      id('joints').hidden = !joints.length;
      plate();
      view.dirty();
    }
    else if (d.kind === 'name') {
      id('name').textContent = String(d.name ?? 'CoreCAD');
      document.title = `${d.name} — CoreCAD view`;
    }
  } catch (e) {
    say('Something the tab sent could not be shown: ' + (e?.message ?? e), 'bad');
  }
}
function host(on) {
  hostOn = on;
  say(on ? 'Live from the CoreCAD tab' : 'Waiting for the CoreCAD tab: open it and choose Connect', on ? 'on' : '');
}
function open() {
  clearTimeout(timer);
  say(attempt ? 'Connecting again…' : 'Connecting…');
  const socket = new WebSocket(relayUrl());
  ws = socket;
  socket.onopen = () => socket.send(JSON.stringify({ type: 'watch', code }));
  socket.onmessage = (e) => {
    let m;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    if (m.type === 'watching') {
      attempt = 0;
      host(!!m.host);
      try {
        localStorage.setItem(KEY, code); // opened again without a code in its address, this page watches the same tab
      } catch {
        /* a browser without storage: the address has it */
      }
    } else if (m.type === 'host') host(!!m.on);
    else if (m.type === 'show') show(m.data ?? {});
  };
  socket.onerror = () => {};
  socket.onclose = (e) => {
    if (socket !== ws) return;
    ws = null;
    hostOn = false;
    // 44xx: refused, and trying again will not help
    if (e.code === 4401) return say(/hello/.test(e.reason) ? 'The relay cannot show a model to a second device yet: it is an older one.' : 'This address is not a whole one. Scan the code in the Connect dialog of CoreCAD again.', 'bad');
    if (e.code === 4403) return say('This page may not use the relay.', 'bad');
    if (e.code === 4429) return say('Too many devices are watching this tab already.', 'bad');
    const wait = RETRY_S[Math.min(attempt++, RETRY_S.length - 1)];
    say(`The relay is not answering. Trying again in ${wait} s.`);
    timer = setTimeout(open, wait * 1000);
  };
}

id('fit').onclick = () => view.fit();
id('xray').onclick = () => send({ kind: 'xray' });
id('whole').onclick = () => send({ kind: 'section', section: null });
/** Joints: the handle of every joint, or of those the tab shows only. */
function allJoints(on) {
  jointsAll = on;
  id('joints').classList.toggle('active', jointsAll);
  plate();
  view.dirty();
}
id('joints').onclick = () => allJoints(!jointsAll);
/** What a headset has besides the model (view/xr.js): the plate's switches, as this page's bar has them, and the
 *  handles of the joints that are shown. */
function plate() {
  view.xr.menu([
    { id: 'section', label: 'Section', on: !!seen.half },
    { id: 'xray', label: 'X-ray', on: seen.xray },
    ...(joints.length ? [{ id: 'joints', label: 'Joints', on: jointsAll }] : []),
  ]);
  view.xr.joints(joints.filter((j) => j.shown || jointsAll));
}
plate();
id('xr').onclick = () => {
  if (view.xr.active) return view.xr.exit();
  view.xr.enter().then(
    () => {
      id('xr').classList.add('active');
      id('xr').textContent = 'Leave headset view';
    },
    (e) => say('The headset view could not be started: ' + e.message, 'bad')
  );
};

// ---- which tab: scan its code with a camera of this device, or paste its address
/** Watches the tab with this code from now on. */
function watch(next) {
  code = next;
  history.replaceState(null, '', location.pathname + location.search + '#' + code);
  clearTimeout(timer);
  attempt = 0;
  const old = ws;
  ws = null;
  old?.close();
  hostOn = false;
  fitted = false;
  list = [];
  meshes.clear();
  view.setBodies([]);
  view.select([]);
  view.labels([]);
  joints = [];
  hold = null;
  id('joints').hidden = true;
  id('ask').hidden = true;
  plate();
  open();
}
const scanner = createScanner({
  video: id('camera'),
  say: (text, kind = '') => {
    id('scan-says').textContent = text;
    id('scan-says').className = kind;
  },
  found: (found) => {
    id('scanning').hidden = true;
    watch(found);
  },
});
id('scan').onclick = id('scan-first').onclick = id('scan-again').onclick = () => {
  id('scanning').hidden = false;
  id('scan-again').hidden = true;
  scanner.start().then((looking) => {
    id('scan-next').hidden = !looking || scanner.cameras < 2;
    id('scan-again').hidden = looking;
  });
};
id('scan-next').onclick = () => scanner.next();
id('scan-stop').onclick = () => {
  scanner.stop();
  id('scanning').hidden = true;
};
id('paste').onchange = id('paste').onpaste = (e) => {
  const text = e.type === 'paste' ? e.clipboardData?.getData('text') : id('paste').value,
    found = codeFrom(text);
  if (found) watch(found);
  else if (String(text ?? '').trim()) say('That is not the address of a CoreCAD tab. Copy it from the Connect dialog there.', 'bad');
};
window.corecadView.scanner = scanner;

if (code) watch(code);
else {
  id('ask').hidden = false;
  say('Which CoreCAD tab? Scan its code, or paste its address.');
}
