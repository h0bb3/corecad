// Looking inside: the model cut open along a plane square to an axis. It changes what is drawn and
// what can be pointed at, never the model. Pure: numbers in, numbers out.
import { dot } from './camera-math.js';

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
  if (!(plane in SECTION_PLANES)) throw Error('"plane" is "XY", "XZ" or "YZ".');
  if (!Number.isFinite(s.at)) throw Error('"at" is a number of millimetres along the axis of the plane.');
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
 * @returns {Float32Array}
 */
export function cutOutline(mesh, half) {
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
    const v = [I[k] * 3, I[k + 1] * 3, I[k + 2] * 3],
      s = v.map(side),
      above = s.filter((x) => x > 0).length,
      below = s.filter((x) => x < 0).length;
    if (above && below) {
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
      // up to the plane from the half that stays, and no further: its side in the plane
      for (let a = 0; a < 3; a++) {
        const b = (a + 1) % 3;
        if (s[a] === 0 && s[b] === 0) {
          put(v[a]);
          put(v[b]);
        }
      }
    } else if (!above && !below) {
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
  return new Float32Array(out);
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
