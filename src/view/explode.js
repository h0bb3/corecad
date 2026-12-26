// Exploded view (sprängskiss): pure display-only translation per visible top-level part or group.
// Never mutates the document, placements, Undo history or CAD exports; only shifts the matrices handed to the view.
import * as Mat from '../core/mat.js';
import { partById } from '../doc/parts.js';
import { bodyBox } from '../doc/properties.js';

export const DEFAULT_EXPLODE = 50;

const FALLBACK_AXES = [
  [0, 0, 1],
  [0, 0, -1],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
];

/** Clamps an explode percentage to [0, 100]. */
export function clampExplode(percent) {
  const n = Number(percent);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

/** Root-to-part id chain for `pid`, guarded against cycles or missing parts. */
function lineageOf(doc, pid) {
  const chain = [],
    seen = new Set();
  for (let cur = pid; cur && !seen.has(cur); ) {
    seen.add(cur);
    chain.push(cur);
    const p = partById(doc, cur);
    cur = p?.parent && partById(doc, p.parent) ? p.parent : null;
  }
  return chain.reverse();
}

/** Combined bounding box [[x0,y0,z0],[x1,y1,z1]] of non-empty boxes. */
function unionBoxes(boxes) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const [bLo, bHi] of boxes) {
    for (let i = 0; i < 3; i++) {
      if (bLo[i] < lo[i]) lo[i] = bLo[i];
      if (bHi[i] > hi[i]) hi[i] = bHi[i];
    }
  }
  return [lo, hi];
}

const boxCenter = ([lo, hi]) => [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];

/**
 * Groups visible solids into the assembly units to separate:
 * - Normally one unit per visible top-level part or group (children stay with their top-level subassembly).
 * - If every visible solid sits inside a single enclosing group, descends into that group so its members separate.
 * - If a single top-level non-group part still has visible child parts (a 2+-part parent/child assembly with no
 *   other top-level parts), separates by each solid's own part.
 */
export function explodeUnits(doc, solids) {
  const list = (solids ?? []).filter((b) => b?.bbox && b?.part);
  if (!list.length) return [];

  const entries = list.map((b) => ({
    body: b,
    chain: lineageOf(doc, b.part),
    box: bodyBox(b.matrix ?? Mat.IDENTITY, b),
  }));

  const groupAt = (keyFn) => {
    const map = new Map();
    for (const e of entries) {
      const id = keyFn(e);
      let g = map.get(id);
      if (!g) {
        g = { id, solids: [], boxes: [], parts: new Set([id]) };
        map.set(id, g);
      }
      g.solids.push(e.body);
      g.boxes.push(e.box);
      g.parts.add(e.body.part);
      // Record every part id inside this unit so overlays (origin, notes, joints) can look up by part id.
      const idx = e.chain.indexOf(id);
      if (idx >= 0) for (let i = idx; i < e.chain.length; i++) g.parts.add(e.chain[i]);
    }
    return [...map.values()];
  };

  let depth = 0,
    groups = groupAt((e) => e.chain[0]);

  while (groups.length === 1) {
    const only = groups[0],
      part = partById(doc, only.id);
    if (!part?.group) break;
    const canDescend = entries.some((e) => e.chain.length > depth + 1);
    if (!canDescend) break;
    depth++;
    groups = groupAt((e) => e.chain[Math.min(depth, e.chain.length - 1)]);
  }

  if (groups.length === 1) {
    const distinctParts = new Set(entries.map((e) => e.body.part));
    if (distinctParts.size >= 2) groups = groupAt((e) => e.body.part);
  }

  return groups.map((g) => {
    const box = unionBoxes(g.boxes);
    return { id: g.id, solids: g.solids, box, center: boxCenter(box), parts: g.parts };
  });
}

/** Whether the visible scene has at least two separable parts/groups to explode. */
export const canExplode = (doc, solids) => explodeUnits(doc, solids).length >= 2;

/**
 * Pure world-space translation `[dx, dy, dz]` per part id for an exploded view at `percent` (0..100).
 * Each unit moves along the vector from the assembly center to the unit's own center, scaled proportionally
 * by assembly size and `percent` so collinear parts separate cleanly. A single unit at the exact center
 * stays fixed as the base part; additional coincident centered units separate along deterministic axes.
 */
export function explodeOffsets(doc, solids, percent) {
  const offsets = new Map(),
    t = clampExplode(percent) / 100;
  if (t <= 0) return offsets;

  const units = explodeUnits(doc, solids);
  if (units.length < 2) return offsets;

  const allBox = unionBoxes(units.map((u) => u.box)),
    center = boxCenter(allBox),
    diag = Math.hypot(allBox[1][0] - allBox[0][0], allBox[1][1] - allBox[0][1], allBox[1][2] - allBox[0][2]);
  if (!(diag > 1e-9)) return offsets;

  const eps = Math.max(1e-4, diag * 1e-4),
    vecs = units.map((u) => {
      const v = [u.center[0] - center[0], u.center[1] - center[1], u.center[2] - center[2]];
      return { u, v, len: Math.hypot(v[0], v[1], v[2]) };
    }),
    maxLen = Math.max(0, ...vecs.map((x) => x.len)),
    // Scale proportionally to each unit's vector from the assembly center so stacked parts along an axis
    // spread apart relative to each other; outermost unit moves 0.6 * diag at 100%.
    factor = maxLen >= eps ? (0.6 * diag) / maxLen : 0;

  let centered = 0;
  for (const { u, v, len } of vecs) {
    let shift;
    if (len >= eps) {
      const s = factor * t;
      shift = [v[0] * s, v[1] * s, v[2] * s];
    } else if (centered === 0) {
      // First unit at the exact assembly center remains stationary as the base part.
      centered++;
      shift = [0, 0, 0];
    } else {
      const axis = FALLBACK_AXES[(centered - 1) % FALLBACK_AXES.length],
        ring = 1 + Math.floor((centered - 1) / FALLBACK_AXES.length) * 0.5,
        dist = 0.55 * diag * t * ring;
      centered++;
      shift = [axis[0] * dist, axis[1] * dist, axis[2] * dist];
    }
    for (const pid of u.parts) offsets.set(pid, shift);
  }
  return offsets;
}

/** Shifts a solid list by `offsets` (without mutating the input bodies or matrices), preserving `baseMatrix`. */
export function applyExplode(solids, offsets) {
  if (!offsets?.size) return solids;
  return solids.map((b) => {
    const off = offsets.get(b.part);
    if (!off || (off[0] === 0 && off[1] === 0 && off[2] === 0)) return b;
    const baseMatrix = b.baseMatrix ?? b.matrix ?? Mat.IDENTITY;
    return { ...b, baseMatrix, matrix: Mat.mul(Mat.shift(off), baseMatrix) };
  });
}
