// STL has no units or topology. Keep the file coordinates in mm, match shared edges and check the
// complete surface before asking OCCT for faces. Its reader accepts open and even partial files.
import { FeatureError } from '../core/errors.js';
import { STL_BYTES, STL_TRIANGLES, STL_LIMIT } from '../core/stl.js';
import { sub, cross, dot, len, unit } from '../core/vec.js';
import { LIN } from '../core/tol.js';
import { triangleDistance } from '../view/clearance.js';

function reject(message = 'This STL file is incomplete or unreadable. Give a complete ASCII or binary STL file.') {
  throw new FeatureError('import-unreadable', message);
}
const open = () => reject('The STL mesh is open or non-manifold. Repair it so every edge belongs to exactly two triangles.');
const crossing = () => reject('The STL mesh intersects or touches itself. Separate the surfaces and try again.');

function read(bytes) {
  if (bytes.length > STL_BYTES) reject(STL_LIMIT);
  const triangles = [], view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length),
    count = bytes.length >= 84 ? view.getUint32(80, true) : 0;
  // Even a binary header may start with "solid". Allow a final newline after the records.
  const end = 84 + 50 * count;
  if (bytes.length === end || (bytes.at(-1) === 10 &&
      (bytes.length === end + 1 || (bytes.length === end + 2 && bytes[end] === 13)))) {
    if (count > STL_TRIANGLES) reject(STL_LIMIT);
    for (let i = 0; i < count; i++) {
      // Normals are advisory and can even be NaN at a pole. Use just the three vertices.
      const numbers = Array.from({ length: 9 }, (_, j) => view.getFloat32(96 + 50 * i + 4 * j, true));
      if (!numbers.every(Number.isFinite)) reject('The binary STL contains a non-finite number.');
      triangles.push(numbers);
    }
  } else {
    const text = new TextDecoder().decode(bytes);
    if (!/^\s*solid\b/i.test(text)) {
      if (count > STL_TRIANGLES && bytes.length >= 84 + 50 * STL_TRIANGLES) reject(STL_LIMIT);
      reject();
    }
    // Read a token at a time. Only solid and endsolid have free text (the rest of that line).
    const token = /\s*(\S+)/y;
    const word = () => token.exec(text)?.[1].toLowerCase();
    const expect = (s) => { if (word() !== s) reject(); };
    const number = (normal = false) => {
      const s = word();
      if (normal && s === 'nan') return;
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/.test(s) || !Number.isFinite(+s)) reject();
      return +s;
    };
    const lineEnd = () => {
      while (token.lastIndex < text.length && !/[\r\n]/.test(text[token.lastIndex])) token.lastIndex++;
    };
    for (let w = word(); w; w = word()) {
      if (w !== 'solid') reject();
      lineEnd();
      const start = triangles.length;
      while ((w = word()) === 'facet') {
        if (triangles.length >= STL_TRIANGLES) reject(STL_LIMIT);
        expect('normal');
        number(true); number(true); number(true); // winding comes from the vertices
        expect('outer'); expect('loop');
        const t = [];
        for (let i = 0; i < 3; i++) {
          expect('vertex');
          t.push(number(), number(), number());
        }
        expect('endloop'); expect('endfacet');
        triangles.push(t);
      }
      if (w !== 'endsolid') reject();
      if (start === triangles.length) reject('The STL contains an empty solid.');
      lineEnd();
    }
  }
  if (!triangles.length) reject('The STL file contains no triangles.');
  return triangles;
}

// A point contact between two separate fans of triangles is not a manifold vertex, even if each
// edge belongs to two faces. Walk the triangles around each vertex through their common edges.
function checkFans(points) {
  for (const p of points) {
    const seen = new Set([p.faces[0]]);
    for (const f of seen)
      for (const { other } of f.adj) if (other.v.includes(p)) seen.add(other);
    if (seen.size !== p.faces.length) open();
  }
}

function checkCrossings(faces) {
  const oppositeTouches = (f, p, other) => {
    const i = f.v.indexOf(p), a = f.v[(i+1)%3].xyz, b = f.v[(i+2)%3].xyz;
    // Many triangles in a cap can meet at the centre. Most opposite edges are far apart.
    for (let d = 0; d < 3; d++) {
      if (Math.max(a[d], b[d]) + LIN < other.min[d] || other.max[d] + LIN < Math.min(a[d], b[d])) return false;
    }
    return triangleDistance([...a, ...b, ...a], other.xyz).distance < LIN;
  };
  const sorted = faces.slice().sort((a, b) => a.min[0] - b.min[0]);
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      if (b.min[0] > a.max[0] + LIN) break;
      if (a.max[1] + LIN < b.min[1] || b.max[1] + LIN < a.min[1] ||
          a.max[2] + LIN < b.min[2] || b.max[2] + LIN < a.min[2]) continue;
      const shared = a.v.filter(p => b.v.includes(p));
      if (!shared.length) {
        if (triangleDistance(a.xyz, b.xyz).distance < LIN) crossing();
      } else if (shared.length === 1) {
        // With one common point, further intersection must reach an edge opposite that point.
        if (oppositeTouches(a, shared[0], b) || oppositeTouches(b, shared[0], a)) crossing();
      } else if (shared.length === 3 || (dot(a.n, b.n) < 0 && len(cross(a.n, b.n)) < 1e-10)) crossing();
    }
  }
}

// Half the solid angle at a point on another shell sums to ±2π inside, zero outside. This also handles
// concave shells and a piece sitting in a through-hole, where bounding boxes alone are ambiguous.
function inside(point, shell) {
  let sum = 0;
  for (const f of shell.faces) {
    const [a, b, c] = f.v.map(p => unit(sub(p.xyz, point)));
    sum += Math.atan2(dot(a, cross(b, c)), 1 + dot(a, b) + dot(b, c) + dot(c, a));
  }
  return Math.abs(sum) > Math.PI;
}

/** One group per solid, its outside followed by its cavity shells. All faces have consistent winding. */
export function stlShells(bytes) {
  const points = new Map(), edges = new Map();
  function point(xyz) {
    if (xyz.some(x => Math.abs(x) > 1e6)) reject('STL coordinates must be within 1 000 000 mm of the origin.');
    // Exported seams can differ from zero by just the rounding of a sine.
    const key = xyz.map(x => Math.round(x / LIN)).join(',');
    if (!points.has(key)) points.set(key, { id: points.size, xyz, faces: [] });
    return points.get(key);
  }
  const faces = [], collapsed = [];
  const edgeKey = (a, b) => Math.min(a, b) + '/' + Math.max(a, b);
  for (const t of read(bytes)) {
    const v = [0, 3, 6].map(i => point(t.slice(i, i + 3))), distinct = [...new Set(v)];
    // OCCT writes a repeated corner at the poles of a sphere. It contributes no area.
    // Ignore such a record only if its remaining segment is an edge of the closed mesh.
    if (distinct.length === 2) {
      collapsed.push(edgeKey(distinct[0].id, distinct[1].id));
      continue;
    }
    const f = { v, adj: [], xyz: v.flatMap(p => p.xyz), min: [], max: [] };
    const [a, b, c] = v.map(p => p.xyz), n = cross(sub(b, a), sub(c, a));
    if (len(n) <= LIN * Math.max(len(sub(b, a)), len(sub(c, a)), len(sub(c, b))))
      reject('The STL contains a degenerate triangle. Remove zero-area or very thin faces.');
    f.n = unit(n);
    for (let i = 0; i < 3; i++) {
      f.min.push(Math.min(a[i], b[i], c[i]));
      f.max.push(Math.max(a[i], b[i], c[i]));
      v[i].faces.push(f);
      const u = v[i].id, w = v[(i + 1) % 3].id, key = edgeKey(u, w);
      if (!edges.has(key)) edges.set(key, { f, u });
      else {
        const first = edges.get(key);
        if (!first) open();
        const flip = u === first.u;
        first.f.adj.push({ other: f, flip });
        f.adj.push({ other: first.f, flip });
        edges.set(key, null);
      }
    }
    faces.push(f);
  }
  if (collapsed.some(k => !edges.has(k))) reject('The STL contains a degenerate triangle outside the mesh.');
  if (faces.some(f => f.adj.length !== 3)) open();
  checkFans(points.values());

  const shells = [];
  for (const first of faces) {
    if (first.flip !== undefined) continue;
    const shell = { faces: [first], volume: 0 }, origin = first.v[0].xyz;
    first.flip = false;
    for (const f of shell.faces) {
      for (const { other, flip } of f.adj) {
        const reverse = f.flip !== flip;
        if (other.flip === undefined) {
          other.flip = reverse;
          shell.faces.push(other);
        } else if (other.flip !== reverse) open();
      }
      if (f.flip) {
        f.v.reverse();
        f.n = f.n.map(x => -x);
      }
      const [a, b, c] = f.v.map(p => sub(p.xyz, origin));
      shell.volume += dot(a, cross(b, c)) / 6;
    }
    if (Math.abs(shell.volume) < 1e-9) reject('An STL shell encloses no volume.');
    if (shell.volume < 0) for (const f of shell.faces) f.v.reverse();
    shell.volume = Math.abs(shell.volume);
    shells.push(shell);
  }
  checkCrossings(faces);
  for (const s of shells) {
    const containers = shells.filter(t => s !== t && t.volume > s.volume && inside(s.faces[0].v[0].xyz, t));
    s.parent = containers.sort((a, b) => a.volume - b.volume)[0];
    s.cavity = containers.length % 2 === 1;
  }
  return shells.filter(s => !s.cavity).map(s => [s, ...shells.filter(t => t.parent === s && t.cavity)]);
}
