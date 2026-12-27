// Clearance between solids: how far the surfaces of two parts are from each other, and where.
// Pure functions shared by the kernel worker, the 3D view and the tests. The distance here is that of the
// display meshes, exact for the triangles. A round face lies up to MESH_DEVIATION from its triangles, as
// much as a printing clearance, so the kernel measures the faces that the meshes find nearest (kernel/engine.js).
import * as Mat from '../core/mat.js';
import { formatNumber as fmt } from '../core/num.js';

export const DEFAULT_CLEARANCE_MM = 0.2;
export const CLEARANCE_PRESETS = [0.15, 0.2, 0.3, 0.5];
export const MIN_CLEARANCE_MM = 0.01;
export const MAX_CLEARANCE_MM = 10;
/** Surfaces this near are in contact (mm). */
export const TOUCH_MM = 1e-3;
/** A gap modelled at exactly the limit is not under it, whatever the last digits of the sum are. */
export const LIMIT_TOL = 1e-6;
/** The meshes of two solids together may be this far from their true surfaces (packBody: 0.025 mm each, with room). */
export const MESH_DEVIATION = 0.1;

export const validClearance = (v) => Number.isFinite(v) && v >= MIN_CLEARANCE_MM && v <= MAX_CLEARANCE_MM;

/** 'overlap' (solid in solid), 'touching' (in contact), 'tight' (nearer than minMm) or 'clear'. */
export function classifyClearance({ distance, volume = 0 }, minMm) {
  if (volume > 0) return 'overlap';
  if (distance <= TOUCH_MM + LIMIT_TOL) return 'touching';
  return distance < minMm - LIMIT_TOL ? 'tight' : 'clear';
}

/** A distance to three decimals, rounded down: 0.1996 is under 0.2 and must not read as 0.2. */
export const formatGap = (mm) => `${fmt(Math.floor(Math.max(0, mm) * 1000 + 1e-3) / 1000, 3)} mm`;

export const clearanceText = (p) =>
  p.status === 'overlap' ? 'Overlap' : p.status === 'touching' ? 'Touching' : (p.approximate ? '≈ ' : '') + formatGap(p.distance);

const RANK = { overlap: 0, touching: 1, tight: 2 };
/** Tightest first: overlaps (largest first), contacts, then the gaps by width. */
export const sortClearances = (pairs) =>
  [...pairs].sort(
    (a, b) =>
      RANK[a.status] - RANK[b.status] ||
      (b.volume ?? 0) - (a.volume ?? 0) ||
      (a.status === 'tight' ? a.distance - b.distance : 0) ||
      String(a.nameA).localeCompare(String(b.nameA)) ||
      String(a.nameB).localeCompare(String(b.nameB)) ||
      String(a.bodyA).localeCompare(String(b.bodyA)) ||
      String(a.bodyB).localeCompare(String(b.bodyB))
  );

/** What to frame for a pair: near enough to tell the two surfaces apart, with some of the parts round them. */
export function clearanceFocusBox({ pointA, pointB, distance, status }) {
  const half = status === 'tight' ? Math.min(12, Math.max(1.5, distance * 6)) : 8,
    c = [0, 1, 2].map((i) => (pointA[i] + pointB[i]) / 2);
  return [c.map((v) => v - half), c.map((v) => v + half)];
}

/** Whether two boxes [[x, y, z], [x, y, z]] are nearer than `mm` to each other. */
export function boxesWithin(a, b, mm) {
  let sum = 0;
  for (let i = 0; i < 3; i++) sum += Math.max(0, a[0][i] - b[1][i], b[0][i] - a[1][i]) ** 2;
  return sum < mm * mm;
}

// ------------------------------------------------------------------ triangles
const PA = [0, 0, 0],
  PB = [0, 0, 0]; // the nearest points of the last triTri() that found something nearer

const keep = (ax, ay, az, bx, by, bz) => {
  PA[0] = ax;
  PA[1] = ay;
  PA[2] = az;
  PB[0] = bx;
  PB[1] = by;
  PB[2] = bz;
  return (ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2;
};

/** Two segments, p to p2 in P and q to q2 in Q (offsets of points): squared distance if under `best`, else `best`. */
function segSeg(P, p, p2, Q, q, q2, best) {
  const ux = P[p2] - P[p], uy = P[p2 + 1] - P[p + 1], uz = P[p2 + 2] - P[p + 2],
    vx = Q[q2] - Q[q], vy = Q[q2 + 1] - Q[q + 1], vz = Q[q2 + 2] - Q[q + 2],
    wx = P[p] - Q[q], wy = P[p + 1] - Q[q + 1], wz = P[p + 2] - Q[q + 2],
    a = ux * ux + uy * uy + uz * uz,
    e = vx * vx + vy * vy + vz * vz,
    f = vx * wx + vy * wy + vz * wz;
  let s = 0, t = 0;
  if (a <= 1e-24) t = e <= 1e-24 ? 0 : Math.min(1, Math.max(0, f / e));
  else {
    const c = ux * wx + uy * wy + uz * wz;
    if (e <= 1e-24) s = Math.min(1, Math.max(0, -c / a));
    else {
      const b = ux * vx + uy * vy + uz * vz,
        d = a * e - b * b;
      s = d > 1e-14 * a * e ? Math.min(1, Math.max(0, (b * f - c * e) / d)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.min(1, Math.max(0, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.min(1, Math.max(0, (b - c) / a));
      }
    }
  }
  const dx = wx + ux * s - vx * t, dy = wy + uy * s - vy * t, dz = wz + uz * s - vz * t,
    d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= best) return best;
  keep(P[p] + ux * s, P[p + 1] + uy * s, P[p + 2] + uz * s, Q[q] + vx * t, Q[q + 1] + vy * t, Q[q + 2] + vz * t);
  return d2;
}

/** The segment o + s·d (0 to `reach`) through the inside of the triangle at t in T: where, as s, else null. */
function pierce(ox, oy, oz, dx, dy, dz, reach, T, t, nx, ny, nz) {
  const dn = dx * nx + dy * ny + dz * nz;
  if (dn === 0) return null;
  const s = ((T[t] - ox) * nx + (T[t + 1] - oy) * ny + (T[t + 2] - oz) * nz) / dn;
  if (!(s >= 0 && s <= reach)) return null;
  const x = ox + dx * s, y = oy + dy * s, z = oz + dz * s;
  for (let i = 0; i < 3; i++) {
    const a = t + 3 * i, b = t + 3 * ((i + 1) % 3),
      ex = T[b] - T[a], ey = T[b + 1] - T[a + 1], ez = T[b + 2] - T[a + 2],
      px = x - T[a], py = y - T[a + 1], pz = z - T[a + 2];
    if ((ey * pz - ez * py) * nx + (ez * px - ex * pz) * ny + (ex * py - ey * px) * nz < 0) return null;
  }
  return s;
}

/** Edges and corners of the triangle at p in P against the inside of the one at q in Q. `swap`: P is the second solid. */
function throughAndOver(P, p, Q, q, swap, best) {
  const ax = Q[q + 3] - Q[q], ay = Q[q + 4] - Q[q + 1], az = Q[q + 5] - Q[q + 2],
    bx = Q[q + 6] - Q[q], by = Q[q + 7] - Q[q + 1], bz = Q[q + 8] - Q[q + 2],
    nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx,
    n2 = nx * nx + ny * ny + nz * nz;
  if (n2 < 1e-24) return best; // no inside: its edges say it all
  for (let i = 0; i < 3; i++) {
    const a = p + 3 * i, b = p + 3 * ((i + 1) % 3),
      dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2],
      s = pierce(P[a], P[a + 1], P[a + 2], dx, dy, dz, 1, Q, q, nx, ny, nz);
    if (s !== null) {
      const x = P[a] + dx * s, y = P[a + 1] + dy * s, z = P[a + 2] + dz * s;
      return keep(x, y, z, x, y, z);
    }
    const off = ((P[a] - Q[q]) * nx + (P[a + 1] - Q[q + 1]) * ny + (P[a + 2] - Q[q + 2]) * nz) / n2,
      d2 = off * off * n2;
    if (d2 >= best) continue;
    const x = P[a] - nx * off, y = P[a + 1] - ny * off, z = P[a + 2] - nz * off;
    // the foot of the corner is in the plane: is it inside the triangle?
    if (pierce(x, y, z, nx, ny, nz, 1e-9, Q, q, nx, ny, nz) === null && pierce(x, y, z, -nx, -ny, -nz, 1e-9, Q, q, nx, ny, nz) === null) continue;
    best = swap ? keep(x, y, z, P[a], P[a + 1], P[a + 2]) : keep(P[a], P[a + 1], P[a + 2], x, y, z);
  }
  return best;
}

/** Squared distance of two triangles if it is under `best`, else `best`; the nearest points in PA and PB. */
function triTri(P, p, Q, q, best) {
  best = throughAndOver(P, p, Q, q, false, best);
  if (best === 0) return 0;
  best = throughAndOver(Q, q, P, p, true, best);
  for (let i = 0; i < 3 && best > 0; i++)
    for (let j = 0; j < 3; j++) best = segSeg(P, p + 3 * i, p + 3 * ((i + 1) % 3), Q, q + 3 * j, q + 3 * ((j + 1) % 3), best);
  return best;
}

/** The distance of two triangles, nine numbers each: { distance, pointA, pointB }. */
export function triangleDistance(a, b) {
  const d2 = triTri(a, 0, b, 0, Infinity);
  return { distance: Math.sqrt(d2), pointA: [...PA], pointB: [...PB] };
}

// ------------------------------------------------------------------ a solid's triangles, where it stands
const LEAF = 4;
const indexes = new WeakMap(); // mesh -> { at, index }: a solid that has not moved is not indexed again

/** The triangles of a mesh in space with a tree of boxes over them: { tris, face, boxes, first, count, right }. */
export function indexMesh(mesh, matrix = null) {
  const m = matrix ?? Mat.IDENTITY,
    at = Mat.key(m),
    had = indexes.get(mesh);
  if (had?.at === at) return had.index;
  const { positions: v, indices: I, faceTris } = mesh,
    n = I.length / 3,
    raw = new Float64Array(n * 9),
    mid = new Float64Array(n * 3),
    order = new Uint32Array(n);
  for (let t = 0; t < n; t++) {
    order[t] = t;
    for (let c = 0; c < 3; c++) {
      const i = I[3 * t + c] * 3, x = v[i], y = v[i + 1], z = v[i + 2], o = 9 * t + 3 * c;
      for (let k = 0; k < 3; k++) {
        raw[o + k] = m[4 * k] * x + m[4 * k + 1] * y + m[4 * k + 2] * z + m[4 * k + 3];
        mid[3 * t + k] += raw[o + k] / 3;
      }
    }
  }
  const boxes = [], first = [], count = [], right = [];
  (function build(lo, hi) {
    const node = first.length,
      box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity],
      spread = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = lo; i < hi; i++)
      for (let k = 0; k < 3; k++) {
        const t = order[i];
        for (let c = 0; c < 3; c++) {
          box[k] = Math.min(box[k], raw[9 * t + 3 * c + k]);
          box[k + 3] = Math.max(box[k + 3], raw[9 * t + 3 * c + k]);
        }
        spread[k] = Math.min(spread[k], mid[3 * t + k]);
        spread[k + 3] = Math.max(spread[k + 3], mid[3 * t + k]);
      }
    boxes.push(...box);
    first.push(lo);
    count.push(hi - lo);
    right.push(0);
    if (hi - lo <= LEAF) return;
    let axis = 0;
    for (let k = 1; k < 3; k++) if (spread[k + 3] - spread[k] > spread[axis + 3] - spread[axis]) axis = k;
    order.subarray(lo, hi).sort((a, b) => mid[3 * a + axis] - mid[3 * b + axis] || a - b);
    const half = (lo + hi) >> 1;
    count[node] = 0;
    build(lo, half);
    right[node] = first.length;
    build(half, hi);
  })(0, n);
  const faceOf = new Int32Array(n).fill(-1);
  for (let f = 0; f < (faceTris?.length ?? 0) / 2; f++) {
    // faceTris counts corners, three to a triangle
    const start = faceTris[2 * f] / 3;
    faceOf.fill(f, start, start + faceTris[2 * f + 1] / 3);
  }
  const tris = new Float64Array(n * 9),
    face = new Int32Array(n);
  order.forEach((t, i) => {
    tris.set(raw.subarray(9 * t, 9 * t + 9), 9 * i);
    face[i] = faceOf[t];
  });
  const index = { tris, face, boxes: Float64Array.from(boxes), first, count, right };
  indexes.set(mesh, { at, index });
  return index;
}

function boxGap2(A, a, B, b) {
  let sum = 0;
  for (let k = 0; k < 3; k++) {
    const g = Math.max(A[6 * a + k] - B[6 * b + 3 + k], B[6 * b + k] - A[6 * a + 3 + k]);
    if (g > 0) sum += g * g;
  }
  return sum;
}

/** Walks the pairs of leaves whose boxes are nearer than bound() (squared), nearest first; `leaves` may lower it. */
function walk(A, B, bound, leaves) {
  if (!A.face.length || !B.face.length) return;
  const size = (I, n) => I.boxes[6 * n + 3] - I.boxes[6 * n] + I.boxes[6 * n + 4] - I.boxes[6 * n + 1] + I.boxes[6 * n + 5] - I.boxes[6 * n + 2],
    stack = [[0, 0, boxGap2(A.boxes, 0, B.boxes, 0)]];
  while (stack.length) {
    const [a, b, gap] = stack.pop();
    if (gap > bound()) continue;
    if (A.count[a] && B.count[b]) {
      if (leaves(a, b) === false) return;
      continue;
    }
    const splitA = !A.count[a] && (B.count[b] || size(A, a) >= size(B, b)),
      next = (splitA ? [a + 1, A.right[a]] : [b + 1, B.right[b]]).map((n) => (splitA ? [n, b, boxGap2(A.boxes, n, B.boxes, b)] : [a, n, boxGap2(A.boxes, a, B.boxes, n)]));
    if (next[0][2] < next[1][2]) next.reverse();
    stack.push(...next); // the nearer one last: it is taken first
  }
}

/** The least distance of two indexed solids' surfaces: { distance, pointA, pointB }, or null when it is `limit` or more. */
export function meshDistance(A, B, limit = Infinity) {
  let best = limit * limit,
    found = null;
  walk(A, B, () => best, (a, b) => {
    for (let i = A.first[a]; i < A.first[a] + A.count[a]; i++)
      for (let j = B.first[b]; j < B.first[b] + B.count[b]; j++) {
        const d2 = triTri(A.tris, 9 * i, B.tris, 9 * j, best);
        if (d2 >= best) continue;
        best = d2;
        found = { distance: Math.sqrt(d2), pointA: [...PA], pointB: [...PB] };
        if (best === 0) return false;
      }
  });
  return found;
}

/** The faces of each solid that have a triangle within `reach` of the other solid: { a, b }, two sets of face numbers. */
export function nearFaces(A, B, reach) {
  const r2 = reach * reach,
    a = new Set(),
    b = new Set();
  walk(A, B, () => r2, (x, y) => {
    for (let i = A.first[x]; i < A.first[x] + A.count[x]; i++)
      for (let j = B.first[y]; j < B.first[y] + B.count[y]; j++) {
        if (a.has(A.face[i]) && b.has(B.face[j])) continue;
        if (triTri(A.tris, 9 * i, B.tris, 9 * j, r2) >= r2) continue;
        a.add(A.face[i]);
        b.add(B.face[j]);
      }
  });
  return { a, b };
}
