// The handle of a part's joint for a hand in the room (view/xr.js): what view/joint-handle.js is for a
// pixel of the screen, for a ray. A ring round the axis (revolute) or an arrow along it (slider), `size`
// big in the model's own millimetres: a ring's radius, an arrow's length. A ray is { o, d } in the model's
// space, d a unit vector (camera-math.js, ray). Pure: numbers in, numbers out.
import { add, sub, mul, dot, cross, unit, len } from './camera-math.js';

/** The two directions of a ring's plane, as the ring on the screen has them (gizmo.js, gizmoRings):
 *  e1 x e2 = along, so that a turn about `along` by t takes the point at angle 0 to the point at angle t. */
export function ringFrame(along) {
  const e1 = unit(cross(along, Math.abs(along[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  return { e1, e2: cross(along, e1) };
}
/** The point of a ring at an angle. */
export const ringPoint = (at, e1, e2, radius, angle) => add(at, add(mul(e1, radius * Math.cos(angle)), mul(e2, radius * Math.sin(angle))));
/** How far a ray passes from a point (`miss`), and how far along the ray that is (`t`). */
function past(ray, p) {
  const w = sub(p, ray.o),
    t = Math.max(0, dot(w, ray.d));
  return { miss: len(sub(w, mul(ray.d, t))), t };
}
/** How far along the line through `p` in direction `dir` the point is that is nearest to the ray; null when
 *  the ray runs along the line. */
function alongLine(ray, p, dir) {
  const w = sub(p, ray.o),
    b = dot(dir, ray.d),
    den = 1 - b * b;
  return den < 1e-6 ? null : (b * dot(ray.d, w) - dot(dir, w)) / den;
}
/** The angle, in the ring's plane, of where the ray goes through that plane; null when it runs along it. */
function angleOn(ray, g) {
  const facing = dot(ray.d, g.along);
  if (Math.abs(facing) < 0.3) return null;
  const v = sub(add(ray.o, mul(ray.d, dot(sub(g.at, ray.o), g.along) / facing)), g.at);
  return Math.atan2(dot(v, g.e2), dot(v, g.e1));
}

/**
 * Where a ray meets the handle of a joint: { miss, t, angle } (how far from the handle it passes and how far
 * along the ray, both in mm; for a ring, the angle of the place on it), or null when it passes further than
 * `tol` from it.
 * @param j  the joint as it stands in space: { type, at, along } (view/joint-handle.js)
 */
export function rayOnHandle(ray, j, size, tol) {
  let best = null;
  if (j.type !== 'revolute') {
    // the place of the arrow, from its foot to its tip, that the ray passes nearest
    best = past(ray, add(j.at, mul(j.along, Math.min(size, Math.max(0, alongLine(ray, j.at, j.along) ?? 0)))));
    return best.miss <= tol ? best : null;
  }
  const { e1, e2 } = ringFrame(j.along),
    step = (2 * Math.PI) / 72,
    at = (angle) => ({ ...past(ray, ringPoint(j.at, e1, e2, size, angle)), angle }),
    near = [];
  for (let i = 0; i < 72; i++) {
    const p = at(i * step);
    if (p.miss <= tol + size * step) near.push(p);
  }
  if (!near.length) return null;
  // a ray that is on the ring twice (it is seen from the side) is on the nearer place, as on a solid ring
  const first = Math.min(...near.map((p) => p.t));
  for (const p of near) if (p.t <= first + size / 2 && (!best || p.miss < best.miss)) best = p;
  // between the places tried: the nearest of the ring there
  let lo = best.angle - step,
    hi = best.angle + step;
  for (let i = 0; i < 24; i++) {
    const a = lo + (hi - lo) / 3,
      b = hi - (hi - lo) / 3;
    if (at(a).miss < at(b).miss) hi = b;
    else lo = a;
  }
  best = at((lo + hi) / 2);
  return best.miss <= tol ? best : null;
}

/**
 * Takes hold of a joint's handle where a ray meets it (`met`: what rayOnHandle gave): what moving it needs,
 * with `value` where the joint is to be now. A ring stays where it was taken hold of. Null where the ray says
 * nothing (it runs along a slider's axis).
 * @param j  { part, type, at, along, value }
 */
export function holdJoint(ray, j, size, met) {
  const base = { part: j.part, type: j.type, at: j.at, along: j.along, value0: j.value, value: j.value };
  if (j.type !== 'revolute') {
    const s0 = alongLine(ray, j.at, j.along);
    return s0 === null ? null : { ...base, kind: 'arrow', s0 };
  }
  const g = { ...base, kind: 'ring', ...ringFrame(j.along), radius: size, grab: met.angle, turned: 0 },
    last = angleOn(ray, g);
  if (last !== null) return { ...g, last };
  // seen nearly edge-on, a ring is turned by pulling along it where it was taken hold of, as on the screen
  const spot = ringPoint(g.at, g.e1, g.e2, size, met.angle),
    tangent = add(mul(g.e1, -Math.sin(met.angle)), mul(g.e2, Math.cos(met.angle))),
    s0 = alongLine(ray, spot, tangent);
  return s0 === null ? null : { ...g, spot, tangent, s0 };
}

/** Where the ray takes the joint that is held (holdJoint): its value, in whole degrees or tenths of a mm, not
 *  yet kept inside its limits; null when the ray says nothing. */
export function handValue(g, ray) {
  if (g.kind === 'arrow') {
    const s = alongLine(ray, g.at, g.along);
    return s === null ? null : g.value0 + Math.round((s - g.s0) * 10) / 10;
  }
  if (g.tangent) {
    const s = alongLine(ray, g.spot, g.tangent);
    if (s === null) return null;
    g.turned = (s - g.s0) / g.radius;
  } else {
    const a = angleOn(ray, g);
    if (a === null) return null;
    let d = a - g.last;
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); // the short way round
    g.turned += d;
    g.last = a;
  }
  return g.value0 + Math.round((g.turned * 180) / Math.PI);
}

/** Where on its handle a joint that is held is now, in space: the place of the ring that was taken hold of,
 *  turned with it; the tip of the arrow. `value`: where the joint stands (it may have stopped at a limit). */
export function heldPlace(g, value, size) {
  if (g.kind === 'arrow') return add(g.at, mul(g.along, size + (value - g.value0)));
  return ringPoint(g.at, g.e1, g.e2, g.radius, g.grab + ((value - g.value0) * Math.PI) / 180);
}
