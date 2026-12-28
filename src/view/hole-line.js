// The axes of the holes that are looked at in Holes, drawn over the model as the centre lines of a drawing.
// On the overlay, so that they are seen through what lies in front, and are in a picture of the view too.
// A file of its own: a cloud tab reads holes.js, and has no page to take the theme from.
import { shade } from '../theme.js';
import { pill, pillWidth, tones } from './annotate.js';
import { add, sub, mul, dot, len } from './camera-math.js';

const HOLE = tones('#1a5fa8', '#f1f7ff', '#8cc3ff', '#13202e', true);
/** The walls of holes in the model. */
export const holeColor = () => shade(0x1f78d1, 0x4aa3f5);

/** The part of the line a-b that a cut leaves (half: every p with n.p <= d), or null. */
export function keptOf(a, b, half) {
  if (!half) return [a, b];
  const u = dot(half.n, a) - half.d,
    v = dot(half.n, b) - half.d;
  if (u > 1e-6 && v > 1e-6) return null;
  const at = add(a, mul(sub(b, a), u / (u - v)));
  return u > 1e-6 ? [at, b] : v > 1e-6 ? [a, at] : [a, b];
}

/** @param {{ a: number[], b: number[], r: number, text?: string }[]} axes  in space, `a` where the hole opens */
export function drawHoleAxes(ctx, view, axes, half = null) {
  const halo = shade('#ffffff', '#11201e'),
    lines = [],
    labels = [];
  for (const { a, b, r, text } of axes) {
    const long = len(sub(b, a));
    if (!(long > 0)) continue;
    const over = mul(sub(b, a), Math.max(1, 0.6 * r) / long), // a centre line reaches a little past the hole
      kept = keptOf(sub(a, over), add(b, over), half);
    if (!kept) continue;
    const [s, e] = kept.map(view.project);
    if (!view.view.ortho && (s[2] <= 0 || e[2] <= 0)) continue;
    lines.push([s, e]);
    if (text) labels.push([s, e, text]);
  }
  ctx.save();
  ctx.lineCap = 'round';
  for (const [width, color, dash] of [[4.5, halo, []], [1.8, HOLE.ink, [11, 5, 2, 5]]]) {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.setLineDash(dash);
    for (const [s, e] of lines) {
      ctx.beginPath();
      ctx.moveTo(s[0], s[1]);
      ctx.lineTo(e[0], e[1]);
      ctx.stroke();
      if (Math.hypot(e[0] - s[0], e[1] - s[1]) > 6) continue;
      // looked at along the axis: the cross of a centre mark
      for (const [x, y] of [[8, 0], [0, 8]]) {
        ctx.beginPath();
        ctx.moveTo(s[0] - x, s[1] - y);
        ctx.lineTo(s[0] + x, s[1] + y);
        ctx.stroke();
      }
    }
  }
  ctx.setLineDash([]);
  for (const [s, e, text] of labels) {
    // past the end where the hole opens, inside the picture
    const l = Math.hypot(s[0] - e[0], s[1] - e[1]),
      [ux, uy] = l > 6 ? [(s[0] - e[0]) / l, (s[1] - e[1]) / l] : [0, -1],
      w = pillWidth(ctx, text) / 2 + 8,
      x = s[0] + ux * (16 + Math.abs(ux) * 40),
      y = s[1] + uy * 18;
    pill(ctx, text, Math.max(w, Math.min(view.vp.w - w, x)), Math.max(14, Math.min(view.vp.h - 14, y)), HOLE);
  }
  ctx.restore();
}
