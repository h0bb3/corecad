// Joints: how a part can move where it stands, as the pieces of a mechanism do. A part has at most
// one joint, and it moves the part relative to what it stands under (its parent; space when it has
// none): "revolute" turns it about an axis (a door on its hinge, a lever, a wheel), "slider" slides
// it along one (a button, a piston, a drawer). What stands under the part moves with it, so a
// part that turns and slides is a part that turns in a group that slides.
//
// The joint is the part's own: `at` and `axis` are in the part's own frame (where its sketches
// are), so the axis goes with the part when move_part places it. `value` is how far it has turned
// (degrees, a right-handed turn about the axis) or slid (mm along the axis) from where the part
// stood when the joint was made; `pos` and `rot` stay where it stands at 0. `min` and `max`, when
// given, are how far it may go.
//
// A joint can follow another (`follows`), as gears do: see "joints that move together" below.
//
// Pure functions of the document. doc/parts.js `localOf` applies a joint (`jointMatrix`), so
// everything that places parts (the view, combines, export, drawings) sees it where it stands.
import * as Mat from '../core/mat.js';
import { partById, updatePart, worldOf, localOf, jointMatrix, dropLoose } from './parts.js';

/** @typedef {{ part: string, ratio: number, offset: number }} Follows  its value is offset + ratio × part's joint's */
/** @typedef {{ type: 'revolute' | 'slider', at: number[], axis: number[], value: number, min?: number, max?: number, follows?: Follows }} Joint */

export const JOINT_TYPES = ['revolute', 'slider'];
export const UNIT = { revolute: '°', slider: 'mm' };
const vec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const EPS = 1e-9;
const fmt = (v) => String(+(+v).toFixed(4));
export const valueText = (j, v = j.value) => `${fmt(v)}${j.type === 'revolute' ? '°' : ' mm'}`;

/** How far a joint may go, in words: "from 0° to 110°", "up to 20 mm", "" when it is free. */
export function rangeText(j) {
  const has = (k) => j[k] !== undefined;
  if (has('min') && has('max')) return `from ${valueText(j, j.min)} to ${valueText(j, j.max)}`;
  if (has('min')) return `from ${valueText(j, j.min)} on`;
  if (has('max')) return `up to ${valueText(j, j.max)}`;
  return '';
}

/** What is wrong with a joint's numbers, as one sentence, or null. `name`: whose. */
export function jointProblem(j, name = 'The part') {
  for (const k of ['min', 'max']) if (j[k] !== undefined && !Number.isFinite(j[k])) return `${name}: "${k}" is a number.`;
  if (!Number.isFinite(j.value)) return `${name}: the joint's value is a number.`;
  if (j.min !== undefined && j.max !== undefined && j.min > j.max + EPS) return `${name}: min (${valueText(j, j.min)}) is more than max (${valueText(j, j.max)}).`;
  if ((j.min !== undefined && j.value < j.min - EPS) || (j.max !== undefined && j.value > j.max + EPS))
    return `${name} ${j.type === 'revolute' ? 'turns' : 'slides'} ${rangeText(j)}: ${valueText(j)} is outside that.`;
  return null;
}

/** What is wrong with a part's joint, as messages (for validating a project). */
export function validateJoint(p, name) {
  if (p.joint === undefined) return [];
  const j = p.joint;
  if (!j || typeof j !== 'object' || !JOINT_TYPES.includes(j.type)) return [`${name}: a joint is "revolute" or "slider".`];
  if (!vec3(j.at) || !vec3(j.axis) || Math.abs(Math.hypot(...j.axis) - 1) > 1e-6) return [`${name}: a joint needs a point "at" and an axis of length 1, of three numbers each.`];
  const f = j.follows;
  if (f !== undefined && (!f || typeof f !== 'object' || typeof f.part !== 'string' || !Number.isFinite(f.ratio) || f.ratio === 0 || !Number.isFinite(f.offset)))
    return [`${name}: a joint that follows another says whose ("part"), how far it moves for each degree or mm of that one ("ratio", not 0), and from where ("offset").`];
  const why = jointProblem(j, name);
  return why ? [why] : [];
}

/** A joint made for a part where it stands now: there it is at 0. `at` and `axis` are in the part's own frame. */
export function addJoint(doc, id, { type, at, axis, min, max, formulas }) {
  const n = Math.hypot(...axis),
    j = { type, ...(formulas ? { formulas } : {}), at: [...at], axis: axis.map((v) => v / n), value: 0, ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) };
  return updatePart(doc, id, { joint: j });
}

/** Takes a part's joint off; the part stays where it stands now, and joints that followed it move on their own. */
export function removeJoint(doc, id) {
  return dropLoose(
    updatePart(doc, id, (p) => {
      const { joint: _, ...rest } = p;
      return { ...rest, ...Mat.toPlacement(localOf(p)) };
    })
  );
}

/** A value brought inside the joint's limits. */
export const clampValue = (j, v) => Math.min(j.max ?? Infinity, Math.max(j.min ?? -Infinity, v));

/** Where the joint's axis is in space: { through, along }. The axis does not move as the part moves on it. */
export function axisInSpace(doc, part) {
  const parent = part.parent ? worldOf(doc).get(part.parent) : Mat.IDENTITY,
    base = Mat.mul(parent ?? Mat.IDENTITY, Mat.fromPlacement(part.pos, part.rot));
  return { through: Mat.point(base, part.joint.at), along: Mat.dir(base, part.joint.axis) };
}

/** A part as it is made, whatever its joint's value: moving a part on its joint changes nothing that a
 *  linked import keeps as its file has it. */
export const unposed = (p) => (p?.joint ? { ...p, joint: { ...p.joint, value: 0 } } : p);

/** The joint values of `from` given to the same parts in `to`, where they still have a joint of that kind
 *  (inside its new limits): an update of a linked import leaves a door open. */
export function keepValues(from, to) {
  return to.map((p) => {
    const was = from.get(p.id);
    if (!p.joint || !was || was.type !== p.joint.type) return p;
    return { ...p, joint: { ...p.joint, value: clampValue(p.joint, was.value) } };
  });
}

export { jointMatrix, dropLoose };
export const jointOf = (doc, id) => partById(doc, id)?.joint ?? null;

// ---- joints that move together: gears, a rack and its pinion, a screw and its nut
// A joint can follow another: `follows: { part, ratio, offset }` keeps its value at
// offset + ratio × the value of that part's joint. Whichever of them is moved (by command or by hand),
// the others move with it, so a gear train turns from any of its gears. A joint follows at most one other;
// many can follow one, and a follower can be followed in turn. Every joint keeps its own limits, and they
// all hold for all of them. The values are kept in the document, as for any joint: driveJoint keeps them
// true, and validateFollows says when a project has them wrong.

const verb = (j) => (j.type === 'revolute' ? 'turns' : 'slides');
const tidy = (x) => Math.round(x * 1e9) / 1e9;
const zero = (v) => (Object.is(v, -0) ? 0 : v);
/** The parts whose joints follow part `id`'s. */
export const followersOf = (doc, id) => doc.parts.filter((p) => p.joint?.follows?.part === id);

/** The first of the joints that move with part `id`'s: the one that follows none. */
function rootOf(doc, id) {
  let p = partById(doc, id);
  for (const seen = new Set(); p?.joint?.follows && !seen.has(p.id); ) {
    seen.add(p.id);
    const up = partById(doc, p.joint.follows.part);
    if (!up?.joint) break;
    p = up;
  }
  return p;
}

/**
 * The joints that move with part `id`'s, it among them: each with how far it stands for a value r of
 * the first of them (`order[0]`, the one that follows none): value = a·r + b. `order` has every joint
 * after the one it follows.
 * @returns {{ order: string[], members: Map<string, { a: number, b: number }> }}
 */
export function jointSet(doc, id) {
  const root = rootOf(doc, id),
    members = new Map([[root.id, { a: 1, b: 0 }]]),
    order = [root.id];
  for (let i = 0; i < order.length; i++) {
    const lead = members.get(order[i]);
    for (const f of followersOf(doc, order[i])) {
      if (members.has(f.id)) continue;
      const { ratio, offset } = f.joint.follows;
      members.set(f.id, { a: ratio * lead.a, b: offset + ratio * lead.b });
      order.push(f.id);
    }
  }
  return { order, members };
}

/**
 * How far part `id`'s joint may go with the limits of every joint that moves with it taken in, shaped
 * as a joint (for rangeText and clampValue): { type, min?, max?, by: { min?, max? } }, `by` naming whose
 * limit each one is.
 */
export function jointRange(doc, id, exact = false) {
  const j = partById(doc, id).joint,
    { members } = jointSet(doc, id),
    me = members.get(id);
  let lo = -Infinity,
    hi = Infinity,
    byLo,
    byHi;
  for (const [mid, { a, b }] of members) {
    const mj = partById(doc, mid).joint;
    for (const [limit, isMin] of [
      [mj.min, true],
      [mj.max, false],
    ]) {
      if (limit === undefined) continue;
      const r = (limit - b) / a;
      if (isMin === a > 0) {
        if (r > lo) [lo, byLo] = [r, mid];
      } else if (r < hi) [hi, byHi] = [r, mid];
    }
  }
  let min = me.a * lo + me.b,
    max = me.a * hi + me.b;
  if (me.a < 0) [min, max, byLo, byHi] = [max, min, byHi, byLo];
  // its own limits as they are, the others' as near as a millionth of a millionth
  if (byLo === id) min = j.min;
  else if (!exact && Number.isFinite(min)) min = tidy(min);
  if (byHi === id) max = j.max;
  else if (!exact && Number.isFinite(max)) max = tidy(max);
  return {
    type: j.type,
    ...(Number.isFinite(min) ? { min } : {}),
    ...(Number.isFinite(max) ? { max } : {}),
    by: { ...(Number.isFinite(min) ? { min: byLo } : {}), ...(Number.isFinite(max) ? { max: byHi } : {}) },
  };
}

/** What keeps part `id`'s joint from going to `value`, as a sentence, or null. */
export function moveProblem(doc, id, value) {
  const p = partById(doc, id),
    j = p.joint;
  if (!Number.isFinite(value)) return `${p.name}: the joint's value is a number.`;
  const own = jointProblem({ ...j, value }, p.name);
  if (own) return own;
  const range = jointRange(doc, id);
  for (const k of ['min', 'max']) {
    if (range[k] === undefined || !(k === 'min' ? value < range[k] - EPS : value > range[k] + EPS)) continue;
    const other = partById(doc, range.by[k]);
    return `${other.name} moves with ${p.name} and ${verb(other.joint)} ${rangeText(other.joint)}, so ${p.name} ${verb(j)} ${rangeText(range)}: ${valueText(j, value)} is outside that.`;
  }
  return null;
}

/** Part `id` moved on its joint to `value`, and every joint that moves with it to where that puts it.
 *  Not checked against limits: moveProblem does that. */
export function driveJoint(doc, id, value) {
  const { order, members } = jointSet(doc, id),
    me = members.get(id),
    r = (value - me.b) / me.a,
    values = new Map();
  for (const mid of order) {
    const f = partById(doc, mid).joint.follows;
    values.set(mid, mid === id ? value : mid === order[0] ? r : f.offset + f.ratio * values.get(f.part));
  }
  return { ...doc, parts: doc.parts.map((p) => (values.has(p.id) ? { ...p, joint: { ...p.joint, value: zero(values.get(p.id)) } } : p)) };
}

/**
 * After changing limits or coupling, preserve the root's position where possible.
 * Fit it once to the intersection of all limits, then drive the whole chain.
 * Rounding the intersection before multiplying by a large ratio can overshoot.
 */
export function fitJointSets(doc, ids) {
  const done = new Set();
  for (const id of ids) {
    if (done.has(id)) continue;
    const root = rootOf(doc, id);
    const { order } = jointSet(doc, root.id);
    for (const mid of order) {
      done.add(mid);
      const { name, joint: j } = partById(doc, mid);
      if (j.follows && (!Number.isFinite(j.follows.ratio) || j.follows.ratio === 0 || !Number.isFinite(j.follows.offset)))
        return { problem: `${name}: ratio must be a finite number other than 0 and offset must be finite.` };
      if (j.min > j.max + EPS) return { problem: `${name}: min (${valueText(j, j.min)}) is more than max (${valueText(j, j.max)}).` };
    }
    const range = jointRange(doc, root.id, true);
    if (range.min > range.max + EPS) return { problem: `${root.name}: the joints that move together have no common range inside their limits.` };
    doc = driveJoint(doc, root.id, clampValue(range, root.joint.value));
    for (const mid of order) {
      const p = partById(doc, mid);
      const problem = jointProblem(p.joint, p.name);
      if (problem) return { problem };
    }
  }
  return { doc };
}

/** Why part `id`'s joint cannot follow part `leader`'s, as a sentence, or null. */
export function followProblem(doc, id, leader) {
  const p = partById(doc, id),
    l = partById(doc, leader);
  if (!p.joint) return `${p.name} has no joint: add_joint gives it one first.`;
  if (!l) return `There is no part "${leader}".`;
  if (l.id === p.id) return `${p.name} cannot follow itself.`;
  if (!l.joint) return `${l.name} has no joint: add_joint gives it one first.`;
  const chain = [];
  for (let q = l; q?.joint?.follows && !chain.includes(q.id); q = partById(doc, q.joint.follows.part)) {
    chain.push(q.id);
    if (q.joint.follows.part === p.id)
      return `${l.name} follows ${p.name} already${chain.length > 1 ? ` (through ${chain.slice(1).map((x) => partById(doc, x).name).join(', ')})` : ''}: two joints cannot each follow the other. To turn it round, make ${l.name} follow nothing first.`;
  }
  return null;
}

/** Part `id`'s joint made to move with part `leader`'s, `ratio` times as far as it; where each stands now
 *  sets the offset unless given explicitly. `leader` null: it moves on its own again. */
export function followJoint(doc, id, leader, ratio, offset, formulas) {
  return updatePart(doc, id, (p) => {
    const { follows: _, ...j } = p.joint;
    if (leader === null) return { ...p, joint: j };
    return { ...p, joint: { ...j, follows: { part: leader, ratio, offset: offset ?? zero(j.value - ratio * partById(doc, leader).joint.value), ...(formulas ? { formulas } : {}) } } };
  });
}

/** After a linked import is brought to another version: the joints that follow others stand where those
 *  put them; one that cannot (its own limits) moves on its own from where it stands. */
export function settleFollowers(doc) {
  let next = dropLoose(doc);
  for (const root of next.parts.filter((p) => p.joint && !p.joint.follows)) {
    const { order } = jointSet(next, root.id);
    for (const mid of order.slice(1)) {
      const p = partById(next, mid),
        f = p.joint.follows,
        want = f.offset + f.ratio * partById(next, f.part).joint.value;
      next = jointProblem({ ...p.joint, value: want }) ? followJoint(next, mid, null) : updatePart(next, mid, { joint: { ...p.joint, value: zero(want) } });
    }
  }
  return next;
}

/** What is wrong with the joints that follow others in a project's parts, as messages. */
export function validateFollows(parts) {
  const byId = new Map(parts.map((p) => [p.id, p])),
    errors = [];
  for (const p of parts) {
    const f = p.joint?.follows;
    if (!f || typeof f !== 'object' || typeof f.part !== 'string') continue; // validateJoint says what is wrong with its shape
    const name = p.name || p.id,
      l = byId.get(f.part);
    if (!l) errors.push(`${name}: the part its joint follows does not exist.`);
    else if (l.id === p.id) errors.push(`${name}: a joint cannot follow itself.`);
    else if (!l.joint) errors.push(`${name}: ${l.name || l.id}, which its joint follows, has no joint.`);
    else {
      const seen = new Set([p.id]);
      let q = l;
      while (q?.joint?.follows && !seen.has(q.id)) {
        seen.add(q.id);
        q = byId.get(q.joint.follows.part);
      }
      if (q && seen.has(q.id)) errors.push(`${name}: joints that follow each other round in a ring.`);
      else {
        const want = f.offset + f.ratio * l.joint.value;
        if (Math.abs(p.joint.value - want) > 1e-6 * Math.max(1, Math.abs(want)))
          errors.push(`${name}: its joint follows ${l.name || l.id}'s, so it stands at ${fmt(want)} (${fmt(f.offset)} + ${fmt(f.ratio)} × ${fmt(l.joint.value)}), not at ${fmt(p.joint.value)}.`);
      }
    }
  }
  return errors;
}
