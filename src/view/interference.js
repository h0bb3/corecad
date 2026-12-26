// Interference check helpers: coarse world-AABB filtering, volume formatting, pair naming and camera focus padding.
// Pure functions shared by the kernel worker, the 3D viewport UI and unit tests.
import { formatNumber as fmt } from '../core/num.js';

/** Overlap volumes at or below this threshold (mm³) are treated as pure surface/edge contact noise. */
export const MIN_INTERFERENCE_VOLUME = 1e-3;

/** Whether two world-space axis-aligned boxes [[x0,y0,z0],[x1,y1,z1]] overlap with positive interior volume. */
export function boxesOverlap(a, b, eps = 1e-7) {
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (!(a[0][i] < b[1][i] - eps && a[1][i] > b[0][i] + eps)) return false;
  }
  return true;
}

/** Whether the visible scene has at least two solids to compare for interference. */
export const canCheckInterference = (solids) => (solids?.length ?? 0) >= 2;

/** Formats an interference volume in mm³ with adaptive precision so small overlaps never round to 0. */
export function formatInterferenceVolume(mm3) {
  const v = Math.max(0, Number(mm3) || 0);
  const digits = v === 0 ? 0 : v < 0.1 ? 3 : v < 10 ? 2 : 1;
  return `${fmt(v, digits)} mm³`;
}

/** Human-readable label for a colliding pair (`Part A ↔ Part B`). */
export function pairLabel(hit) {
  const a = hit?.nameA || hit?.partA || 'Part',
    b = hit?.nameB || hit?.partB || 'Part';
  if (hit?.partA && hit.partA === hit.partB) {
    if (hit.bodyNameA && hit.bodyNameB && hit.bodyNameA !== hit.bodyNameB)
      return `${a} (${hit.bodyNameA} ↔ ${hit.bodyNameB})`;
    return `${a} (bodies)`;
  }
  return `${a} ↔ ${b}`;
}

/** Sorts interference hits largest volume first, with deterministic tie-breaking. */
export function sortInterferences(pairs) {
  return [...(pairs ?? [])].sort(
    (a, b) =>
      b.volume - a.volume ||
      String(a.nameA ?? '').localeCompare(String(b.nameA ?? '')) ||
      String(a.nameB ?? '').localeCompare(String(b.nameB ?? '')) ||
      String(a.bodyA ?? '').localeCompare(String(b.bodyA ?? '')) ||
      String(a.bodyB ?? '').localeCompare(String(b.bodyB ?? ''))
  );
}

/**
 * Expands a collision bounding box around its center so framing a small overlap keeps surrounding
 * part geometry visible for spatial context.
 */
export function padFocusBox(bbox, minHalf = 8, scale = 1.6) {
  const [lo, hi] = bbox,
    outLo = [0, 0, 0],
    outHi = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const c = (lo[i] + hi[i]) / 2,
      half = Math.max(minHalf, ((hi[i] - lo[i]) / 2) * scale);
    outLo[i] = c - half;
    outHi[i] = c + half;
  }
  return [outLo, outHi];
}
