// Wall thickness analysis (Thin walls) for 3D printing: pure display-only local thickness measurement
// via inward ray casting and opposing-wall angle probes accelerated by a per-mesh BVH, with adaptive
// longest-edge triangle subdivision for large flat CAD faces and exact curved-surface sagitta tolerance.
// Never mutates the document, placements, Undo history or CAD exports.
import { formatNumber as fmt } from '../core/num.js';
import { formatAreaCm2 } from '../doc/properties.js';

export const MIN_WALL_MM = 0.4;
export const MAX_WALL_MM = 5.0;
export const DEFAULT_WALL_MM = 1.2;
export const WALL_STEP_MM = 0.1;
export const WALL_PRESETS = Object.freeze([0.8, 1.2, 1.6, 2.0]);
export const CRITICAL_RATIO = 0.5; // below 50% of threshold = critical; between 50% and 100% = near threshold
export const THIN_TOL = 1e-3; // 1 µm base tolerance for flat walls modelled at exact threshold

const MAX_SAGITTA_TOL = 0.05; // cap curved tessellation tolerance at 50 µm
const LEAF_SIZE = 8;
const AABB_PAD = 1e-5;
const BARY_EPS = 1e-5;
const PROBE_RAD = (12 * Math.PI) / 180;
const PROBE_COS = Math.cos(PROBE_RAD);
const PROBE_SIN = Math.sin(PROBE_RAD);
const MIN_OPPOSE_DOT = -0.5; // >= 120 deg between outward normals: rejects 90 deg side walls and chamfers
const MIN_SUB_EDGE = 1.5; // mm: floor for adaptive triangle subdivision target edge length
const MAX_SUB_EDGE = 2.5; // mm: ceiling before per-body sample budget scaling
const MAX_BISECT_DEPTH = 10; // at most 2^10 = 1024 sub-triangles per single original triangle
const EXTRA_SUB_BUDGET = 6000; // target cap for extra subdivided samples per body

// WeakMap cache keyed by mesh object: rigid body placements preserve all intra-solid distances,
// so Animate, Explode, threshold drags and linked copies reuse the exact cached BVH and samples.
const meshCache = new WeakMap();

/** Clamps a UI wall-thickness threshold (mm) to [0.4, 5.0], rounded to 0.01 mm. */
export function clampWallMm(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_WALL_MM;
  const clamped = Math.max(MIN_WALL_MM, Math.min(MAX_WALL_MM, n));
  return Math.round(clamped * 100) / 100;
}

/** Formats a wall thickness value in mm with adaptive precision (trailing zeros trimmed). */
export function formatWallMm(mm) {
  if (!Number.isFinite(mm) || mm <= 0) return '—';
  const digits = mm < 10 ? 2 : 1;
  return `${fmt(mm, digits)} mm`;
}

/** Classifies a measured thickness `mm` against `minMm` and surface tolerance `tol` into 'critical' | 'warning' | 'ok'. */
export function classifyWallThickness(mm, minMm, tol = THIN_TOL) {
  if (!Number.isFinite(mm)) return 'ok';
  const t = Number.isFinite(tol) ? tol : THIN_TOL;
  if (mm < minMm * CRITICAL_RATIO - t) return 'critical';
  if (mm < minMm - t) return 'warning';
  return 'ok';
}

/**
 * Exact quadratic Hermite chord sagitta of edge (a -> b) with unit surface normals (na, nb):
 *   h = |dot(b - a, na - nb)| / 8
 * Strictly 0 on flat faces (`na === nb`), independent of axial length on cylinder diagonals,
 * and matches `R * (1 - cos(theta/2))` to O(theta^4) on cylinders, spheres and fillets.
 */
function edgeSagitta(ax, ay, az, bx, by, bz, nax, nay, naz, nbx, nby, nbz) {
  return Math.abs((bx - ax) * (nax - nbx) + (by - ay) * (nay - nby) + (bz - az) * (naz - nbz)) * 0.125;
}

/** Builds a flat BVH and per-triangle geometric metadata for one solid mesh in local coordinates. */
function buildMeshBVH(mesh) {
  const P = mesh.positions,
    N = mesh.normals,
    I = mesh.indices,
    nTri = (I.length / 3) | 0;
  const hasNormals = !!(N && N.length >= P.length);
  const triArea = new Float32Array(nTri),
    triNorm = new Float32Array(nTri * 3),
    triCenter = new Float32Array(nTri * 3),
    triBox = new Float32Array(nTri * 6),
    triSagitta = new Float32Array(nTri),
    triOrder = new Uint32Array(nTri);

  let mx0 = Infinity,
    my0 = Infinity,
    mz0 = Infinity,
    mx1 = -Infinity,
    my1 = -Infinity,
    mz1 = -Infinity;

  for (let t = 0; t < nTri; t++) {
    triOrder[t] = t;
    const k = t * 3,
      v0 = I[k] * 3,
      v1 = I[k + 1] * 3,
      v2 = I[k + 2] * 3;
    const ax = P[v0],
      ay = P[v0 + 1],
      az = P[v0 + 2],
      bx = P[v1],
      by = P[v1 + 1],
      bz = P[v1 + 2],
      cx = P[v2],
      cy = P[v2 + 1],
      cz = P[v2 + 2];

    const e1x = bx - ax,
      e1y = by - ay,
      e1z = bz - az,
      e2x = cx - ax,
      e2y = cy - ay,
      e2z = cz - az;
    const nx = e1y * e2z - e1z * e2y,
      ny = e1z * e2x - e1x * e2z,
      nz = e1x * e2y - e1y * e2x,
      len = Math.hypot(nx, ny, nz);
    if (len > 1e-12) {
      triArea[t] = 0.5 * len;
      const inv = 1 / len;
      triNorm[k] = nx * inv;
      triNorm[k + 1] = ny * inv;
      triNorm[k + 2] = nz * inv;
    }

    if (hasNormals) {
      let n0x = N[v0],
        n0y = N[v0 + 1],
        n0z = N[v0 + 2],
        n1x = N[v1],
        n1y = N[v1 + 1],
        n1z = N[v1 + 2],
        n2x = N[v2],
        n2y = N[v2 + 1],
        n2z = N[v2 + 2];
      const l0 = Math.hypot(n0x, n0y, n0z),
        l1 = Math.hypot(n1x, n1y, n1z),
        l2 = Math.hypot(n2x, n2y, n2z);
      if (l0 > 1e-9 && l1 > 1e-9 && l2 > 1e-9) {
        n0x /= l0;
        n0y /= l0;
        n0z /= l0;
        n1x /= l1;
        n1y /= l1;
        n1z /= l1;
        n2x /= l2;
        n2y /= l2;
        n2z /= l2;
        const s0 = edgeSagitta(ax, ay, az, bx, by, bz, n0x, n0y, n0z, n1x, n1y, n1z),
          s1 = edgeSagitta(bx, by, bz, cx, cy, cz, n1x, n1y, n1z, n2x, n2y, n2z),
          s2 = edgeSagitta(cx, cy, cz, ax, ay, az, n2x, n2y, n2z, n0x, n0y, n0z);
        const sMax = s0 > s1 ? (s0 > s2 ? s0 : s2) : s1 > s2 ? s1 : s2;
        triSagitta[t] = sMax > MAX_SAGITTA_TOL ? MAX_SAGITTA_TOL : sMax;
      }
    }

    triCenter[k] = (ax + bx + cx) / 3;
    triCenter[k + 1] = (ay + by + cy) / 3;
    triCenter[k + 2] = (az + bz + cz) / 3;

    const x0 = ax < bx ? (ax < cx ? ax : cx) : bx < cx ? bx : cx,
      y0 = ay < by ? (ay < cy ? ay : cy) : by < cy ? by : cy,
      z0 = az < bz ? (az < cz ? az : cz) : bz < cz ? bz : cz,
      x1 = ax > bx ? (ax > cx ? ax : cx) : bx > cx ? bx : cx,
      y1 = ay > by ? (ay > cy ? ay : cy) : by > cy ? by : cy,
      z1 = az > bz ? (az > cz ? az : cz) : bz > cz ? bz : cz;
    const b = t * 6;
    triBox[b] = x0;
    triBox[b + 1] = y0;
    triBox[b + 2] = z0;
    triBox[b + 3] = x1;
    triBox[b + 4] = y1;
    triBox[b + 5] = z1;

    if (x0 < mx0) mx0 = x0;
    if (y0 < my0) my0 = y0;
    if (z0 < mz0) mz0 = z0;
    if (x1 > mx1) mx1 = x1;
    if (y1 > my1) my1 = y1;
    if (z1 > mz1) mz1 = z1;
  }

  const diag = Number.isFinite(mx0) ? Math.hypot(mx1 - mx0, my1 - my0, mz1 - mz0) : 0;
  const maxNodes = Math.max(1, nTri * 2);
  const nodeBox = new Float32Array(maxNodes * 6),
    nodeLeft = new Int32Array(maxNodes),
    nodeRight = new Int32Array(maxNodes);
  let nodeCount = 0;

  const buildStack = [];
  if (nTri > 0) {
    const root = nodeCount++;
    buildStack.push(root, 0, nTri);
  }
  while (buildStack.length) {
    const end = buildStack.pop(),
      start = buildStack.pop(),
      ni = buildStack.pop(),
      count = end - start;

    let bx0 = Infinity,
      by0 = Infinity,
      bz0 = Infinity,
      bx1 = -Infinity,
      by1 = -Infinity,
      bz1 = -Infinity;
    let cx0 = Infinity,
      cy0 = Infinity,
      cz0 = Infinity,
      cx1 = -Infinity,
      cy1 = -Infinity,
      cz1 = -Infinity;

    for (let i = start; i < end; i++) {
      const t = triOrder[i],
        tb = t * 6,
        tc = t * 3;
      if (triBox[tb] < bx0) bx0 = triBox[tb];
      if (triBox[tb + 1] < by0) by0 = triBox[tb + 1];
      if (triBox[tb + 2] < bz0) bz0 = triBox[tb + 2];
      if (triBox[tb + 3] > bx1) bx1 = triBox[tb + 3];
      if (triBox[tb + 4] > by1) by1 = triBox[tb + 4];
      if (triBox[tb + 5] > bz1) bz1 = triBox[tb + 5];

      const cx = triCenter[tc],
        cy = triCenter[tc + 1],
        cz = triCenter[tc + 2];
      if (cx < cx0) cx0 = cx;
      if (cy < cy0) cy0 = cy;
      if (cz < cz0) cz0 = cz;
      if (cx > cx1) cx1 = cx;
      if (cy > cy1) cy1 = cy;
      if (cz > cz1) cz1 = cz;
    }

    const nb = ni * 6;
    nodeBox[nb] = bx0;
    nodeBox[nb + 1] = by0;
    nodeBox[nb + 2] = bz0;
    nodeBox[nb + 3] = bx1;
    nodeBox[nb + 4] = by1;
    nodeBox[nb + 5] = bz1;

    if (count <= LEAF_SIZE) {
      nodeLeft[ni] = ~start;
      nodeRight[ni] = count;
      continue;
    }

    const ex = cx1 - cx0,
      ey = cy1 - cy0,
      ez = cz1 - cz0;
    let axis = 0,
      extent = ex,
      midVal = (cx0 + cx1) * 0.5;
    if (ey > extent) {
      axis = 1;
      extent = ey;
      midVal = (cy0 + cy1) * 0.5;
    }
    if (ez > extent) {
      axis = 2;
      extent = ez;
      midVal = (cz0 + cz1) * 0.5;
    }

    if (extent <= 1e-9) {
      nodeLeft[ni] = ~start;
      nodeRight[ni] = count;
      continue;
    }

    let i = start,
      j = end - 1;
    while (i <= j) {
      if (triCenter[triOrder[i] * 3 + axis] < midVal) {
        i++;
      } else {
        const tmp = triOrder[i];
        triOrder[i] = triOrder[j];
        triOrder[j] = tmp;
        j--;
      }
    }
    const split = i === start || i === end ? (start + end) >> 1 : i;
    const left = nodeCount++,
      right = nodeCount++;
    nodeLeft[ni] = left;
    nodeRight[ni] = right;
    buildStack.push(right, split, end, left, start, split);
  }

  return {
    mesh,
    P,
    N,
    I,
    hasNormals,
    nTri,
    diag,
    triArea,
    triNorm,
    triCenter,
    triSagitta,
    triOrder,
    nodeBox,
    nodeLeft,
    nodeRight,
    nodeCount,
    stack: new Int32Array(64),
  };
}

/** NaN-safe ray vs AABB slab test; returns entry distance (>= 0) or Infinity when missed/beyond best. */
function hitNode(nodeBox, ni, ox, oy, oz, dx, dy, dz, ix, iy, iz, ax0, ay0, az0, best) {
  const b = ni * 6;
  let near = 0,
    far = best;

  if (ax0) {
    if (ox < nodeBox[b] - AABB_PAD || ox > nodeBox[b + 3] + AABB_PAD) return Infinity;
  } else {
    let t0 = (nodeBox[b] - AABB_PAD - ox) * ix,
      t1 = (nodeBox[b + 3] + AABB_PAD - ox) * ix;
    if (t0 > t1) {
      const s = t0;
      t0 = t1;
      t1 = s;
    }
    if (t0 > near) near = t0;
    if (t1 < far) far = t1;
    if (near > far) return Infinity;
  }

  if (ay0) {
    if (oy < nodeBox[b + 1] - AABB_PAD || oy > nodeBox[b + 4] + AABB_PAD) return Infinity;
  } else {
    let t0 = (nodeBox[b + 1] - AABB_PAD - oy) * iy,
      t1 = (nodeBox[b + 4] + AABB_PAD - oy) * iy;
    if (t0 > t1) {
      const s = t0;
      t0 = t1;
      t1 = s;
    }
    if (t0 > near) near = t0;
    if (t1 < far) far = t1;
    if (near > far) return Infinity;
  }

  if (az0) {
    if (oz < nodeBox[b + 2] - AABB_PAD || oz > nodeBox[b + 5] + AABB_PAD) return Infinity;
  } else {
    let t0 = (nodeBox[b + 2] - AABB_PAD - oz) * iz,
      t1 = (nodeBox[b + 5] + AABB_PAD - oz) * iz;
    if (t0 > t1) {
      const s = t0;
      t0 = t1;
      t1 = s;
    }
    if (t0 > near) near = t0;
    if (t1 < far) far = t1;
    if (near > far) return Infinity;
  }

  return near;
}

// Reusable result object for castExitRay to avoid per-ray heap allocations.
const rayOut = { t: Infinity, tri: -1 };

/**
 * Casts an inward ray from `(ox, oy, oz)` along unit `(dx, dy, dz)` against the solid's BVH,
 * writing the closest exit-face hit (`det < 0`) into `rayOut = { t, tri }`.
 */
function castExitRay(bvh, ox, oy, oz, dx, dy, dz, selfTri, maxDist, refNx, refNy, refNz, checkOppose) {
  rayOut.t = Infinity;
  rayOut.tri = -1;
  if (!bvh.nodeCount) return rayOut;
  const { P, I, triNorm, triOrder, nodeBox, nodeLeft, nodeRight, stack } = bvh;
  const ax0 = Math.abs(dx) < 1e-12,
    ay0 = Math.abs(dy) < 1e-12,
    az0 = Math.abs(dz) < 1e-12;
  const ix = ax0 ? 0 : 1 / dx,
    iy = ay0 ? 0 : 1 / dy,
    iz = az0 ? 0 : 1 / dz;

  let best = maxDist,
    bestTri = -1;
  if (hitNode(nodeBox, 0, ox, oy, oz, dx, dy, dz, ix, iy, iz, ax0, ay0, az0, best) === Infinity) return rayOut;

  let sp = 0;
  stack[sp++] = 0;

  while (sp > 0) {
    const ni = stack[--sp],
      left = nodeLeft[ni];

    if (left < 0) {
      const start = ~left,
        end = start + nodeRight[ni];
      for (let idx = start; idx < end; idx++) {
        const tri = triOrder[idx];
        if (tri === selfTri) continue;
        const k = tri * 3;
        if (checkOppose) {
          const dotN = refNx * triNorm[k] + refNy * triNorm[k + 1] + refNz * triNorm[k + 2];
          if (dotN > MIN_OPPOSE_DOT) continue;
        }
        const a = I[k] * 3,
          bb = I[k + 1] * 3,
          c = I[k + 2] * 3;
        const e1x = P[bb] - P[a],
          e1y = P[bb + 1] - P[a + 1],
          e1z = P[bb + 2] - P[a + 2];
        const e2x = P[c] - P[a],
          e2y = P[c + 1] - P[a + 1],
          e2z = P[c + 2] - P[a + 2];
        const px = dy * e2z - dz * e2y,
          py = dz * e2x - dx * e2z,
          pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        // Outward-wound solid: exit hit has dot(d, cross(e1, e2)) > 0 <=> det < 0.
        if (det >= -1e-12) continue;
        const inv = 1 / det,
          tx = ox - P[a],
          ty = oy - P[a + 1],
          tz = oz - P[a + 2];
        const u = (tx * px + ty * py + tz * pz) * inv;
        if (u < -BARY_EPS || u > 1 + BARY_EPS) continue;
        const qx = ty * e1z - tz * e1y,
          qy = tz * e1x - tx * e1z,
          qz = tx * e1y - ty * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < -BARY_EPS || u + v > 1 + BARY_EPS) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (t > 1e-5 && t < best) {
          best = t;
          bestTri = tri;
        }
      }
      continue;
    }

    const right = nodeRight[ni];
    const dL = hitNode(nodeBox, left, ox, oy, oz, dx, dy, dz, ix, iy, iz, ax0, ay0, az0, best);
    const dR = hitNode(nodeBox, right, ox, oy, oz, dx, dy, dz, ix, iy, iz, ax0, ay0, az0, best);
    if (dL <= dR) {
      if (dR < best) stack[sp++] = right;
      if (dL < best) stack[sp++] = left;
    } else {
      if (dL < best) stack[sp++] = left;
      if (dR < best) stack[sp++] = right;
    }
  }

  rayOut.t = best;
  rayOut.tri = bestTri;
  return rayOut;
}

// Reusable result object for sampleThickness to avoid allocations in hot loops.
const sampleOut = { mm: Infinity, tol: THIN_TOL };

/**
 * Measures local wall thickness and curved-surface tolerance at `(px, py, pz)` with geometric normal `gn`
 * and smooth normal `sn`, writing into `sampleOut = { mm, tol }`.
 */
function sampleThickness(bvh, px, py, pz, gnx, gny, gnz, snx, sny, snz, selfTri) {
  const eps = Math.max(1e-4, bvh.diag * 1e-6);
  const ox = px - gnx * eps,
    oy = py - gny * eps,
    oz = pz - gnz * eps;

  // Primary ray straight inward along -sn.
  castExitRay(bvh, ox, oy, oz, -snx, -sny, -snz, selfTri, Infinity, snx, sny, snz, false);
  let best = rayOut.t,
    hitTri = rayOut.tri;

  // Orthonormal tangent frame (u, v) perpendicular to sn for 4 nearby opposing-wall angle probes.
  let ux, uy, uz;
  if (Math.abs(snx) < 0.9) {
    ux = 0;
    uy = snz;
    uz = -sny;
  } else {
    ux = -snz;
    uy = 0;
    uz = snx;
  }
  const uLen = Math.hypot(ux, uy, uz);
  if (uLen > 1e-9) {
    ux /= uLen;
    uy /= uLen;
    uz /= uLen;
    const vx = sny * uz - snz * uy,
      vy = snz * ux - snx * uz,
      vz = snx * uy - sny * ux;

    const cnx = -snx * PROBE_COS,
      cny = -sny * PROBE_COS,
      cnz = -snz * PROBE_COS;

    castExitRay(bvh, ox, oy, oz, cnx + ux * PROBE_SIN, cny + uy * PROBE_SIN, cnz + uz * PROBE_SIN, selfTri, best, snx, sny, snz, true);
    if (rayOut.t < best) {
      best = rayOut.t;
      hitTri = rayOut.tri;
    }
    castExitRay(bvh, ox, oy, oz, cnx - ux * PROBE_SIN, cny - uy * PROBE_SIN, cnz - uz * PROBE_SIN, selfTri, best, snx, sny, snz, true);
    if (rayOut.t < best) {
      best = rayOut.t;
      hitTri = rayOut.tri;
    }
    castExitRay(bvh, ox, oy, oz, cnx + vx * PROBE_SIN, cny + vy * PROBE_SIN, cnz + vz * PROBE_SIN, selfTri, best, snx, sny, snz, true);
    if (rayOut.t < best) {
      best = rayOut.t;
      hitTri = rayOut.tri;
    }
    castExitRay(bvh, ox, oy, oz, cnx - vx * PROBE_SIN, cny - vy * PROBE_SIN, cnz - vz * PROBE_SIN, selfTri, best, snx, sny, snz, true);
    if (rayOut.t < best) {
      best = rayOut.t;
      hitTri = rayOut.tri;
    }
  }

  const sagStart = selfTri >= 0 ? bvh.triSagitta[selfTri] : 0,
    sagHit = hitTri >= 0 ? bvh.triSagitta[hitTri] : 0,
    curvedTol = Math.min(MAX_SAGITTA_TOL, sagStart + sagHit);

  sampleOut.mm = Number.isFinite(best) ? best + eps : Infinity;
  sampleOut.tol = THIN_TOL + curvedTol;
  return sampleOut;
}

/** Counts how many sub-triangles longest-edge bisection produces for triangle (a, b, c) at target edge `targetSq`. */
function countBisect(ax, ay, az, bx, by, bz, cx, cy, cz, targetSq, depth) {
  const ab = (bx - ax) * (bx - ax) + (by - ay) * (by - ay) + (bz - az) * (bz - az),
    bc = (cx - bx) * (cx - bx) + (cy - by) * (cy - by) + (cz - bz) * (cz - bz),
    ca = (ax - cx) * (ax - cx) + (ay - cy) * (ay - cy) + (az - cz) * (az - cz);
  const maxL2 = ab >= bc ? (ab >= ca ? ab : ca) : bc >= ca ? bc : ca;
  if (maxL2 <= targetSq || depth >= MAX_BISECT_DEPTH) return 1;
  if (ab >= bc && ab >= ca) {
    const mx = (ax + bx) * 0.5,
      my = (ay + by) * 0.5,
      mz = (az + bz) * 0.5;
    return (
      countBisect(ax, ay, az, mx, my, mz, cx, cy, cz, targetSq, depth + 1) +
      countBisect(mx, my, mz, bx, by, bz, cx, cy, cz, targetSq, depth + 1)
    );
  }
  if (bc >= ca) {
    const mx = (bx + cx) * 0.5,
      my = (by + cy) * 0.5,
      mz = (bz + cz) * 0.5;
    return (
      countBisect(ax, ay, az, bx, by, bz, mx, my, mz, targetSq, depth + 1) +
      countBisect(ax, ay, az, mx, my, mz, cx, cy, cz, targetSq, depth + 1)
    );
  }
  const mx = (cx + ax) * 0.5,
    my = (cy + ay) * 0.5,
    mz = (cz + az) * 0.5;
  return (
    countBisect(ax, ay, az, bx, by, bz, mx, my, mz, targetSq, depth + 1) +
    countBisect(mx, my, mz, bx, by, bz, cx, cy, cz, targetSq, depth + 1)
  );
}

/** Chooses an adaptive subdivision edge length so large flat CAD faces are finely sampled within budget. */
function chooseSubTarget(bvh) {
  const { P, I, nTri, triArea, diag } = bvh;
  let target = Math.max(MIN_SUB_EDGE, Math.min(MAX_SUB_EDGE, diag * 0.03));

  for (let pass = 0; pass < 2; pass++) {
    const targetSq = target * target;
    let extra = 0;
    for (let t = 0; t < nTri; t++) {
      if (!(triArea[t] > 0)) continue;
      const k = t * 3,
        v0 = I[k] * 3,
        v1 = I[k + 1] * 3,
        v2 = I[k + 2] * 3;
      extra += countBisect(P[v0], P[v0 + 1], P[v0 + 2], P[v1], P[v1 + 1], P[v1 + 2], P[v2], P[v2 + 1], P[v2 + 2], targetSq, 0) - 1;
    }
    if (extra <= EXTRA_SUB_BUDGET) break;
    target *= Math.sqrt(extra / EXTRA_SUB_BUDGET) * 1.08;
  }
  return target;
}

/**
 * Computes or retrieves the cached BVH and adaptively subdivided sample triangles for `mesh`.
 * Each sample stores its exact 3D triangle (positions + vertex normals), area, measured thickness (mm),
 * and surface sagitta tolerance so threshold slider drags and Animate frames incur zero re-raycasting.
 */
function meshThicknessData(mesh) {
  let cached = meshCache.get(mesh);
  if (cached) return cached;

  const bvh = buildMeshBVH(mesh);
  const { P, N, I, hasNormals, nTri, triArea, triNorm } = bvh;
  const target = chooseSubTarget(bvh),
    targetSq = target * target;

  // Pass 1: count exact total sample triangles so we can allocate flat typed arrays once.
  let totalSamples = 0;
  for (let t = 0; t < nTri; t++) {
    if (!(triArea[t] > 0)) continue;
    const k = t * 3,
      v0 = I[k] * 3,
      v1 = I[k + 1] * 3,
      v2 = I[k + 2] * 3;
    totalSamples += countBisect(P[v0], P[v0 + 1], P[v0 + 2], P[v1], P[v1 + 1], P[v1 + 2], P[v2], P[v2 + 1], P[v2 + 2], targetSq, 0);
  }

  const subPos = new Float32Array(totalSamples * 9),
    subNor = new Float32Array(totalSamples * 9),
    subArea = new Float32Array(totalSamples),
    subThickness = new Float32Array(totalSamples),
    subTol = new Float32Array(totalSamples),
    origTriThickness = new Float32Array(nTri),
    origTriTol = new Float32Array(nTri);

  origTriThickness.fill(Infinity);
  origTriTol.fill(THIN_TOL);

  let writeIdx = 0,
    totalAreaMm2 = 0;

  function emitSub(
    origTri,
    gnx,
    gny,
    gnz,
    ax,
    ay,
    az,
    bx,
    by,
    bz,
    cx,
    cy,
    cz,
    nax,
    nay,
    naz,
    nbx,
    nby,
    nbz,
    ncx,
    ncy,
    ncz,
    area,
    depth
  ) {
    const ab = (bx - ax) * (bx - ax) + (by - ay) * (by - ay) + (bz - az) * (bz - az),
      bc = (cx - bx) * (cx - bx) + (cy - by) * (cy - by) + (cz - bz) * (cz - bz),
      ca = (ax - cx) * (ax - cx) + (ay - cy) * (ay - cy) + (az - cz) * (az - cz);
    const maxL2 = ab >= bc ? (ab >= ca ? ab : ca) : bc >= ca ? bc : ca;

    if (maxL2 > targetSq && depth < MAX_BISECT_DEPTH) {
      const halfArea = area * 0.5;
      if (ab >= bc && ab >= ca) {
        const mx = (ax + bx) * 0.5,
          my = (ay + by) * 0.5,
          mz = (az + bz) * 0.5;
        let mnx = nax + nbx,
          mny = nay + nby,
          mnz = naz + nbz;
        const ml = Math.hypot(mnx, mny, mnz);
        if (ml > 1e-9) {
          mnx /= ml;
          mny /= ml;
          mnz /= ml;
        } else {
          mnx = gnx;
          mny = gny;
          mnz = gnz;
        }
        emitSub(origTri, gnx, gny, gnz, ax, ay, az, mx, my, mz, cx, cy, cz, nax, nay, naz, mnx, mny, mnz, ncx, ncy, ncz, halfArea, depth + 1);
        emitSub(origTri, gnx, gny, gnz, mx, my, mz, bx, by, bz, cx, cy, cz, mnx, mny, mnz, nbx, nby, nbz, ncx, ncy, ncz, halfArea, depth + 1);
        return;
      }
      if (bc >= ca) {
        const mx = (bx + cx) * 0.5,
          my = (by + cy) * 0.5,
          mz = (bz + cz) * 0.5;
        let mnx = nbx + ncx,
          mny = nby + ncy,
          mnz = nbz + ncz;
        const ml = Math.hypot(mnx, mny, mnz);
        if (ml > 1e-9) {
          mnx /= ml;
          mny /= ml;
          mnz /= ml;
        } else {
          mnx = gnx;
          mny = gny;
          mnz = gnz;
        }
        emitSub(origTri, gnx, gny, gnz, ax, ay, az, bx, by, bz, mx, my, mz, nax, nay, naz, nbx, nby, nbz, mnx, mny, mnz, halfArea, depth + 1);
        emitSub(origTri, gnx, gny, gnz, ax, ay, az, mx, my, mz, cx, cy, cz, nax, nay, naz, mnx, mny, mnz, ncx, ncy, ncz, halfArea, depth + 1);
        return;
      }
      const mx = (cx + ax) * 0.5,
        my = (cy + ay) * 0.5,
        mz = (cz + az) * 0.5;
      let mnx = ncx + nax,
        mny = ncy + nay,
        mnz = ncz + naz;
      const ml = Math.hypot(mnx, mny, mnz);
      if (ml > 1e-9) {
        mnx /= ml;
        mny /= ml;
        mnz /= ml;
      } else {
        mnx = gnx;
        mny = gny;
        mnz = gnz;
      }
      emitSub(origTri, gnx, gny, gnz, ax, ay, az, bx, by, bz, mx, my, mz, nax, nay, naz, nbx, nby, nbz, mnx, mny, mnz, halfArea, depth + 1);
      emitSub(origTri, gnx, gny, gnz, mx, my, mz, bx, by, bz, cx, cy, cz, mnx, mny, mnz, nbx, nby, nbz, ncx, ncy, ncz, halfArea, depth + 1);
      return;
    }

    const s = writeIdx++,
      o = s * 9;
    subPos[o] = ax;
    subPos[o + 1] = ay;
    subPos[o + 2] = az;
    subPos[o + 3] = bx;
    subPos[o + 4] = by;
    subPos[o + 5] = bz;
    subPos[o + 6] = cx;
    subPos[o + 7] = cy;
    subPos[o + 8] = cz;

    subNor[o] = nax;
    subNor[o + 1] = nay;
    subNor[o + 2] = naz;
    subNor[o + 3] = nbx;
    subNor[o + 4] = nby;
    subNor[o + 5] = nbz;
    subNor[o + 6] = ncx;
    subNor[o + 7] = ncy;
    subNor[o + 8] = ncz;

    subArea[s] = area;
    totalAreaMm2 += area;

    let snx = nax + nbx + ncx,
      sny = nay + nby + ncy,
      snz = naz + nbz + ncz;
    const sl = Math.hypot(snx, sny, snz);
    if (sl > 1e-9) {
      snx /= sl;
      sny /= sl;
      snz /= sl;
      if (snx * gnx + sny * gny + snz * gnz <= 0.25) {
        snx = gnx;
        sny = gny;
        snz = gnz;
      }
    } else {
      snx = gnx;
      sny = gny;
      snz = gnz;
    }

    sampleThickness(
      bvh,
      (ax + bx + cx) / 3,
      (ay + by + cy) / 3,
      (az + bz + cz) / 3,
      gnx,
      gny,
      gnz,
      snx,
      sny,
      snz,
      origTri
    );
    subThickness[s] = sampleOut.mm;
    subTol[s] = sampleOut.tol;
    if (sampleOut.mm < origTriThickness[origTri]) {
      origTriThickness[origTri] = sampleOut.mm;
      origTriTol[origTri] = sampleOut.tol;
    }
  }

  for (let t = 0; t < nTri; t++) {
    const area = triArea[t];
    if (!(area > 0)) continue;
    const k = t * 3,
      v0 = I[k] * 3,
      v1 = I[k + 1] * 3,
      v2 = I[k + 2] * 3;
    const gnx = triNorm[k],
      gny = triNorm[k + 1],
      gnz = triNorm[k + 2];

    let n0x = gnx,
      n0y = gny,
      n0z = gnz,
      n1x = gnx,
      n1y = gny,
      n1z = gnz,
      n2x = gnx,
      n2y = gny,
      n2z = gnz;

    if (hasNormals) {
      const l0 = Math.hypot(N[v0], N[v0 + 1], N[v0 + 2]),
        l1 = Math.hypot(N[v1], N[v1 + 1], N[v1 + 2]),
        l2 = Math.hypot(N[v2], N[v2 + 1], N[v2 + 2]);
      if (l0 > 1e-9) {
        n0x = N[v0] / l0;
        n0y = N[v0 + 1] / l0;
        n0z = N[v0 + 2] / l0;
      }
      if (l1 > 1e-9) {
        n1x = N[v1] / l1;
        n1y = N[v1 + 1] / l1;
        n1z = N[v1 + 2] / l1;
      }
      if (l2 > 1e-9) {
        n2x = N[v2] / l2;
        n2y = N[v2 + 1] / l2;
        n2z = N[v2 + 2] / l2;
      }
    }

    emitSub(
      t,
      gnx,
      gny,
      gnz,
      P[v0],
      P[v0 + 1],
      P[v0 + 2],
      P[v1],
      P[v1 + 1],
      P[v1 + 2],
      P[v2],
      P[v2 + 1],
      P[v2 + 2],
      n0x,
      n0y,
      n0z,
      n1x,
      n1y,
      n1z,
      n2x,
      n2y,
      n2z,
      area,
      0
    );
  }

  cached = {
    bvh,
    sampleCount: writeIdx,
    subPos,
    subNor,
    subArea,
    subThickness,
    subTol,
    origTriThickness,
    origTriTol,
    totalAreaMm2,
  };
  meshCache.set(mesh, cached);
  return cached;
}

/**
 * Measures the exact local wall thickness (mm) and curved-surface tolerance at a local-space point on `mesh`.
 * Returns `{ mm, tol }` (or `null` when unmeasured). Also exported via `measureThicknessAt` returning mm directly.
 */
export function probeThicknessAt(mesh, point, triIndex = -1) {
  if (!mesh?.positions?.length || !mesh?.indices?.length || !point) return null;
  const data = meshThicknessData(mesh);
  const { bvh, origTriThickness, origTriTol } = data;
  const { P, N, I, hasNormals, triNorm, nTri } = bvh;

  if (triIndex >= 0 && triIndex < nTri) {
    const k = triIndex * 3;
    const gnx = triNorm[k],
      gny = triNorm[k + 1],
      gnz = triNorm[k + 2];
    if (gnx === 0 && gny === 0 && gnz === 0) {
      const fallback = origTriThickness[triIndex];
      return Number.isFinite(fallback) ? { mm: fallback, tol: origTriTol[triIndex] } : null;
    }

    let snx = gnx,
      sny = gny,
      snz = gnz;
    if (hasNormals) {
      const v0 = I[k] * 3,
        v1 = I[k + 1] * 3,
        v2 = I[k + 2] * 3;
      const ax = P[v0],
        ay = P[v0 + 1],
        az = P[v0 + 2],
        e0x = P[v1] - ax,
        e0y = P[v1 + 1] - ay,
        e0z = P[v1 + 2] - az,
        e1x = P[v2] - ax,
        e1y = P[v2 + 1] - ay,
        e1z = P[v2 + 2] - az,
        epx = point[0] - ax,
        epy = point[1] - ay,
        epz = point[2] - az;
      const d00 = e0x * e0x + e0y * e0y + e0z * e0z,
        d01 = e0x * e1x + e0y * e1y + e0z * e1z,
        d11 = e1x * e1x + e1y * e1y + e1z * e1z,
        d20 = epx * e0x + epy * e0y + epz * e0z,
        d21 = epx * e1x + epy * e1y + epz * e1z,
        denom = d00 * d11 - d01 * d01;
      let w0 = 1 / 3,
        w1 = 1 / 3,
        w2 = 1 / 3;
      if (Math.abs(denom) > 1e-12) {
        w1 = Math.max(0, Math.min(1, (d11 * d20 - d01 * d21) / denom));
        w2 = Math.max(0, Math.min(1, (d00 * d21 - d01 * d20) / denom));
        w0 = Math.max(0, 1 - w1 - w2);
      }
      const nx = N[v0] * w0 + N[v1] * w1 + N[v2] * w2,
        ny = N[v0 + 1] * w0 + N[v1] * w1 + N[v2 + 1] * w2,
        nz = N[v0 + 2] * w0 + N[v1] * w1 + N[v2 + 2] * w2,
        len = Math.hypot(nx, ny, nz);
      if (len > 1e-9) {
        const ux = nx / len,
          uy = ny / len,
          uz = nz / len;
        if (ux * gnx + uy * gny + uz * gnz > 0.25) {
          snx = ux;
          sny = uy;
          snz = uz;
        }
      }
    }

    sampleThickness(bvh, point[0], point[1], point[2], gnx, gny, gnz, snx, sny, snz, triIndex);
    if (Number.isFinite(sampleOut.mm)) return { mm: sampleOut.mm, tol: sampleOut.tol };
    const fallback = origTriThickness[triIndex];
    return Number.isFinite(fallback) ? { mm: fallback, tol: origTriTol[triIndex] } : null;
  }

  return null;
}

/** Convenience wrapper returning the exact local wall thickness in mm (or null). */
export function measureThicknessAt(mesh, point, triIndex = -1) {
  return probeThicknessAt(mesh, point, triIndex)?.mm ?? null;
}

/**
 * Classifies every adaptively subdivided sample triangle of `solids` against `minMm` into two tiers:
 *   - critical: local wall thickness < `minMm * CRITICAL_RATIO - tol`
 *   - warning:  otherwise < `minMm - tol`
 * where `tol` is 1 µm on flat faces plus exact curved-surface chord sagitta on curved faces.
 * Returns per-body non-indexed triangle buffers (`{ critical: { positions, normals }, warning: ... }`)
 * so large flat CAD faces highlight only the exact thin regions rather than whole faces.
 */
export function analyzeThickness(solids, { minMm = DEFAULT_WALL_MM, partName = null } = {}) {
  const threshold = Number.isFinite(Number(minMm)) && Number(minMm) > 0 ? Number(minMm) : DEFAULT_WALL_MM,
    criticalMm = threshold * CRITICAL_RATIO,
    list = (solids ?? []).filter((b) => b?.mesh?.positions?.length && b?.mesh?.indices?.length),
    byBody = new Map(),
    partMap = new Map();

  let thinnestMm = Infinity,
    thinAreaMm2 = 0,
    criticalAreaMm2 = 0,
    warningAreaMm2 = 0,
    totalAreaMm2 = 0,
    criticalTriangles = 0,
    warningTriangles = 0;

  for (const b of list) {
    const data = meshThicknessData(b.mesh),
      { sampleCount, subPos, subNor, subArea, subThickness, subTol } = data;

    const pid = b.part ?? b.id;
    let pRec = partMap.get(pid);
    if (!pRec) {
      const resolvedName = typeof partName === 'function' ? partName(pid) : partName?.get?.(pid) ?? b.partName ?? b.name ?? pid;
      pRec = {
        part: pid,
        name: String(resolvedName ?? pid),
        thinnestMm: Infinity,
        thinAreaMm2: 0,
        criticalAreaMm2: 0,
        warningAreaMm2: 0,
        totalAreaMm2: 0,
        thinTriangles: 0,
        criticalTriangles: 0,
        warningTriangles: 0,
      };
      partMap.set(pid, pRec);
    }

    // Pass 1: count flagged samples per tier for exact Float32Array allocation.
    let critCount = 0,
      warnCount = 0;
    for (let s = 0; s < sampleCount; s++) {
      const area = subArea[s];
      if (!(area > 0)) continue;
      totalAreaMm2 += area;
      pRec.totalAreaMm2 += area;

      const d = subThickness[s];
      if (!Number.isFinite(d)) continue;
      const tol = subTol[s];
      if (d < thinnestMm) thinnestMm = d;
      if (d < pRec.thinnestMm) pRec.thinnestMm = d;

      if (d < criticalMm - tol) {
        critCount++;
        criticalAreaMm2 += area;
        thinAreaMm2 += area;
        criticalTriangles++;
        pRec.criticalAreaMm2 += area;
        pRec.thinAreaMm2 += area;
        pRec.criticalTriangles++;
        pRec.thinTriangles++;
      } else if (d < threshold - tol) {
        warnCount++;
        warningAreaMm2 += area;
        thinAreaMm2 += area;
        warningTriangles++;
        pRec.warningAreaMm2 += area;
        pRec.thinAreaMm2 += area;
        pRec.warningTriangles++;
        pRec.thinTriangles++;
      }
    }

    if (critCount || warnCount) {
      const critPos = new Float32Array(critCount * 9),
        critNor = new Float32Array(critCount * 9),
        warnPos = new Float32Array(warnCount * 9),
        warnNor = new Float32Array(warnCount * 9);
      let co = 0,
        wo = 0;
      for (let s = 0; s < sampleCount; s++) {
        const d = subThickness[s];
        if (!Number.isFinite(d)) continue;
        const tol = subTol[s];
        if (d < criticalMm - tol) {
          const o = s * 9;
          for (let j = 0; j < 9; j++) {
            critPos[co + j] = subPos[o + j];
            critNor[co + j] = subNor[o + j];
          }
          co += 9;
        } else if (d < threshold - tol) {
          const o = s * 9;
          for (let j = 0; j < 9; j++) {
            warnPos[wo + j] = subPos[o + j];
            warnNor[wo + j] = subNor[o + j];
          }
          wo += 9;
        }
      }
      byBody.set(b.id, {
        critical: { positions: critPos, normals: critNor },
        warning: { positions: warnPos, normals: warnNor },
      });
    }
  }

  const parts = [...partMap.values()]
    .map((p) => {
      const share = p.totalAreaMm2 > 0 ? Math.min(1, p.thinAreaMm2 / p.totalAreaMm2) : 0;
      return {
        ...p,
        thinnestMm: Number.isFinite(p.thinnestMm) ? p.thinnestMm : null,
        thinAreaCm2: p.thinAreaMm2 / 100,
        criticalAreaCm2: p.criticalAreaMm2 / 100,
        warningAreaCm2: p.warningAreaMm2 / 100,
        totalAreaCm2: p.totalAreaMm2 / 100,
        share,
        percent: Math.round(share * 100),
        thin: p.thinTriangles > 0,
      };
    })
    .sort((a, b) => {
      if (a.thin !== b.thin) return a.thin ? -1 : 1;
      const ta = a.thinnestMm ?? Infinity,
        tb = b.thinnestMm ?? Infinity;
      return ta - tb || a.name.localeCompare(b.name);
    });

  const affectedParts = parts.filter((p) => p.thin),
    share = totalAreaMm2 > 0 ? Math.min(1, thinAreaMm2 / totalAreaMm2) : 0;

  return {
    minMm: threshold,
    criticalMm,
    thinnestMm: Number.isFinite(thinnestMm) ? thinnestMm : null,
    thinAreaMm2,
    thinAreaCm2: thinAreaMm2 / 100,
    criticalAreaMm2,
    criticalAreaCm2: criticalAreaMm2 / 100,
    warningAreaMm2,
    warningAreaCm2: warningAreaMm2 / 100,
    totalAreaMm2,
    totalAreaCm2: totalAreaMm2 / 100,
    share,
    percent: Math.round(share * 100),
    thinTriangles: criticalTriangles + warningTriangles,
    criticalTriangles,
    warningTriangles,
    affectedCount: affectedParts.length,
    parts,
    byBody,
  };
}

/** Compact summary string for #thicknessbar, e.g. "Min 0.8 mm · 12.4 cm² (38%)" or "OK · min 2.4 mm". */
export function formatThicknessSummary(res) {
  if (!res || res.thinnestMm === null) return '—';
  if (!(res.thinAreaMm2 > 0)) return `OK · min ${formatWallMm(res.thinnestMm)}`;
  const pct = res.percent > 0 ? `${res.percent}%` : '<1%';
  const partSuffix = res.affectedCount > 1 ? ` · ${res.affectedCount} parts` : '';
  return `Min ${formatWallMm(res.thinnestMm)} · ${formatAreaCm2(res.thinAreaMm2)} (${pct})${partSuffix}`;
}
