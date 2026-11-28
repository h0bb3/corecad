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
// Pure functions of the document. doc/parts.js `localOf` applies a joint (`jointMatrix`), so
// everything that places parts (the view, combines, export, drawings) sees it where it stands.
import * as Mat from '../core/mat.js';
import { partById, updatePart, worldOf, localOf, jointMatrix } from './parts.js';

/** @typedef {{ type: 'revolute' | 'slider', at: number[], axis: number[], value: number, min?: number, max?: number }} Joint */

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
  const why = jointProblem(j, name);
  return why ? [why] : [];
}

/** A joint made for a part where it stands now: there it is at 0. `at` and `axis` are in the part's own frame. */
export function addJoint(doc, id, { type, at, axis, min, max }) {
  const n = Math.hypot(...axis),
    j = { type, at: [...at], axis: axis.map((v) => v / n), value: 0, ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) };
  return updatePart(doc, id, { joint: j });
}

/** Takes a part's joint off; the part stays where it stands now. */
export function removeJoint(doc, id) {
  return updatePart(doc, id, (p) => {
    const { joint: _, ...rest } = p;
    return { ...rest, ...Mat.toPlacement(localOf(p)) };
  });
}

/** The part moved along its joint to `value` (not checked against its limits: jointProblem does that). */
export const driveJoint = (doc, id, value) => updatePart(doc, id, (p) => ({ ...p, joint: { ...p.joint, value: Object.is(value, -0) ? 0 : value } }));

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

export { jointMatrix };
export const jointOf = (doc, id) => partById(doc, id)?.joint ?? null;
