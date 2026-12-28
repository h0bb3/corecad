// Overhang analysis for 3D printing: pure display-only classification of downward-facing triangles
// steeper than a chosen angle from vertical, excluding flat base surfaces resting on the build plate.
// Never mutates the document, placements, Undo history or CAD exports.
import * as Mat from '../core/mat.js';
import { formatAreaCm2, combinedBox } from '../doc/properties.js';
import { checkFit } from './printbed.js';

export const MIN_OVERHANG_ANGLE = 30;
export const MAX_OVERHANG_ANGLE = 70;
export const DEFAULT_OVERHANG_ANGLE = 45;
export const DEFAULT_OVERHANG_AXIS = '+Z';
export const BASE_PLATE_TOL = 0.05; // mm: flat faces within 50 µm of the model's lowest point sit on the build plate

const DOWN_EPS = 1e-4;
const ANGLE_EPS = 1e-4;
const BASE_FLAT_DOT = -0.9995; // within ~1.8° of straight down onto the build plate
const RAD = Math.PI / 180;

/** Supported print build ("up") directions so a part can be checked lying on different sides. */
export const PRINT_DIRECTIONS = Object.freeze({
  '+Z': Object.freeze({ id: '+Z', label: '+Z', up: Object.freeze([0, 0, 1]), hint: 'Print upright (+Z up, XY build plate)' }),
  '-Z': Object.freeze({ id: '-Z', label: '−Z', up: Object.freeze([0, 0, -1]), hint: 'Print upside down (−Z up)' }),
  '+X': Object.freeze({ id: '+X', label: '+X', up: Object.freeze([1, 0, 0]), hint: 'Print along +X (+X up, YZ build plate)' }),
  '-X': Object.freeze({ id: '-X', label: '−X', up: Object.freeze([-1, 0, 0]), hint: 'Print along −X (−X up, YZ build plate)' }),
  '+Y': Object.freeze({ id: '+Y', label: '+Y', up: Object.freeze([0, 1, 0]), hint: 'Print along +Y (+Y up, XZ build plate)' }),
  '-Y': Object.freeze({ id: '-Y', label: '−Y', up: Object.freeze([0, -1, 0]), hint: 'Print along −Y (−Y up, XZ build plate)' }),
});

export const OVERHANG_AXES = Object.freeze(Object.keys(PRINT_DIRECTIONS));

/** Clamps an overhang threshold angle (degrees from vertical) to [30, 70]. */
export function clampOverhangAngle(angle) {
  const n = Number(angle);
  if (!Number.isFinite(n)) return DEFAULT_OVERHANG_ANGLE;
  return Math.max(MIN_OVERHANG_ANGLE, Math.min(MAX_OVERHANG_ANGLE, n));
}

/** Normalizes a print direction id to one of `OVERHANG_AXES`. */
export function normalizeOverhangAxis(axis) {
  const key = typeof axis === 'string' ? axis.replace('−', '-').trim().toUpperCase() : '';
  return key in PRINT_DIRECTIONS ? key : DEFAULT_OVERHANG_AXIS;
}

/**
 * Classifies every triangle of `solids` in world space against the chosen print build direction (`up`)
 * and overhang threshold `angle` (degrees from vertical).
 *
 * A triangle is flagged when:
 *   1. Its world outward normal points downward steeper than `angle` from vertical (`-dot(n, up) > sin(angle)`), AND
 *   2. It is NOT a flat base triangle resting on the build plate (all 3 vertices within `baseTol` mm of the
 *      model's lowest coordinate along `up` and normal straight down). Those add up to `contactAreaMm2`.
 */
export function analyzeOverhangs(
  solids,
  { angle = DEFAULT_OVERHANG_ANGLE, axis = DEFAULT_OVERHANG_AXIS, baseTol = BASE_PLATE_TOL } = {}
) {
  const deg = clampOverhangAngle(angle),
    dirId = normalizeOverhangAxis(axis),
    up = PRINT_DIRECTIONS[dirId].up,
    ux = up[0],
    uy = up[1],
    uz = up[2],
    sinLimit = Math.sin(deg * RAD) + ANGLE_EPS,
    list = (solids ?? []).filter((b) => b?.mesh?.positions?.length && b?.mesh?.indices?.length),
    byBody = new Map();

  // Pass 1: exact lowest and highest world coordinate along `up` across all referenced triangle vertices.
  let minCoord = Infinity,
    maxCoord = -Infinity;
  for (const b of list) {
    const P = b.mesh.positions,
      I = b.mesh.indices,
      m = b.matrix ?? Mat.IDENTITY,
      // Project dot(R*p + t, up) = dot(p, R^T*up) + dot(t, up) for speed and precision.
      lx = m[0] * ux + m[4] * uy + m[8] * uz,
      ly = m[1] * ux + m[5] * uy + m[9] * uz,
      lz = m[2] * ux + m[6] * uy + m[10] * uz,
      tProj = m[3] * ux + m[7] * uy + m[11] * uz;
    for (let k = 0; k < I.length; k++) {
      const v = I[k] * 3,
        h = P[v] * lx + P[v + 1] * ly + P[v + 2] * lz + tProj;
      if (h < minCoord) minCoord = h;
      if (h > maxCoord) maxCoord = h;
    }
  }

  if (!Number.isFinite(minCoord)) {
    return {
      angle: deg,
      axis: dirId,
      up,
      minCoord: null,
      heightMm: 0,
      contactAreaMm2: 0,
      overhangAreaMm2: 0,
      overhangAreaCm2: 0,
      downwardAreaMm2: 0,
      downwardAreaCm2: 0,
      share: 0,
      percent: 0,
      triangleCount: 0,
      byBody,
    };
  }

  // Pass 2: classify triangles per body using world-transformed normals and positions.
  let overhangAreaMm2 = 0,
    contactAreaMm2 = 0,
    downwardAreaMm2 = 0,
    triangleCount = 0;

  for (const b of list) {
    const P = b.mesh.positions,
      N = b.mesh.normals,
      I = b.mesh.indices,
      hasNormals = !!(N && N.length >= P.length),
      m = b.matrix ?? Mat.IDENTITY,
      // Local direction corresponding to world `up`: R^T * up (since placements are rigid orthonormal).
      lx = m[0] * ux + m[4] * uy + m[8] * uz,
      ly = m[1] * ux + m[5] * uy + m[9] * uz,
      lz = m[2] * ux + m[6] * uy + m[10] * uz,
      tProj = m[3] * ux + m[7] * uy + m[11] * uz,
      flagged = [];

    for (let k = 0; k < I.length; k += 3) {
      const i0 = I[k],
        i1 = I[k + 1],
        i2 = I[k + 2],
        v0 = i0 * 3,
        v1 = i1 * 3,
        v2 = i2 * 3;
      const ax = P[v0],
        ay = P[v0 + 1],
        az = P[v0 + 2],
        bx = P[v1],
        by = P[v1 + 1],
        bz = P[v1 + 2],
        cx = P[v2],
        cy = P[v2 + 1],
        cz = P[v2 + 2];

      // Rigid transform preserves edge cross-product length and local dot(n, R^T*up) == world dot(R*n, up).
      const e1x = bx - ax,
        e1y = by - ay,
        e1z = bz - az,
        e2x = cx - ax,
        e2y = cy - ay,
        e2z = cz - az,
        crx = e1y * e2z - e1z * e2y,
        cry = e1z * e2x - e1x * e2z,
        crz = e1x * e2y - e1y * e2x,
        crLen = Math.hypot(crx, cry, crz);
      if (crLen <= 1e-12) continue;

      const area = 0.5 * crLen;
      // Average per-vertex dot(unit(n_i), l) rather than normalizing (n0+n1+n2): on curved cones
      // (such as a 45° chamfer on a cylinder) summing radial normals shrinks the horizontal component
      // and artificially inflates |nz| past sin(45°).
      let d;
      if (hasNormals) {
        const n0x = N[v0],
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
          d =
            ((n0x * lx + n0y * ly + n0z * lz) / l0 +
              (n1x * lx + n1y * ly + n1z * lz) / l1 +
              (n2x * lx + n2y * ly + n2z * lz) / l2) /
            3;
        } else {
          d = (crx * lx + cry * ly + crz * lz) / crLen;
        }
      } else {
        d = (crx * lx + cry * ly + crz * lz) / crLen;
      }
      if (d >= -DOWN_EPS) continue;

      downwardAreaMm2 += area;

      const h0 = ax * lx + ay * ly + az * lz + tProj,
        h1 = bx * lx + by * ly + bz * lz + tProj,
        h2 = cx * lx + cy * ly + cz * lz + tProj,
        hMax = h0 > h1 ? (h0 > h2 ? h0 : h2) : h1 > h2 ? h1 : h2;

      if (d <= BASE_FLAT_DOT && hMax - minCoord <= baseTol) {
        contactAreaMm2 += area;
        continue;
      }

      if (-d > sinLimit) {
        flagged.push(i0, i1, i2);
        overhangAreaMm2 += area;
        triangleCount++;
      }
    }

    if (flagged.length) byBody.set(b.id, new Uint32Array(flagged));
  }

  const share = downwardAreaMm2 > 0 ? Math.min(1, overhangAreaMm2 / downwardAreaMm2) : 0;
  return {
    angle: deg,
    axis: dirId,
    up,
    minCoord,
    heightMm: maxCoord - minCoord,
    contactAreaMm2,
    overhangAreaMm2,
    overhangAreaCm2: overhangAreaMm2 / 100,
    downwardAreaMm2,
    downwardAreaCm2: downwardAreaMm2 / 100,
    share,
    percent: Math.round(share * 100),
    triangleCount,
    byBody,
  };
}

/** Compact summary string for #overhangbar, e.g. "12.4 cm² (38%)" or "0 cm² (0%)". */
export function formatOverhangSummary(res) {
  if (!res || !(res.overhangAreaMm2 > 0)) return '0 cm² (0%)';
  const pct = res.percent > 0 ? `${res.percent}%` : '<1%';
  return `${formatAreaCm2(res.overhangAreaMm2)} (${pct})`;
}

/** What counts as a tie when directions are ranked: noise of the mesh must not decide between equal ones. */
export const RANK_TOL = Object.freeze({ areaMm2: 5, heightMm: 0.05 }); // 0.05 cm²
const RANK_BY = [
  { value: (r) => r.overhangAreaMm2, tol: RANK_TOL.areaMm2 },
  { value: (r) => -r.contactAreaMm2, tol: RANK_TOL.areaMm2 },
  { value: (r) => r.heightMm, tol: RANK_TOL.heightMm },
];

/**
 * Sorts by the first measure; those within its tolerance of the least one left are a tie, which the next measure
 * settles. Comparing in pairs with a tolerance is not transitive, and the order would hang on the sort.
 */
function rankBy(list, level = 0) {
  if (list.length < 2 || level === RANK_BY.length) return list; // what is left is in the order of OVERHANG_AXES
  const { value, tol } = RANK_BY[level],
    rest = list.map((r, i) => ({ r, i, v: value(r) })).sort((a, b) => a.v - b.v || a.i - b.i),
    out = [];
  while (rest.length) {
    const n = rest.findIndex((x) => x.v - rest[0].v > tol),
      tie = rest.splice(0, n < 0 ? rest.length : n);
    out.push(...rankBy(tie.sort((a, b) => a.i - b.i).map((x) => x.r), level + 1));
  }
  return out;
}

/**
 * Tries every print direction for `solids` and ranks them: least overhanging area, then most flat contact with the
 * build plate, then lowest. A geometric guide only: it knows nothing of strength, supports that can be reached, or
 * surface finish. `bed` ([x, y, z] in mm, optional): whether the model fits in that build volume, turned on the plate
 * if need be. Empty without solids.
 */
export function rankOrientations(solids, angle = DEFAULT_OVERHANG_ANGLE, { bed = null } = {}) {
  const list = [...(solids ?? [])],
    tried = OVERHANG_AXES.map((axis) => analyzeOverhangs(list, { angle, axis }));
  if (tried.some((r) => r.minCoord === null)) return [];
  // The box the project has, as Print bed measures it: the triangles of a cylinder stay a little inside it.
  const [x, y, z] = (list.every((b) => b?.bbox) && combinedBox(list)?.size) || ['+X', '+Y', '+Z'].map((a) => tried.find((r) => r.axis === a).heightMm),
    stands = { X: [y, z, x], Y: [x, z, y], Z: [x, y, z] };
  return rankBy(
    tried.map(({ axis, overhangAreaMm2, share, percent, contactAreaMm2 }) => {
      const [a, b, heightMm] = stands[axis[1]],
        footprintMm = [a, b],
        fit = bed && checkFit([...footprintMm, heightMm], bed);
      return { axis, overhangAreaMm2, share, percent, contactAreaMm2, heightMm, footprintMm, fits: fit ? fit.fits || fit.turned : null };
    })
  ).map((r, i) => ({ ...r, rank: i + 1, best: i === 0 }));
}
