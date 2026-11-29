// The path of a sweep: the lines and arcs of a sketch (not its construction geometry) as one chain, end to
// end, open or closed; or one circle. Pure: the sketch in, the pieces in order out, in sketch coordinates.
import { indexSketch } from './model.js';

const TIE = 1e-6; // ends closer than this are one point

/**
 * @typedef {{ entity: string, kind: 'line', a: number[], b: number[] }
 *         | { entity: string, kind: 'arc', a: number[], b: number[], m: number[], c: number[], r: number }
 *         | { entity: string, kind: 'circle', c: number[], r: number }} PathPiece
 *  a line or an arc runs from a to b (an arc through m, its middle, whichever way it was drawn).
 */

/**
 * The chain of a sketch's curves, walked from one end (from `from`, the end nearest that point, when the
 * chain is open). { pieces, closed } or { problem: a sentence }.
 * @param {object} s  the sketch
 * @param {number[]} [from]  a point in sketch coordinates: an open chain starts at its end nearest to it
 */
export function chainOf(s, from = null) {
  const ix = indexSketch(s),
    xy = (id) => {
      const p = ix.point(id);
      return [p.x, p.y];
    };
  const curves = s.entities.filter((e) => !e.construction && ['line', 'arc', 'circle'].includes(e.type));
  if (!curves.length) return { problem: 'The path sketch has no lines, arcs or circle: draw the path in it (construction geometry is not a path).' };
  const circles = curves.filter((e) => e.type === 'circle');
  if (circles.length) {
    if (curves.length > 1) return { problem: 'A path is one chain of lines and arcs, or one circle alone: this sketch has a circle and other curves.' };
    const e = circles[0];
    return { pieces: [{ entity: e.id, kind: 'circle', c: xy(e.c), r: e.r }], closed: true };
  }
  // each curve with its two ends, and the middle of an arc
  const items = curves.map((e) => {
    if (e.type === 'line') return { entity: e.id, kind: 'line', ends: [xy(e.a), xy(e.b)] };
    const c = xy(e.c),
      a = xy(e.a),
      b = xy(e.b),
      r = Math.hypot(a[0] - c[0], a[1] - c[1]);
    let t0 = Math.atan2(a[1] - c[1], a[0] - c[0]),
      t1 = Math.atan2(b[1] - c[1], b[0] - c[0]);
    if (t1 <= t0) t1 += 2 * Math.PI; // counter-clockwise from a to b
    const tm = (t0 + t1) / 2;
    return { entity: e.id, kind: 'arc', ends: [a, b], c, r, m: [c[0] + r * Math.cos(tm), c[1] + r * Math.sin(tm)] };
  });
  // the ends, joined where they meet
  const nodes = [];
  const nodeOf = (p) => {
    let n = nodes.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < TIE);
    if (n < 0) n = nodes.push(p) - 1;
    return n;
  };
  for (const it of items) it.nodes = it.ends.map(nodeOf);
  if (items.some((it) => it.nodes[0] === it.nodes[1])) return { problem: 'A curve of the path begins where it ends: a path is lines and arcs end to end, or one circle.' };
  const degree = nodes.map((_, n) => items.filter((it) => it.nodes.includes(n)).length);
  const branch = degree.findIndex((d) => d > 2);
  if (branch >= 0) return { problem: `The path branches at (${nodes[branch].map((v) => +v.toFixed(3)).join(', ')}): ${degree[branch]} curves meet there. A path is one chain.` };
  const loose = degree.map((d, n) => (d === 1 ? n : -1)).filter((n) => n >= 0);
  if (loose.length !== 0 && loose.length !== 2) return { problem: 'The curves of the path sketch are not one chain: they make several pieces. Join their ends, or draw the path in a sketch of its own.' };
  const closed = loose.length === 0;
  let at = closed ? items[0].nodes[0] : loose[0];
  if (!closed && from) {
    const d = (n) => Math.hypot(nodes[n][0] - from[0], nodes[n][1] - from[1]);
    if (d(loose[1]) < d(loose[0])) at = loose[1];
  }
  const pieces = [],
    used = new Set();
  for (let k = 0; k < items.length; k++) {
    const it = items.find((x) => !used.has(x) && x.nodes.includes(at));
    if (!it) break;
    used.add(it);
    const forward = it.nodes[0] === at,
      [a, b] = forward ? it.ends : [it.ends[1], it.ends[0]];
    pieces.push(it.kind === 'line' ? { entity: it.entity, kind: 'line', a, b } : { entity: it.entity, kind: 'arc', a, b, m: it.m, c: it.c, r: it.r });
    at = forward ? it.nodes[1] : it.nodes[0];
  }
  if (pieces.length !== items.length) return { problem: 'The curves of the path sketch are not one chain: they make several pieces. Join their ends, or draw the path in a sketch of its own.' };
  return { pieces, closed };
}
