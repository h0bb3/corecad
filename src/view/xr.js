// The model in a headset (WebXR): the same scene as on the screen, standing in the room at its real
// size. Hands hold it, turn it and size it; a hand points at a face or an edge as the mouse does; a
// hand cuts it open. Nothing here knows about documents or features: what is pointed at and clicked
// is handed on as a camera that looks along the hand's ray (camera-math.js, rayCamera), and the
// page picks with it exactly as it picks under the mouse.
//
//   trigger          point and choose (the other trigger held: one more, as Shift does)
//   grip             take hold of the model; both grips: size it and turn it between the hands
//   grip and trigger of the same hand: fine: the model moves a fifth as far as the hand
//   stick up, down   bigger, smaller, about the hand
//   stick pressed    back to its real size, in front of you
//   A or X           cut the model open through its middle, and whole again
//   B or Y           see-through, and back
//
// Under the model stands a plate with the switches the view's bar has on the screen (the page says which:
// menu()), and how big the model stands: a hand points at one and its trigger sets it. The joints the page
// shows (joints()) have handles in the room, a ring round the axis or an arrow along it: a hand points at
// one, and with its trigger held the part goes with the ray (view/joint-hand.js). The plate's last switch,
// "?", is the headset's own: under the switches it lists what the hands do (HANDS), until the list's own ×
// (or ? again) puts it away.
//
// With the model cut open the plate has a second row: the plane the cut lies along (XY, XZ or YZ) and Flip, the
// other half, as the bar on the screen has. Beside the model, on the plane of the cut, stands a small arrow: a
// hand points at it, and with its trigger held the cut goes with the hand, along the arrow. The view says what
// cut there is (cut()).
import * as M from './camera-math.js';
import { SECTION_PLANES, halfSpace, sectionAxis, sectionOf } from './section.js';
import { AXIS_COLORS } from './gizmo.js';
import { rayOnHandle, holdJoint, handValue, heldPlace, ringFrame, ringPoint } from './joint-hand.js';

/** A millimetre of the model is a millimetre of the room. */
export const XR_SCALE = 0.001;
/** What the hands do, in words: the help on the plate in the headset, and on a page before the headset is put on. */
export const HANDS = [
  ['Trigger', 'point and choose; hold the other trigger for a second thing: the distance'],
  ['Grip', 'hold the model; both grips: size it and turn it'],
  ['Grip + trigger', 'of one hand: fine, it moves a fifth as far'],
  ['Stick', 'up and down: bigger, smaller; pressed: real size, in front of you'],
  ['A or X', 'cut open, through the middle; again: whole'],
  ['B or Y', 'see-through'],
  ['The plate', 'under the model: point at a switch and pull the trigger; ? is this list, and its × puts it away'],
  ['A cut', 'with Section on, the plate has its plane (XY, XZ, YZ) and Flip, the other half. Its depth: point at the small arrow beside the model, hold the trigger and move your hand'],
  ['A joint', 'point at its ring or arrow and hold the trigger: the part goes with your hand'],
];
/** Where a browser keeps that the help was put away ('off'). */
const HELP_KEY = 'corecad.xr.help';
/** The handles of joints, in metres of the room whatever size the model stands at: a ring's radius, an arrow's
 *  length (the chosen part's own: `own` times that), and how near a hand's ray has to pass to be on one. */
export const HANDLE = { ring: 0.035, arrow: 0.06, own: 1.3, reach: 0.014 };
const HANDLE_INK = 0xc27a1f,
  HANDLE_HOT = 0xffb24a;
/** The arrow of a cut, in metres of the room: its length, the side of the square that lies in the plane of the cut
 *  round its foot (as wide as a hand's ray may pass from the arrow and still be on it), and how far outside the
 *  model it stands. It has the colour of the axis the cut moves along, as the arrow on the screen has, with a
 *  white rim. */
export const CUT_HANDLE = { arrow: 0.045, square: 0.028, gap: 0.03 };
/** The cut's own switches on the plate: the three planes, as the bar on the screen has them, and the other half. */
const CUT_SWITCHES = [...Object.keys(SECTION_PLANES).map((plane) => ({ id: plane, label: plane })), { id: 'flip', label: 'Flip' }];
const CUT_WORDS = 'Cut along';

// The plate: a row of switches and, at its end, how big the model stands; under it, while the model is cut open,
// the row of the cut (`cut` high); under the rows, the help. Measured in mm; its picture has PLATE.px pixels to
// the mm, so that it is sharp from an arm's length.
const PLATE = { h: 20, cut: 17, pad: 2.5, gap: 2, inner: 5, font: 7.5, small: 6.5, px: 5 };
// The help: at least this wide; a line of it this high; this much between two things and round them all; and
// the × in its corner that puts it away, this big.
const HELP = { w: 262, line: 8.6, between: 3.2, pad: 7, gap: 5, close: 11 };
const plateFont = (c, size, weight = 600) => (c.font = `${weight} ${size}px system-ui, "Segoe UI", sans-serif`);
function rounded(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
/**
 * Where everything stands on the plate, in mm from its top left corner: { w, h, row, cells: [{ x, w }], scaleAt,
 * cuts, cutAt, under, lines, keyW, close }. The switches are a row of the height `row` along the top, in the
 * middle of the plate's width. Under it, with a cut, the cut's row: cuts: [{ id, label, x, w }] (the planes and
 * 'flip'), its words at cutAt. Under the rows (`under`) the help, when there is one: lines: [{ key, rows: [text],
 * y }], each key in a column `keyW` wide, and close: { x, y, w, h }, the × in its corner that puts it away (null
 * without the help).
 * `c`: a canvas's 2D context, to measure the words with. items: [{ id, label, on }]; help: [[key, text]] or null;
 * cut: the model is cut open.
 */
export function layPlate(c, items, help = null, cut = false) {
  plateFont(c, PLATE.font);
  let x = PLATE.pad;
  const cells = items.map((item) => {
    const cell = { x, w: c.measureText(item.label).width + 2 * PLATE.inner };
    x += cell.w + PLATE.gap;
    return cell;
  });
  plateFont(c, PLATE.small);
  const row = x + PLATE.inner + c.measureText('1 : 12.5').width + PLATE.pad,
    lay = { w: row, h: PLATE.h, row: PLATE.h, cells, scaleAt: x + PLATE.inner - PLATE.gap, cuts: [], cutAt: 0, under: PLATE.h, lines: [], keyW: 0, close: null };
  // the row of the cut: its words, the three planes and, a little apart, the other half
  let second = 0;
  if (cut) {
    let at = PLATE.pad + PLATE.inner + c.measureText(CUT_WORDS).width + PLATE.inner;
    plateFont(c, PLATE.font);
    for (const { id, label } of CUT_SWITCHES) {
      if (id === 'flip') at += PLATE.inner;
      const w = c.measureText(label).width + 2 * PLATE.inner;
      lay.cuts.push({ id, label, x: at, w });
      at += w + PLATE.gap;
    }
    second = at - PLATE.gap + PLATE.pad;
    lay.under = lay.h += PLATE.cut;
  }
  // each row in the middle of the plate's width
  lay.w = Math.max(row, second, help?.length ? HELP.w : 0);
  for (const cell of cells) cell.x += (lay.w - row) / 2;
  lay.scaleAt += (lay.w - row) / 2;
  for (const cell of lay.cuts) cell.x += (lay.w - second) / 2;
  lay.cutAt = PLATE.pad + PLATE.inner + (lay.w - second) / 2;
  if (!help?.length) return lay;
  plateFont(c, PLATE.small);
  lay.keyW = Math.max(...help.map(([key]) => c.measureText(key).width));
  plateFont(c, PLATE.small, 400);
  lay.close = { x: lay.w - HELP.pad - HELP.close + 2.5, y: lay.under + HELP.pad - 2.5, w: HELP.close, h: HELP.close };
  const room = lay.w - 2 * HELP.pad - lay.keyW - HELP.gap - HELP.close; // the words keep clear of the ×
  let y = lay.under + HELP.pad;
  for (const [key, text] of help) {
    // the words of one thing, on as many lines as they need
    const rows = [''];
    for (const word of text.split(' ')) {
      const longer = rows.at(-1) ? rows.at(-1) + ' ' + word : word;
      if (rows.at(-1) && c.measureText(longer).width > room) rows.push(word);
      else rows[rows.length - 1] = longer;
    }
    lay.lines.push({ key, rows, y });
    y += rows.length * HELP.line + HELP.between;
  }
  lay.h = y - HELP.between + HELP.pad;
  return lay;
}
/** Where the cut's row begins, down the plate: a little under the switches' own. */
const cutTop = (lay) => lay.row - 1.5;
/** Paints the plate (layPlate's `lay`) into a canvas of lay.w x lay.h mm at PLATE.px pixels to the mm. `hot`: what
 *  a hand points at ('switch:' and a switch's id, 'cut:' and one of the cut's, 'close' for the help's ×), or '';
 *  `scale`: how big the model stands ("1 : 1"); `cut`: the cut the model has ({ plane, flip }), or null. */
export function paintPlate(c, lay, items, hot, scale, cut = null) {
  c.setTransform(PLATE.px, 0, 0, PLATE.px, 0, 0);
  c.clearRect(0, 0, lay.w, lay.h);
  rounded(c, 0, 0, lay.w, lay.h, 5);
  c.fillStyle = 'rgba(18, 26, 26, 0.9)';
  c.fill();
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  plateFont(c, PLATE.font);
  /** A switch in a row that begins at y and is h high: set, pointed at, or neither. */
  const cell = (at, y, h, label, on, lit) => {
    if (on || lit) {
      rounded(c, at.x, y + PLATE.pad, at.w, h - 2 * PLATE.pad, 3.5);
      c.fillStyle = on ? (lit ? '#2aa893' : '#1f8f7d') : 'rgba(255, 255, 255, 0.16)';
      c.fill();
    }
    c.fillStyle = on ? '#ffffff' : '#d3e6e1';
    c.fillText(label, at.x + at.w / 2, y + h / 2 + 0.4);
  };
  items.forEach((item, i) => cell(lay.cells[i], 0, lay.row, item.label, item.on, hot === 'switch:' + item.id));
  plateFont(c, PLATE.small);
  c.textAlign = 'left';
  c.fillStyle = '#8fa9a4';
  c.fillText(scale, lay.scaleAt, lay.row / 2 + 0.4);
  if (lay.cuts.length) {
    // the row of the cut: along which plane it lies, and which half is shown
    c.fillText(CUT_WORDS, lay.cutAt, cutTop(lay) + PLATE.cut / 2 + 0.4);
    c.textAlign = 'center';
    plateFont(c, PLATE.font);
    for (const k of lay.cuts) cell(k, cutTop(lay), PLATE.cut, k.label, k.id === 'flip' ? !!cut?.flip : k.id === cut?.plane, hot === 'cut:' + k.id);
    c.textAlign = 'left';
  }
  if (!lay.lines.length) return;
  // the help: a rule under the rows, then each thing a hand does, its name and what it does
  c.fillStyle = 'rgba(255, 255, 255, 0.14)';
  c.fillRect(HELP.pad, lay.under, lay.w - 2 * HELP.pad, 0.4);
  for (const line of lay.lines) {
    plateFont(c, PLATE.small);
    c.fillStyle = '#f3fbf9';
    c.fillText(line.key, HELP.pad, line.y + HELP.line / 2);
    plateFont(c, PLATE.small, 400);
    c.fillStyle = '#b9cfca';
    line.rows.forEach((text, i) => c.fillText(text, HELP.pad + lay.keyW + HELP.gap, line.y + (i + 0.5) * HELP.line));
  }
  // the × that puts the help away, in its corner
  const x = lay.close,
    over = hot === 'close',
    arm = 3.3; // how far in from the corners its two strokes begin
  rounded(c, x.x, x.y, x.w, x.h, 3);
  c.fillStyle = over ? 'rgba(255, 255, 255, 0.24)' : 'rgba(255, 255, 255, 0.09)';
  c.fill();
  c.strokeStyle = over ? '#ffffff' : '#d3e6e1';
  c.lineWidth = 1.1;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x.x + arm, x.y + arm);
  c.lineTo(x.x + x.w - arm, x.y + x.h - arm);
  c.moveTo(x.x + x.w - arm, x.y + arm);
  c.lineTo(x.x + arm, x.y + x.h - arm);
  c.stroke();
}
/** Fine: with the trigger of a hand that holds, the model moves and turns this much of what the hand does. */
export const FINE = 0.2;
/** Letting go of a button moves the hand. What was held is put back where it was this long before (ms). */
export const REWIND_MS = 110;

// A hand is never still: it trembles a millimetre or two, eight times a second or so. What it holds is
// carried by a smoothed hand (the "1 euro filter" of Casiez, Roussel and Vogel, 2012): the slower the
// hand, the more it is smoothed, so that a resting hand is steady and a moving one is followed at once.
const alpha = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff) / dt);
/** A filter for a point: f(point, seconds) gives the smoothed point. minCutoff in Hz at rest; beta: Hz more for each m/s. */
export function oneEuro(minCutoff = 1.2, beta = 15) {
  let prev = null,
    rate = null,
    last = 0;
  return (x, t) => {
    if (!prev) {
      prev = x.slice();
      rate = x.map(() => 0);
      last = t;
      return prev.slice();
    }
    const dt = Math.max(1e-3, t - last);
    last = t;
    const a = alpha(1, dt);
    rate = rate.map((r, i) => r + a * ((x[i] - prev[i]) / dt - r));
    const b = alpha(minCutoff + beta * Math.hypot(...rate), dt);
    prev = prev.map((v, i) => v + b * (x[i] - v));
    return prev.slice();
  };
}
/** The same for a turning, as a quaternion [x, y, z, w]; beta: Hz more for each radian a second. */
export function quatEuro(minCutoff = 1.2, beta = 2.5) {
  let prev = null,
    rate = 0,
    last = 0;
  return (q, t) => {
    if (!prev) {
      prev = q.slice();
      last = t;
      return prev.slice();
    }
    const dt = Math.max(1e-3, t - last);
    last = t;
    const dot = prev[0] * q[0] + prev[1] * q[1] + prev[2] * q[2] + prev[3] * q[3],
      sign = dot < 0 ? -1 : 1; // q and -q are the same turning
    rate += alpha(1, dt) * ((2 * Math.acos(Math.min(1, Math.abs(dot)))) / dt - rate);
    const b = alpha(minCutoff + beta * rate, dt),
      next = prev.map((v, i) => v + b * (sign * q[i] - v)),
      n = Math.hypot(...next) || 1;
    prev = next.map((v) => v / n);
    return prev.slice();
  };
}
/** What a hand that went from one pose ({ p: Vector3, q: Quaternion }) to another does to what it holds, as
 *  a matrix of the room: it is moved and turned with the hand, about the hand. k < 1: that part of it only. */
export function oneHandStep(T, from, to, k = 1) {
  const turn = new T.Quaternion().slerp(to.q.clone().multiply(from.q.clone().invert()), k),
    at = from.p.clone().lerp(to.p, k);
  return new T.Matrix4()
    .makeTranslation(at.x, at.y, at.z)
    .multiply(new T.Matrix4().makeRotationFromQuaternion(turn))
    .multiply(new T.Matrix4().makeTranslation(-from.p.x, -from.p.y, -from.p.z));
}
/** The same for two hands that went from a0, b0 to a1, b1: moved, turned and sized between them. */
export function twoHandsStep(T, a0, b0, a1, b1, k = 1) {
  const v0 = b0.clone().sub(a0),
    v1 = b1.clone().sub(a1),
    s = Math.pow(v1.length() / Math.max(1e-6, v0.length()), k),
    q = new T.Quaternion().slerp(new T.Quaternion().setFromUnitVectors(v0.clone().normalize(), v1.clone().normalize()), k),
    m0 = a0.clone().add(b0).multiplyScalar(0.5),
    m1 = m0.clone().lerp(a1.clone().add(b1).multiplyScalar(0.5), k);
  return new T.Matrix4()
    .makeTranslation(m1.x, m1.y, m1.z)
    .multiply(new T.Matrix4().makeRotationFromQuaternion(q))
    .multiply(new T.Matrix4().makeScale(s, s, s))
    .multiply(new T.Matrix4().makeTranslation(-m0.x, -m0.y, -m0.z));
}

/** How this browser can show it: 'immersive-ar' (the room is seen round the model), 'immersive-vr', or null. */
export async function xrMode(xr = globalThis.navigator?.xr) {
  if (!xr?.isSessionSupported) return null;
  for (const mode of ['immersive-ar', 'immersive-vr']) {
    try {
      if (await xr.isSessionSupported(mode)) return mode;
    } catch {
      /* not allowed here */
    }
  }
  return null;
}

/**
 * A cut through the middle of the model, with the side the head is on taken away: along `plane`, or, with none
 * given, along the origin plane that is most square to the way the head looks at the model. All in the model's
 * own space, in mm.
 * @param {number[]} mid  the middle of the model
 * @param {number[]} eye  where the head is
 * @param {'XY'|'XZ'|'YZ'|null} plane
 * @returns {{ plane: 'XY'|'XZ'|'YZ', at: number, flip: boolean }} as view/section.js has it
 */
export function cutThrough(mid, eye, plane = null) {
  const look = M.sub(eye, mid),
    axis = plane ? SECTION_PLANES[plane] : [0, 1, 2].reduce((best, i) => (Math.abs(look[i]) > Math.abs(look[best]) ? i : best), 0),
    at = Math.round(mid[axis]);
  // not flipped, what is left is everything up to `at` along the axis: right when the head is beyond it
  return { plane: ['YZ', 'XZ', 'XY'][axis], at, flip: eye[axis] < at };
}
/**
 * Where the arrow of a cut stands: in the plane of the cut, beside the model, where it hides nothing of what the
 * cut shows. Of the four sides of the model's box in that plane, the one that `score` likes best; the side it
 * stands on now (`now`) is kept unless another is better by `keep`.
 * @param {{ n: number[], d: number }} half  the half that stays (view/section.js)
 * @param {number[][]} box   the model's box, [[lo], [hi]]
 * @param {number} gap       how far outside the box, in mm
 * @param {(out: number[]) => number} score  how good a side is: `out` points from the model to it
 * @returns {{ at: number[], out: number[] }} its foot, and the way from the model to it
 */
export function cutHandlePlace(half, box, gap, score, now = null, keep = 0.3) {
  const axis = half.n.findIndex((v) => Math.abs(v) > 0.5),
    // the middle of the model, in the plane of the cut
    foot = [0, 1, 2].map((i) => (i === axis ? half.d * half.n[axis] : (box[0][i] + box[1][i]) / 2));
  let best = null;
  for (const i of [0, 1, 2]) {
    if (i === axis) continue;
    for (const side of [1, -1]) {
      const out = [0, 0, 0];
      out[i] = side;
      const worth = score(out) + (now?.[i] === side ? keep : 0);
      if (!best || worth > best.worth) best = { worth, out, at: foot.map((v, k) => (k === i ? v + side * ((box[1][i] - box[0][i]) / 2 + gap) : v)) };
    }
  }
  return { at: best.at, out: best.out };
}
/**
 * Where a cut is when the hand that holds it has gone `moved` mm along its axis (in the model's space) from where
 * it took hold, at `at0`: in whole millimetres, inside the model ([lo, hi] along the axis). A hand trembles: a
 * cut that stands at `now` stays there until the hand is more than 0.7 mm from it.
 */
export function pulledCut(at0, moved, now, lo = -Infinity, hi = Infinity) {
  const v = at0 + moved;
  return Math.abs(v - now) > 0.7 ? Math.min(Math.ceil(hi), Math.max(Math.floor(lo), Math.round(v))) : now;
}

/** Where the model stands when two hands that held it at a0 and b0 are at a1 and b1: moved, turned and sized with them. */
export function twoHands(T, start, a0, b0, a1, b1) {
  const v0 = b0.clone().sub(a0),
    v1 = b1.clone().sub(a1),
    s = v1.length() / Math.max(1e-6, v0.length()),
    q = new T.Quaternion().setFromUnitVectors(v0.clone().normalize(), v1.clone().normalize()),
    m0 = a0.clone().add(b0).multiplyScalar(0.5),
    m1 = a1.clone().add(b1).multiplyScalar(0.5);
  return new T.Matrix4()
    .makeTranslation(m1.x, m1.y, m1.z)
    .multiply(new T.Matrix4().makeRotationFromQuaternion(q))
    .multiply(new T.Matrix4().makeScale(s, s, s))
    .multiply(new T.Matrix4().makeTranslation(-m0.x, -m0.y, -m0.z))
    .multiply(start);
}

/** Where the model stands at first: its middle `ahead` metres in front of the head and a little below it, upright
 *  (the model's Z is up), its front (-Y) towards the person, at its real size. box: [[lo], [hi]] in mm, or null. */
export function standing(T, box, head, forward) {
  const lo = box?.[0] ?? [-10, -10, 0],
    hi = box?.[1] ?? [10, 10, 10],
    centre = new T.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2),
    size = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * XR_SCALE,
    up = new T.Vector3(0, 1, 0),
    f = new T.Vector3(forward.x, 0, forward.z);
  if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
  f.normalize();
  const at = head.clone().addScaledVector(f, Math.max(0.45, size * 0.9 + 0.3));
  at.y = Math.max(0.5, head.y - 0.3);
  const m = new T.Matrix4().makeBasis(new T.Vector3().crossVectors(f, up), f, up).scale(new T.Vector3(XR_SCALE, XR_SCALE, XR_SCALE));
  const moved = centre.applyMatrix4(m);
  return m.setPosition(at.sub(moved));
}

/** How big the model is in the room, as a person says it: "1 : 1", "2 : 1" (twice its size), "1 : 4". */
export function scaleText(factor) {
  const k = factor / XR_SCALE,
    r = (v) => +v.toFixed(v < 10 ? 1 : 0);
  return Math.abs(k - 1) < 1e-6 ? '1 : 1' : k > 1 ? `${r(k)} : 1` : `1 : ${r(1 / k)}`;
}

/**
 * @param {object} o
 * @param {object} o.T         three.js
 * @param {object} o.renderer  its WebGLRenderer
 * @param {object} o.scene     the scene; the hands are put into it
 * @param {object} o.world     the group that holds the model, in mm: it is stood in the room here
 * @param {object} o.hooks     box(): the model's box in mm or null; first(ray): what a ray of the model's space meets
 *                             ({ t } in mm) or null; frame(head, factor): every frame, after the model is placed;
 *                             point(cam | null), click(cam, { shiftKey }), section(section | null), button(name),
 *                             joint(part, value, done), ended(): what the hands do, for the page. button: B or
 *                             Y ('xray'), or a switch of the plate by its id; the switch 'section' is not told
 *                             so: it cuts the model through its middle, or makes it whole (section)
 */
export function createXR({ T, renderer, scene, world, hooks }) {
  let session = null,
    placed = false,
    pointer = 1,
    lastPoint = 0,
    lastTime = 0,
    pointedAt = null, // where the ray of the pointing hand was, a metre along it, when it was last told
    hold = null, // while the model is held: { hands: [i] | [i, j], filters, prev: the smoothed hands a frame ago, history: [{ t, m }] }
    items = [], // the plate's switches: [{ id, label, on }], the page's and then the headset's own "?"
    help = true, // the help is on the plate: so until it is put away, and a browser remembers that it was
    plate = null, // the plate: { canvas, c, texture, mesh, lay, at: where it stands, big: how many times its size, and what is painted on it: stale, hot, scale }
    box = null, // the model's box, as it was in the last frame
    lastHead = null,
    cut = null, // the cut the model has, as the view shows it: { plane, at, flip } (view/section.js), or null
    arrow = null, // the arrow of the cut, in the model's space: { object, ink, pane, tie, at: its foot, n: the way it points, out: the way from the model to it, size }
    handles = []; // the handles of the joints: [{ j, at, size (in the model's mm), object, ink }]
  const camera = new T.PerspectiveCamera(60, 1, 0.02, 60),
    hands = [],
    tmp = new T.Vector3(),
    tmpColor = new T.Color(),
    handleGroup = new T.Group(); // in the model's space
  handleGroup.visible = false;
  world.add(handleGroup);

  try {
    help = globalThis.localStorage?.getItem(HELP_KEY) !== 'off';
  } catch {
    /* a browser that keeps nothing: the help is there each time */
  }
  const factor = () => tmp.setFromMatrixColumn(world.matrix, 0).length();
  /** The plate and the handles are of the headset: the screen has its own bar and its own handles. */
  function extras(on) {
    handleGroup.visible = on;
    if (plate) plate.mesh.visible = on;
  }
  const setWorld = (m) => {
    world.matrix.copy(m);
    world.matrixWorldNeedsUpdate = true;
  };
  /** A hand's ray in the room: where it starts and which way it goes. */
  function rayOf(hand) {
    const o = new T.Vector3().setFromMatrixPosition(hand.ray.matrixWorld),
      d = new T.Vector3(0, 0, -1).transformDirection(hand.ray.matrixWorld);
    return { o, d };
  }
  /** The same ray in the model's own space (mm), as the camera that looks along it. */
  function camOf(hand) {
    const inverse = new T.Matrix4().copy(world.matrixWorld).invert(),
      { o, d } = rayOf(hand);
    o.applyMatrix4(inverse);
    d.transformDirection(inverse);
    return M.rayCamera(o.toArray(), d.toArray());
  }
  const pulse = (hand, strength = 0.4, ms = 25) => {
    try {
      hand.source?.gamepad?.hapticActuators?.[0]?.pulse(strength, ms);
    } catch {
      /* no motor in it */
    }
  };
  /** Sized to its real size when it is nearly that, about a point of the room. */
  function snap(about, hand) {
    const k = factor() / XR_SCALE;
    if (Math.abs(k - 1) > 0.04 || Math.abs(k - 1) < 1e-9) return;
    const s = 1 / k,
      m = new T.Matrix4().makeTranslation(about.x, about.y, about.z).multiply(new T.Matrix4().makeScale(s, s, s)).multiply(new T.Matrix4().makeTranslation(-about.x, -about.y, -about.z));
    setWorld(m.multiply(world.matrix));
    if (hand) pulse(hand, 0.7, 40);
  }
  /** A grip was pressed or let go: who holds the model now. */
  function grab() {
    const held = hands.filter((h) => h.grip);
    if (hold) {
      // The finger that lets go (or takes hold) moves the hand with it. The model is put back where it
      // was a moment before: where it was being held still.
      const back = [...hold.history].reverse().find((s) => s.t <= lastTime - REWIND_MS) ?? hold.history[0];
      setWorld(back.m);
    }
    if (!held.length) {
      if (hold) snap(new T.Vector3().setFromMatrixPosition(hands[hold.hands[0]].ray.matrixWorld), hands[hold.hands[0]]);
      hold = null;
      return;
    }
    hold = { hands: held.map((h) => h.i), filters: held.map(() => ({ p: oneEuro(), q: quatEuro() })), prev: null, history: [{ t: lastTime, m: world.matrix.clone() }] };
  }
  /** Once a frame while the model is held: it goes with the smoothed hands, or a fifth as far when it is held fine. */
  function carry(time) {
    const p = new T.Vector3(),
      q = new T.Quaternion(),
      s = new T.Vector3();
    const now = hold.hands.map((i, n) => {
      hands[i].ray.matrixWorld.decompose(p, q, s);
      return { p: new T.Vector3(...hold.filters[n].p(p.toArray(), time / 1000)), q: new T.Quaternion(...hold.filters[n].q(q.toArray(), time / 1000)) };
    });
    const prev = hold.prev;
    hold.prev = now;
    if (!prev) return;
    const fine = hold.hands.some((i) => hands[i].trigger),
      k = fine ? FINE : 1;
    setWorld((now.length === 2 ? twoHandsStep(T, prev[0].p, prev[1].p, now[0].p, now[1].p, k) : oneHandStep(T, prev[0], now[0], k)).multiply(world.matrix));
    hold.history.push({ t: time, m: world.matrix.clone() });
    while (hold.history.length > 2 && hold.history[1].t < time - 400) hold.history.shift();
  }

  // ---- the plate under the model
  /** The switches the plate has, as the page says them: [{ id, label, on }]. None: no plate. */
  function menu(list) {
    const said = (list ?? []).map((x) => ({ id: String(x.id), label: String(x.label), on: !!x.on })),
      next = said.length ? [...said, { id: 'help', label: '?', on: help }] : [],
      same = next.length === items.length && next.every((x, i) => x.id === items[i].id && x.label === items[i].label),
      set = same && next.every((x, i) => x.on === items[i].on);
    items = next;
    if (!same) makePlate();
    if (plate && !set) plate.stale = true;
    paint();
  }
  /** The cut the model has, as the view shows it: the half that stays (view/section.js, halfSpace), or null: whole. */
  function cutIs(half) {
    const next = half ? sectionOf(half) : null,
      row = !next !== !cut,
      said = row || (!!next && (next.plane !== cut.plane || next.flip !== cut.flip));
    cut = next;
    if (said) for (const hand of hands) hand.pull = null; // another cut than the one a hand took hold of
    if (row) makePlate(); // its row comes or goes
    if (plate && said) plate.stale = true;
    paint();
  }
  /** The plate is made for its switches and for the help, if that is on. It stays where the last one stood. */
  function makePlate() {
    const was = plate;
    if (plate) {
      scene.remove(plate.mesh);
      plate.mesh.geometry.dispose();
      plate.mesh.material.dispose();
      plate.texture.dispose();
      plate = null;
    }
    if (!items.length) return;
    const canvas = document.createElement('canvas'),
      c = canvas.getContext('2d'),
      lay = layPlate(c, items, help ? HANDS : null, !!cut);
    canvas.width = Math.ceil(lay.w * PLATE.px);
    canvas.height = Math.ceil(lay.h * PLATE.px);
    // The middle of the row of switches is where the plate stands and what it turns about: the switches do
    // not move when the help comes or goes under them.
    const texture = new T.CanvasTexture(canvas),
      shape = new T.PlaneGeometry(1, 1).translate(0, lay.row / (2 * lay.h) - 0.5, 0),
      mesh = new T.Mesh(shape, new T.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, side: T.DoubleSide }));
    texture.colorSpace = T.SRGBColorSpace;
    mesh.renderOrder = 28;
    mesh.visible = !!session;
    scene.add(mesh);
    plate = { canvas, c, texture, mesh, lay, at: was?.at ?? null, big: was?.big ?? 1, stale: true, hot: '', scale: '' };
    if (plate.at && lastHead) aimPlate(lastHead);
  }
  /** The plate where it stands, as big as it is there, facing the head. */
  function aimPlate(head) {
    plate.mesh.position.copy(plate.at);
    plate.mesh.scale.set((plate.lay.w / 1000) * plate.big, (plate.lay.h / 1000) * plate.big, 1);
    plate.mesh.lookAt(head);
    plate.mesh.updateMatrixWorld(true);
  }
  /** Paints the plate when what it says has changed: a switch, the one a hand points at, how big the model stands. */
  function paint() {
    if (!plate) return;
    const hot = hands.map((h) => (h.over?.kind === 'plate' ? h.over.spot : '')).find(Boolean) ?? '',
      scale = scaleText(factor());
    if (!plate.stale && hot === plate.hot && scale === plate.scale) return;
    Object.assign(plate, { stale: false, hot, scale });
    paintPlate(plate.c, plate.lay, items, hot, scale, cut);
    plate.texture.needsUpdate = true;
  }
  /** Once a frame: the plate stands at the model's foot, on the side of the head, and faces the head. It goes
   *  with the model, gently, and is as big to the eye wherever the model stands: its real size at half a metre. */
  function standPlate(head, dt) {
    if (!plate) return;
    const lo = box?.[0] ?? [-10, -10, 0],
      hi = box?.[1] ?? [10, 10, 10],
      mid = new T.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2).applyMatrix4(world.matrixWorld);
    let low = Infinity,
      reach = 0;
    for (let i = 0; i < 8; i++) {
      tmp.set(i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]).applyMatrix4(world.matrixWorld);
      low = Math.min(low, tmp.y);
      reach = Math.max(reach, Math.hypot(tmp.x - mid.x, tmp.z - mid.z));
    }
    const to = new T.Vector3(head.x - mid.x, 0, head.z - mid.z),
      far = to.length();
    if (far < 1e-6) to.set(0, 0, 1);
    else to.divideScalar(far);
    // in front of the model, but not nearer the head than an arm bent; under it, but not above the chin
    const out = Math.max(0, Math.min(reach + 0.03, far - 0.3)),
      foot = new T.Vector3(mid.x + to.x * out, low, mid.z + to.z * out),
      big = Math.min(12, Math.max(0.6, foot.distanceTo(head) / 0.5)),
      want = foot.setY(Math.max(head.y - 1.2, Math.min(low - (0.03 + plate.lay.row / 2000) * big, head.y - 0.1)));
    if (!plate.at) Object.assign(plate, { at: want, big });
    else {
      const k = 1 - Math.exp(-dt / 0.1);
      plate.at.lerp(want, k);
      plate.big += (big - plate.big) * k;
    }
    aimPlate(head);
  }
  /** Where a hand's ray (in the room) meets the plate: { kind: 'plate', spot, reach }, or null. spot: what is
   *  there, as paintPlate has it: 'switch:' and a switch's id, 'cut:' and one of the cut's, 'close', or ''. */
  function onPlate(from, d) {
    if (!plate?.at) return null;
    const e = plate.mesh.matrixWorld.elements,
      w = plate.mesh.scale.x,
      h = plate.mesh.scale.y,
      right = new T.Vector3(e[0], e[1], e[2]).divideScalar(w),
      up = new T.Vector3(e[4], e[5], e[6]).divideScalar(h),
      normal = new T.Vector3(e[8], e[9], e[10]),
      facing = d.dot(normal);
    if (Math.abs(facing) < 1e-6) return null;
    const t = tmp.copy(plate.at).sub(from).dot(normal) / facing;
    if (t <= 0 || t > 3) return null;
    // from the middle of the row of switches: across, and up (the rest hangs below)
    const hit = from.clone().addScaledVector(d, t).sub(plate.at),
      x = hit.dot(right),
      y = hit.dot(up),
      row = (h * plate.lay.row) / plate.lay.h;
    if (Math.abs(x) > w / 2 + 0.004 || y > row / 2 + 0.004 || y < row / 2 - h - 0.004) return null;
    // in the plate's own millimetres, from its left edge and down from its top
    const lay = plate.lay,
      mm = (x / w + 0.5) * lay.w,
      down = lay.row / 2 - (y / h) * lay.h,
      no = lay.close,
      near = 1.5,
      among = (cells) => cells.findIndex((c) => mm >= c.x && mm <= c.x + c.w);
    let spot = '';
    if (down <= lay.row) spot = among(lay.cells) < 0 ? '' : 'switch:' + items[among(lay.cells)].id;
    else if (down <= lay.under) spot = among(lay.cuts) < 0 ? '' : 'cut:' + lay.cuts[among(lay.cuts)].id;
    else if (no && mm >= no.x - near && mm <= no.x + no.w + near && down >= no.y - near && down <= no.y + no.h + near) spot = 'close';
    return { kind: 'plate', spot, reach: t };
  }
  /** The help comes or goes, and the browser remembers which. */
  function setHelp(on) {
    help = on;
    try {
      globalThis.localStorage?.setItem(HELP_KEY, help ? 'on' : 'off');
    } catch {
      /* a browser that keeps nothing */
    }
    for (const item of items) if (item.id === 'help') item.on = help;
    makePlate();
    paint();
  }
  /** A cut through the middle of the model, the head's side away: along a plane, or the one the head looks at most squarely. */
  function throughMiddle(plane = null) {
    const inverse = new T.Matrix4().copy(world.matrixWorld).invert(),
      lo = box?.[0] ?? [-10, -10, 0],
      hi = box?.[1] ?? [10, 10, 10],
      mid = [0, 1, 2].map((i) => (lo[i] + hi[i]) / 2),
      eye = (lastHead ?? new T.Vector3()).clone().applyMatrix4(inverse).toArray();
    return cutThrough(mid, eye, plane);
  }
  /** What a hand points at on the plate is set (onPlate's spot). */
  function press(spot) {
    if (spot === 'close') return help && setHelp(false); // the × of the help
    const colon = spot.indexOf(':'),
      id = spot.slice(colon + 1);
    if (spot.startsWith('cut:')) {
      // the cut's own row: another plane (through the middle again, as on the screen), or the other half
      if (cut) hooks.section?.(id === 'flip' ? { ...cut, flip: !cut.flip } : throughMiddle(id));
      return;
    }
    const item = items.find((x) => x.id === id);
    if (!item || colon < 0) return;
    if (id === 'help') return setHelp(!help); // the headset's own switch
    if (id !== 'section') return hooks.button?.(id);
    hooks.section?.(item.on ? null : throughMiddle());
  }

  // ---- the handles of the joints
  let ringShape = null,
    shaftShape = null,
    headShape = null;
  /** A handle of the size 1, standing at the origin along z: a ring of that radius, or an arrow of that length. */
  function handleFor(j) {
    ringShape ??= new T.TorusGeometry(1, 0.045, 8, 72);
    shaftShape ??= new T.CylinderGeometry(0.035, 0.035, 0.78, 10).rotateX(Math.PI / 2).translate(0, 0, 0.39);
    headShape ??= new T.ConeGeometry(0.09, 0.22, 14).rotateX(Math.PI / 2).translate(0, 0, 0.89);
    const turn = j.type === 'revolute',
      ink = new T.MeshBasicMaterial({ color: HANDLE_INK, depthTest: false, transparent: true, opacity: 0.85 }),
      object = new T.Group(),
      axis = new T.Line(
        new T.BufferGeometry().setFromPoints([new T.Vector3(0, 0, turn ? -1.7 : -0.35), new T.Vector3(0, 0, turn ? 1.7 : 1.35)]),
        new T.LineBasicMaterial({ color: HANDLE_INK, depthTest: false, transparent: true, opacity: 0.6 })
      );
    for (const shape of turn ? [ringShape] : [shaftShape, headShape]) {
      const part = new T.Mesh(shape, ink);
      part.renderOrder = 25;
      object.add(part);
    }
    axis.renderOrder = 24;
    object.add(axis);
    handleGroup.add(object);
    return { j, at: j.at, size: 1, object, ink, axis };
  }
  /** The joints whose handles stand in the room, as the page says them: [{ part, type, at, along, value, own }] in
   *  the model's space (view/joint-handle.js). */
  function joints(list) {
    const next = (list ?? []).filter((j) => typeof j?.part === 'string' && Array.isArray(j.at) && Array.isArray(j.along) && Number.isFinite(j.value));
    if (next.length !== handles.length || next.some((j, i) => handles[i].j.part !== j.part || handles[i].j.type !== j.type)) {
      for (const h of handles) {
        handleGroup.remove(h.object);
        h.ink.dispose();
        h.axis.geometry.dispose();
        h.axis.material.dispose();
      }
      handles = next.map(handleFor);
    }
    next.forEach((j, i) => {
      const h = handles[i],
        held = hands.find((x) => x.turn?.part === j.part)?.turn;
      h.j = j;
      h.at = held?.kind === 'ring' ? held.at : j.at; // a ring stays where it was taken hold of
      h.object.position.set(...h.at);
      h.object.quaternion.setFromUnitVectors(tmp.set(0, 0, 1), new T.Vector3(...j.along).normalize());
    });
    // a joint that is not shown any more is let go of
    for (const hand of hands) if (hand.turn && !next.some((j) => j.part === hand.turn.part)) letGo(hand);
  }
  /** The handle a ray of the model's space is on: { kind: 'joint', h, met, reach }, or null. size: metres to a mm of the model. */
  function onHandle(r, size) {
    let best = null;
    for (const h of handles) {
      const met = rayOnHandle(r, { ...h.j, at: h.at }, h.size, HANDLE.reach / size);
      if (met && (!best || met.miss < best.met.miss)) best = { kind: 'joint', h, met, reach: met.t * size };
    }
    return best;
  }
  /** Once a frame: a handle is as big in the room whatever size the model stands at, and the one a hand is on is lit. */
  function sizeHandles(size) {
    for (const h of handles) {
      h.size = ((h.j.type === 'revolute' ? HANDLE.ring : HANDLE.arrow) * (h.j.own ? HANDLE.own : 1)) / size;
      h.object.scale.setScalar(h.size);
      const hot = hands.some((x) => (x.turn ?? (x.over?.kind === 'joint' ? x.over.h.j : null))?.part === h.j.part);
      h.ink.color.setHex(hot ? HANDLE_HOT : HANDLE_INK);
      h.ink.opacity = hot ? 1 : 0.85;
    }
  }
  // ---- the arrow of the cut
  /** An arrow of the length 1 along z, with a square in the plane it stands on, round its foot, and a line from
   *  the square towards the model (along -x). */
  function cutArrow() {
    shaftShape ??= new T.CylinderGeometry(0.035, 0.035, 0.78, 10).rotateX(Math.PI / 2).translate(0, 0, 0.39);
    headShape ??= new T.ConeGeometry(0.09, 0.22, 14).rotateX(Math.PI / 2).translate(0, 0, 0.89);
    const k = CUT_HANDLE.square / CUT_HANDLE.arrow / 2, // half the square's side
      frame = (inner, outer) => new T.RingGeometry(inner * Math.SQRT2, outer * Math.SQRT2, 4, 1, Math.PI / 4), // a square one, its sides along x and y
      ink = new T.MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.95, side: T.DoubleSide }),
      rim = new T.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.9, side: T.DoubleSide }),
      pane = new T.MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.2, side: T.DoubleSide }),
      tie = new T.LineBasicMaterial({ depthTest: false, transparent: true, opacity: 0.7 }),
      object = new T.Group(),
      parts = [
        [new T.PlaneGeometry(2 * k, 2 * k), pane, 26],
        // the rim: the same shapes a little bigger, drawn first
        [frame(k - 0.065, k + 0.02), rim, 26.2],
        [new T.CylinderGeometry(0.06, 0.06, 0.8, 10).rotateX(Math.PI / 2).translate(0, 0, 0.4), rim, 26.2],
        [new T.ConeGeometry(0.13, 0.3, 14).rotateX(Math.PI / 2).translate(0, 0, 0.885), rim, 26.2],
        [frame(k - 0.045, k), ink, 26.4],
        [shaftShape, ink, 26.4],
        [headShape, ink, 26.4],
      ],
      // from the square to the model: whose arrow it is
      line = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(-k, 0, 0), new T.Vector3(-CUT_HANDLE.gap / CUT_HANDLE.arrow, 0, 0)]), tie);
    for (const [shape, material, order] of parts) {
      const part = new T.Mesh(shape, material);
      part.renderOrder = order;
      object.add(part);
    }
    line.renderOrder = 26;
    object.add(line);
    handleGroup.add(object);
    return { object, ink, pane, tie, at: [0, 0, 0], n: [0, 0, 1], out: null, size: 1 };
  }
  /** Once a frame: the arrow stands in the plane of the cut, beside the model, and points to what is taken away. Of
   *  the sides of the model there, the one to the right as the head sees it; above the model when the cut is seen
   *  from its edge. It hides nothing of the cut so, and nothing of the model is behind a ray that is on it. As
   *  big in the room whatever size the model stands at, and lit under a hand. */
  function standArrow(size) {
    if (!cut) {
      if (arrow) arrow.object.visible = false;
      return;
    }
    arrow ??= cutArrow();
    const half = halfSpace(cut),
      lo = box?.[0] ?? [-10, -10, 0],
      hi = box?.[1] ?? [10, 10, 10],
      held = hands.some((x) => x.pull),
      hot = held || hands.some((x) => x.over?.kind === 'cut'),
      mid = new T.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2).applyMatrix4(world.matrixWorld),
      ahead = new T.Vector3(mid.x - (lastHead?.x ?? 0), 0, mid.z - (lastHead?.z ?? 0)),
      right = ahead.lengthSq() < 1e-12 ? new T.Vector3(1, 0, 0) : new T.Vector3().crossVectors(ahead.normalize(), tmp.set(0, 1, 0)),
      score = (out) => tmp.set(...out).transformDirection(world.matrixWorld).dot(right) + 0.5 * tmp.y,
      // a side is kept until another is clearly better, and while a hand holds the cut
      stands = cutHandlePlace(half, [lo, hi], CUT_HANDLE.gap / size, score, arrow.out, held ? Infinity : 0.3);
    Object.assign(arrow, { n: half.n, at: stands.at, out: stands.out, size: CUT_HANDLE.arrow / size });
    arrow.object.visible = true;
    arrow.object.position.set(...arrow.at);
    arrow.object.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3(...stands.out), new T.Vector3(...M.cross(half.n, stands.out)), new T.Vector3(...half.n)));
    arrow.object.scale.setScalar(arrow.size);
    arrow.ink.color.set(AXIS_COLORS[SECTION_PLANES[cut.plane]]).lerp(tmpColor.set(0xffffff), hot ? 0.5 : 0);
    arrow.pane.color.copy(arrow.ink.color);
    arrow.tie.color.copy(arrow.ink.color);
  }
  /** The arrow of the cut, when a ray of the model's space is on it: { kind: 'cut', reach }, or null. */
  function onCut(r, size) {
    if (!cut || !arrow) return null;
    const met = rayOnHandle(r, { type: 'slider', at: arrow.at, along: arrow.n }, arrow.size, HANDLE.reach / size);
    return met && { kind: 'cut', reach: met.t * size };
  }
  const cutText = () => `${sectionAxis(cut)} = ${+cut.at.toFixed(2)} mm`;
  /** A hand takes hold of the cut by its arrow: from now the cut goes as far along its axis as the hand does. */
  function holdCut(hand) {
    if (!cut) return;
    const axis = SECTION_PLANES[cut.plane],
      smooth = oneEuro(), // of the hand in the room, in metres: a hand is never still
      // how far along the cut's axis the smoothed hand is, in the model's own space (mm)
      along = (time) =>
        new T.Vector3(...smooth(tmp.setFromMatrixPosition(hand.ray.matrixWorld).toArray(), time / 1000)).applyMatrix4(new T.Matrix4().copy(world.matrixWorld).invert()).getComponent(axis);
    hand.pull = { plane: cut.plane, flip: cut.flip, axis, along, from: along(lastTime), at0: cut.at, at: cut.at, sent: cut.at, said: 0 };
  }
  /** Once a frame while a hand holds the cut: the cut goes with the (smoothed) hand, and the page is told (not more
   *  than twenty times a second). */
  function pulling(hand, time, head) {
    const g = hand.pull;
    g.at = pulledCut(g.at0, g.along(time) - g.from, g.at, box?.[0]?.[g.axis], box?.[1]?.[g.axis]);
    if (g.at !== g.sent && time - g.said > 50) {
      g.said = time;
      g.sent = g.at;
      hooks.section?.({ plane: g.plane, at: g.at, flip: g.flip });
    }
    // the ray ends at the foot of the arrow, which goes with the cut, and the cut says where it is
    const place = new T.Vector3(...arrow.at).applyMatrix4(world.matrixWorld);
    hand.line.scale.z = Math.min(3, place.distanceTo(tmp.setFromMatrixPosition(hand.ray.matrixWorld)));
    hand.dot.position.copy(place);
    hand.dot.visible = true;
    say(hand, cutText(), place, head);
  }

  const valueText = (type, value) => `${+value.toFixed(2)}${type === 'revolute' ? '°' : ' mm'}`;
  /** What a hand's label says, over a point of the room: where the joint stands whose handle the hand is on. '': nothing. */
  function say(hand, text, at, head) {
    const l = hand.label;
    l.sprite.visible = !!text;
    if (!text) return;
    if (text !== l.text) {
      l.text = text;
      const c = l.c;
      c.setTransform(4, 0, 0, 4, 0, 0);
      c.clearRect(0, 0, 130, 22);
      plateFont(c, 11);
      const w = Math.min(128, c.measureText(text).width + 14);
      rounded(c, 65 - w / 2, 1, w, 20, 10);
      c.fillStyle = 'rgba(45, 35, 16, 0.92)';
      c.fill();
      c.fillStyle = '#f2bb84';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, 65, 11.5);
      l.texture.needsUpdate = true;
    }
    // as big to the eye wherever it stands, as the numbers on the model are
    const h = Math.min(0.2, Math.max(0.004, at.distanceTo(head) * 0.03));
    l.sprite.position.copy(at);
    l.sprite.scale.set((h * 130) / 22, h, 1);
  }
  /** Once a frame while a hand holds a joint: the joint goes where the ray takes it, and the page is told (not
   *  more than twenty times a second). */
  function turning(hand, r, time, head) {
    const g = hand.turn,
      v = handValue(g, r),
      h = handles.find((x) => x.j.part === g.part);
    if (v !== null) g.value = v;
    if (g.value !== g.sent && time - g.said > 50) {
      g.said = time;
      g.sent = g.value;
      g.told = true;
      hooks.joint?.(g.part, g.value, false);
    }
    // the ray ends where the handle was taken hold of; that place goes as far as the joint goes (it has limits)
    const stands = h?.j.value ?? g.value,
      place = new T.Vector3(...heldPlace(g, stands, h?.size ?? 0)).applyMatrix4(world.matrixWorld);
    hand.line.scale.z = Math.min(3, place.distanceTo(tmp.setFromMatrixPosition(hand.ray.matrixWorld)));
    hand.dot.position.copy(place);
    hand.dot.visible = true;
    say(hand, valueText(g.type, stands), place, head);
  }
  /** The hand lets go of what it holds by a handle. A joint: the part stays where it got to; a handle that was only
   *  touched (the trigger, and nothing moved) is not told of at all, as a click on one on the screen is not. The
   *  cut: it stays where the hand took it. */
  function letGo(hand) {
    const pulled = hand.pull,
      g = hand.turn;
    hand.pull = hand.turn = null;
    if (pulled && cut && pulled.at !== pulled.sent) hooks.section?.({ plane: pulled.plane, at: pulled.at, flip: pulled.flip });
    if (g && (g.told || g.value !== g.value0)) hooks.joint?.(g.part, g.value, true);
    if (pulled || g) pulse(hand, 0.25, 15);
  }

  function makeHands() {
    for (let i = 0; i < 2; i++) {
      const ray = renderer.xr.getController(i),
        line = new T.Line(
          new T.BufferGeometry().setFromPoints([new T.Vector3(0, 0, 0), new T.Vector3(0, 0, -1)]),
          new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 })
        ),
        dot = new T.Mesh(new T.SphereGeometry(0.0035, 12, 8), new T.MeshBasicMaterial({ color: 0xf1a449, depthTest: false, transparent: true })), // transparent: drawn in its order, over the plate
        plaque = document.createElement('canvas'),
        hand = { i, ray, line, dot, source: null, trigger: false, grip: false, was: {}, reach: 1.5, hit: false, met: 0, over: null, turn: null, pull: null, label: null };
      plaque.width = 520;
      plaque.height = 88;
      const texture = new T.CanvasTexture(plaque),
        sprite = new T.Sprite(new T.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
      texture.colorSpace = T.SRGBColorSpace;
      sprite.center.set(0.5, -0.7); // above the point it is said of
      sprite.renderOrder = 31;
      sprite.visible = false;
      hand.label = { c: plaque.getContext('2d'), texture, sprite, text: '' };
      dot.renderOrder = 30;
      dot.visible = false;
      ray.add(line);
      scene.add(ray, dot, sprite);
      ray.addEventListener('connected', (e) => {
        hand.source = e.data;
        if (e.data?.handedness === 'right') pointer = i;
      });
      ray.addEventListener('disconnected', () => {
        hand.source = null;
        hand.trigger = hand.grip = false;
        letGo(hand);
        hand.over = null;
        grab();
      });
      ray.addEventListener('selectstart', () => {
        hand.trigger = true;
        if (hand.grip) return pulse(hand, 0.25, 15); // the trigger of a hand that holds: fine, not a choice
        pointer = i;
        if (hand.over?.kind === 'plate') {
          // on the plate: a switch, and nothing of the model behind it
          press(hand.over.spot);
          return pulse(hand);
        }
        if (hand.over?.kind === 'cut') {
          // on the arrow of the cut: the hand takes hold of the cut, until the trigger is let go
          holdCut(hand);
          return pulse(hand);
        }
        if (hand.over?.kind === 'joint') {
          // on a joint's handle: the hand takes hold of it, until the trigger is let go
          const cam = camOf(hand),
            h = hand.over.h;
          hand.turn = holdJoint(M.ray(cam.view, cam.vp, ...cam.p), { ...h.j, at: h.at }, h.size, hand.over.met);
          if (hand.turn) Object.assign(hand.turn, { said: 0, sent: hand.turn.value, told: false });
          return pulse(hand);
        }
        hooks.click?.(camOf(hand), { shiftKey: hands.some((h) => h !== hand && h.trigger && !h.grip) });
        pulse(hand);
      });
      ray.addEventListener('selectend', () => {
        hand.trigger = false;
        letGo(hand);
      });
      ray.addEventListener('squeezestart', () => {
        hand.grip = true;
        grab();
      });
      ray.addEventListener('squeezeend', () => {
        hand.grip = false;
        grab();
      });
      hands.push(hand);
    }
  }

  /** The buttons and the stick of a hand, once a frame. */
  function controls(hand, time, dt) {
    const pad = hand.source?.gamepad;
    if (!pad) return;
    const down = (n) => !!pad.buttons[n]?.pressed,
      now = { stick: down(3), cut: down(4), through: down(5) },
      at = new T.Vector3().setFromMatrixPosition(hand.ray.matrixWorld);
    if (now.stick && !hand.was.stick) placed = false; // stood in front again, at its real size
    if (now.through && !hand.was.through) hooks.button?.('xray');
    if (now.cut && !hand.was.cut) hooks.section?.(cut ? null : throughMiddle()); // cut open, through the middle; again: whole
    hand.was = now;
    // the stick: bigger and smaller, about the hand
    const y = pad.axes.length >= 4 ? pad.axes[3] : pad.axes[1] ?? 0;
    if (Math.abs(y) > 0.25 && !hold) {
      const before = factor(),
        s = Math.min(50 * XR_SCALE, Math.max(0.05 * XR_SCALE, before * Math.exp(-y * dt * 1.4))) / before,
        m = new T.Matrix4().makeTranslation(at.x, at.y, at.z).multiply(new T.Matrix4().makeScale(s, s, s)).multiply(new T.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
      setWorld(m.multiply(world.matrix));
      hand.sized = time;
    } else if (hand.sized && time - hand.sized > 150) {
      hand.sized = 0;
      snap(at, hand);
    }
  }

  function frame(time, xrFrame) {
    if (!session) return;
    const space = renderer.xr.getReferenceSpace(),
      pose = space && xrFrame?.getViewerPose(space);
    if (!pose) return;
    const p = pose.transform.position,
      o = pose.transform.orientation,
      head = new T.Vector3(p.x, p.y, p.z),
      dt = Math.min(0.1, (time - lastTime) / 1000 || 0);
    lastTime = time;
    if (!placed) {
      setWorld(standing(T, hooks.box?.(), head, new T.Vector3(0, 0, -1).applyQuaternion(new T.Quaternion(o.x, o.y, o.z, o.w))));
      placed = true;
      hold = null;
      if (plate) plate.at = null; // the plate is stood there with it, at once
    }
    for (const hand of hands) hand.ray.updateMatrixWorld(true);
    for (const hand of hands) controls(hand, time, dt);
    if (hold) carry(time);
    world.updateMatrixWorld(true);
    const size = factor();
    lastHead = head;
    box = hooks.box?.() ?? null; // each frame: a part that moves on its joint moves the box, and the plate goes with it
    standPlate(head, dt);
    sizeHandles(size);
    standArrow(size);
    hooks.frame?.(head, size);
    // what each hand's ray meets, and what the pointing hand points at
    for (const hand of hands) {
      const seen = !!hand.source && !hand.grip;
      hand.line.visible = seen;
      hand.dot.visible = false;
      if (!seen) {
        letGo(hand); // a hand that takes hold of the model lets go of a joint
        hand.over = null;
        say(hand, '');
        continue;
      }
      const cam = camOf(hand),
        { o: from, d } = rayOf(hand);
      const r = M.ray(cam.view, cam.vp, ...cam.p);
      if (hand.turn) {
        turning(hand, r, time, head);
        continue;
      }
      if (hand.pull) {
        pulling(hand, time, head);
        continue;
      }
      // The plate, the handles of the joints and the arrow on the cut come before the model: a ray ends on them, and
      // what is behind is not pointed at. Of them, the one the ray comes to first.
      hand.over = [handles.length ? onHandle(r, size) : null, onCut(r, size), onPlate(from, d)].filter(Boolean).sort((a, b) => a.reach - b.reach)[0] ?? null;
      if (hand.over) {
        hand.line.scale.z = Math.min(3, hand.over.reach);
        hand.dot.position.copy(from).addScaledVector(d, hand.over.reach);
        hand.dot.visible = true;
        const j = hand.over.kind === 'joint' ? hand.over.h.j : null;
        say(hand, j ? valueText(j.type, j.value) : hand.over.kind === 'cut' ? cutText() : '', hand.dot.position, head);
        if (hand.i === pointer && pointedAt) {
          lastPoint = time;
          pointedAt = null;
          hooks.point?.(null);
        }
        continue;
      }
      say(hand, '');
      // A headset has a small processor and many frames to draw: what the ray meets is looked for twenty
      // times a second, and what is pointed at eight times, and then only when the hand has moved.
      if (time - hand.met > 50) {
        hand.met = time;
        const hit = hooks.first?.(M.ray(cam.view, cam.vp, ...cam.p));
        hand.hit = !!hit;
        hand.reach = hit ? hit.t * size : 1.5;
      }
      hand.line.scale.z = Math.min(3, hand.reach);
      if (hand.hit) {
        hand.dot.position.copy(from).addScaledVector(d, hand.reach);
        hand.dot.visible = true;
      }
      if (hand.i === pointer && time - lastPoint > 120) {
        const o = cam.view.target,
          moved = !pointedAt || Math.hypot(o[0] - pointedAt[0], o[1] - pointedAt[1], o[2] - pointedAt[2]) > 3; // mm, a metre along the ray: 0.2 degrees
        if (moved) {
          lastPoint = time;
          pointedAt = o;
          hooks.point?.(cam);
        }
      }
    }
    if (!hands[pointer]?.source && pointedAt && time - lastPoint > 400) {
      lastPoint = time;
      pointedAt = null;
      hooks.point?.(null);
    }
    paint();
    renderer.render(scene, camera);
  }

  async function enter() {
    if (session) return;
    const mode = await xrMode();
    if (!mode) throw new Error('This browser cannot show the model in a headset.');
    const made = await navigator.xr.requestSession(mode, { optionalFeatures: ['local-floor', 'hand-tracking'] });
    if (!hands.length) makeHands();
    made.addEventListener('end', () => {
      session = null;
      hold = null;
      renderer.setAnimationLoop(null);
      renderer.xr.enabled = false;
      world.matrix.identity();
      world.matrixWorldNeedsUpdate = true;
      for (const hand of hands) {
        letGo(hand);
        hand.over = null;
        hand.dot.visible = hand.line.visible = hand.label.sprite.visible = false;
      }
      extras(false);
      hooks.ended?.();
    });
    // The loop is given before the session: three.js stops the screen's own frames when a session starts,
    // and would start them again for a loop that is given afterwards.
    renderer.xr.enabled = true;
    renderer.setAnimationLoop(frame);
    renderer.xr.setReferenceSpaceType('local-floor');
    session = made;
    placed = false;
    pointedAt = null;
    extras(true);
    world.matrixAutoUpdate = false;
    try {
      await renderer.xr.setSession(made);
    } catch (e) {
      try {
        await made.end();
      } catch {
        /* it never began */
      }
      if (session) {
        session = null;
        renderer.setAnimationLoop(null);
        renderer.xr.enabled = false;
        extras(false);
      }
      throw e;
    }
    return mode;
  }

  return {
    enter,
    exit: () => session?.end(),
    get active() {
      return !!session;
    },
    /** How big the model stands in the room: 'in "2 : 1"' words. */
    get scale() {
      return scaleText(factor());
    },
    menu,
    joints,
    cut: cutIs,
    /** For the tests: the plate as it stands ({ mesh, lay }, or null), and the handles ([{ j, at, size, object }]). */
    get plate() {
      return plate && { mesh: plate.mesh, lay: plate.lay, canvas: plate.canvas };
    },
    get handles() {
      return handles;
    },
    /** For the tests of a whole page: where in the room a hand has to point. switches: [{ id, on, at }], the middle
     *  of each of the plate's; handles: [{ part, type, value, at, ahead }], a place on each joint's handle and one a
     *  quarter turn further round a ring (the way a positive turn goes) or 10 mm of the model along an arrow.
     *  And what is read there: says, what stands at each hand; help, the things the help lists; close, where the
     *  help's × is (null without the help). cut: the cut the model has, { plane, at, flip, switches: [{ id, on, at }]
     *  (its row on the plate), arrow: a place on its arrow, ahead: 10 mm of the model further along its axis }. */
    get room() {
      // a place of the plate, mm from its left edge and down from its top, in the room
      const out = (p) => new T.Vector3(...p).applyMatrix4(world.matrixWorld).toArray(),
        onPlateAt = (x, y) => new T.Vector3(x / plate.lay.w - 0.5, (plate.lay.row / 2 - y) / plate.lay.h, 0).applyMatrix4(plate.mesh.matrixWorld).toArray(),
        on = (lay, i) => onPlateAt(lay.cells[i].x + lay.cells[i].w / 2, lay.row / 2);
      return {
        says: hands.map((h) => (h.label.sprite.visible ? h.label.text : '')), // what stands at each hand
        help: plate?.lay.lines.map((line) => line.key) ?? [],
        close: plate?.at && plate.lay.close ? onPlateAt(plate.lay.close.x + plate.lay.close.w / 2, plate.lay.close.y + plate.lay.close.h / 2) : null, // the help's ×
        switches: plate?.at ? items.map((item, i) => ({ id: item.id, on: item.on, at: on(plate.lay, i) })) : [],
        cut:
          cut && arrow
            ? {
                ...cut,
                switches: plate?.at ? plate.lay.cuts.map((k) => ({ id: k.id, on: k.id === 'flip' ? cut.flip : k.id === cut.plane, at: onPlateAt(k.x + k.w / 2, cutTop(plate.lay) + PLATE.cut / 2) })) : [],
                arrow: out(M.add(arrow.at, M.mul(arrow.n, arrow.size / 2))),
                ahead: out(M.add(M.add(arrow.at, M.mul(arrow.n, arrow.size / 2)), [0, 1, 2].map((i) => (i === SECTION_PLANES[cut.plane] ? 10 : 0)))),
              }
            : null,
        handles: handles.map((h) => {
          const { e1, e2 } = ringFrame(h.j.along),
            place = (more) => (h.j.type === 'revolute' ? ringPoint(h.at, e1, e2, h.size, 0.5 + (more * Math.PI) / 2) : M.add(h.at, M.mul(h.j.along, h.size / 2 + more * 10)));
          return { part: h.j.part, type: h.j.type, value: h.j.value, at: out(place(0)), ahead: out(place(1)) };
        }),
      };
    },
  };
}
