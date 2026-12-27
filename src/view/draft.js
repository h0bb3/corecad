// Draft angle analysis for casting, injection moulding and vacuum forming: how much every surface leans
// away from the direction a part is pulled out of its mould. Pure display: never touches the document,
// Undo or CAD exports. No three.js or DOM dependency.
import * as Mat from '../core/mat.js';
import { formatNumber } from '../core/num.js';

export const MIN_DRAFT_ANGLE = 0.5;
export const MAX_DRAFT_ANGLE = 10;
export const DRAFT_STEP = 0.5;
export const DEFAULT_DRAFT_ANGLE = 2;
export const DEFAULT_DRAFT_AXIS = '+Z';
export const DRAFT_PRESETS = Object.freeze([1, 2, 3, 5]);
/** Degrees: a wall modelled at the limit passes, and a vertical one is no undercut, whatever the sums round to. */
export const DRAFT_TOL = 0.01;

const NEUTRAL_DOT = 0.9995; // within ~1.8° of the parting plane: a top or a bottom, which needs no draft
const DEG = 180 / Math.PI;
const FACET_DOT = 0.8; // a vertex normal further off its own triangle than this is a singular one (the tip of a cone)

/** Directions the part can be pulled out of its mould. */
export const PULL_DIRECTIONS = Object.freeze({
  '+Z': Object.freeze({ id: '+Z', label: '+Z', pull: Object.freeze([0, 0, 1]), hint: 'Pull upward (+Z)' }),
  '-Z': Object.freeze({ id: '-Z', label: '−Z', pull: Object.freeze([0, 0, -1]), hint: 'Pull downward (−Z), as for the lower half of a mould' }),
  '+Y': Object.freeze({ id: '+Y', label: '+Y', pull: Object.freeze([0, 1, 0]), hint: 'Pull along +Y' }),
  '+X': Object.freeze({ id: '+X', label: '+X', pull: Object.freeze([1, 0, 0]), hint: 'Pull along +X' }),
});
export const DRAFT_AXES = Object.freeze(Object.keys(PULL_DIRECTIONS));
export const DRAFT_TIERS = Object.freeze(['positive', 'insufficient', 'undercut']);

const axisKey = (axis) => (typeof axis === 'string' ? axis.replace('−', '-').trim().toUpperCase() : '');
export const isDraftAxis = (axis) => Object.hasOwn(PULL_DIRECTIONS, axisKey(axis));
export const normalizeDraftAxis = (axis) => (isDraftAxis(axis) ? axisKey(axis) : DEFAULT_DRAFT_AXIS);

/** Clamps a least draft angle (degrees) to what the slider offers. */
export function clampDraftAngle(angle) {
  const n = Number(angle);
  return Number.isFinite(n) ? Math.max(MIN_DRAFT_ANGLE, Math.min(MAX_DRAFT_ANGLE, n)) : DEFAULT_DRAFT_ANGLE;
}

/** From which angle a wall passes. The tolerance never takes away the whole of a very small limit. */
const passesFrom = (minAngle) => minAngle - Math.min(DRAFT_TOL, minAngle / 2);

/** What a draft angle means against the least one: positive, insufficient (too steep, vertical) or undercut. */
export function classifyDraft(deg, minAngle = DEFAULT_DRAFT_ANGLE) {
  return deg < -DRAFT_TOL ? 'undercut' : deg < passesFrom(minAngle) ? 'insufficient' : 'positive';
}

const angleOf = (dot) => Math.asin(Math.max(-1, Math.min(1, dot))) * DEG;

/** The pull direction in the frame of a solid that stands at `matrix` (placements are rigid). */
function localPull(matrix, axis) {
  const m = matrix ?? Mat.IDENTITY,
    [x, y, z] = PULL_DIRECTIONS[normalizeDraftAxis(axis)].pull;
  return [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
}

/**
 * Reads triangle `k` (its first place in `indices`) into `out`: the unit normals of its corners in n[0..8],
 * their dots with `l` in d[0..2] and its area. False for a triangle without area.
 */
function readTriangle(mesh, k, l, out) {
  const P = mesh.positions,
    N = mesh.normals,
    I = mesh.indices,
    a = I[k] * 3,
    b = I[k + 1] * 3,
    c = I[k + 2] * 3,
    ux = P[b] - P[a],
    uy = P[b + 1] - P[a + 1],
    uz = P[b + 2] - P[a + 2],
    vx = P[c] - P[a],
    vy = P[c + 1] - P[a + 1],
    vz = P[c + 2] - P[a + 2];
  let gx = uy * vz - uz * vy,
    gy = uz * vx - ux * vz,
    gz = ux * vy - uy * vx;
  const len = Math.hypot(gx, gy, gz);
  if (!(len > 1e-12)) return false;
  gx /= len;
  gy /= len;
  gz /= len;
  out.area = len / 2;
  for (let i = 0; i < 3; i++) {
    const v = I[k + i] * 3;
    let x = N?.[v] ?? 0,
      y = N?.[v + 1] ?? 0,
      z = N?.[v + 2] ?? 0;
    const n = Math.hypot(x, y, z);
    if (n > 1e-9 && (x * gx + y * gy + z * gz) / n >= FACET_DOT) {
      x /= n;
      y /= n;
      z /= n;
    } else {
      x = gx;
      y = gy;
      z = gz;
    }
    out.n[3 * i] = x;
    out.n[3 * i + 1] = y;
    out.n[3 * i + 2] = z;
    out.d[i] = x * l[0] + y * l[1] + z * l[2];
  }
  return true;
}
const isNeutral = (d) => Math.abs(d[0] + d[1] + d[2]) / 3 >= NEUTRAL_DOT;

/** Keeps the part of a polygon where its angle (the 7th number of a corner) is at least, or at most, `limit`. */
function clip(poly, limit, above) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i],
      q = poly[(i + 1) % poly.length],
      inP = above ? p[6] >= limit : p[6] <= limit,
      inQ = above ? q[6] >= limit : q[6] <= limit;
    if (inP) out.push(p);
    if (inP !== inQ) {
      const t = (limit - p[6]) / (q[6] - p[6]);
      out.push(p.map((v, j) => v + (q[j] - v) * t));
    }
  }
  return out;
}

/** One solid's surfaces sorted by draft. A triangle of a curved face that crosses a limit is cut along it,
 *  so that the colours meet where the angle is the limit, however coarse the mesh is there. */
function sortMesh(mesh, l, minAngle) {
  const P = mesh.positions,
    I = mesh.indices,
    bins = DRAFT_TIERS.map(() => ({ pos: [], nor: [], area: 0 })),
    tri = { n: new Float64Array(9), d: [0, 0, 0], area: 0 },
    lowSide = -DRAFT_TOL,
    passes = passesFrom(minAngle),
    bands = [
      [passes, Infinity],
      [lowSide, passes],
      [-Infinity, lowSide],
    ];
  let neutral = 0,
    lowest = null;
  for (let k = 0; k < I.length; k += 3) {
    if (!readTriangle(mesh, k, l, tri)) continue;
    if (isNeutral(tri.d)) {
      neutral += tri.area;
      continue;
    }
    const ang = tri.d.map(angleOf),
      lo = Math.min(...ang),
      hi = Math.max(...ang),
      tier = DRAFT_TIERS.indexOf(classifyDraft(lo, minAngle));
    if (lowest === null || lo < lowest) lowest = lo;
    if (tier === DRAFT_TIERS.indexOf(classifyDraft(hi, minAngle))) {
      const bin = bins[tier];
      for (let i = 0; i < 3; i++) {
        const v = I[k + i] * 3;
        bin.pos.push(P[v], P[v + 1], P[v + 2]);
        bin.nor.push(tri.n[3 * i], tri.n[3 * i + 1], tri.n[3 * i + 2]);
      }
      bin.area += tri.area;
      continue;
    }
    const corners = [0, 1, 2].map((i) => {
      const v = I[k + i] * 3;
      return [P[v], P[v + 1], P[v + 2], tri.n[3 * i], tri.n[3 * i + 1], tri.n[3 * i + 2], ang[i]];
    });
    bands.forEach(([from, to], t) => {
      let poly = corners;
      if (from !== -Infinity) poly = clip(poly, from, true);
      if (to !== Infinity) poly = clip(poly, to, false);
      for (let i = 1; i + 1 < poly.length; i++) {
        const [a, b, c] = [poly[0], poly[i], poly[i + 1]],
          u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
          w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
          area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
        if (!(area > 1e-12)) continue;
        for (const q of [a, b, c]) {
          bins[t].pos.push(q[0], q[1], q[2]);
          bins[t].nor.push(q[3], q[4], q[5]);
        }
        bins[t].area += area;
      }
    });
  }
  const chunks = {},
    areas = {};
  DRAFT_TIERS.forEach((name, t) => {
    chunks[name] = { positions: new Float32Array(bins[t].pos), normals: new Float32Array(bins[t].nor) };
    areas[name] = bins[t].area;
  });
  return { chunks, areas, neutral, lowest };
}

// A solid that only slides, or stands still while others move, keeps its answer (and its buffers in the view).
const sorted = new WeakMap(); // mesh -> Map<key, answer>, the last few used
function sortedMesh(mesh, l, minAngle) {
  const key = [...l.map((v) => Math.round(v * 1e7)), minAngle].join();
  let map = sorted.get(mesh);
  if (!map) sorted.set(mesh, (map = new Map()));
  let res = map.get(key);
  if (res) map.delete(key);
  else res = sortMesh(mesh, l, minAngle);
  map.set(key, res);
  if (map.size > 4) map.delete(map.keys().next().value);
  return res;
}

const emptySums = () => ({ areas: { positive: 0, insufficient: 0, undercut: 0 }, neutral: 0, lowest: null });
function addTo(sums, res) {
  for (const t of DRAFT_TIERS) sums.areas[t] += res.areas[t];
  sums.neutral += res.neutral;
  if (res.lowest !== null && (sums.lowest === null || res.lowest < sums.lowest)) sums.lowest = res.lowest;
}
function summed({ areas, neutral, lowest }) {
  const side = areas.positive + areas.insufficient + areas.undercut,
    tier = (t) => ({ areaMm2: areas[t], share: side > 0 ? areas[t] / side : 0 });
  return {
    positive: tier('positive'),
    insufficient: tier('insufficient'),
    undercut: tier('undercut'),
    sideAreaMm2: side,
    neutralAreaMm2: neutral,
    lowestDeg: lowest,
  };
}

/**
 * Sorts every surface of `solids` (as they stand: { id, part, mesh, matrix }) by its draft angle against the
 * pull direction: asin(normal · pull), positive where the surface faces the way the part is pulled.
 * Tops and bottoms (parallel to the parting plane) are neutral and left out; the shares are of the rest.
 * `byBody`: what the view colours, per solid, in the solid's own frame.
 */
export function analyzeDraft(solids, { minAngle = DEFAULT_DRAFT_ANGLE, axis = DEFAULT_DRAFT_AXIS, partName = (id) => id } = {}) {
  const dir = normalizeDraftAxis(axis),
    byBody = new Map(),
    byPart = new Map(),
    all = emptySums();
  for (const b of solids ?? []) {
    if (!b?.mesh?.positions?.length || !b.mesh.indices?.length) continue;
    const res = sortedMesh(b.mesh, localPull(b.matrix, dir), minAngle);
    byBody.set(b.id, res.chunks);
    if (!byPart.has(b.part)) byPart.set(b.part, emptySums());
    addTo(byPart.get(b.part), res);
    addTo(all, res);
  }
  return {
    axis: dir,
    minAngle,
    ...summed(all),
    parts: [...byPart].map(([part, sums]) => ({ part, name: partName(part), ...summed(sums) })),
    byBody,
  };
}

/**
 * The draft angle where a solid is pointed at: { deg, tier }, or null. `point` in the solid's own frame on
 * triangle `tri` (view/pick3d.js). Tier `neutral` is a top or a bottom.
 */
export function probeDraftAt(mesh, matrix, point, tri, { minAngle = DEFAULT_DRAFT_ANGLE, axis = DEFAULT_DRAFT_AXIS } = {}) {
  const l = localPull(matrix, axis),
    t = { n: new Float64Array(9), d: [0, 0, 0], area: 0 };
  if (!mesh?.indices || !(tri >= 0) || 3 * tri + 2 >= mesh.indices.length || !readTriangle(mesh, 3 * tri, l, t)) return null;
  const ang = t.d.map(angleOf);
  let deg;
  if (Math.max(...ang) - Math.min(...ang) < 1e-4) deg = ang[0]; // flat, or a cone: the same all over
  else {
    // Between the corners' own, by how near the point is to each.
    const P = mesh.positions,
      [a, b, c] = [0, 1, 2].map((i) => {
        const v = mesh.indices[3 * tri + i] * 3;
        return [P[v], P[v + 1], P[v + 2]];
      }),
      sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]],
      dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2],
      u = sub(b, a),
      w = sub(c, a),
      r = sub(point, a),
      uu = dot(u, u),
      uw = dot(u, w),
      ww = dot(w, w),
      ru = dot(r, u),
      rw = dot(r, w),
      det = uu * ww - uw * uw,
      clamp = (v) => Math.max(0, Math.min(1, v)),
      wb = clamp((ww * ru - uw * rw) / det),
      wc = Math.min(1 - wb, clamp((uu * rw - uw * ru) / det)),
      wa = 1 - wb - wc;
    // As the colours are cut (sortMesh), so that the two agree at a limit. Over the top of a round thing the angle
    // turns back between the corners: there the normal is what lies between them.
    if (Math.max(...ang.map(Math.abs)) < 60) deg = wa * ang[0] + wb * ang[1] + wc * ang[2];
    else {
      const n = [0, 1, 2].map((j) => wa * t.n[j] + wb * t.n[3 + j] + wc * t.n[6 + j]);
      deg = angleOf(dot(n, l) / Math.hypot(...n));
    }
  }
  return { deg, tier: isNeutral(t.d) ? 'neutral' : classifyDraft(deg, minAngle) };
}

/** A draft angle as it is written: +2.4°, 0.0°, −4.1°. With a second decimal where one would round it past a limit. */
export function formatDraftDeg(deg, minAngle = null) {
  const at = (n) => {
    const v = Number(deg.toFixed(n));
    return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(n);
  };
  const crosses = minAngle !== null && classifyDraft(Number(deg.toFixed(1)), minAngle) !== classifyDraft(deg, minAngle);
  return `${at(crosses ? 2 : 1)}°`;
}
/** The least angle as the bar says it: 2°, 0.5°. */
export const formatDraftLimit = (deg) => `${formatNumber(deg, 2)}°`;

/** A share as whole per cent that never rounds something away, nor up to everything. */
export function formatDraftShare(share) {
  if (!(share > 0)) return '0%';
  if (share < 0.01) return '<1%';
  if (share < 1 && share >= 0.995) return '>99%';
  return `${Math.round(share * 100)}%`;
}
