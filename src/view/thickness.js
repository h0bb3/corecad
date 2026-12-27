// Wall thickness analysis (Thin walls) for 3D printing: pure display-only local thickness measurement
// via inward ray casting and opposing-wall angle probes accelerated by a per-mesh BVH.
// Never mutates the document, placements, Undo history or CAD exports.
import { formatNumber as fmt } from '../core/num.js';
import { formatAreaCm2 } from '../doc/properties.js';

export const MIN_WALL_MM = 0.4;
export const MAX_WALL_MM = 5.0;
export const DEFAULT_WALL_MM = 1.2;
export const WALL_STEP_MM = 0.1;
export const WALL_PRESETS = Object.freeze([0.8, 1.2, 1.6, 2.0]);
export const CRITICAL_RATIO = 0.5; // below 50% of threshold = critical; between 50% and 100% = near threshold
export const THIN_TOL = 1e-3; // 1 µm tolerance so a wall modelled at exact threshold is not falsely flagged

const LEAF_SIZE = 8;
const AABB_PAD = 1e-5;
const BARY_EPS = 1e-5;
const PROBE_RAD = (12 * Math.PI) / 180;
const PROBE_COS = Math.cos(PROBE_RAD);
const PROBE_SIN = Math.sin(PROBE_RAD);
const MIN_OPPOSE_DOT = -0.5; // >= 120 deg between outward normals: rejects 90 deg side walls and chamfers

// WeakMap cache keyed by mesh object: rigid body placements preserve all intra-solid distances,
// so Animate, Explode, threshold drags and linked copies reuse the exact cached BVH and thicknesses.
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

  // Iterative stack-based BVH build (avoids call-stack overflow on degenerate meshes).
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

    // In-place Hoare-style partition of triOrder[start..end) around midVal.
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

/**
 * Casts an inward ray from `(ox, oy, oz)` along unit `(dx, dy, dz)` against the solid's BVH,
 * returning the closest exit-face hit distance (`det < 0`, i.e. ray exiting the solid through
 * an opposite wall), optionally requiring `dot(refNormal, hitNormal) <= minOpposeDot`.
 */
function castExitRay(bvh, ox, oy, oz, dx, dy, dz, selfTri, maxDist, refNx, refNy, refNz, checkOppose) {
  if (!bvh.nodeCount) return Infinity;
  const { P, I, triNorm, triOrder, nodeBox, nodeLeft, nodeRight, stack } = bvh;
  const ax0 = Math.abs(dx) < 1e-12,
    ay0 = Math.abs(dy) < 1e-12,
    az0 = Math.abs(dz) < 1e-12;
  const ix = ax0 ? 0 : 1 / dx,
    iy = ay0 ? 0 : 1 / dy,
    iz = az0 ? 0 : 1 / dz;

  let best = maxDist;
  if (hitNode(nodeBox, 0, ox, oy, oz, dx, dy, dz, ix, iy, iz, ax0, ay0, az0, best) === Infinity) return Infinity;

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
        if (t > 1e-5 && t < best) best = t;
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

  return best;
}

/** Measures local wall thickness at surface point `(px, py, pz)` with geometric normal `gn` and smooth normal `sn`. */
function sampleThickness(bvh, px, py, pz, gnx, gny, gnz, snx, sny, snz, selfTri) {
  const eps = Math.max(1e-4, bvh.diag * 1e-6);
  const ox = px - gnx * eps,
    oy = py - gny * eps,
    oz = pz - gnz * eps;

  // Primary ray straight inward along -sn.
  let best = castExitRay(bvh, ox, oy, oz, -snx, -sny, -snz, selfTri, Infinity, snx, sny, snz, false);

  // Build orthonormal tangent frame (u, v) perpendicular to sn for 4 nearby opposing-wall angle probes.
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

    const t1 = castExitRay(bvh, ox, oy, oz, cnx + ux * PROBE_SIN, cny + uy * PROBE_SIN, cnz + uz * PROBE_SIN, selfTri, best, snx, sny, snz, true);
    if (t1 < best) best = t1;
    const t2 = castExitRay(bvh, ox, oy, oz, cnx - ux * PROBE_SIN, cny - uy * PROBE_SIN, cnz - uz * PROBE_SIN, selfTri, best, snx, sny, snz, true);
    if (t2 < best) best = t2;
    const t3 = castExitRay(bvh, ox, oy, oz, cnx + vx * PROBE_SIN, cny + vy * PROBE_SIN, cnz + vz * PROBE_SIN, selfTri, best, snx, sny, snz, true);
    if (t3 < best) best = t3;
    const t4 = castExitRay(bvh, ox, oy, oz, cnx - vx * PROBE_SIN, cny - vy * PROBE_SIN, cnz - vz * PROBE_SIN, selfTri, best, snx, sny, snz, true);
    if (t4 < best) best = t4;
  }

  return Number.isFinite(best) ? best + eps : Infinity;
}

/** Computes or retrieves the cached BVH and per-triangle thickness Float32Array for `mesh`. */
function meshThicknessData(mesh) {
  let cached = meshCache.get(mesh);
  if (cached) return cached;

  const bvh = buildMeshBVH(mesh);
  const { N, I, hasNormals, nTri, triArea, triNorm, triCenter } = bvh;
  const thicknesses = new Float32Array(nTri);
  let totalAreaMm2 = 0;

  for (let t = 0; t < nTri; t++) {
    const area = triArea[t];
    if (!(area > 0)) {
      thicknesses[t] = Infinity;
      continue;
    }
    totalAreaMm2 += area;
    const k = t * 3;
    const gnx = triNorm[k],
      gny = triNorm[k + 1],
      gnz = triNorm[k + 2];
    let snx = gnx,
      sny = gny,
      snz = gnz;

    if (hasNormals) {
      const v0 = I[k] * 3,
        v1 = I[k + 1] * 3,
        v2 = I[k + 2] * 3;
      const nx = N[v0] + N[v1] + N[v2],
        ny = N[v0 + 1] + N[v1 + 1] + N[v2 + 1],
        nz = N[v0 + 2] + N[v1 + 2] + N[v2 + 2],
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

    thicknesses[t] = sampleThickness(bvh, triCenter[k], triCenter[k + 1], triCenter[k + 2], gnx, gny, gnz, snx, sny, snz, t);
  }

  cached = { bvh, thicknesses, totalAreaMm2 };
  meshCache.set(mesh, cached);
  return cached;
}

/**
 * Measures the exact local wall thickness (mm) at a local-space point on `mesh` (for live hover readout).
 * When `triIndex` is provided, interpolates vertex normals across that triangle and falls back to the
 * triangle's cached thickness if a seam ray misses.
 */
export function measureThicknessAt(mesh, point, triIndex = -1) {
  if (!mesh?.positions?.length || !mesh?.indices?.length || !point) return null;
  const data = meshThicknessData(mesh);
  const { bvh, thicknesses } = data;
  const { P, N, I, hasNormals, triNorm, nTri } = bvh;

  if (triIndex >= 0 && triIndex < nTri) {
    const k = triIndex * 3;
    const gnx = triNorm[k],
      gny = triNorm[k + 1],
      gnz = triNorm[k + 2];
    if (gnx === 0 && gny === 0 && gnz === 0) {
      const fallback = thicknesses[triIndex];
      return Number.isFinite(fallback) ? fallback : null;
    }

    let snx = gnx,
      sny = gny,
      snz = gnz;
    if (hasNormals) {
      const v0 = I[k] * 3,
        v1 = I[k + 1] * 3,
        v2 = I[k + 2] * 3;
      // Barycentric coordinates of point on triangle (a, b, c) for smooth normal on curved faces.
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
        ny = N[v0 + 1] * w0 + N[v1 + 1] * w1 + N[v2 + 1] * w2,
        nz = N[v0 + 2] * w0 + N[v1 + 2] * w1 + N[v2 + 2] * w2,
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

    const t = sampleThickness(bvh, point[0], point[1], point[2], gnx, gny, gnz, snx, sny, snz, triIndex);
    if (Number.isFinite(t)) return t;
    const fallback = thicknesses[triIndex];
    return Number.isFinite(fallback) ? fallback : null;
  }

  return null;
}

/**
 * Classifies every triangle of `solids` against `minMm` into two severity tiers:
 *   - critical: local wall thickness < `minMm * CRITICAL_RATIO` (50% of threshold)
 *   - warning:  `minMm * CRITICAL_RATIO` <= thickness < `minMm`
 * Summarizes overall minimum thickness, thin surface area / share, and per-part breakdowns.
 */
export function analyzeThickness(solids, { minMm = DEFAULT_WALL_MM, partName = null } = {}) {
  const threshold = Number.isFinite(Number(minMm)) && Number(minMm) > 0 ? Number(minMm) : DEFAULT_WALL_MM,
    criticalMm = threshold * CRITICAL_RATIO,
    critLimit = criticalMm - THIN_TOL,
    warnLimit = threshold - THIN_TOL,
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
      { bvh, thicknesses } = data,
      { I, nTri, triArea } = bvh;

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

    const critIdx = [],
      warnIdx = [];
    for (let t = 0; t < nTri; t++) {
      const area = triArea[t];
      if (!(area > 0)) continue;
      totalAreaMm2 += area;
      pRec.totalAreaMm2 += area;

      const d = thicknesses[t];
      if (!Number.isFinite(d)) continue;
      if (d < thinnestMm) thinnestMm = d;
      if (d < pRec.thinnestMm) pRec.thinnestMm = d;

      if (d < critLimit) {
        const k = t * 3;
        critIdx.push(I[k], I[k + 1], I[k + 2]);
        criticalAreaMm2 += area;
        thinAreaMm2 += area;
        criticalTriangles++;
        pRec.criticalAreaMm2 += area;
        pRec.thinAreaMm2 += area;
        pRec.criticalTriangles++;
        pRec.thinTriangles++;
      } else if (d < warnLimit) {
        const k = t * 3;
        warnIdx.push(I[k], I[k + 1], I[k + 2]);
        warningAreaMm2 += area;
        thinAreaMm2 += area;
        warningTriangles++;
        pRec.warningAreaMm2 += area;
        pRec.thinAreaMm2 += area;
        pRec.warningTriangles++;
        pRec.thinTriangles++;
      }
    }

    if (critIdx.length || warnIdx.length) {
      byBody.set(b.id, {
        critical: new Uint32Array(critIdx),
        warning: new Uint32Array(warnIdx),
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
