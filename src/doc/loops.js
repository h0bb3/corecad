// Loops that close: an engine's crank, rod and piston, the four bars of a linkage. A part can be pinned
// to another: a line of its own (the axis of the hole at a rod's free end) is held on a line of the
// other's (the axis of the crank's pin), so that it turns about that line freely but stays on it. The
// part hangs on its joint at its other end (the rod under the piston, turning about the wrist pin), so
// the pin closes a loop of joints: from each of the two parts up to the first part both stand under.
// When one joint of the loop is moved, the others move with it to keep the loop closed, each the least
// it can; what does not move with it stays (`moveJoint`). A loop is closed numerically, in small steps
// from where it stands, so that each joint keeps to the way it was going (a rod does not jump to the
// other side of its crank), and a move is refused where the loop cannot close (the rod is too short to
// reach) or a joint in it would go past its limits; it then says how far it can go.
//
// `pin: { at, axis, on: { part, at, axis } }`: `at` and `axis` (of length 1) in the part's own frame,
// `on.at` and `on.axis` in the frame of `on.part`. The lines are those of the model when the pin was
// made: like a joint's axis, they do not follow a hole that is moved later.
//
// Pure functions of the document.
import * as Mat from '../core/mat.js';
import { partById, updatePart, ancestorsOf, localOf } from './parts.js';
import { driveJoint, jointSet, jointProblem, valueText, rangeText } from './joints.js';

/** @typedef {{ at: number[], axis: number[], on: { part: string, at: number[], axis: number[] } }} Pin */

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len = (a) => Math.hypot(a[0], a[1], a[2]),
  scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  vec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite),
  unit = (v) => vec3(v) && Math.abs(len(v) - 1) <= 1e-6;
/** How a turn of the two lines against each other counts against a distance between them: 1 radian as 50 mm. */
const TURN_MM = 50;
/** A pin whose lines are nearer than this (mm, and as many thousandths of a radian) holds. */
export const HELD = 1e-3;
const TOL = 1e-8;
/** How far a joint is moved in one step when a loop is closed on the way. */
const STEP = { revolute: 2, slider: 1 };

export const pinsOf = (doc) => doc.parts.filter((p) => p.pin);

/** Where a part stands in space (as worldOf, for one part and what it stands under). */
function frameOf(doc, id) {
  let m = Mat.IDENTITY;
  for (const x of [id, ...ancestorsOf(doc, id)]) {
    const p = partById(doc, x);
    if (!p) return null;
    m = Mat.mul(localOf(p), m);
  }
  return m;
}

/**
 * How far a pin is from holding: `gap` the distance of its point from the other line (mm), `angle`
 * between the two lines (degrees), `through` and `along` its line in space, and `r` both as numbers
 * for the solver. Null when a part of it is gone.
 */
export function pinGap(doc, p) {
  const W = frameOf(doc, p.id),
    V = frameOf(doc, p.pin.on.part);
  if (!W || !V) return null;
  const A = Mat.point(W, p.pin.at),
    U = Mat.dir(W, p.pin.axis),
    B = Mat.point(V, p.pin.on.at),
    D = Mat.dir(V, p.pin.on.axis),
    d = sub(A, B),
    off = sub(d, scale(D, dot(d, D))),
    c = cross(U, D);
  return { gap: len(off), angle: (Math.asin(Math.min(1, len(c))) * 180) / Math.PI, through: A, along: U, r: [...off, ...scale(c, TURN_MM)] };
}
const holds = (g) => g.gap <= HELD && (g.angle * Math.PI) / 180 <= HELD;

/** The parts whose joints a pin's loop runs through: from each of its two parts up to the first part both
 *  stand under (that one and what it stands under move the whole loop, and are not in it). */
export function loopOf(doc, p) {
  const a = [p.id, ...ancestorsOf(doc, p.id)],
    b = [p.pin.on.part, ...ancestorsOf(doc, p.pin.on.part)],
    both = new Set(a.filter((x) => b.includes(x)));
  return [...a, ...b].filter((x) => !both.has(x) && partById(doc, x)?.joint);
}

/** The pins whose loops run through any of the joints that move with part `id`'s. */
export function loopsThrough(doc, id) {
  if (!partById(doc, id)?.joint) return [];
  const set = new Set(jointSet(doc, id).order);
  return pinsOf(doc).filter((p) => loopOf(doc, p).some((x) => jointSet(doc, x).order.some((m) => set.has(m))));
}

/** The pins whose loops move when part `id`'s joint moves: those through it, and those that share a joint
 *  with them, all the way. Loops elsewhere are left as they are, open or not. */
function relatedPins(doc, id) {
  const all = pinsOf(doc),
    first = (x) => jointSet(doc, x).order[0],
    roots = new Set([first(id)]),
    out = [];
  for (let grew = true; grew; ) {
    grew = false;
    for (const p of all) {
      if (out.includes(p)) continue;
      const rs = loopOf(doc, p).map(first);
      if (rs.some((r) => roots.has(r))) {
        out.push(p);
        rs.forEach((r) => roots.add(r));
        grew = true;
      }
    }
  }
  return out;
}

/** The joints a solver moves to close the loops: the first of each set of joints that move together
 *  (the one that follows none) that a loop runs through, but those of `fixed`. */
function unknownsOf(doc, pins, fixed) {
  const roots = [];
  for (const p of pins)
    for (const x of loopOf(doc, p)) {
      const r = jointSet(doc, x).order[0];
      if (!fixed.has(r) && !roots.includes(r)) roots.push(r);
    }
  return roots;
}

const residual = (doc, pins) => pins.flatMap((p) => pinGap(doc, p)?.r ?? []);
const norm = (r) => Math.sqrt(r.reduce((s, v) => s + v * v, 0));
function withValues(doc, roots, q) {
  let d = doc;
  roots.forEach((r, i) => (d = driveJoint(d, r, q[i])));
  return d;
}
/** x for M x = b, or null when M is singular (Gaussian elimination with partial pivoting). */
function solveLinear(M, b) {
  const n = b.length,
    A = M.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[best][c])) best = r;
    if (Math.abs(A[best][c]) < 1e-300) return null;
    [A[c], A[best]] = [A[best], A[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = A[r][c] / A[c][c];
      if (k) for (let j = c; j <= n; j++) A[r][j] -= k * A[c][j];
    }
  }
  return A.map((row, i) => row[n] / row[i]);
}

/** The joints `roots` moved the least they can to bring the pins to hold (Levenberg-Marquardt, from where
 *  they stand). @returns {{ doc, error }} error: what is left, as the solver measures it */
function solve(doc, roots, pins) {
  let cur = doc,
    f = residual(cur, pins),
    e = norm(f),
    lambda = 1e-3;
  if (!roots.length || e <= TOL) return { doc: cur, error: e };
  let q = roots.map((r) => partById(doc, r).joint.value);
  for (let it = 0; it < 80 && e > TOL; it++) {
    const J = q.map((v, i) => {
      const h = 1e-6 * Math.max(1, Math.abs(v)),
        qi = [...q];
      qi[i] += h;
      return residual(withValues(doc, roots, qi), pins).map((x, k) => (x - f[k]) / h);
    });
    const A = J.map((ci) => J.map((cj) => ci.reduce((s, v, k) => s + v * cj[k], 0))),
      g = J.map((ci) => -ci.reduce((s, v, k) => s + v * f[k], 0));
    let better = false;
    for (let tries = 0; tries < 16 && !better; tries++) {
      const delta = solveLinear(
        A.map((row, i) => row.map((v, j) => (i === j ? v * (1 + lambda) + 1e-15 : v))),
        g
      );
      if (delta && delta.every(Number.isFinite)) {
        const q2 = q.map((v, i) => v + delta[i]),
          d2 = withValues(doc, roots, q2),
          f2 = residual(d2, pins),
          e2 = norm(f2);
        if (e2 < e) {
          [q, cur, f, e, better] = [q2, d2, f2, e2, true];
          lambda = Math.max(lambda / 5, 1e-12);
          continue;
        }
      }
      lambda *= 10;
    }
    if (!better) break;
  }
  return { doc: cur, error: e };
}

/** The pin of `pins` that is furthest from holding in `doc`, with its gap. */
function worst(doc, pins) {
  return pins.map((p) => ({ p, g: pinGap(doc, p) })).sort((a, b) => b.g.gap + b.g.angle - (a.g.gap + a.g.angle))[0];
}

/** The loops closed again with the joints of the sets in `fixed` (ids of any joint in them) held still.
 *  @returns {{ doc } | { doc, why: { pin, gap } | { part } }} why: the pin that does not hold, or the part whose joint went past its limits */
function close(doc, fixed, pins = pinsOf(doc)) {
  if (!pins.length) return { doc };
  const held = new Set([...fixed].filter((x) => partById(doc, x)?.joint).map((x) => jointSet(doc, x).order[0])),
    roots = unknownsOf(doc, pins, held),
    { doc: solved } = solve(doc, roots, pins),
    bad = pins.map((p) => ({ p, g: pinGap(solved, p) })).filter((x) => x.g && !holds(x.g));
  if (bad.length) return { doc: solved, why: { pin: worst(solved, bad.map((x) => x.p)).p, gap: worst(solved, bad.map((x) => x.p)).g } };
  for (const r of roots)
    for (const m of jointSet(solved, r).order) {
      const p = partById(solved, m);
      if (jointProblem(p.joint, p.name)) return { doc: solved, why: { part: m } };
    }
  return { doc: solved };
}

/**
 * Part `id` moved on its joint to `value`, with what follows it (driveJoint), and every loop closed again
 * on the way there, in steps. Its own limits and those of what follows it are not checked here
 * (moveProblem in joints.js does that first).
 * @returns {{ doc: object } | { doc: object, value: number, problem: string }} when it cannot go all the
 *   way: as far as it can go towards `value`, and why not further
 */
export function moveJoint(doc, id, value) {
  const pins = pinsOf(doc).length ? relatedPins(doc, id) : [];
  if (!pins.length) return { doc: driveJoint(doc, id, value) };
  const j = partById(doc, id).joint,
    from = j.value,
    n = Math.max(1, Math.ceil(Math.abs(value - from) / STEP[j.type]));
  const step = (d, v) => close(driveJoint(d, id, v), new Set([id]), pins);
  let cur = doc,
    at = from;
  for (let k = 1; k <= n; k++) {
    const v = k === n ? value : from + ((value - from) * k) / n,
      tried = step(cur, v);
    if (tried.why) {
      // as far as it goes: halve the last step until it holds
      let lo = at,
        hi = v,
        best = cur;
      for (let b = 0; b < 14; b++) {
        const mid = (lo + hi) / 2,
          t = step(best, mid);
        if (t.why) hi = mid;
        else [lo, best] = [mid, t.doc];
      }
      const far = +lo.toFixed(j.type === 'revolute' ? 1 : 2),
        p = partById(doc, id),
        that = `${p.name} goes as far as ${valueText(j, far)} that way`;
      if (tried.why.pin) {
        const pin = tried.why.pin,
          on = partById(doc, pin.pin.on.part);
        return { doc: best, value: lo, problem: `With ${p.name} at ${valueText(j, v)}, the loop that ${pin.name}'s pin closes on ${on.name} cannot close: it stays ${+tried.why.gap.gap.toFixed(3)} mm off. ${that}.` };
      }
      const m = partById(tried.doc, tried.why.part);
      return { doc: best, value: lo, problem: `With ${p.name} at ${valueText(j, v)}, ${m.name} would ${m.joint.type === 'revolute' ? 'turn' : 'slide'} to ${valueText(m.joint)}, past its limits (${rangeText(m.joint)}). ${that}.` };
    }
    cur = tried.doc;
    at = v;
  }
  return { doc: cur };
}

/**
 * A change of numbers or an explicit coupling can drive several members of a
 * loop at once. Hold those sets at their fitted values while solving the rest,
 * just as moveJoint holds the handle being dragged. Follow large turns in steps
 * to stay on the same branch. Intermediate poses are only solver seeds.
 * A pin already open (allowed after Move) must not block an unrelated edit.
 */
export function closeFormulaLoops(before, doc) {
  const pins = pinsOf(doc).filter((p) => holds(pinGap(before, p)));
  if (!pins.length) return { doc };
  const involved = new Set(pins.flatMap((p) => loopOf(doc, p)));
  const driven = new Map();
  let steps = 1;
  for (const id of involved) {
    const { joint } = partById(doc, id), from = partById(before, id).joint.value;
    if (joint.value === from) continue;
    driven.set(id, { from, to: joint.value });
    steps = Math.max(steps, Math.ceil(Math.abs(joint.value - from) / STEP[joint.type]));
  }
  // Design parameters can span arbitrarily many turns. Bound work per edit.
  steps = Math.min(steps, 360);
  const target = doc, fixed = new Set(driven.keys());
  for (let k = 1; k <= steps; k++) {
    for (const [id, { from, to }] of driven) {
      const value = k === steps ? to : from + (to - from) * (k / steps);
      doc = updatePart(doc, id, (p) => ({ ...p, joint: { ...p.joint, value } }));
    }
    const result = closeLoops(doc, pins, fixed);
    if (result.problem) {
      // Two new stops in one loop need not both be reached. Try holding
      // each stop in turn at the final pose, letting the other sets move
      // inside their limits. An explicit coupling still drives its set.
      const coupled = new Set(), stops = new Set();
      for (const id of fixed) {
        const { order } = jointSet(target, id);
        const changed = order.some((mid) => {
          const was = partById(before, mid).joint.follows, now = partById(target, mid).joint.follows;
          return was?.part !== now?.part || was?.ratio !== now?.ratio || was?.offset !== now?.offset;
        });
        (changed ? coupled : stops).add(order[0]);
      }
      if (stops.size + coupled.size > 1) {
        for (const stop of stops) {
          const retry = closeLoops(target, pins, new Set([...coupled, stop]));
          if (!retry.problem) return retry;
        }
        const retry = closeLoops(target, pins, coupled);
        if (!retry.problem) return retry;
      }
      return result;
    }
    doc = result.doc;
  }
  return { doc };
}

/**
 * The loops closed where they are open (after a part in one was placed, or when a pin is made), the
 * joints in them moved the least they can.
 * @returns {{ doc } | { doc, problem }} problem: why a loop stays open
 */
export function closeLoops(doc, pins = pinsOf(doc), fixed = new Set()) {
  if (!pins.length || pins.every((p) => !pinGap(doc, p) || holds(pinGap(doc, p)))) return { doc };
  const r = close(doc, fixed, pins);
  if (!r.why) return { doc: r.doc };
  if (r.why.part) {
    const m = partById(r.doc, r.why.part);
    return { doc, problem: `To close its loops, ${m.name} would ${m.joint.type === 'revolute' ? 'turn' : 'slide'} to ${valueText(m.joint)}, past its limits (${rangeText(m.joint)}).` };
  }
  const pin = r.why.pin,
    on = partById(doc, pin.pin.on.part),
    loop = loopOf(doc, pin);
  if (!loop.length)
    return { doc, problem: `Nothing between ${pin.name} and ${on.name} can move: a pin closes a loop of joints (a rod hangs on its piston by a joint, and its pin holds its other end on the crank). Give the parts in it their joints first.` };
  const g = r.why.gap;
  return {
    doc,
    problem: `${pin.name}'s pin cannot be brought onto ${on.name}'s line by the joints between them (${loop.map((x) => partById(doc, x).name).join(', ')}): ${
      g.angle > 0.01 ? `the two lines stay ${+g.angle.toFixed(2)}° apart` : `it stays ${+g.gap.toFixed(3)} mm off`
    } at best. Place them nearer (move_part), or check that those joints can bring it there.`,
  };
}

/** What is wrong with a part's pin's shape, as messages. */
export function validatePin(p, name) {
  if (p.pin === undefined) return [];
  const q = p.pin;
  if (!q || typeof q !== 'object' || !vec3(q.at) || !unit(q.axis) || !q.on || typeof q.on !== 'object' || typeof q.on.part !== 'string' || !vec3(q.on.at) || !unit(q.on.axis))
    return [`${name}: a pin is a point "at" and an "axis" of length 1, and "on": the part it is held on, with its point and axis.`];
  return [];
}

/** What is wrong with the pins of a project's parts that only the whole project shows. */
export function validatePins(parts) {
  const byId = new Map(parts.map((p) => [p.id, p])),
    errors = [];
  for (const p of parts) {
    if (!p.pin?.on || typeof p.pin.on.part !== 'string') continue;
    const name = p.name || p.id;
    if (p.pin.on.part === p.id) errors.push(`${name}: a part cannot be pinned to itself.`);
    else if (!byId.has(p.pin.on.part)) errors.push(`${name}: the part it is pinned to does not exist.`);
  }
  return errors;
}

/** Part `id` pinned: its line `at`/`axis` (its own frame) held on the line `on.at`/`on.axis` of `on.part`
 *  (that part's frame); `null`: the pin taken off. Nothing moves: closeLoops does that. */
export function setPin(doc, id, pin) {
  return {
    ...doc,
    parts: doc.parts.map((p) => {
      if (p.id !== id) return p;
      const { pin: _, ...rest } = p;
      return pin ? { ...rest, pin } : rest;
    }),
  };
}

export { holds as pinHolds };
