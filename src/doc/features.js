import { STL_BYTES, STL_LIMIT } from '../core/stl.js';
import { FeatureError } from '../core/errors.js';
import { validateSketch } from '../sketch/catalogue.js';
const size = (x) => Number.isFinite(x) && x > 1e-4;
const vec = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
const labels = (l) =>
  Array.isArray(l) && l.length > 0 && l.every((x) => typeof x === 'string' && /^f\d+\//.test(x));
export const validFaceRef = (r) =>
  !!r &&
  labels(r.labels) &&
  typeof r.body === 'string' &&
  Number.isInteger(r.of) &&
  r.of > 0 &&
  vec(r.hint?.n, 3) &&
  Math.hypot(...r.hint.n) > 0.99 &&
  Number.isFinite(r.hint.d) &&
  vec(r.hint.center, 3) &&
  Number.isFinite(r.hint.area);
export const validEdgeRef = (r) =>
  !!r &&
  typeof r.k === 'string' && /^k[1-9][0-9]*$/.test(r.k) &&
  typeof r.body === 'string' && /^f[1-9][0-9]*$/.test(r.body) &&
  Array.isArray(r.faces) &&
  r.faces.length === 2 &&
  r.faces.every(labels) &&
  Number.isInteger(r.of) &&
  r.of > 0 &&
  vec(r.hint?.mid, 3) &&
  ['line', 'circle', 'other'].includes(r.hint.kind) &&
  Number.isFinite(r.hint.length);
/** The most turns a revolve with a rise may have. */
export const MAX_TURNS = 100;
/** The longest description of the project, a part or a feature, in characters. */
export const MAX_DESCRIPTION = 4000;
/** Why a description cannot be kept, or null. */
export const descriptionProblem = (v) =>
  v === undefined || (typeof v === 'string' && v.length <= MAX_DESCRIPTION) ? null : `A description is text of at most ${MAX_DESCRIPTION} characters.`;
/** A reference to any face (refs.js, anyFaceRefFrom): its labels, how many carry them, and where it was. */
export const validAnyFaceRef = (r) =>
  !!r && labels(r.labels) && typeof r.body === 'string' && Number.isInteger(r.of) && r.of > 0 && vec(r.hint?.center, 3) && Number.isFinite(r.hint.area);
export function validateFeature(f) {
  const errors = [],
    check = (v, msg) => {
      if (!v) errors.push(msg);
    };
  if (!f || typeof f.type !== 'string' || typeof f.name !== 'string' || !f.name.trim())
    return ['Feature needs a type and name.'];
  check(f.suppressed === undefined || typeof f.suppressed === 'boolean', 'Suppression must be true or false.');
  check(!descriptionProblem(f.description), descriptionProblem(f.description));
  switch (f.type) {
    case 'sketch':
      check(
        f.plane?.kind === 'base'
          ? ['XY', 'XZ', 'YZ'].includes(f.plane.base)
          : f.plane?.kind === 'face' && validFaceRef(f.plane.ref),
        'Choose an origin plane or a flat face.'
      );
      check(f.plane?.offset === undefined || (f.plane.kind === 'base' && Number.isFinite(f.plane.offset)), 'The offset of a sketch plane is a number of millimetres, for an origin plane.');
      errors.push(...validateSketch(f));
      break;
    case 'extrude': {
      check(typeof f.sketch === 'string' && /^f\d+$/.test(f.sketch), 'Choose a sketch.');
      check(
        Array.isArray(f.profiles) &&
          f.profiles.length > 0 &&
          f.profiles.every(
            (p) =>
              p &&
              Array.isArray(p.loop) &&
              p.loop.length &&
              p.loop.every((id) => typeof id === 'string') &&
              vec(p.at, 2)
          ),
        'Select at least one closed profile.'
      );
      check(
        ['new', 'join', 'cut', 'intersect'].includes(f.operation),
        'Choose a valid extrusion operation.'
      );
      check(
        ['oneSide', 'symmetric', 'twoSides'].includes(f.extent?.type),
        'Choose an extrusion direction.'
      );
      const reach = (x) => size(x) || (x === 'all' && ['cut', 'intersect'].includes(f.operation));
      if (f.extent?.type === 'twoSides') {
        check(
          (reach(f.extent.distance) || f.extent.distance === 0) &&
            (reach(f.extent.distance2) || f.extent.distance2 === 0) &&
            !(f.extent.distance === 0 && f.extent.distance2 === 0),
          'Enter valid distances for both sides.'
        );
      } else
        check(
          reach(f.extent?.distance),
          'Distance must be positive; through-all is available for cuts and intersections.'
        );
      check(
        f.targets === null ||
          (Array.isArray(f.targets) && f.targets.every((id) => typeof id === 'string')),
        'Invalid target body list.'
      );
      check(typeof f.flip === 'boolean', 'Extrusion direction is invalid.');
      break;
    }
    case 'revolve':
      check(typeof f.sketch === 'string' && /^f\d+$/.test(f.sketch), 'Choose a sketch.');
      check(
        Array.isArray(f.profiles) && f.profiles.length > 0 && f.profiles.every((p) => p && Array.isArray(p.loop) && p.loop.length && p.loop.every((id) => typeof id === 'string') && vec(p.at, 2)),
        'Select at least one closed profile.'
      );
      check(typeof f.axis === 'string' && /^e\d+$/.test(f.axis), 'Choose a line of the sketch to turn about.');
      check(f.rise === undefined || (Number.isFinite(f.rise) && f.rise >= 0), 'The rise in a turn is 0 (an ordinary turn) or more.');
      check(f.left_handed === undefined || typeof f.left_handed === 'boolean', 'left_handed is true or false.');
      check(!f.left_handed || f.rise > 0, 'Only a turn with a rise is right- or left-handed: give a rise, or leave left_handed out.');
      check(
        Number.isFinite(f.angle) && f.angle > 0 && f.angle <= (f.rise > 0 ? MAX_TURNS * 360 : 360),
        f.rise > 0
          ? `The angle is more than 0 and at most ${MAX_TURNS * 360} degrees (${MAX_TURNS} turns).`
          : 'The angle is more than 0 and at most 360 degrees. More than a turn needs a rise: how far the profile moves along the axis in each turn.'
      );
      check(['new', 'join', 'cut', 'intersect'].includes(f.operation), 'Choose a valid operation.');
      check(f.targets === null || (Array.isArray(f.targets) && f.targets.every((id) => typeof id === 'string')), 'Invalid target body list.');
      check(typeof f.flip === 'boolean', 'The direction of the turn is invalid.');
      break;
    case 'import':
      check(f.format === 'step' || f.format === 'stl', 'Import a STEP or STL file.');
      if (f.format === 'stl') check(Number.isSafeInteger(f.bytes) && f.bytes > 0 && f.bytes <= STL_BYTES, STL_LIMIT);
      check(typeof f.data?.gzip === 'string' && f.data.gzip.length > 0, 'What was imported is missing: import the file again.');
      check(Number.isFinite(f.bytes) && f.bytes >= 0, 'The size of what was imported is a number.');
      break;
    case 'hole':
      check(validFaceRef(f.face), 'Choose a flat face for the hole.');
      check(vec(f.at, 2), 'Enter finite hole coordinates.');
      check(size(f.diameter), 'Hole diameter must be positive.');
      check(size(f.depth) || f.depth === 'all', 'Hole depth must be positive.');
      break;
    case 'fillet':
    case 'chamfer':
      check(
        Array.isArray(f.edges) && f.edges.length > 0 && f.edges.every(validEdgeRef),
        'Select at least one non-seam edge.'
      );
      check(
        size(f.type === 'fillet' ? f.radius : f.distance),
        `${f.type === 'fillet' ? 'Radius' : 'Distance'} must be positive.`
      );
      check(Number.isInteger(f.kseq) && f.kseq >= 0, 'Invalid edge key counter.');
      break;
    case 'loft':
      check(
        Array.isArray(f.sections) &&
          f.sections.length >= 2 &&
          f.sections.every((s) => s && typeof s.sketch === 'string' && /^f[1-9][0-9]*$/.test(s.sketch) && s.profile && Array.isArray(s.profile.loop) && s.profile.loop.length && vec(s.profile.at, 2)),
        'A loft goes through two outlines or more, each of a sketch of its own.'
      );
      check(new Set((f.sections ?? []).map((s) => s?.sketch)).size === (f.sections ?? []).length, 'Each section of a loft is a sketch of its own.');
      check(f.ruled === undefined || f.ruled === true, 'ruled is true, or left out.');
      check(['new', 'join', 'cut', 'intersect'].includes(f.operation), 'Choose a valid operation.');
      check(f.targets === null || (Array.isArray(f.targets) && f.targets.every((id) => typeof id === 'string')), 'Invalid target body list.');
      break;
    case 'sweep':
      check(typeof f.sketch === 'string' && /^f\d+$/.test(f.sketch), 'Choose a sketch.');
      check(typeof f.path === 'string' && /^f\d+$/.test(f.path), 'Choose the sketch of the path.');
      check(f.path !== f.sketch, 'The path is in a sketch of its own, not in the sketch of the profile.');
      check(
        Array.isArray(f.profiles) && f.profiles.length > 0 && f.profiles.every((p) => p && Array.isArray(p.loop) && p.loop.length && p.loop.every((id) => typeof id === 'string') && vec(p.at, 2)),
        'Select at least one closed profile.'
      );
      check(['new', 'join', 'cut', 'intersect'].includes(f.operation), 'Choose a valid operation.');
      check(f.targets === null || (Array.isArray(f.targets) && f.targets.every((id) => typeof id === 'string')), 'Invalid target body list.');
      break;
    case 'mirror':
      check(
        f.plane?.kind === 'base' ? ['XY', 'XZ', 'YZ'].includes(f.plane.base) : f.plane?.kind === 'face' && validFaceRef(f.plane.ref),
        'Choose an origin plane or a flat face to mirror in.'
      );
      check(f.replace === undefined || f.replace === true, 'replace is true, or left out.');
      break;
    case 'shell':
      check(Array.isArray(f.faces) && f.faces.length > 0 && f.faces.every(validAnyFaceRef), 'Choose at least one face to open.');
      check(size(f.thickness), 'The wall thickness must be positive.');
      break;
    case 'box':
      check(vec(f.size, 3) && f.size.every(size), 'Width, depth and height must be positive.');
      check(['base', 'center', 'corner'].includes(f.origin), 'Choose where the box has its origin.');
      break;
    case 'cylinder':
      check(size(f.diameter), 'Diameter must be positive.');
      check(size(f.height), 'Height must be positive.');
      check(['base', 'center'].includes(f.origin), 'Choose where the cylinder has its origin.');
      break;
    case 'sphere':
      check(size(f.diameter), 'Diameter must be positive.');
      check(['base', 'center'].includes(f.origin), 'Choose where the sphere has its origin.');
      break;
    case 'combine':
      check(['join', 'cut', 'intersect'].includes(f.operation), 'Choose join, cut or intersect.');
      check(
        Array.isArray(f.tools) && f.tools.length > 0 && f.tools.every((t) => typeof t === 'string' && /^o[1-9][0-9]*$/.test(t)),
        'Choose at least one other part to combine with.'
      );
      check(new Set(f.tools ?? []).size === (f.tools ?? []).length && !(f.tools ?? []).includes(f.part), 'A part cannot be combined with itself.');
      check(f.keep === undefined || typeof f.keep === 'boolean', 'Keep tools must be true or false.');
      break;
  }
  return errors;
}
export function extentInterval(extent, span) {
  const [lo, hi] = span,
    margin = Math.max(1, 0.01 * (hi - lo));
  if (extent.type === 'symmetric')
    return extent.distance === 'all'
      ? [lo - margin, hi + margin]
      : [-extent.distance / 2, extent.distance / 2];
  const front = extent.distance === 'all' ? hi + margin : extent.distance;
  if (extent.distance === 'all' && hi <= 1e-6 && extent.type === 'oneSide')
    throw new FeatureError(
      'nothing-there',
      'There is nothing to cut in that direction. Flip the direction.'
    );
  return [
    extent.type === 'twoSides' ? (extent.distance2 === 'all' ? lo - margin : -extent.distance2) : 0,
    front,
  ];
}
