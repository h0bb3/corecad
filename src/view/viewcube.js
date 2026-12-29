// The view cube in the corner of the 3D view: which way the model is looked at, and the way to another
// standard view. This is its shape, where it stands, what of it is under a pixel, and how it is drawn;
// the viewport (viewport.js) turns the camera. No DOM and no WebGL: everything is in CSS pixels of the overlay.

import * as M from './camera-math.js';
import { shade } from '../theme.js';

/** The cube reaches from -1 to 1. Its faces end at A, where the bevels begin; from GRIP out a face belongs to its edge or
 *  corner, but for the band of its word (WORD up and down from the middle), which is the face's own all the way. */
const A = 0.74,
  GRIP = 0.47,
  WORD = 0.27,
  /** How far off the eye is in perspective, in the cube's own measure. */
  FAR = 7;
/** The sides, by axis and sign. */
const SIDES = [
  ['left', 'right'],
  ['front', 'back'],
  ['bottom', 'top'],
];
/** The order of the words in a name: Top front right. */
const ORDER = ['top', 'bottom', 'front', 'back', 'left', 'right'];

/** The corners of a flat convex shape, the way round that is anticlockwise from outside. */
function around(points, n) {
  const c = M.mul(points.reduce(M.add), 1 / points.length),
    x = M.unit(M.sub(points[0], c)),
    y = M.cross(M.unit(n), x),
    angle = (p) => Math.atan2(M.dot(M.sub(p, c), y), M.dot(M.sub(p, c), x));
  return [...points].sort((a, b) => angle(a) - angle(b));
}
/** What a click can choose: the 6 faces, 12 edges and 8 corners. `n` is the way from the middle of the cube to it. */
export const REGIONS = [];
for (const x of [-1, 0, 1])
  for (const y of [-1, 0, 1])
    for (const z of [-1, 0, 1]) {
      const n = [x, y, z],
        sides = n.flatMap((s, i) => (s ? [SIDES[i][(s + 1) / 2]] : [])).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
      if (!sides.length) continue;
      const id = sides.join('-'),
        name = sides.join(' ').replace(/^./, (c) => c.toUpperCase()),
        // a point of the bevel for every side it touches, and at both ends along an axis it lies along
        points = [0, 1, 2].flatMap((i) => (n[i] ? [0, 1, 2].reduce((all, j) => all.flatMap((p) => (n[j] ? [[...p, n[j] * (i === j ? 1 : A)]] : [[...p, -A], [...p, A]])), [[]]) : []));
      REGIONS.push({ id, name, n, kind: ['face', 'edge', 'corner'][sides.length - 1], points: around(points, n) });
    }
const RANK = { face: 0, corner: 1, edge: 2 };
REGIONS.sort((a, b) => RANK[a.kind] - RANK[b.kind] || ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
const regionAt = (n) => REGIONS.find((r) => r.n.every((v, i) => v === n[i]));

/** What the pointer meets: the bevels, and each face in pieces, so that an edge and a corner are wide enough to point at. */
const CELLS = REGIONS.flatMap((r) => {
  if (r.kind !== 'face') return [{ id: r.id, n: r.n, points: r.points }];
  const up = M.STANDARD[r.id][1], // as the word stands
    along = M.cross(up, r.n),
    at = (a, b) => M.add(r.n, M.add(M.mul(along, a), M.mul(up, b)));
  return [
    [-A, -GRIP, -1],
    [-GRIP, GRIP, 0],
    [GRIP, A, 1],
  ].flatMap(([a0, a1, u]) =>
    [
      [-A, -GRIP, -1],
      [-GRIP, -WORD, 0],
      [-WORD, WORD, null],
      [WORD, GRIP, 0],
      [GRIP, A, 1],
    ].map(([b0, b1, v]) => {
      const n = v === null ? r.n : M.add(r.n, M.add(M.mul(along, u), M.mul(up, v)));
      return { id: regionAt(n.map(Math.round)).id, n: r.n, points: around([at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)], r.n) };
    })
  );
});

/** The camera's turn for a region, or 'home': the standard view where there is one, else with Z up. */
export function quatFor(id) {
  if (M.STANDARD[id]) return M.quatLooking(...M.STANDARD[id]);
  const region = REGIONS.find((r) => r.id === id);
  return region ? M.quatLooking(region.n, null) : null;
}
const TURNS = new Map(REGIONS.map((r) => [r.id, quatFor(r.id)]));
/** The region whose view the camera has (to a fifth of a degree), or null. */
export function facing(quat) {
  for (const [id, q] of TURNS) if (Math.abs(q.reduce((s, v, i) => s + v * quat[i], 0)) > 1 - 1.5e-6) return id;
  return null;
}

/** The size (px) the cube has with its axes and Home where there is room, and in a small window; under LEAST it is not shown. */
export const SIZE = 124,
  SMALL = 104,
  LEAST = 80;
const GAP = 6;
/**
 * Where the cube stands: a square in the lower right corner, over or beside what lies there, and smaller where
 * the room is short. `rects`: what lies over the view, [{ left, top, right, bottom }]. null: there is no room.
 * @returns {{ x: number, y: number, size: number, above: boolean } | null} above: whether there is a line's room over it
 */
export function placeCube({ w, h }, rects = []) {
  const small = w <= 760 || h <= 440,
    edge = small ? GAP : 14,
    // on a phone the lower edge is where the page says things (.toast): the cube does not jump each time
    floor = h - (w <= 560 ? 50 : small ? GAP : 12),
    clear = (x, y, wide, high) => rects.every((r) => r.right + GAP <= x || r.left - GAP >= x + wide || r.bottom + GAP <= y || r.top - GAP >= y + high),
    // against the right edge, or else to the left of what stands there, as a dialog does
    rights = [w - edge, ...rects.map((r) => r.left - GAP).filter((x) => x > w / 2 && x < w - edge)].sort((a, b) => b - a);
  for (const right of rights)
    for (let size = small ? SMALL : SIZE; size >= LEAST; size -= 2) {
      const x = right - size,
        bottoms = [floor, ...rects.map((r) => r.top - GAP).filter((y) => y < floor)].sort((a, b) => b - a),
        bottom = x < GAP ? undefined : bottoms.find((b) => b - size >= GAP && clear(x, b - size, size, size));
      if (bottom !== undefined) return { x, y: bottom - size, size, above: bottom - size >= 34 && clear(x, bottom - size - 28, size, 26) };
    }
  return null;
}

/** Half the width and height a letter of the axes takes, its halo with it. */
export const LETTER = [5, 5.5];
/** The axes from a foot at 0, 0: where each goes and where its letter stands. Letters never lie on each other: where two
 *  axes fall together (from an edge) they stand on either side, and that of an axis seen from its end stands away from the others. */
function axesOf({ right, up, back }, leg) {
  const flat = [0, 1, 2].map((i) => [right[i], -up[i]]),
    letters = flat.map((d, i) => {
      const others = flat.filter((_, j) => j !== i).reduce(([a, b], [c, e]) => [a + c, b + e], [0, 0]),
        far = Math.hypot(...others) || 1,
        short = Math.max(0, 0.4 - Math.hypot(...d)) * 2.5, // 1: it points at the eye
        way = [0, 1].map((k) => d[k] - (short * others[k]) / far),
        len = Math.hypot(...way) || 1;
      return [0, 1].map((k) => d[k] * leg + (way[k] / len) * 7);
    });
  for (let turn = 0; turn < 8; turn++)
    for (const [i, j] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ]) {
      const gap = M.sub([...letters[j], 0], [...letters[i], 0]),
        dist = Math.hypot(...gap),
        miss = 11.5 - dist;
      if (miss <= 0) continue;
      // apart along what parts them already; from the very same place across the way they both go
      const [a, b] = flat[i],
        way = dist > 0.5 ? [gap[0] / dist, gap[1] / dist] : [-b / (Math.hypot(a, b) || 1), a / (Math.hypot(a, b) || 1)];
      for (const k of [0, 1]) {
        letters[i][k] -= (way[k] * miss) / 2;
        letters[j][k] += (way[k] * miss) / 2;
      }
    }
  return flat.map((d, i) => ({ name: 'XYZ'[i], to: [d[0] * leg, d[1] * leg], label: letters[i], near: back[i] }));
}

/** The cube as the camera sees it, in the upper right of a square of the overlay, with its axes in the lower left corner
 *  (where the cube never hides one) and Home in the upper left: what is drawn, and what can be pointed at. */
export function cubeShape(view, { x, y, size }) {
  const { right, up, back } = M.basis(view),
    reach = size * 0.36 - Math.max(0, SMALL - size) * 0.1, // how far a corner of the cube comes from its middle; the letters do not shrink
    k = reach / Math.hypot(1, A, A),
    cx = x + size - reach - 2,
    cy = y + reach + 2,
    at = (p) => {
      const s = view.ortho ? k : (k * FAR) / (FAR - M.dot(p, back));
      return [cx + M.dot(p, right) * s, cy - M.dot(p, up) * s];
    },
    // from outside a shape runs anticlockwise; the screen's y goes down
    seen = (points) => points.reduce((sum, p, i) => sum + p[1] * points[(i + 1) % points.length][0] - p[0] * points[(i + 1) % points.length][1], 0) > 1,
    project = (r) => ({ ...r, at: r.points.map(at) }),
    free = axesOf({ right, up, back }, size * 0.125),
    // as far into the corner as the letters let them
    foot = [x + Math.max(3, ...free.map((a) => LETTER[0] - a.label[0])), y + size - Math.max(3, ...free.map((a) => LETTER[1] + a.label[1]))],
    put = ([a, b]) => [foot[0] + a, foot[1] + b],
    axes = free.map((a) => ({ ...a, from: foot, to: put(a.to), label: put(a.label) })).sort((a, b) => a.near - b.near); // the one that comes towards the eye is drawn last
  return {
    x,
    y,
    size,
    k,
    axes,
    faces: REGIONS.map(project).filter((r) => seen(r.at)),
    cells: CELLS.map(project).filter((c) => seen(c.at)),
    home: { x: x + 13, y: y + 13, r: 11 },
    at,
    light: (n) => Math.max(0, M.dot(M.unit(n), M.unit(M.add(M.add(M.mul(right, 0.35), M.mul(up, 0.8)), M.mul(back, 0.55))))),
  };
}
const inside = (points, x, y) => points.every((p, i) => {
  const q = points[(i + 1) % points.length];
  return (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]) <= 0;
});
/** What of the cube is under a pixel: the id of a region, 'home', or null. A finger may miss the small button a little. */
export function hitCube(shape, x, y, finger = false) {
  const cell = shape.cells.find((c) => inside(c.at, x, y));
  if (cell) return cell.id;
  const { home } = shape;
  return Math.hypot(x - home.x, y - home.y) <= home.r + (finger ? 9 : 2) ? 'home' : null;
}
/** A pixel in the middle of what can be pointed at of a region (or 'home'), or null when it is turned away. */
export function pointOn(shape, id) {
  if (id === 'home') return [shape.home.x, shape.home.y];
  const cells = shape.cells.filter((c) => c.id === id),
    area = (c) => Math.abs(c.at.reduce((s, p, i) => s + p[0] * c.at[(i + 1) % c.at.length][1] - p[1] * c.at[(i + 1) % c.at.length][0], 0)),
    big = cells.sort((a, b) => area(b) - area(a))[0];
  return big ? [0, 1].map((i) => big.at.reduce((s, p) => s + p[i], 0) / big.at.length) : null;
}

/** Its colours, each with its dark pair. A side in shadow lies between `lit` and `dim`. */
export const TONES = {
  lit: ['#ffffff', '#3c4f4b'],
  dim: ['#cfdedb', '#22312e'],
  hot: ['#93d8ca', '#23776a'],
  ink: ['#1c423d', '#e2f5f1'],
  rim: ['#66827d', '#86a39d'],
  halo: ['#f1f6f5', '#202a2a'],
  X: ['#b23a36', '#f28f8b'],
  Y: ['#1f7552', '#63c99f'],
  Z: ['#2a6da6', '#74b8ee'],
};
const tone = (name) => shade(...TONES[name]);
const mix = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
const FONT = '"DM Sans", system-ui, sans-serif';

/** Draws it; `hot`: the region under the pointer; `button`: with Home beside it. */
export function drawCube(ctx, shape, hot = null, button = true) {
  const { k, axes, faces, cells, home } = shape,
    path = (points) => {
      ctx.beginPath();
      points.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
      ctx.closePath();
    },
    line = ({ name, from, to }) => {
      for (const [width, color] of [
        [5, tone('halo')],
        [2.2, tone(name)],
      ]) {
        ctx.beginPath();
        ctx.moveTo(...from);
        ctx.lineTo(...to);
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke();
      }
    },
    letter = ({ name, label }) => {
      ctx.font = `700 11px ${FONT}`;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = tone('halo');
      ctx.strokeText(name, ...label);
      ctx.fillStyle = tone(name);
      ctx.fillText(name, ...label);
    };
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = tone('rim');
  ctx.lineWidth = 1;
  for (const f of faces) {
    path(f.at);
    ctx.fillStyle = f.id === hot ? tone('hot') : mix(tone('dim'), tone('lit'), shape.light(f.n));
    ctx.fill();
    ctx.stroke();
  }
  // of an edge or a corner also the part of the faces that belongs to it
  ctx.fillStyle = tone('hot');
  for (const c of cells)
    if (c.id === hot) {
      path(c.at);
      ctx.fill();
    }
  for (const f of faces) {
    if (f.kind !== 'face') continue;
    // the word lies on the face, the right way up as its own standard view has it
    const up = M.STANDARD[f.id][1],
      along = M.cross(up, f.n),
      o = shape.at(f.n),
      u = M.sub([...shape.at(M.add(f.n, M.mul(along, 0.1))), 0], [...o, 0]),
      v = M.sub([...shape.at(M.sub(f.n, M.mul(up, 0.1))), 0], [...o, 0]),
      word = f.id.toUpperCase(),
      s = 10 / k; // a tenth of the cube's measure, in pixels of a face looked straight at
    if (Math.abs(u[0] * v[1] - u[1] * v[0]) * s * s < 0.24) continue; // too much from the side to be read
    ctx.save();
    ctx.transform(u[0] * s, u[1] * s, v[0] * s, v[1] * s, ...o);
    ctx.font = `700 10px ${FONT}`;
    const high = Math.min(k * 0.46, (10 * 2 * A * k * 0.94) / ctx.measureText(word).width);
    ctx.font = `700 ${high.toFixed(2)}px ${FONT}`;
    ctx.fillStyle = tone('ink');
    ctx.fillText(word, 0, high * 0.05);
    ctx.restore();
  }
  axes.forEach(line);
  axes.forEach(letter);
  if (button) drawHome(ctx, home, hot === 'home');
  ctx.restore();
}
/** Home: a small house on a plate. */
function drawHome(ctx, home, hot) {
  ctx.beginPath();
  ctx.arc(home.x, home.y, home.r, 0, 2 * Math.PI);
  ctx.fillStyle = tone(hot ? 'hot' : 'halo');
  ctx.fill();
  ctx.beginPath();
  [
    [-5.5, 0.2],
    [0, -5],
    [5.5, 0.2],
  ].forEach(([a, b], i) => (i ? ctx.lineTo(home.x + a, home.y + b) : ctx.moveTo(home.x + a, home.y + b)));
  [
    [-3.8, -0.8],
    [-3.8, 4.6],
    [3.8, 4.6],
    [3.8, -0.8],
  ].forEach(([a, b], i) => (i ? ctx.lineTo(home.x + a, home.y + b) : ctx.moveTo(home.x + a, home.y + b)));
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = tone(hot ? 'ink' : 'rim');
  ctx.stroke();
}
