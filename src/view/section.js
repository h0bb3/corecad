// Looking inside: the model cut open along a plane square to an axis. It changes what is drawn and
// what can be pointed at, never the model. Pure: numbers in, numbers out.
import { dot } from './camera-math.js';
import * as Mat from '../core/mat.js';
import { distance, loopArea, pieceMid, pieceSweep, pointInLoop, TAU } from '../sketch/geom2d.js';
import { contoursBounds, simplifyChain } from '../export2d.js';

/** The planes a section can lie along, with the axis each is square to (0 x, 1 y, 2 z). */
export const SECTION_PLANES = { XY: 2, XZ: 1, YZ: 0 };
const AXES = 'xyz';
const tidy = (v) => Math.round(v * 1000) / 1000;

/**
 * A section as it is given: { plane: 'XY' | 'XZ' | 'YZ', at: number, flip: boolean }.
 * `at` is where the plane is along its axis (z for XY). Without `flip` what lies beyond it (above
 * z = at) is taken away; with it, what lies before it.
 * @returns the section with its three members, or throws what is wrong with it
 */
export function checkSection(s) {
  const plane = typeof s?.plane === 'string' ? s.plane.toUpperCase() : s?.plane;
  if (typeof plane !== 'string' || !Object.hasOwn(SECTION_PLANES, plane)) throw Error('"plane" is "XY", "XZ" or "YZ".');
  if (!Number.isFinite(s.at) || !Number.isFinite(tidy(s.at))) throw Error('"at" is a number of millimetres along the axis of the plane.');
  if (s.flip !== undefined && typeof s.flip !== 'boolean') throw Error('"flip" must be true or false.');
  return { plane, at: tidy(s.at), flip: !!s.flip };
}

/** The axis a section's plane is square to: 'x', 'y' or 'z'. */
export const sectionAxis = (section) => AXES[SECTION_PLANES[section.plane]];

/** The half of space that stays: every point p with dot(n, p) <= d. */
export function halfSpace(section) {
  const n = [0, 0, 0];
  n[SECTION_PLANES[section.plane]] = section.flip ? -1 : 1;
  return { n, d: section.flip ? -section.at : section.at };
}

/** The section a half space is of (halfSpace, the other way round); null when its plane is not square to an axis. */
export function sectionOf(half) {
  const axis = half.n.findIndex((v) => Math.abs(Math.abs(v) - 1) < 1e-9);
  if (axis < 0 || half.n.some((v, i) => i !== axis && Math.abs(v) > 1e-9)) return null;
  const flip = half.n[axis] < 0;
  return { plane: Object.keys(SECTION_PLANES).find((p) => SECTION_PLANES[p] === axis), at: tidy(flip ? -half.d : half.d), flip };
}

/** A section in words, for a person and for an agent. */
export const sectionText = (section) =>
  `cut along ${section.plane} at ${sectionAxis(section)} = ${tidy(section.at)} mm: everything with ${sectionAxis(section)} ${section.flip ? 'below' : 'above'} that is taken away`;

/** The half space in the frame of something that stands at m (twelve numbers, row order; a rigid placement). */
export function halfSpaceIn(half, m) {
  if (!m) return half;
  // A point q of the frame is at R q + t: n.(R q + t) <= d is (R' n).q <= d - n.t.
  const n = half.n;
  return {
    n: [m[0] * n[0] + m[4] * n[1] + m[8] * n[2], m[1] * n[0] + m[5] * n[1] + m[9] * n[2], m[2] * n[0] + m[6] * n[1] + m[10] * n[2]],
    d: half.d - (n[0] * m[3] + n[1] * m[7] + n[2] * m[11]),
  };
}

/** The stretch of a ray (o + t d, t >= 0) that lies in the half that stays: [t0, t1], t1 maybe Infinity; null when none of it does. */
export function rayRange(half, ray) {
  const a = dot(half.n, ray.d),
    b = half.d - dot(half.n, ray.o); // stays where a t <= b
  if (Math.abs(a) < 1e-12) return b >= 0 ? [0, Infinity] : null;
  const t = b / a;
  if (a > 0) return t > 0 ? [0, t] : null;
  return [Math.max(0, t), Infinity];
}

/** In the plane of a half space: nearer to it than this (mm). A mesh's numbers are single floats, coarser far from the origin. */
const inPlane = (half) => 1e-6 * Math.max(10, Math.abs(half.d));

/**
 * Where the surface of a mesh meets the plane of a half space given in the mesh's own frame: the outline of the
 * cut, as line segments (six numbers each; a segment may be there twice).
 *
 * A surface that lies in the plane itself belongs to the solid under it (view/viewport.js, sharp): a face in the
 * plane stays when its solid lies in the half that stays, and goes with a solid that is taken away. So the outline
 * is: where a triangle goes through the plane; the side in the plane of a triangle that comes up to it from the
 * half that stays; and the rim of every face that lies in the plane and stays (it faces the half that is taken
 * away: triangles are wound so that they are seen anticlockwise from outside the solid). A solid that only
 * touches the plane from the half that is taken away leaves no line.
 * For measurement, pass an array to receive the index of the triangle behind each segment. Use the
 * boundary approached from the kept side only: no extra rims (e.g. the foot of a step in the plane).
 * @returns {Float32Array | number[]}
 */
export function cutOutline(mesh, half, triangles = null) {
  const P = mesh.positions,
    I = mesh.indices,
    [nx, ny, nz] = half.n,
    near = inPlane(half),
    out = [],
    rims = new Map(), // of the triangles that lie in the plane and stay: each side, and how many of them have it
    count = P.length / 3;
  const side = (v) => {
      const s = nx * P[v] + ny * P[v + 1] + nz * P[v + 2] - half.d;
      return Math.abs(s) <= near ? 0 : s;
    },
    put = (v) => out.push(P[v], P[v + 1], P[v + 2]);
  for (let k = 0; k < I.length; k += 3) {
    // Most triangles miss. Avoid building arrays for them on every step of a drag.
    const i0 = I[k] * 3, i1 = I[k + 1] * 3, i2 = I[k + 2] * 3,
      d0 = side(i0), d1 = side(i1), d2 = side(i2),
      above = d0 > 0 || d1 > 0 || d2 > 0,
      below = (d0 < 0) + (d1 < 0) + (d2 < 0);
    if (above ? !below : below > 1 || (triangles && !below)) continue;
    const v = [i0, i1, i2], s = [d0, d1, d2];
    if (above && below) {
      triangles?.push(k / 3);
      // through the plane: from where one side crosses it to where the other does, or to a corner that lies in it
      for (let a = 0; a < 3; a++) {
        const b = (a + 1) % 3;
        if (s[a] === 0) put(v[a]);
        else if (s[a] * s[b] < 0) {
          const t = s[a] / (s[a] - s[b]);
          out.push(P[v[a]] + (P[v[b]] - P[v[a]]) * t, P[v[a] + 1] + (P[v[b] + 1] - P[v[a] + 1]) * t, P[v[a] + 2] + (P[v[b] + 2] - P[v[a] + 2]) * t);
        }
      }
    } else if (!above && below === 1) {
      triangles?.push(k / 3);
      // up to the plane from the half that stays, and no further: its side in the plane
      for (let a = 0; a < 3; a++) {
        const b = (a + 1) % 3;
        if (s[a] === 0 && s[b] === 0) {
          put(v[a]);
          put(v[b]);
        }
      }
    } else if (!triangles && !above && !below) {
      // in the plane: of a face that stays when it faces what is taken away
      const [a, b, c] = v,
        ux = P[b] - P[a],
        uy = P[b + 1] - P[a + 1],
        uz = P[b + 2] - P[a + 2],
        wx = P[c] - P[a],
        wy = P[c + 1] - P[a + 1],
        wz = P[c + 2] - P[a + 2];
      if (nx * (uy * wz - uz * wy) + ny * (uz * wx - ux * wz) + nz * (ux * wy - uy * wx) <= 0) continue;
      for (let e = 0; e < 3; e++) {
        const p = I[k + e],
          q = I[k + ((e + 1) % 3)],
          key = Math.min(p, q) * count + Math.max(p, q),
          had = rims.get(key);
        if (had) had.n++;
        else rims.set(key, { p: p * 3, q: q * 3, n: 1 });
      }
    }
  }
  // a side that two triangles of such a face share is inside the face; one that only one has is on its rim
  for (const { p, q, n } of rims.values())
    if (n === 1) {
      put(p);
      put(q);
    }
  return triangles ? out : new Float32Array(out);
}

/**
 * The edges of a mesh that lie in the plane of a half space and are gone with their solid: every edge in the plane
 * that is not part of the outline of the cut (cutOutline has the ones that stay). They are not drawn, and cannot
 * be pointed at.
 * @returns {Set<number>} edge numbers, as mesh.edgeSegs has them
 */
export function edgesGone(mesh, half, outline = cutOutline(mesh, half)) {
  const L = mesh.edgeLines,
    S = mesh.edgeSegs,
    [nx, ny, nz] = half.n,
    near = inPlane(half),
    gone = new Set();
  for (let e = 0; e < S.length / 2; e++) {
    const start = S[2 * e] * 3,
      end = start + S[2 * e + 1] * 3;
    if (end - start < 6) continue; // a seam
    let flat = true;
    for (let i = start; i < end && flat; i += 3) flat = Math.abs(nx * L[i] + ny * L[i + 1] + nz * L[i + 2] - half.d) <= near;
    if (!flat) continue;
    // the middle of its first stretch: on the outline, or not
    const m = [(L[start] + L[start + 3]) / 2, (L[start + 1] + L[start + 4]) / 2, (L[start + 2] + L[start + 5]) / 2];
    let kept = false;
    for (let i = 0; i < outline.length && !kept; i += 6) {
      const a = [outline[i], outline[i + 1], outline[i + 2]],
        u = [outline[i + 3] - a[0], outline[i + 4] - a[1], outline[i + 5] - a[2]],
        w = [m[0] - a[0], m[1] - a[1], m[2] - a[2]],
        t = Math.min(1, Math.max(0, dot(w, u) / (dot(u, u) || 1)));
      kept = Math.hypot(w[0] - u[0] * t, w[1] - u[1] * t, w[2] - u[2] * t) < 1e-3;
    }
    if (!kept) gone.add(e);
  }
  return gone;
}

/** How far a set of boxes reaches along the axis of a plane: [lowest, highest], or null when there are none. */
export function reachAlong(plane, boxes) {
  const axis = SECTION_PLANES[plane];
  if (!boxes.length) return null;
  return [Math.min(...boxes.map((b) => b[0][axis])), Math.max(...boxes.map((b) => b[1][axis]))];
}

/** Through the middle when the plane alone is given, just as on opening Section. */
export function resolveSection(s, bodies) {
  if (s?.at !== undefined) return checkSection(s);
  const { plane } = checkSection({ ...s, at: 0 }),
    boxes = bodies.map((b) => (b.matrix ? Mat.box(b.matrix, b.bbox) : b.bbox)),
    reach = reachAlong(plane, boxes) ?? [0, 0];
  return checkSection({ ...s, at: Math.round((reach[0] + reach[1]) * 5) / 10 });
}

// Keep the source surfaces of a cut: a whole ring on a cylinder normal to the plane can be
// measured and exported as the true circle. Never fit a circle to an arbitrary polygon.
const byTriangle = new WeakMap();
function faceIndex(mesh) {
  if (!mesh.faces || !mesh.faceTris) return [];
  if (!byTriangle.has(mesh)) {
    const index = new Int32Array(mesh.indices.length / 3).fill(-1);
    for (let i = 0; i < mesh.faces.length; i++) {
      const first = mesh.faceTris[2 * i] / 3;
      index.fill(i, first, first + mesh.faceTris[2 * i + 1] / 3);
    }
    byTriangle.set(mesh, index);
  }
  return byTriangle.get(mesh);
}

// The display mesh allows 0.025 mm of sag (kernel/topo.js). Close to a tangent both
// intersections can be on the same side of the projected axis, or absent altogether.
const TANGENT_MARGIN = 0.03;
const cylinderDepth = (cyl, half) => cyl.r - Math.abs(dot(half.n, cyl.p) - half.d);

// One run on a cylindrical face between two planes. Its endpoints are shared with the
// adjoining lines, so correcting the mesh chord leaves the contour closed.
function cylinderPiece(cyl, project, half, points, i, end, before, after) {
  if (!before?.plane || !after?.plane) return null;
  const a = points[i], b = points[end], c = project(cyl.p), r = cyl.r,
    alignment = Math.abs(dot(half.n, cyl.dir)),
    adjacent = [before, after].map((f) => Math.abs(dot(f.plane.n, cyl.dir)));
  if (alignment > 1 - 1e-12 && adjacent.every((d) => d < 1e-10)) {
    // A transverse arc, e.g. a rounded corner. The mesh gives the direction, even for
    // arcs longer than half a turn. Require both ends on the kernel circle.
    const ra = distance(a, c), rb = distance(b, c);
    if (!ra || !rb || Math.max(Math.abs(ra - r), Math.abs(rb - r)) > 1e-6 * Math.max(1, r)) return null;
    let turn = 0;
    for (let j = i; j < end; j++) {
      const p = points[j], q = points[j + 1];
      turn += (p[0] - c[0]) * (q[1] - c[1]) - (p[1] - c[1]) * (q[0] - c[0]);
    }
    if (!turn) return null;
    for (let k = 0; k < 2; k++) {
      a[k] = c[k] + (a[k] - c[k]) * r / ra;
      b[k] = c[k] + (b[k] - c[k]) * r / rb;
    }
    return { kind: 'arc', a, b, c, r, ccw: turn > 0 };
  }
  if (alignment < 1e-10 && adjacent.every((d) => d > 1 - 1e-12)) {
    // A lengthwise cut between square ends. Even on a diameter the mesh line can lie too far in.
    const depth = cylinderDepth(cyl, half);
    if (depth < TANGENT_MARGIN) return null; // keep the distinct mesh edges, never snap both to one wall
    const q = project(cyl.p.map((x, j) => x + cyl.dir[j])),
      nx = c[1] - q[1], ny = q[0] - c[0],
      reach = Math.sqrt(depth * (2 * r - depth));
    for (const p of [a, b]) {
      const fromAxis = (p[0] - c[0]) * nx + (p[1] - c[1]) * ny,
        shift = Math.sign(fromAxis) * reach - fromAxis;
      p[0] += nx * shift;
      p[1] += ny * shift;
    }
    return { kind: 'line', a, b };
  }
  return null;
}

function ringOf(path, project, half) {
  const cylinder = path[0].face?.cyl, normal = half.n;
  if (cylinder && Math.abs(dot(normal, cylinder.dir)) > 1 - 1e-12) {
    const c = project(cylinder.p), r = cylinder.r;
    if (path.every(({ face }) => {
      const f = face?.cyl;
      return f === cylinder || (f && Math.abs(f.r - r) < 1e-7 && Math.abs(dot(normal, f.dir)) > 1 - 1e-12 && distance(project(f.p), c) < 1e-7);
    }) && pointInLoop(c, path.map(({ a, b }) => ({ kind: 'line', a: a.p, b: b.p })))) {
      return { pieces: [{ kind: 'circle', c, r }], area: Math.PI * r * r, length: TAU * r, approximate: false };
    }
  }
  // Start at a face boundary so each run is contiguous, including one across the seam.
  const start = path.findIndex((e, i) => e.face !== path.at(i - 1).face);
  if (start > 0) path = path.slice(start).concat(path.slice(0, start));
  const points = path.map(({ a }) => [...a.p]), chain = [];
  points.push(points[0]);
  let approximate = false;
  for (let i = 0; i < path.length;) {
    const face = path[i].face;
    let end = i + 1;
    while (end < path.length && path[end].face === face) end++;
    const piece = face?.cyl && cylinderPiece(face.cyl, project, half, points, i, end, path.at(i - 1).face, path[end % path.length].face);
    if (piece) chain.push(piece);
    else {
      if (face && !face.plane) approximate = true;
      for (let j = i; j < end; j++) chain.push({ kind: 'line', a: points[j], b: points[j + 1] });
    }
    i = end;
  }
  const pieces = simplifyChain(chain);
  return {
    pieces,
    area: Math.abs(loopArea(pieces)),
    length: pieces.reduce((n, p) => n + (p.kind === 'line' ? distance(p.a, p.b) : p.r * Math.abs(pieceSweep(p))), 0),
    approximate,
  };
}

/** Join the segments in linear time. Each solid is separate, even where two parts touch. */
function ringsOf({ mesh, matrix = Mat.IDENTITY }, own, u, v) {
  const triangles = [],
    outline = cutOutline(mesh, own, triangles),
    faces = faceIndex(mesh),
    project = (p) => {
      const world = matrix ? Mat.point(matrix, p) : p;
      return [world[u], world[v]];
    };
  // Each face has its own vertices. Weld across face seams, including a seam on a cylinder.
  const nodes = new Map(), tol = 1e-6;
  function vertex(i) {
    const p = project(outline.slice(i, i + 3)),
      x = Math.floor(p[0] / tol), y = Math.floor(p[1] / tol);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const node = nodes.get([x + dx, y + dy].join());
      if (node && Math.abs(node.p[0] - p[0]) <= tol && Math.abs(node.p[1] - p[1]) <= tol) return node;
    }
    const made = { p, edges: new Map() };
    nodes.set([x, y].join(), made);
    return made;
  }
  for (let i = 0; i < outline.length; i += 6) {
    const a = vertex(i), b = vertex(i + 3);
    if (a === b) continue;
    if (a.edges.has(b)) {
      // Two triangles on the kept side meet along the plane: a tangent edge, no material boundary.
      a.edges.delete(b);
      b.edges.delete(a);
    } else {
      const face = mesh.faces?.[faces[triangles[i / 6]]];
      a.edges.set(b, face);
      b.edges.set(a, face);
    }
  }
  // An open wire is never closed by guessing the missing edge, especially for a cutter.
  for (const n of nodes.values()) if (n.edges.size % 2) return null;
  const rings = [];
  for (let a of nodes.values()) {
    if (!a.edges.size) continue;
    const path = [], at = new Map();
    while (a.edges.size) {
      const [b, face] = a.edges.entries().next().value;
      a.edges.delete(b);
      b.edges.delete(a);
      at.set(a, path.length);
      path.push({ a, b, face });
      if (at.has(b)) {
        // A vertex visited twice closes a loop, even if another loop touches it there.
        const cycle = path.splice(at.get(b));
        for (const e of cycle) at.delete(e.a);
        const ring = ringOf(cycle, project, own);
        if (ring.area > tol * tol) rings.push(ring);
      }
      a = b;
    }
  }
  return rings;
}

/** Visible assembled solids, in the pose being inspected. Width and height follow the two
 * letters of the plane, independent of Flip. Sum material per solid, including islands inside
 * holes, and count every rim in the perimeter. The same contours go straight to export2d. */
export function analyzeSection(bodies, section) {
  const cut = checkSection(section), half = halfSpace(cut),
    [u, v] = [...cut.plane.toLowerCase()].map((a) => AXES.indexOf(a)),
    totals = () => ({ area_mm2: 0, perimeter_mm: 0, loops: 0, outer: 0, holes: 0 }),
    total = totals(), parts = new Map(), contours = [];
  let approximate = false, incomplete = false;
  for (const body of bodies) {
    const own = halfSpaceIn(half, body.matrix),
      rings = ringsOf(body, own, u, v);
    if (!rings) {
      incomplete = true;
      continue;
    }
    // A very thin sliver can miss all facets. Flag that uncertainty even without a segment.
    if (!approximate && body.mesh.faces?.some(({ cyl }) => {
      if (!cyl || Math.abs(dot(own.n, cyl.dir)) >= 1e-10) return false;
      const depth = cylinderDepth(cyl, own);
      return depth > 0 && depth < TANGENT_MARGIN;
    })) approximate = true;
    if (!rings.length) continue;
    if (!parts.has(body.part)) parts.set(body.part, { part: body.part, ...totals() });
    const row = parts.get(body.part);
    for (const ring of rings) {
      const sample = pieceMid(ring.pieces[0]);
      let depth = 0;
      for (const other of rings) if (other.area > ring.area && pointInLoop(sample, other.pieces)) depth++;
      const hole = depth % 2 === 1;
      contours.push({ role: hole ? 'hole' : 'outer', pieces: ring.pieces });
      approximate ||= ring.approximate;
      for (const t of [total, row]) {
        t.area_mm2 += hole ? -ring.area : ring.area;
        t.perimeter_mm += ring.length;
        t.loops++;
        if (hole) t.holes++;
        else t.outer++;
      }
    }
  }
  const bounds = contoursBounds(contours);
  return { ...total, width_mm: bounds?.width ?? 0, height_mm: bounds?.height ?? 0, approximate, incomplete, parts: [...parts.values()], contours };
}
