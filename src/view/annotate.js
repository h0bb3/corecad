// Numbers drawn over the 3D view: a value in a small pill, a dimension line with its ticks.
// Canvas strokes only; everything is in CSS pixels of the overlay.

import { shade } from '../theme.js';

/** The ink and the paper of a plate, each with its dark pair: asked for while drawing, so that they follow the theme.
 *  `edged`: a thin line round the plate, where its paper is close to what lies under it. */
export const tones = (ink, paper, darkInk, darkPaper, edged = false) => ({
  get ink() {
    return shade(ink, darkInk);
  },
  get paper() {
    return shade(paper, darkPaper);
  },
  edged,
});
export const INK = {
  driving: tones('#25646b', '#f0f4f4', '#91d0d7', '#1a2222'), // a number that drives the model: click to change it
  reference: tones('#7e8891', '#f0f4f4', '#98a3ad', '#1a2222'), // a number that follows the model
  measure: tones('#0e6b5c', '#ffffff', '#82d2c0', '#141a1a', true), // what the person measured
  pointed: tones('#a35d1c', '#fff6ea', '#e9a36c', '#2a2114', true), // where the mouse rests
  chosen: tones('#ffffff', '#0e7b68', '#0f1c1a', '#68c3ae'), // the number being changed
  critical: tones('#b01338', '#fff0f4', '#ff7a99', '#34131c', true), // critically thin wall hover readout
  warning: tones('#9a5200', '#fff7e8', '#ffc466', '#2e220f', true), // near-threshold thin wall hover readout
};
const FONT = '12px "SFMono-Regular", Consolas, monospace';
/** The name of a style: what goes to a page that draws it itself. */
export const kindOf = (style) => Object.keys(INK).find((k) => INK[k] === style) ?? 'reference';
/** A point of the screen between two others, and one beside another: each remembers where it is in space, as they do. */
export function between2(a, b) {
  const s = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (a.w && b.w) s.w = [0, 1, 2].map((i) => (a.w[i] + b.w[i]) / 2);
  return s;
}
export function beside(s, dx, dy) {
  const out = [s[0] + dx, s[1] + dy];
  if (s.w) out.w = s.w;
  return out;
}

/** How wide the plate of a value is. */
export function pillWidth(ctx, text) {
  ctx.font = FONT;
  return ctx.measureText(text).width + 12;
}

/** A value on a small rounded plate, centred on (x, y). @returns {{ x, y, w, h }} the plate's box */
export function pill(ctx, text, x, y, style = INK.driving) {
  ctx.font = FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 12,
    h = 18,
    box = { x: x - w / 2, y: y - h / 2, w, h };
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, w, h, 4);
  ctx.fillStyle = style.paper;
  ctx.fill();
  if (style.edged) {
    ctx.strokeStyle = style.ink + '55';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = style.ink;
  ctx.fillText(text, x, y + 0.5);
  return box;
}

/** A thin line through points, with a short tick across each of the ends named in `ticks`. */
export function line(ctx, points, style = INK.driving, { width = 0.9, ticks = [], dash = [] } = {}) {
  if (points.length < 2) return;
  // ctx.rec: a list that takes what is drawn as it is in space (the points remember where they are: viewport.js, project)
  if (ctx.rec && points.every((p) => p.w)) {
    const at = points.map((p) => p.w);
    if (at.some((p, i) => i && (p[0] !== at[0][0] || p[1] !== at[0][1] || p[2] !== at[0][2]))) ctx.rec.push({ line: at, kind: kindOf(style), width, dash });
  }
  ctx.strokeStyle = style.ink;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.stroke();
  ctx.setLineDash([]);
  for (const i of ticks) {
    const p = points[i],
      q = points[i ? i - 1 : 1],
      l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1,
      nx = (-(p[1] - q[1]) / l) * 4,
      ny = ((p[0] - q[0]) / l) * 4;
    ctx.beginPath();
    ctx.moveTo(p[0] - nx, p[1] - ny);
    ctx.lineTo(p[0] + nx, p[1] + ny);
    ctx.stroke();
  }
}

/** True when a point is on a box (as pill returns), with a little room round it. */
export const inBox = (box, p, room = 2) => p[0] >= box.x - room && p[0] <= box.x + box.w + room && p[1] >= box.y - room && p[1] <= box.y + box.h + room;
