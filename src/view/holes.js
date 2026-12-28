// The cylindrical holes of the visible solids: drilled through, blind, counterbored, stepped or countersunk.
// Reads what the kernel says of the faces (kind, axis, radius, which side the material is on) and uses the display
// mesh only for how far they reach and what lies ahead. Never touches the document, Undo or CAD exports.
// No three.js or DOM dependency.
import * as Mat from '../core/mat.js';
import { add, sub, mul, dot, cross, len, unit } from '../core/vec.js';
import { formatNumber as fmt } from '../core/num.js';
import { csvCell } from '../doc/bom.js';
import { buildPickData, pickFace } from './pick3d.js';

const AXIS_TOL = 0.005; // mm: axes nearer than this are one axis
const PARALLEL = 1 - 1e-6; // cosine: about 0.08 degrees
const RADIUS_TOL = 0.002;
/** Of the turn about its axis, how much a wall must cover: a bore with a keyway is a hole, a slot's end or a fillet is not. */
export const MIN_COVER = 300 / 360;
/** How much wider the roots of a modelled thread may be than its crests (M2 has 1.28). */
const MAX_ROOTS = 1.35;
/** A step no wider than this times the bore is a counterbore; a wider one is a pocket with a hole in its floor. */
export const MAX_COUNTERBORE = 2.5;
/** An opening at least this much wider than the bore is a countersink; a narrower one is a broken edge. */
export const MIN_COUNTERSINK = 1.5;

// ------------------------------------------------------------------ ISO metric references
/** ISO 273 clearance (fine and medium), ISO 2306 tap drills for coarse threads, and what the head of an
 *  ISO 4762 socket head cap screw needs: its largest diameter (knurled, which is wider than a plain one), its height, and the widest usual counterbore. */
export const ISO_HOLES = Object.freeze(
  [
    ['M2', 1.6, 2.2, 2.4, 3.98, 2, 4.4],
    ['M2.5', 2.05, 2.7, 2.9, 4.68, 2.5, 5.5],
    ['M3', 2.5, 3.2, 3.4, 5.68, 3, 6.5],
    ['M4', 3.3, 4.3, 4.5, 7.22, 4, 8],
    ['M5', 4.2, 5.3, 5.5, 8.72, 5, 10],
    ['M6', 5, 6.4, 6.6, 10.22, 6, 11],
    ['M8', 6.8, 8.4, 9, 13.27, 8, 15],
    ['M10', 8.5, 10.5, 11, 16.27, 10, 18],
  ].map(([thread, tap, close, medium, head, headHeight, bore]) => Object.freeze({ thread, tap, close, medium, head, headHeight, bore }))
);
/** How far a diameter may be from the table's and still be called by it. Ø 3 is no clearance for M2.5. */
const isoTol = (d) => Math.min(0.1, 0.01 + 0.015 * d) + 1e-6;

/**
 * The nearest usual metric hole, as a reference only: nothing in the model says which screw is meant.
 * @param {number} d  the bore
 * @param {{ diameter: number, depth: number } | null} counterbore
 * @returns {{ thread, use: 'tap'|'clearance', fit?: 'close'|'medium', nominal_mm, socket_head?: true, text } | null}
 */
export function isoReference(d, counterbore = null) {
  let best = null;
  for (const row of ISO_HOLES)
    for (const kind of ['close', 'medium', 'tap']) {
      const off = Math.abs(d - row[kind]);
      if (off <= isoTol(d) && off < (best?.off ?? Infinity) - 1e-6) best = { off, row, kind };
    }
  if (!best) return null;
  const { row, kind } = best,
    use = kind === 'tap' ? 'tap' : 'clearance',
    head = use === 'clearance' && !!counterbore && counterbore.diameter > row.head && counterbore.diameter <= row.bore * 1.1 && counterbore.depth >= row.headHeight - 0.05;
  return {
    thread: row.thread,
    use,
    ...(use === 'clearance' ? { fit: kind } : {}),
    nominal_mm: row[kind],
    ...(head ? { socket_head: true } : {}),
    text: `~${row.thread} ${use === 'tap' ? 'tap drill' : 'clearance'}${head ? ' + socket head' : ''}`,
  };
}

// ------------------------------------------------------------------ one mesh, in its own frame
const known = new WeakMap(); // mesh -> its holes: a placement changes none of them

/** The holes of one solid in its own frame, each with its axis `p` + t·`dir`, from t0 to t1. */
export function holesOf(mesh) {
  let holes = known.get(mesh);
  if (!holes) known.set(mesh, (holes = findHoles(mesh)));
  return holes;
}

/** Of two opposite directions always the same one: the one whose largest part is positive. */
function canonical(d) {
  const i = [0, 1, 2].reduce((a, b) => (Math.abs(d[b]) > Math.abs(d[a]) + 1e-9 ? b : a), 0);
  return d[i] < 0 ? mul(d, -1) : d;
}
const offLine = (p, dir, q) => {
  const v = sub(q, p);
  return len(sub(v, mul(dir, dot(v, dir))));
};

function findHoles(mesh) {
  const faces = mesh.faces ?? [],
    walls = faces.flatMap((f, i) => (f.kind === 'cylinder' && f.cyl && !f.cyl.convex && mesh.faceTris[2 * i + 1] ? [i] : []));
  if (!walls.length) return [];
  const beside = faces.map(() => []); // face -> [{ face, edge }] across its edges
  for (const e of mesh.edges ?? []) {
    const [a, b] = e.faces ?? [];
    if (a === undefined || b === undefined || a === b) continue;
    beside[a].push({ face: b, edge: e });
    beside[b].push({ face: a, edge: e });
  }
  const closed = enclosed(mesh, beside),
    lines = [];
  for (const i of walls) {
    if (closed.has(i)) continue;
    const { p, dir } = faces[i].cyl,
      line = lines.find((l) => Math.abs(dot(l.dir, dir)) > PARALLEL && offLine(l.p, l.dir, p) < AXIS_TOL);
    if (line) line.walls.push(i);
    else lines.push({ p, dir: canonical(unit(dir)), walls: [i] });
  }
  const pd = buildPickData(mesh);
  return lines.flatMap((line) => holesOnLine(mesh, pd, beside, line));
}

/** The faces of hollows that open nowhere: each is a shell of its own, whose surface looks in on itself. */
function enclosed(mesh, beside) {
  const shell = new Int32Array(beside.length).fill(-1),
    volumes = [];
  for (let first = 0; first < beside.length; first++) {
    if (shell[first] >= 0) continue;
    const next = [first];
    shell[first] = volumes.length;
    while (next.length)
      for (const { face } of beside[next.pop()])
        if (shell[face] < 0) {
          shell[face] = volumes.length;
          next.push(face);
        }
    volumes.push(0);
  }
  if (volumes.length < 2) return new Set();
  const P = mesh.positions,
    at = (k) => [P[3 * mesh.indices[k]], P[3 * mesh.indices[k] + 1], P[3 * mesh.indices[k] + 2]];
  shell.forEach((s, f) => {
    for (let k = mesh.faceTris[2 * f], end = k + mesh.faceTris[2 * f + 1]; k < end; k += 3) volumes[s] += dot(at(k), cross(at(k + 1), at(k + 2)));
  });
  return new Set([...shell.keys()].filter((f) => volumes[shell[f]] < 0));
}

/** How far a face reaches along the axis and away from it. */
function reachOf(mesh, { p, dir }, face) {
  const P = mesh.positions,
    start = mesh.faceTris[2 * face],
    out = { lo: Infinity, hi: -Infinity, far: 0 };
  for (let k = start; k < start + mesh.faceTris[2 * face + 1]; k++) {
    const v = mesh.indices[k] * 3,
      q = [P[v] - p[0], P[v + 1] - p[1], P[v + 2] - p[2]],
      t = dot(q, dir);
    out.lo = Math.min(out.lo, t);
    out.hi = Math.max(out.hi, t);
    out.far = Math.max(out.far, len(sub(q, mul(dir, t))));
  }
  return out;
}

/** Whether a face lies wholly within `limit` of the axis. A plate's side is left at its first corner outside. */
function liesWithin(mesh, { p, dir }, face, limit) {
  const P = mesh.positions,
    start = mesh.faceTris[2 * face];
  for (let k = start; k < start + mesh.faceTris[2 * face + 1]; k++) {
    const v = mesh.indices[k] * 3,
      x = P[v] - p[0],
      y = P[v + 1] - p[1],
      z = P[v + 2] - p[2],
      t = x * dir[0] + y * dir[1] + z * dir[2];
    if (x * x + y * y + z * z - t * t > limit * limit) return false;
  }
  return true;
}

/** The share of a whole turn that these walls cover together, to a degree. */
function coverOf(mesh, { p, dir }, walls) {
  const x = unit(cross(dir, Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])),
    y = cross(dir, x),
    P = mesh.positions,
    seen = new Uint8Array(360);
  for (const f of walls) {
    const start = mesh.faceTris[2 * f];
    for (let k = start; k < start + mesh.faceTris[2 * f + 1]; k += 3) {
      const at = [0, 1, 2].map((j) => {
          const v = mesh.indices[k + j] * 3,
            q = [P[v] - p[0], P[v + 1] - p[1], P[v + 2] - p[2]];
          return (Math.atan2(dot(q, y), dot(q, x)) * 180) / Math.PI;
        }),
        turned = at.map((a) => a - 360 * Math.round((a - at[0]) / 360)), // all within half a turn of the first
        hi = Math.max(...turned);
      for (let a = Math.ceil(Math.min(...turned) - 0.5); a + 0.5 <= hi + 1e-3; a++) seen[((a % 360) + 360) % 360] = 1;
    }
  }
  return seen.reduce((n, s) => n + s, 0) / 360;
}

/** Joins the items that `same` says belong together, also through others. */
function joined(items, same) {
  const sets = [];
  for (const item of items) {
    const mine = sets.filter((s) => s.some((o) => same(o, item)));
    for (const s of mine) sets.splice(sets.indexOf(s), 1);
    sets.push([...mine.flat(), item]);
  }
  return sets;
}

function holesOnLine(mesh, pd, beside, line) {
  const { p, dir } = line,
    reaches = new Map(),
    reach = (f) => reaches.get(f) ?? (reaches.set(f, reachOf(mesh, line, f)), reaches.get(f)),
    /** An edge that goes round this axis: where one step of a hole meets the next. */
    round = (e) => !!e.circle && Math.abs(dot(e.circle.n, dir)) > PARALLEL && offLine(p, dir, e.circle.c) < AXIS_TOL;

  // The kernel may have a bore in several faces (halves, or cut in two by a keyway).
  let bores = joined(
    line.walls.map((face) => ({ face, r: mesh.faces[face].cyl.r, ...reach(face) })),
    (a, b) => Math.abs(a.r - b.r) < RADIUS_TOL && (Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) > 1e-6 || beside[a.face].some((n) => n.face === b.face))
  ).map((set) => ({ r: set[0].r, lo: Math.min(...set.map((s) => s.lo)), hi: Math.max(...set.map((s) => s.hi)), walls: set.map((s) => s.face) }));
  bores = bores.filter((b) => b.hi - b.lo > 1e-4 && coverOf(mesh, line, b.walls) >= MIN_COVER - 1e-9).sort((a, b) => a.r - b.r);
  // The roots of a modelled thread are a wider cylinder at the same height as its crests: one hole, by its crests.
  // Much wider at the same height is another thing, as the recess round the hub of a wheel.
  const kept = [];
  for (const b of bores) {
    const inner = kept.find((k) => Math.min(k.hi, b.hi) - Math.max(k.lo, b.lo) > (b.hi - b.lo) / 2);
    if (inner) {
      if (b.r <= inner.r * MAX_ROOTS && facesAxis(mesh, pd, line, b, inner.r)) inner.walls.push(...b.walls);
    }
    else if (hollow(mesh, pd, line, b)) kept.push(b);
  }

  /** The faces that a step goes over on its way to the next: its ledge, a cone, a rounded edge. */
  const ledges = (bore) => {
    const seen = new Set(bore.walls);
    let next = [...bore.walls];
    for (let hop = 0; hop < 3; hop++) {
      next = next.flatMap((f) =>
        beside[f].flatMap(({ face, edge }) => {
          if (seen.has(face) || !round(edge) || mesh.faces[face].kind === 'cylinder') return [];
          seen.add(face);
          return [face];
        })
      );
    }
    return seen;
  };
  const over = new Map(kept.map((b) => [b, ledges(b)])),
    meets = (a, b) => [...over.get(a)].some((f) => beside[f].some((n) => b.walls.includes(n.face) && round(n.edge)));
  return joined(kept, (a, b) => meets(a, b) || meets(b, a)).flatMap((steps) => {
    const hole = describeHole(mesh, pd, beside, line, steps.sort((a, b) => a.lo - b.lo), { reach, round });
    return hole ? [hole] : [];
  });
}

/** Whether a wall has nothing inside it: the outer wall of a ring groove goes round a core, or round another hole. */
function hollow(mesh, pd, { p, dir }, { r, lo, hi }) {
  const x = unit(cross(dir, Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])),
    y = cross(dir, x);
  let clear = 0,
    asked = 0;
  for (const share of [0.21, 0.52, 0.83])
    for (let i = 0; i < 12; i++) {
      const a = ((i + 0.23) * Math.PI) / 6,
        d = add(mul(x, Math.cos(a)), mul(y, Math.sin(a))),
        hit = pickFace(mesh, pd, { o: add(p, mul(dir, lo + (hi - lo) * share)), d }, r * 1.1);
      asked++;
      if (!hit || (hit.t >= r * 0.9 - 0.03 && dot(normalOf(mesh, hit.tri), d) < 0)) clear++;
    }
  return clear > asked / 2;
}
/** Whether a wall looks in on the bore of radius `inner`, as the roots of a thread do; a groove round the bore looks at the ring between. */
function facesAxis(mesh, pd, { p, dir }, { r, walls }, inner) {
  let free = 0,
    asked = 0;
  for (const f of walls) {
    const n = mesh.faceTris[2 * f + 1] / 3,
      step = Math.max(1, Math.floor(n / 24));
    for (let i = 0; i < n; i += step) {
      const c = mul([0, 1, 2].reduce((sum, j) => {
          const v = mesh.indices[mesh.faceTris[2 * f] + 3 * i + j] * 3;
          return add(sum, [mesh.positions[v], mesh.positions[v + 1], mesh.positions[v + 2]]);
        }, [0, 0, 0]), 1 / 3),
        q = sub(c, p),
        out = sub(q, mul(dir, dot(q, dir))),
        far = len(out),
        d = mul(out, -1 / far),
        off = Math.min(0.01, (r - inner) / 10); // clear of the wall itself
      asked++;
      if (!pickFace(mesh, pd, { o: add(c, mul(d, off)), d }, Math.max(0, far - off - 0.9 * inner))) free++;
    }
  }
  return free > asked / 2;
}
/**
 * Whether what lies past the rim of a cone or a rounded edge is a chamber's wall, not the outside. Read beside the rim:
 * a ball as a whole looks the other way than the place on it where a hole opens.
 */
function shuts(mesh, pd, { p, dir }, side, { face, edge }) {
  const first = mesh.faceTris[2 * face] / 3,
    lookOf = (tri) => dot(unit(normalOf(mesh, tri)), dir) * side;
  if (mesh.faces[face].plane) return lookOf(first) < -1e-3;
  const { c, r } = edge.circle,
    rim = dot(sub(c, p), dir) * side;
  let looks = 0,
    rises = false; // away from the axis it goes on the way the opening goes: a dish, or the wall of a hollow
  for (let tri = first; tri < first + mesh.faceTris[2 * face + 1] / 3; tri++) {
    const at = [0, 1, 2].map((j) => {
      const v = mesh.indices[3 * tri + j] * 3,
        q = sub([mesh.positions[v], mesh.positions[v + 1], mesh.positions[v + 2]], p),
        t = dot(q, dir);
      return { up: t * side - rim, far: len(sub(q, mul(dir, t))) };
    });
    if (!at.some((v) => Math.abs(v.up) < 1e-3 && Math.abs(v.far - r) < 1e-3)) continue;
    looks += lookOf(tri);
    if (at.some((v) => v.up > 1e-3 && v.far > r + 1e-3)) rises = true;
  }
  return looks < -1e-3 || (rises && !!pickFace(mesh, pd, { o: c, d: mul(dir, side) }));
}
function normalOf(mesh, tri) {
  const at = [0, 1, 2].map((j) => {
    const v = mesh.indices[3 * tri + j] * 3;
    return [mesh.positions[v], mesh.positions[v + 1], mesh.positions[v + 2]];
  });
  return cross(sub(at[1], at[0]), sub(at[2], at[0]));
}

/** Whether a hole ends in material past the end of `bore` on `side` (1 or -1): null when open, else where its floor is. */
function floorOf(mesh, pd, beside, line, bore, side) {
  const { p, dir } = line;
  // what closes the bore: faces that hang together with it and lie wholly within its width, and the flat ones beside
  // these however wide they are (a floor goes on into a keyway): one that is open there has its opening ahead instead
  const caps = new Set(),
    next = [...bore.walls],
    end = side > 0 ? bore.hi : bore.lo,
    // A flat floor looks back up the bore, from beyond the middle. The outside that a bore opens on does not, and no
    // ray is spent on it: a plate with many holes has many triangles.
    closes = (face) => {
      const tri = mesh.faceTris[2 * face] / 3,
        n = unit(normalOf(mesh, tri)),
        v = mesh.indices[3 * tri] * 3,
        slope = dot(n, dir);
      return slope * side < -1e-6 && (dot(n, sub([mesh.positions[v], mesh.positions[v + 1], mesh.positions[v + 2]], p)) / slope - (bore.lo + bore.hi) / 2) * side > 0;
    };
  while (next.length)
    for (const { face } of beside[next.pop()]) {
      if (caps.has(face) || bore.walls.includes(face) || mesh.faces[face].cyl?.convex) continue; // a pin across the bore is no floor
      const within = liesWithin(mesh, line, face, bore.r * 1.001 + 0.01);
      if (mesh.faces[face].plane ? !closes(face) : !within) continue;
      caps.add(face);
      if (within) next.push(face);
    }
  if (!caps.size) return null;
  const x = unit(cross(dir, Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])),
    y = cross(dir, x),
    /** What closes it, seen from a height in the bore. */
    seenFrom = (height) =>
      [0.04, 0.5, 0.5, 0.5].flatMap((share, i) => {
        const a = 0.37 + (i * 2 * Math.PI) / 3,
          o = add(add(p, mul(dir, height)), mul(add(mul(x, Math.cos(a)), mul(y, Math.sin(a))), bore.r * share)),
          hit = pickFace(mesh, pd, { o, d: mul(dir, side) });
        return hit && caps.has(hit.face) ? [hit] : [];
      }),
    // from near the end too: a pin may stand in the way of the middle
    hits = [(bore.lo + bore.hi) / 2, end - side * 0.05 * (bore.hi - bore.lo)].map(seenFrom).sort((a, b) => b.length - a.length)[0];
  if (hits.length < 2) return null;
  // a flat floor is where the hole ends, also past a rounded corner; the point of a drill is not counted
  const flat = hits.find((h) => mesh.faces[h.face].plane && Math.abs(dot(mesh.faces[h.face].plane.n, dir)) > PARALLEL);
  return flat ? dot(sub(flat.point, p), dir) : end;
}

/** The cone or rounded edge that widens a bore at its open end: how far it goes and how wide it gets. A hollow it opens into is none. */
function mouthOf(mesh, pd, beside, line, bore, side, { reach, round }) {
  const end = side > 0 ? bore.hi : bore.lo;
  let mouth = null;
  for (const w of bore.walls)
    for (const { face, edge } of beside[w]) {
      if (!round(edge) || ['plane', 'cylinder', 'sphere'].includes(mesh.faces[face].kind)) continue;
      const at = reach(face),
        out = side > 0 ? at.hi : at.lo,
        begins = side > 0 ? at.lo : at.hi;
      if ((out - end) * side < 1e-4 || (begins - end) * side < -1e-3|| at.far <= bore.r) continue;
      const cone = mesh.faces[face].kind === 'cone';
      if (!cone && at.far > 3 * bore.r) continue; // no edge is rounded that much
      if (beside[face].some((n) => !bore.walls.includes(n.face) && round(n.edge) && shuts(mesh, pd, line, side, n))) continue;
      if (!mouth || (out - mouth.to) * side > 0) mouth = { to: out, r: at.far, cone, face };
    }
  return mouth;
}

function describeHole(mesh, pd, beside, line, steps, tools) {
  const first = steps[0],
    last = steps.at(-1),
    floors = [floorOf(mesh, pd, beside, line, first, -1), floorOf(mesh, pd, beside, line, last, 1)];
  if (floors[0] !== null && floors[1] !== null) return null; // a hollow inside the solid
  const mouths = [floors[0] === null ? mouthOf(mesh, pd, beside, line, first, -1, tools) : null, floors[1] === null ? mouthOf(mesh, pd, beside, line, last, 1, tools) : null],
    t0 = floors[0] ?? mouths[0]?.to ?? first.lo,
    t1 = floors[1] ?? mouths[1]?.to ?? last.hi,
    through = floors[0] === null && floors[1] === null,
    sink = (m, bore) => (m?.cone && m.r >= bore.r * MIN_COUNTERSINK ? m : null),
    sinks = [sink(mouths[0], first), sink(mouths[1], last)],
    r = Math.min(...steps.map((s) => s.r)),
    /** How wide it opens at an end, to tell which end it is made from. */
    wide = [sinks[0]?.r ?? first.r, sinks[1]?.r ?? last.r],
    // +1: made from the low end, along the axis; -1: from the high end; 0: the ends are alike
    entry = !through ? (floors[1] !== null ? 1 : -1) : Math.abs(wide[0] - wide[1]) < RADIUS_TOL ? 0 : wide[0] > wide[1] ? 1 : -1,
    // The cone or the rounding between two steps goes with the narrower one, whichever way round the hole is: the wider
    // one is as deep as its own wall, and that is what a screw head has.
    meet = steps.slice(1).map((s, i) => (steps[i].r > s.r ? steps[i].hi : s.lo)),
    parts = steps.map((s, i) => ({ r: s.r, lo: i ? meet[i - 1] : t0, hi: meet[i] ?? t1 })),
    merged = parts.reduce((all, s) => (all.length && Math.abs(all.at(-1).r - s.r) < RADIUS_TOL ? ((all.at(-1).hi = s.hi), all) : [...all, { ...s }]), []);
  return {
    p: line.p,
    dir: line.dir,
    t0,
    t1,
    r,
    through,
    entry,
    steps: merged,
    sinks: sinks.map((s, i) => s && { r: s.r, depth: Math.abs(s.to - (i ? last.hi : first.lo)) }),
    walls: [...new Set(steps.flatMap((s) => s.walls))].sort((a, b) => a - b),
    mouths: sinks.flatMap((s) => (s ? [s.face] : [])),
  };
}

// ------------------------------------------------------------------ the visible solids, in space
const tidy = (v, digits = 4) => (Array.isArray(v) ? v.map((x) => tidy(x, digits)) : +(+v).toFixed(digits) + 0);
const mm = (v) => fmt(v, 2);

/** 'X', 'Y' or 'Z', else the direction as a vector. */
export function axisLabel(dir) {
  const d = canonical(dir),
    i = d.findIndex((v) => v > 0.999999);
  return i >= 0 ? 'XYZ'[i] : `(${d.map((v) => fmt(v, 3)).join(', ')})`;
}

const TYPES = { through: 'Through', blind: 'Blind', counterbore: 'Counterbore', stepped: 'Stepped', countersink: 'Countersink' };

/** What kind of hole, in words: "Through", "Counterbore Ø 6.5 × 3.4 · Through". */
export function typeText(h) {
  const base = h.through ? TYPES.through : TYPES.blind;
  if (h.type === 'counterbore') return `Counterbore Ø ${mm(h.steps[0].diameter)} × ${mm(h.steps[0].depth)} · ${base}`;
  if (h.type === 'countersink') return `Countersink Ø ${mm(h.countersink.diameter)} · ${base}`;
  if (h.type === 'stepped') return `Stepped Ø ${h.steps.map((s) => mm(s.diameter)).join(' / ')} · ${base}`;
  return base;
}
export const sizeText = (h) => (h.depth === null ? `Ø ${mm(h.diameter)} mm` : `Ø ${mm(h.diameter)} × ${mm(h.depth)} mm`);
/** "Ø 3.2 × 8 mm · Through · ~M3 clearance" */
export const holeText = (h) => [sizeText(h), typeText(h), h.reference?.text].filter(Boolean).join(' · ');
export const placeText = (h) => `along ${h.axis} at (${h.center.map(mm).join(', ')})`;

/**
 * Lists the cylindrical holes of `solids` (as they stand: { id, part, mesh, matrix }).
 * @returns {{ holes: object[], groups: object[], solids: number }}  lengths in mm. A hole has its diameter (that of
 *   its narrowest step), its whole depth without the point of a drill, `center` halfway down its axis, `entry` where
 *   it opens, `direction` into it, and `steps` from there when there are several. `local` is the axis in the solid's
 *   own frame and `faces` its walls, for the view.
 */
export function analyzeHoles(solids, { partName = (id) => id } = {}) {
  const holes = [];
  let count = 0;
  for (const b of solids ?? []) {
    if (!b?.mesh?.positions?.length || !b.mesh.faces) continue;
    count++;
    const m = b.matrix ?? Mat.IDENTITY,
      own = holesOf(b.mesh).map((h) => {
        const along = Mat.dir(m, h.dir),
          // ends alike: from above, or from the side the axis points to
          down = h.entry || (dot(along, canonical(along)) > 0 ? -1 : 1),
          at = (t) => add(h.p, mul(h.dir, t)),
          a = at(down > 0 ? h.t0 : h.t1),
          z = at(down > 0 ? h.t1 : h.t0),
          steps = (down > 0 ? h.steps : [...h.steps].reverse()).map((s) => ({ diameter: tidy(2 * s.r), depth: tidy(s.hi - s.lo) })),
          sink = h.sinks[down > 0 ? 0 : 1],
          direction = mul(along, down),
          counterbore = steps.length === 2 && steps[0].diameter > steps[1].diameter && steps[0].diameter <= MAX_COUNTERBORE * steps[1].diameter,
          type = counterbore ? 'counterbore' : steps.length > 1 ? 'stepped' : sink ? 'countersink' : h.through ? 'through' : 'blind',
          diameter = tidy(2 * h.r);
        return {
          id: `${b.id}/${h.walls[0]}`,
          body: b.id,
          part: b.part,
          name: partName(b.part),
          type,
          through: h.through,
          diameter,
          depth: tidy(h.t1 - h.t0),
          axis: axisLabel(along),
          direction: tidy(direction, 6),
          center: tidy(Mat.point(m, at((h.t0 + h.t1) / 2))),
          entry: tidy(Mat.point(m, a)),
          steps,
          ...(sink ? { countersink: { diameter: tidy(2 * sink.r), depth: tidy(sink.depth) } } : {}),
          reference: isoReference(diameter, counterbore ? steps[0] : null),
          faces: h.walls,
          local: { a, b: z, r: Math.max(...h.steps.map((s) => s.r)) },
          marked: [...h.walls, ...h.mouths],
        };
      });
    own.sort((x, y) => x.diameter - y.diameter || y.center[2] - x.center[2] || x.center[1] - y.center[1] || x.center[0] - y.center[0]);
    holes.push(...own);
  }
  return { holes, groups: groupHoles(holes), solids: count };
}

const tidySizes = ({ diameter, depth }) => ({ diameter: tidy(diameter, 2), depth: tidy(depth, 2) });
/** Holes made the same way, smallest first. Through holes of different length are one group: a depth they do not share is null.
 *  Its lengths are to 0.01 mm, which is what its holes have in common. */
export function groupHoles(holes) {
  const groups = new Map();
  for (const h of holes) {
    const key = [
      mm(h.diameter),
      h.type,
      h.through ? 'through' : mm(h.depth),
      ...(h.steps.length > 1 ? h.steps.slice(0, h.through ? -1 : undefined).map((s) => `${mm(s.diameter)}x${mm(s.depth)}`) : []),
      h.steps.length > 1 ? mm(h.steps.at(-1).diameter) : '',
      h.countersink ? `${mm(h.countersink.diameter)}x${mm(h.countersink.depth)}` : '',
    ].join('|');
    if (!groups.has(key)) groups.set(key, {
        ...h,
        diameter: tidy(h.diameter, 2),
        depth: tidy(h.depth, 2),
        steps: h.steps.map((s) => tidySizes(s)),
        ...(h.countersink ? { countersink: tidySizes(h.countersink) } : {}),
        key,
        count: 0,
        holes: [],
      });
    const g = groups.get(key);
    g.count++;
    g.holes.push(h.id);
    if (g.depth !== null && mm(g.depth) !== mm(h.depth)) g.depth = null;
    g.steps.forEach((s, i) => {
      if (s.depth !== null && mm(s.depth) !== mm(h.steps[i].depth)) s.depth = null;
    });
  }
  return [...groups.values()]
    .map(({ key, count, holes: ids, type, through, diameter, depth, steps, countersink, reference }) => {
      const g = { key, count, type, through, diameter, depth, steps, ...(countersink ? { countersink } : {}), reference, holes: ids };
      return { ...g, text: `${count}× ${sizeText(g)} ${typeText(g)}` };
    })
    .sort((a, b) => a.diameter - b.diameter || b.count - a.count);
}

/** What to frame for a hole whose axis goes from `a` to `b` in space: the hole with some of the part round it. */
export function holeFocusBox(a, b, r) {
  const room = Math.max(2, 2.2 * r);
  return [[0, 1, 2].map((i) => Math.min(a[i], b[i]) - room), [0, 1, 2].map((i) => Math.max(a[i], b[i]) + room)];
}

/** One row for each hole. */
export function holesCSV({ holes }) {
  const rows = [['Hole', 'Part ID', 'Part', 'Type', 'Ends', 'Diameter (mm)', 'Depth (mm)', 'Head diameter (mm)', 'Head depth (mm)', 'Axis', 'X (mm)', 'Y (mm)', 'Z (mm)', 'Reference']];
  holes.forEach((h, i) => {
    const head = h.countersink && h.type === 'countersink' ? h.countersink : h.steps.length > 1 ? h.steps[0] : null;
    rows.push([i + 1, h.part, h.name, TYPES[h.type], h.through ? TYPES.through : TYPES.blind, h.diameter, h.depth, head?.diameter ?? '', head?.depth ?? '', h.axis, ...h.center, h.reference?.text ?? '']);
  });
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
