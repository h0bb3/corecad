// The handle of a part's joint in the view: a ring round its axis (revolute) or an arrow along it
// (slider), and what dragging it means. The tab (app.js) and a page that watches it (viewer.js) take
// hold of joints the same way. Pure: camera mathematics in, numbers and canvas strokes out.
import { project, mmPerPx, add, mul } from './camera-math.js';
import { gizmoArrows, gizmoRings, hitArrow, hitRing, ringAngle, ringTangent, alongAxis, drawRings, drawArrows } from './gizmo.js';
import { pill, tones } from './annotate.js';

export const JOINT_INK = '#c27a1f';
const JOINT_PILL = tones('#7a4a0c', '#fff4e2', '#f2bb84', '#2d2310');

/**
 * A joint as it stands in space: { part, name, type, at, along, value, min, max, own }. `at`: where its
 * handle is (a ring: where the axis passes the part; an arrow: the part's middle); `along`: the axis, a
 * unit vector; min, max: how far it may go (null: no end). `own`: the joint of the part chosen, which has
 * the bigger handle; the others are those of the parts under it, or all, when all are shown.
 * @returns the joint with its handle on the screen: { ...j, kind: 'ring', ring } or { ...j, kind: 'arrow', arrow }
 */
export function jointHandle(view, vp, j) {
  const size = j.own ? 70 : 52;
  if (j.type === 'revolute') return { ...j, kind: 'ring', ring: { ...gizmoRings(view, vp, j.at, [j.along], size)[0], color: JOINT_INK } };
  return { ...j, kind: 'arrow', arrow: { ...gizmoArrows(view, vp, j.at, [j.along], size)[0], color: JOINT_INK, label: '' } };
}

/** The handle under a pixel (the first of those there), or null. */
export const handleAt = (handles, x, y) => handles.find((h) => (h.kind === 'ring' ? !!hitRing([h.ring], x, y) : hitArrow([h.arrow], x, y) >= 0)) ?? null;

/** Takes hold of a handle at a pixel: what a drag from there needs, or null where it cannot be held. */
export function takeHold(view, vp, h, x, y) {
  const base = { part: h.part, type: h.type, at: h.at, along: h.along, value0: h.value, min: h.min, max: h.max };
  if (h.kind === 'ring') {
    const a0 = ringAngle(view, vp, h.ring, h.at, x, y),
      grab = hitRing([h.ring], x, y)?.t ?? 0;
    // seen nearly edge-on, a ring is turned by dragging along it
    return { ...base, kind: 'ring', ring: h.ring, last: a0, turned: 0, down: [x, y], radiusPx: h.ring.radius / mmPerPx(view, vp), tangent: a0 === null ? ringTangent(view, vp, h.ring, h.at, grab) : null, grab };
  }
  const s0 = alongAxis(view, vp, h.at, h.along, x, y);
  return s0 === null ? null : { ...base, kind: 'arrow', s0 };
}

/** Where a drag at a pixel takes the joint: its value (whole degrees, tenths of a mm, unless `fine`), not
 *  yet kept inside its limits; null when the pixel says nothing. */
export function dragValue(view, vp, g, x, y, fine = false) {
  if (g.kind === 'ring') {
    if (g.tangent) g.turned = ((x - g.down[0]) * g.tangent[0] + (y - g.down[1]) * g.tangent[1]) / g.radiusPx;
    else {
      const a = ringAngle(view, vp, g.ring, g.at, x, y);
      if (a === null) return null;
      let d = a - g.last;
      d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); // the short way round
      g.turned += d;
      g.last = a;
    }
    const deg = (g.turned * 180) / Math.PI;
    return g.value0 + (fine ? deg : Math.round(deg));
  }
  const s = alongAxis(view, vp, g.at, g.along, x, y);
  if (s === null) return null;
  const mm = s - g.s0;
  return g.value0 + (fine ? mm : Math.round(mm * 10) / 10);
}

/** The axis as a chain line through `at`, `reach` px each way. */
export function drawJointAxis(ctx, view, vp, at, along, reach, alpha) {
  const r = reach * mmPerPx(view, vp),
    a = project(view, vp, add(at, mul(along, -r))),
    b = project(view, vp, add(at, mul(along, r)));
  ctx.save();
  ctx.strokeStyle = JOINT_INK;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1.2;
  ctx.setLineDash([10, 3, 2, 3]);
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
  ctx.restore();
}

/** A handle with its axis. hot: the mouse is on it or it is dragged (`label` then says where it stands);
 *  `drag`: what takeHold gave, while it is dragged, with `value` where it is now. */
export function drawJointHandle(ctx, view, vp, h, { hot = false, label = '', drag = null } = {}) {
  drawJointAxis(ctx, view, vp, h.at, h.along, h.own || hot ? 110 : 70, h.own || hot ? 0.85 : 0.5);
  ctx.save();
  if (!h.own && !hot) ctx.globalAlpha = 0.75;
  if (h.kind === 'ring') {
    drawRings(ctx, [h.ring], hot ? 0 : -1, drag?.kind === 'ring' ? { axis: 0, from: drag.grab, to: drag.grab + ((drag.value - drag.value0) * Math.PI) / 180 } : null);
    if (hot && label) pill(ctx, label, h.ring.points[18][0], h.ring.points[18][1] - 16, JOINT_PILL);
  } else {
    drawArrows(ctx, [h.arrow], hot ? 0 : -1);
    if (hot && label) pill(ctx, label, h.arrow.b[0], h.arrow.b[1] - 22, JOINT_PILL);
  }
  ctx.restore();
}
