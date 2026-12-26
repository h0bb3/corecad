// Print bed: a 3D printer's build plate and build volume drawn under the visible solids, and whether they fit in it.
// Pure display-only sizes and lines. Never mutates the document, placements, Undo history or CAD exports.
import { formatDimMm, formatBox } from '../doc/properties.js';

export const MIN_BED = 10; // mm along any axis of a custom printer
export const MAX_BED = 2000;
export const FIT_TOL = 0.005; // mm: less than the shortest excess the page can write, and more than a mesh's rounding
export const GRID_MINOR = 10; // mm between the thin lines of the plate
export const GRID_MAJOR = 50;
export const AXES = ['X', 'Y', 'Z'];

/** Common printers: build volume `[x, y, z]` in mm. */
export const PRINTERS = Object.freeze([
  Object.freeze({ id: '180', label: '180³', name: 'Bambu A1 mini', size: Object.freeze([180, 180, 180]) }),
  Object.freeze({ id: '256', label: '256³', name: 'Bambu P1 / X1 / A1', size: Object.freeze([256, 256, 256]) }),
  Object.freeze({ id: 'mk4', label: '250×210×220', name: 'Prusa MK4', size: Object.freeze([250, 210, 220]) }),
]);
export const DEFAULT_PRINTBED = Object.freeze({ id: '256', custom: Object.freeze([220, 220, 250]) });

/** Whether `v` can be the size of a custom build volume along one axis. */
export const validBedSize = (v) => typeof v === 'number' && Number.isFinite(v) && v >= MIN_BED && v <= MAX_BED;

/** Normalizes a stored printer preference (JSON string or object) into `{ id, custom: [x, y, z] }`. */
export function parsePrintbedPref(raw) {
  let data = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }
  const c = data?.custom,
    custom = Array.isArray(c) && c.length === 3 && c.every(validBedSize) ? [...c] : [...DEFAULT_PRINTBED.custom],
    id = data?.id === 'custom' || PRINTERS.some((p) => p.id === data?.id) ? data.id : DEFAULT_PRINTBED.id;
  return { id, custom };
}

export const serializePrintbedPref = (pref) => JSON.stringify(parsePrintbedPref(pref));

/** The printer a preference names: `{ id, name, size }`. */
export function resolvePrinter(pref) {
  const { id, custom } = parsePrintbedPref(pref),
    p = PRINTERS.find((x) => x.id === id);
  return p ? { id, name: p.name, size: [...p.size] } : { id: 'custom', name: 'Custom', size: custom };
}

/** Where a build volume of `size` stands for a model whose box is `box` ({ lo, hi }): centred under it, its floor at the model's lowest point. */
export function bedBox(box, size) {
  const c = [0, 1].map((i) => (box.lo[i] + box.hi[i]) / 2);
  return {
    lo: [c[0] - size[0] / 2, c[1] - size[1] / 2, box.lo[2]],
    hi: [c[0] + size[0] / 2, c[1] + size[1] / 2, box.lo[2] + size[2]],
  };
}

/**
 * Whether a model of outer dimensions `model` fits in a build volume `size`, standing as it is.
 * `over`: how far it is past the volume along X, Y and Z in all (0 where it fits).
 * `turned`: it does not fit as it stands, but does after a quarter turn on the plate.
 */
export function checkFit(model, size) {
  const past = (m) => m.map((v, i) => (v - size[i] > FIT_TOL ? v - size[i] : 0)),
    over = past(model),
    fits = over.every((v) => v === 0);
  return {
    fits,
    over,
    axes: AXES.filter((_, i) => over[i] > 0),
    turned: !fits && past([model[1], model[0], model[2]]).every((v) => v === 0),
  };
}

/** `Fits`, or `Exceeds by X 12.4, Z 5 mm`. */
export const formatFit = (fit) =>
  fit.fits
    ? 'Fits'
    : `Exceeds by ${fit.over
        .map((v, i) => (v > 0 ? `${AXES[i]} ${formatDimMm(v)}` : ''))
        .filter(Boolean)
        .join(', ')} mm`;

/** Everything the bar and the view need for the model's box ({ lo, hi, size }) and a printer preference; null without a model. */
export function printbedFor(box, pref) {
  if (!box) return null;
  const printer = resolvePrinter(pref),
    fit = checkFit(box.size, printer.size);
  return {
    printer: printer.id,
    name: printer.name,
    volume: printer.size,
    model: [...box.size],
    ...bedBox(box, printer.size),
    ...fit,
    text: formatFit(fit),
    modelText: formatBox(box.size),
  };
}

/** Distances from the middle of a side `length` long to its grid lines, `step` apart, inside the edges. */
function gridAt(length, step) {
  const out = [0],
    n = Math.ceil(length / 2 / step - 1e-9) - 1; // a line on the edge is the edge's own
  for (let i = 1; i <= n; i++) out.push(-i * step, i * step);
  return out;
}

/**
 * The lines of a bed as coordinate triples, two points a line: `minor` (every 10 mm) and `major` (every 50 mm, and
 * the plate's own edge) on the plate, counted from its middle; `frame[axis]`: the other edges of the build volume.
 */
export function bedLines({ lo, hi }) {
  const [x0, y0, z0] = lo,
    [x1, y1, z1] = hi,
    cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2,
    minor = [],
    major = [];
  const put = (at) => (at % GRID_MAJOR === 0 ? major : minor);
  for (const d of gridAt(x1 - x0, GRID_MINOR)) put(d).push(cx + d, y0, z0, cx + d, y1, z0);
  for (const d of gridAt(y1 - y0, GRID_MINOR)) put(d).push(x0, cy + d, z0, x1, cy + d, z0);
  major.push(x0, y0, z0, x1, y0, z0, x1, y0, z0, x1, y1, z0, x1, y1, z0, x0, y1, z0, x0, y1, z0, x0, y0, z0);
  return {
    minor,
    major,
    frame: [
      [x0, y0, z1, x1, y0, z1, x0, y1, z1, x1, y1, z1],
      [x0, y0, z1, x0, y1, z1, x1, y0, z1, x1, y1, z1],
      [x0, y0, z0, x0, y0, z1, x1, y0, z0, x1, y0, z1, x0, y1, z0, x0, y1, z1, x1, y1, z0, x1, y1, z1],
    ],
  };
}
