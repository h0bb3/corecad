// Volume, surface area, bounding box and estimated mass for visible solids and parts.
// Pure functions of the document, built bodies and chosen material; shared by the status bar,
// the selected-part summary in the browser and the Properties & mass dialog.
import * as Mat from '../core/mat.js';
import { formatNumber as fmt, parseNumber } from '../core/num.js';
import { treeOrder, descendantsOf, updatePart } from './parts.js';

/** Common printing and engineering materials, with nominal solid densities in g/cm³ (100% infill). */
export const MATERIALS = [
  { id: 'pla', name: 'PLA', density: 1.24 },
  { id: 'petg', name: 'PETG', density: 1.27 },
  { id: 'abs', name: 'ABS', density: 1.04 },
  { id: 'tpu', name: 'TPU', density: 1.21 },
  { id: 'aluminium', name: 'Aluminium', density: 2.7 },
  { id: 'steel', name: 'Steel', density: 7.85 },
  { id: 'brass', name: 'Brass', density: 8.5 },
];

export const DEFAULT_MATERIAL = { id: 'pla', custom: 1.24 };
export const MIN_DENSITY = 0.001;
export const MAX_DENSITY = 1000;

const MATERIAL_BY_ID = new Map(MATERIALS.map((m) => [m.id, m]));

/** A part can name a preset in the project. Unassigned solids use the browser's
 *  material, including custom density. A linked placement follows each original. */
export function materialProblem(part, id) {
  if (part.group || part.link) return 'Set the material on the original parts with solids.';
  if (!MATERIAL_BY_ID.has(id)) return 'Choose a material preset or null for the default.';
}

export function setPartMaterial(doc, part, id) {
  if (id !== null) {
    const problem = materialProblem(part, id);
    if (problem) throw Error(problem);
  }
  return updatePart(doc, part.id, ({ material, ...rest }) => id === null ? rest : { ...rest, material: id });
}

export function materialFor(doc, pref) {
  const fallback = resolveMaterial(pref), assigned = new Map();
  for (const p of doc.parts) if (p.material && p.material !== fallback.id) assigned.set(p.id, MATERIAL_BY_ID.get(p.material));
  return (b) => assigned.get(b.from ?? b.part) ?? fallback;
}

/** One material for the label, or null if the selection mixes materials. */
export function massSummary(solids, materialOf) {
  let massG = 0, material = solids.length ? materialOf(solids[0]) : null;
  for (const b of solids) {
    const m = materialOf(b);
    if (b.volume > 0 && Number.isFinite(b.volume)) massG += massOf(b.volume, m.density);
    if (material?.id !== m.id) material = null;
  }
  return { material, massG };
}

/** Whether a candidate density (in g/cm³) is within the supported positive range. */
export const validDensity = (v) =>
  typeof v === 'number' && Number.isFinite(v) && v >= MIN_DENSITY && v <= MAX_DENSITY;

/** Parses a typed density string (allowing arithmetic and decimal comma); returns null when invalid. */
export function parseDensity(text) {
  const cleaned = String(text ?? '')
    .trim()
    .replace(/\s*g\s*\/\s*cm(?:3|³)\s*$/i, '');
  const v = parseNumber(cleaned);
  return v !== null && validDensity(v) ? v : null;
}

/** Normalizes a stored material preference (JSON string or object) into `{ id, custom }`. */
export function parseMaterialPref(raw) {
  let data = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }
  const custom = validDensity(Number(data?.custom)) ? Number(data.custom) : DEFAULT_MATERIAL.custom;
  const id = data?.id === 'custom' || MATERIAL_BY_ID.has(data?.id) ? data.id : DEFAULT_MATERIAL.id;
  return { id, custom };
}

export const serializeMaterialPref = (pref) => JSON.stringify(parseMaterialPref(pref));

/** Resolves a material preference into `{ id, name, density, custom }`. */
export function resolveMaterial(pref) {
  const norm = parseMaterialPref(pref);
  if (norm.id === 'custom') return { id: 'custom', name: 'Custom', density: norm.custom, custom: true };
  const preset = MATERIAL_BY_ID.get(norm.id) ?? MATERIALS[0];
  return { id: preset.id, name: preset.name, density: preset.density, custom: false };
}

/** Whether rigid placement `m` only turns in quarter turns (each axis onto a coordinate axis). */
export const axisAligned = (m) =>
  [0, 1, 2, 4, 5, 6, 8, 9, 10].every((i) => Math.abs(m[i]) < 1e-6 || Math.abs(Math.abs(m[i]) - 1) < 1e-6);

/** Tight box of a body placed by `m`: exact `b.bbox` at quarter turns, transformed mesh vertices when tilted. */
export function bodyBox(m, b) {
  const P = !axisAligned(m) && b.mesh?.positions;
  if (!P?.length) return Mat.box(m, b.bbox);
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i],
      y = P[i + 1],
      z = P[i + 2];
    const px = m[0] * x + m[1] * y + m[2] * z + m[3],
      py = m[4] * x + m[5] * y + m[6] * z + m[7],
      pz = m[8] * x + m[9] * y + m[10] * z + m[11];
    if (px < lo[0]) lo[0] = px;
    if (px > hi[0]) hi[0] = px;
    if (py < lo[1]) lo[1] = py;
    if (py > hi[1]) hi[1] = py;
    if (pz < lo[2]) lo[2] = pz;
    if (pz > hi[2]) hi[2] = pz;
  }
  return [lo, hi];
}

/** Exact surface area of one body in mm² from its face topology. */
export function bodyArea(b) {
  return (b?.mesh?.faces ?? []).reduce((sum, f) => sum + (Number.isFinite(f?.area) && f.area > 0 ? f.area : 0), 0);
}

/** Combined volume of bodies in mm³. */
export function sumVolume(bodies) {
  return (bodies ?? []).reduce((sum, b) => sum + (Number.isFinite(b?.volume) && b.volume > 0 ? b.volume : 0), 0);
}

/** Combined surface area of bodies in mm². */
export function sumArea(bodies) {
  return (bodies ?? []).reduce((sum, b) => sum + bodyArea(b), 0);
}

/** Estimated mass in grams from volume in mm³ and density in g/cm³ (at 100% infill). */
export const massOf = (volumeMm3, density) => (Math.max(0, volumeMm3) / 1000) * density;

// A rigid placement or a linked copy can reuse the same integral in the body's own coordinates.
const meshCenters = new WeakMap();
function meshCenter(mesh) {
  if (!mesh?.indices?.length || !mesh.positions?.length) return null;
  if (meshCenters.has(mesh)) return meshCenters.get(mesh);
  const { positions: p, indices } = mesh,
    origin = 3 * indices[0],
    ox = p[origin], oy = p[origin + 1], oz = p[origin + 2];
  // Use a nearby origin to avoid cancellation far from (0,0,0). Each oriented triangle
  // closes a tetrahedron with it. Cavities subtract, and reversing all faces cancels out.
  let volume6 = 0, x = 0, y = 0, z = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2],
      ax = p[a] - ox, ay = p[a + 1] - oy, az = p[a + 2] - oz,
      bx = p[b] - ox, by = p[b + 1] - oy, bz = p[b + 2] - oz,
      cx = p[c] - ox, cy = p[c + 1] - oy, cz = p[c + 2] - oz,
      v = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    volume6 += v;
    x += v * (ax + bx + cx);
    y += v * (ay + by + cy);
    z += v * (az + bz + cz);
  }
  if (!volume6) return null;
  const center = [ox + x / (4 * volume6), oy + y / (4 * volume6), oz + z / (4 * volume6)];
  if (!center.every(Number.isFinite)) return null;
  const result = { center, volume: Math.abs(volume6) / 6 };
  meshCenters.set(mesh, result);
  return result;
}

/** Centroid of the visible assembly in world mm and its solid mass in grams.
 *  Weight each mesh centroid by kernel volume and the material at that placement. */
export function centerOfMass(solids, density = resolveMaterial(DEFAULT_MATERIAL).density) {
  let massG = 0;
  const center = [0, 0, 0];
  for (const b of solids) {
    const local = meshCenter(b.mesh);
    if (!local) return null; // never report a partial assembly
    const v = b.volume ?? local.volume,
      point = Mat.point(b.matrix ?? Mat.IDENTITY, local.center);
    if (!(v > 0) || !Number.isFinite(v)) return null;
    const mass = massOf(v, typeof density === 'function' ? density(b) : density);
    massG += mass;
    for (let i = 0; i < 3; i++) center[i] += (point[i] - center[i]) * (mass / massG);
  }
  return massG && center.every(Number.isFinite) ? { center, massG } : null;
}

/** Combined world bounding box and outer dimensions `[dx, dy, dz]` in mm, or null when empty. */
export function combinedBox(solids) {
  const boxes = (solids ?? []).filter((b) => b?.bbox).map((b) => bodyBox(b.matrix ?? Mat.IDENTITY, b));
  if (!boxes.length) return null;
  const lo = [0, 1, 2].map((i) => Math.min(...boxes.map((b) => b[0][i]))),
    hi = [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b[1][i]))),
    size = [0, 1, 2].map((i) => hi[i] - lo[i]);
  return size.every(Number.isFinite) ? { lo, hi, size } : null;
}

/** Visible solids belonging to part/group `pid` and its descendants (from `shownScene`). */
export function partVisibleBodies(doc, solids, pid) {
  const scope = new Set([pid, ...descendantsOf(doc, pid)]);
  const own = [],
    children = [];
  for (const b of solids ?? []) {
    if (b.part === pid) own.push(b);
    else if (scope.has(b.part)) children.push(b);
  }
  return { own, children, all: [...own, ...children] };
}

/**
 * Full mass & geometric summary for the currently visible solids (`shownScene`), plus per-part
 * (and enclosing group) breakdown in project tree order.
 */
export function sceneProperties(doc, solids, materialPref) {
  const materialOf = materialFor(doc, materialPref),
    list = solids ?? [],
    volumeMm3 = sumVolume(list),
    volumeCm3 = volumeMm3 / 1000,
    areaMm2 = sumArea(list),
    areaCm2 = areaMm2 / 100,
    { material, massG } = massSummary(list, materialOf),
    box = combinedBox(list);

  const byPart = new Map();
  for (const b of list) {
    if (!byPart.has(b.part)) byPart.set(b.part, []);
    byPart.get(b.part).push(b);
  }

  const rows = [];
  let partCount = 0;
  for (const { part: p, depth } of treeOrder(doc)) {
    if (p.group) {
      const groupBodies = [];
      for (const did of descendantsOf(doc, p.id)) {
        const bs = byPart.get(did);
        if (bs) groupBodies.push(...bs);
      }
      if (!groupBodies.length) continue;
      const v = sumVolume(groupBodies),
        a = sumArea(groupBodies);
      rows.push({
        id: p.id,
        name: p.name,
        depth,
        group: true,
        hasChildren: true,
        color: p.color ?? null,
        bodyCount: groupBodies.length,
        volumeMm3: v,
        volumeCm3: v / 1000,
        areaMm2: a,
        areaCm2: a / 100,
        massG: massSummary(groupBodies, materialOf).massG,
      });
    } else {
      const partBodies = byPart.get(p.id);
      if (!partBodies?.length) continue;
      partCount++;
      const hasChildren = descendantsOf(doc, p.id).some((did) => byPart.has(did)),
        v = sumVolume(partBodies),
        a = sumArea(partBodies);
      rows.push({
        id: p.id,
        name: p.name,
        depth,
        group: false,
        hasChildren,
        color: p.color ?? null,
        bodyCount: partBodies.length,
        volumeMm3: v,
        volumeCm3: v / 1000,
        areaMm2: a,
        areaCm2: a / 100,
        massG: massSummary(partBodies, materialOf).massG,
      });
    }
  }

  return {
    material,
    bodyCount: list.length,
    partCount,
    volumeMm3,
    volumeCm3,
    areaMm2,
    areaCm2,
    massG,
    center: centerOfMass(list, (b) => materialOf(b).density)?.center ?? null,
    bbox: box,
    rows,
  };
}

// ------------------------------------------------------------------ formatting
const smartDigits = (v) => (v === 0 ? 0 : Math.abs(v) < 0.1 ? 3 : Math.abs(v) < 100 ? 2 : 1);

export function formatVolumeCm3(mm3) {
  const cm3 = Math.max(0, mm3) / 1000;
  return `${fmt(cm3, smartDigits(cm3))} cm³`;
}

export function formatVolumeMm3(mm3) {
  const v = Math.max(0, mm3);
  return `${fmt(v, v === 0 ? 0 : v < 10 ? 2 : 1)} mm³`;
}

export function formatAreaCm2(mm2) {
  const cm2 = Math.max(0, mm2) / 100;
  return `${fmt(cm2, smartDigits(cm2))} cm²`;
}

export function formatAreaMm2(mm2) {
  const v = Math.max(0, mm2);
  return `${fmt(v, v === 0 ? 0 : v < 10 ? 2 : 1)} mm²`;
}

export function formatMass(grams) {
  const g = Math.max(0, grams);
  if (g >= 999.95) {
    const kg = g / 1000;
    return `${fmt(kg, kg >= 100 ? 1 : 2)} kg`;
  }
  return `${fmt(g, smartDigits(g))} g`;
}

export const formatDensity = (v) => fmt(v, 3);

export const formatDimMm = (v) => fmt(v, Math.abs(v) >= 100 ? 1 : 2);

export const formatCenter = (center) => center ? `X ${fmt(center[0], 2)}  Y ${fmt(center[1], 2)}  Z ${fmt(center[2], 2)} mm` : '—';

export const formatBox = (size) => (size ? `${size.map(formatDimMm).join(' × ')} mm` : '—');
