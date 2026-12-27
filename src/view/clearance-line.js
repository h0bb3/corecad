// The gap between two parts, drawn over the model: a dimension line between the two nearest points.
// On the overlay, so that it is seen through what lies in front of it, in a picture of the view too.
import { shade } from '../theme.js';
import { pill, tones } from './annotate.js';
import * as VM from './camera-math.js';
import { clearanceText } from './clearance.js';

/** The two parts of the pair, by the side of the list and in the model. */
export const PAIR_COLORS = [0x2f86d6, 0xe08a1e];
const BAD = tones('#b01338', '#fff0f4', '#ff8aa5', '#34131c', true),
  TIGHT = tones('#8a4a00', '#fff7e8', '#ffc466', '#2e220f', true);

/** A direction to look along that shows the gap from the side: as the person looks now, turned only when the
 *  line would otherwise point at the eye. @returns a quaternion for the camera */
export function lookAcross(quat, { pointA, pointB, distance }) {
  if (!(distance > 1e-9)) return quat;
  const back = VM.qrot(quat, [0, 0, 1]),
    n = VM.unit(VM.sub(pointB, pointA)),
    along = VM.dot(back, n);
  if (Math.abs(along) < 0.6) return quat;
  let side = VM.sub(back, VM.mul(n, along));
  if (VM.len(side) < 0.05) side = VM.cross(n, Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]);
  const next = VM.unit(VM.add(VM.unit(side), VM.mul(n, 0.35 * Math.sign(along))));
  return VM.quatLooking(next, Math.abs(next[2]) > 0.99 ? [0, 1, 0] : null);
}

export function drawClearance(ctx, view, hit) {
  const a = view.project(hit.pointA),
    b = view.project(hit.pointB);
  if (!view.view.ortho && (a[2] <= 0 || b[2] <= 0)) return;
  const style = hit.status === 'tight' ? TIGHT : BAD,
    halo = shade('#ffffff', '#11201e'),
    long = Math.hypot(b[0] - a[0], b[1] - a[1]),
    // seen end on, or in contact: the line has no direction of its own on the screen
    u = long > 0.5 ? [(b[0] - a[0]) / long, (b[1] - a[1]) / long] : [1, 0],
    // the side of the line that points up
    v = u[0] < 0 || (u[0] === 0 && u[1] > 0) ? [-u[1], u[0]] : [u[1], -u[0]],
    mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    at = (p, du, dv) => [p[0] + u[0] * du + v[0] * dv, p[1] + u[1] * du + v[1] * dv],
    lines = [],
    label = at(mid, 0, 44);
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  const path = (points) => {
      ctx.beginPath();
      points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    },
    disk = (p, r, color) => {
      ctx.beginPath();
      ctx.arc(p[0], p[1], r, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
    };
  if (hit.status === 'tight') {
    lines.push([a, b], [at(a, 0, -9), at(a, 0, 9)], [at(b, 0, -9), at(b, 0, 9)]);
    // a gap too narrow to hold arrows has them outside, pointing at it, as on a drawing
    if (long < 46) {
      lines.push([at(a, -30, 0), at(a, -2, 0)], [at(b, 30, 0), at(b, 2, 0)]);
      lines.push([at(a, -9, -4), at(a, -2, 0), at(a, -9, 4)], [at(b, 9, -4), at(b, 2, 0), at(b, 9, 4)]);
    }
  }
  lines.push([at(mid, 0, 4), label]);
  for (const [width, color] of [[5, halo], [2, style.ink]]) {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    for (const points of lines) {
      path(points);
      ctx.stroke();
    }
  }
  if (hit.status === 'tight') {
    const r = Math.min(4.5, Math.max(2.5, long / 3));
    for (const p of [a, b]) {
      disk(p, r + 1.5, halo);
      disk(p, r, style.ink);
    }
  } else {
    disk(mid, 8, halo);
    disk(mid, 6.5, style.ink);
    disk(mid, 3, halo);
  }
  pill(ctx, clearanceText(hit), label[0], label[1], style);
  ctx.restore();
}
