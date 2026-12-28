import { kernel, scope, hashOf, listToArray, errorText, isFatal } from './occ.js';
import { stlShells } from './stl.js';
import { FeatureError } from '../core/errors.js';
import { add, sub, mul, len, dot, unit } from '../core/vec.js';
import * as Mat from '../core/mat.js';
import { toWorld, canonicalFrame, toLocal } from '../core/plane.js';
import { angle, distance, mod, loopArea, pieceMid, polygonOf } from '../sketch/geom2d.js';
import { chainPieces } from '../export2d.js';
import { sortLabels } from '../doc/refs.js';
import { formatNumber } from '../core/num.js';

// Same order and first orientation as replicad's shape.faces / shape.edges. Its iterTopo
// compares each item with every previous one. On an STL those are thousands of faces and edges.
function subshapes(shape, kind) {
  const { OC, r } = kernel(), items = [], byHash = new Map(),
    types = OC.TopAbs_ShapeEnum,
    it = new OC.TopExp_Explorer(shape.wrapped, types['TopAbs_' + kind], types.TopAbs_SHAPE);
  const find = (raw) => byHash.get(hashOf(raw))?.find(i => items[i].wrapped.IsSame(raw)) ?? -1;
  try {
    for (; it.More(); it.Next()) {
      const raw = it.Current();
      try {
        if (find(raw) >= 0) continue;
        const hash = hashOf(raw);
        if (!byHash.has(hash)) byHash.set(hash, []);
        byHash.get(hash).push(items.length);
        items.push(r.cast(raw));
      } finally {
        raw.delete();
      }
    }
    return { items, find };
  } catch (e) {
    items.forEach(item => item.delete());
    throw e;
  } finally {
    it.delete();
  }
}

export function indexShape(shape) {
  const { items: faces, find } = subshapes(shape, 'FACE');
  return { faces, find };
}
export function dispose(body) {
  if (body.disposed) return;
  body.disposed = true;
  body.edgeTable?.forEach((e) => e.e.delete());
  body.faces.forEach((f) => f.delete());
  body.shape.delete();
}
export function isValid(shape) {
  const { OC } = kernel(),
    analyzer = new OC.BRepCheck_Analyzer(shape.wrapped, true, false, false);
  try {
    return analyzer.IsValid();
  } finally {
    analyzer.delete();
  }
}
export function countSolids(shape) {
  const solids = shape.solids;
  const n = solids.length;
  solids.forEach((s) => s.delete());
  return n;
}
export function bounds(shape) {
  const b = shape.boundingBox;
  try {
    return b.bounds;
  } finally {
    b.delete();
  }
}
export const volume = (shape) => kernel().r.measureVolume(shape);

function edgeLine(a, b) {
  const { OC, r } = kernel(),
    own = scope();
  try {
    const p = own(new OC.gp_Pnt(...a)),
      q = own(new OC.gp_Pnt(...b));
    return new r.Edge(own(new OC.BRepBuilderAPI_MakeEdge(p, q)).Edge());
  } finally {
    own.end();
  }
}
function edgeArc(a, m, b) {
  const { OC, r } = kernel(),
    own = scope();
  try {
    const pts = [a, m, b].map((p) => own(new OC.gp_Pnt(...p)));
    const curve = own(own(new OC.GC_MakeArcOfCircle(...pts)).Value());
    return new r.Edge(own(new OC.BRepBuilderAPI_MakeEdge(curve)).Edge());
  } finally {
    own.end();
  }
}
const reversed = (loop) =>
  loop
    .slice()
    .reverse()
    .map((p) => ({ ...p, a: p.b, b: p.a, ccw: p.kind === 'line' ? undefined : !p.ccw }));
/** A loop of a sketch as a wire in space, at `t` along the plane's normal: counter-clockwise about the normal
 *  when `positive`. `origins` is told which entity each edge is; `own` is given what must be deleted. */
function loopWire(frame, loop, positive, t, origins, own) {
  const { r } = kernel(),
    P = (p) => toWorld(frame, p, t),
    ordered = loopArea(loop) > 0 === positive ? loop : reversed(loop);
  const edges = ordered.map((p) => {
    if (p.kind === 'circle') {
      origins.push({ entity: p.entity, circle: true, c: P(p.c) });
      return own(r.makeCircle(p.r, P(p.c), p.ccw === false ? mul(frame.n, -1) : frame.n));
    }
    const m = pieceMid(p);
    origins.push({ entity: p.entity, mid: P(m) });
    return own(p.kind === 'line' ? edgeLine(P(p.a), P(p.b)) : edgeArc(P(p.a), P(m), P(p.b)));
  });
  return own(r.assembleWire(edges));
}
export function profileFace(frame, region, t = 0) {
  const { r } = kernel(),
    own = scope(),
    origins = [];
  const wire = (loop, positive) => loopWire(frame, loop, positive, t, origins, own);
  let face;
  try {
    face = r.makeFace(
      wire(region.outer, true),
      region.holes.map((h) => wire(h, false))
    );
    const expected =
      Math.abs(loopArea(region.outer)) -
      region.holes.reduce((sum, h) => sum + Math.abs(loopArea(h)), 0);
    if (
      !(expected > 1e-9) ||
      Math.abs(r.measureArea(face) - expected) > 1e-6 * Math.max(1, expected) ||
      !isValid(face)
    )
      throw new FeatureError(
        'profile-invalid',
        'The profile could not be made into a valid face. Check for crossing or touching outlines.'
      );
    return { face, origins };
  } catch (e) {
    face?.delete();
    throw e;
  } finally {
    own.end();
  }
}
function originOf(edge, origins) {
  const p0 = edge.pointAt(0),
    p5 = edge.pointAt(0.5),
    a = p0.toTuple(),
    m = p5.toTuple();
  p0.delete();
  p5.delete();
  return origins.find((k) =>
    k.circle
      ? edge.isClosed && len(sub(mul(add(a, m), 0.5), k.c)) < 1e-6
      : len(sub(m, k.mid)) < 1e-6
  )?.entity;
}
export function prism(fid, frame, region, a, b, roles = ['start', 'end']) {
  const { OC, r } = kernel(),
    own = scope(),
    { face, origins } = profileFace(frame, region, a);
  own(face);
  let shape, faces;
  try {
    const vec = own(new r.Vector(mul(frame.n, b - a))),
      builder = own(new OC.BRepPrimAPI_MakePrism(face.wrapped, vec.wrapped, false, true));
    shape = r.cast(builder.Shape());
    const indexed = indexShape(shape);
    faces = indexed.faces;
    const labels = faces.map(() => []);
    const put = (raw, label) => {
      try {
        const i = indexed.find(raw);
        if (i >= 0) labels[i].push(label);
      } finally {
        raw.delete();
      }
    };
    put(builder.FirstShape(), `${fid}/${roles[0]}`);
    put(builder.LastShape(), `${fid}/${roles[1]}`);
    for (const edge of face.edges) {
      try {
        const id = originOf(edge, origins);
        if (!id)
          throw new FeatureError(
            'profile-invalid',
            'The kernel could not identify a profile edge.'
          );
        for (const g of listToArray(builder.Generated(edge.wrapped))) put(g, `${fid}/side/${id}`);
      } finally {
        edge.delete();
      }
    }
    if (labels.some((l) => !l.length) || !isValid(shape))
      throw new FeatureError(
        'invalid-result',
        'The extrusion did not produce a valid labelled solid.'
      );
    return { shape, faces, labels };
  } catch (e) {
    faces?.forEach((f) => f.delete());
    shape?.delete();
    throw e;
  } finally {
    own.end();
  }
}
/**
 * A profile turned about a line of its sketch plane.
 * @param {{ p: number[], d: number[] }} axis  a point and a unit direction, in the plane's own coordinates
 * @param {number} angle  degrees, up to 360. Less than all the way round, the turn starts in the sketch
 *   plane and goes to the side the sketch faces; `flip` turns it the other way.
 * Faces: `fid/side/<entity>` for what each line or arc of the outline sweeps, and `fid/start`, `fid/end`
 * for the two flat ends of a turn that is not closed.
 */
export function revolved(fid, frame, region, axis, angle, flip = false) {
  const { OC, r } = kernel(),
    own = scope(),
    off = ([x, y]) => axis.d[0] * (y - axis.p[1]) - axis.d[1] * (x - axis.p[0]), // to the left of the axis: positive
    reach = [region.outer, ...region.holes].flatMap((loop) => polygonOf(loop, 1e-4).map(off)),
    lo = Math.min(...reach),
    hi = Math.max(...reach),
    eps = 1e-6 * Math.max(1, hi - lo);
  if (lo < -eps && hi > eps)
    throw new FeatureError('axis-crosses', 'The profile lies on both sides of the axis. Keep it on one side; it may touch the axis.');
  const { face, origins } = profileFace(frame, region, 0);
  own(face);
  let shape, faces;
  try {
    const o = toWorld(frame, axis.p),
      along = unit(sub(toWorld(frame, [axis.p[0] + axis.d[0], axis.p[1] + axis.d[1]]), o)),
      // A point to the left of the axis turns, right-handed about it, towards the plane's normal.
      dir = hi > eps !== flip ? along : mul(along, -1),
      full = angle > 360 - 1e-9;
    const ax = own(r.makeAx1(o, dir)),
      builder = own(new OC.BRepPrimAPI_MakeRevol(face.wrapped, ax, full ? 2 * Math.PI : (angle * Math.PI) / 180, false));
    shape = r.cast(builder.Shape());
    const indexed = indexShape(shape);
    faces = indexed.faces;
    const labels = faces.map(() => []);
    const put = (raw, label) => {
      try {
        const i = indexed.find(raw);
        if (i >= 0) labels[i].push(label);
      } finally {
        raw.delete();
      }
    };
    if (!full) {
      put(builder.FirstShape(), `${fid}/start`);
      put(builder.LastShape(), `${fid}/end`);
    }
    const swept = []; // each line or arc of the outline, with its middle in space
    for (const edge of face.edges) {
      try {
        const id = originOf(edge, origins);
        if (!id) throw new FeatureError('profile-invalid', 'The kernel could not identify a profile edge.');
        for (const g of listToArray(builder.Generated(edge.wrapped))) put(g, `${fid}/side/${id}`); // none for an edge on the axis
        const m = edge.pointAt(0.5);
        swept.push({ id, mid: m.toTuple() });
        m.delete();
      } finally {
        edge.delete();
      }
    }
    // On a closed turn the kernel rebuilds the flat rings and no longer says which line made them
    // (observed: the faces that Generated() names are not in the result). A face holds the middle of
    // the line that swept it, and of no other.
    const blank = labels.flatMap((l, i) => (l.length ? [] : [i]));
    if (blank.length)
      for (const { id, mid } of swept) {
        const probe = own(new r.DistanceQuery(own(r.makeVertex(mid))));
        for (const i of blank) if (probe.distanceTo(faces[i]) < 1e-6) labels[i].push(`${fid}/side/${id}`);
      }
    if (labels.some((l) => !l.length) || !isValid(shape) || !(volume(shape) > 0))
      throw new FeatureError('invalid-result', 'The revolve did not produce a valid labelled solid.');
    return { shape, faces, labels };
  } catch (e) {
    faces?.forEach((f) => f.delete());
    shape?.delete();
    throw e;
  } finally {
    own.end();
  }
}
/** How much of a turn the kernel is given in one piece: half a turn. A face that goes further round is cut
 *  and joined wrongly by the kernel, which says nothing: bodies come back as they were, or a little short,
 *  or without a part of themselves. With half turns every case that was tried came out right (KERNEL_NOTES,
 *  "A profile turned about an axis while it rises along it"). */
const TURNS_A_PIECE = 0.5;
/** A piece of a helix of radius 1 about the axis through `o` along `dir`: from turn t0 to turn t1 of it, as
 *  a wire. The pieces of one helix lie on one cylinder, so each begins where the one before it ended. */
function helixArc(o, dir, rise, t0, t1, left) {
  const { OC, r } = kernel(),
    own = scope();
  try {
    const length = Math.hypot(2 * Math.PI, rise),
      line = own(new OC.Geom2d_Line(own(new OC.gp_Pnt2d(0, 0)), own(new OC.gp_Dir2d(left ? -2 * Math.PI : 2 * Math.PI, rise)))),
      segment = own(new OC.GC_MakeSegment2d(own(line.Value(t0 * length)), own(line.Value(t1 * length)))),
      surface = own(new OC.Geom_CylindricalSurface(own(r.makeAx3(o, dir)), 1)),
      edge = own(new OC.BRepBuilderAPI_MakeEdge(own(segment.Value()), surface)).Edge(),
      wire = own(new OC.BRepBuilderAPI_MakeWire(edge)).Wire();
    OC.BRepLib.BuildCurves3d(wire);
    return new r.Wire(wire);
  } finally {
    own.end();
  }
}
/**
 * A profile turned about a line of its sketch plane while it moves along that line: `rise` for each full turn.
 * @param {{ p: number[], d: number[] }} axis  a point and a unit direction, in the plane's own coordinates. The
 *   profile goes along the axis in that direction (`flip`: against it), and turns about it as a right-handed
 *   screw does (`left`: as a left-handed one).
 * @param {number} angle  degrees; every 360 is a turn, and there may be many
 * @param {boolean} backwards  make the same solid from its far end back to the sketch plane. The kernel
 *   loses a cut or a join of this solid with some bodies, without saying so, when it is made one way, and
 *   does it rightly when it is made the other way (KERNEL_NOTES): the caller tries both.
 * Faces: `fid/side/<entity>` for what each line or arc of the outline sweeps, `fid/start` for the flat end in
 * the sketch plane and `fid/end` for the other.
 */
export function screwed(fid, frame, region, axis, angle, rise, flip = false, left = false, backwards = false) {
  const { OC, r } = kernel(),
    own = scope(),
    off = ([x, y]) => axis.d[0] * (y - axis.p[1]) - axis.d[1] * (x - axis.p[0]), // from the axis, to its left: positive
    up = ([x, y]) => axis.d[0] * (x - axis.p[0]) + axis.d[1] * (y - axis.p[1]), // along the axis
    loops = [region.outer, ...region.holes],
    polygons = loops.map((loop) => polygonOf(loop, 1e-4)),
    reach = polygons.flat().map(off),
    lo = Math.min(...reach),
    hi = Math.max(...reach),
    eps = 1e-6 * Math.max(1, hi - lo);
  if (lo < -eps && hi > eps)
    throw new FeatureError('axis-crosses', 'The profile lies on both sides of the axis. Keep it on one side.');
  if (loops.some((loop) => loop.some((p) => p.kind === 'line' && Math.abs(off(p.a)) < eps && Math.abs(off(p.b)) < eps)))
    throw new FeatureError('axis-touches', 'A side of the profile lies on the axis. With a rise the profile may touch the axis at a corner, not along a side.');
  const heights = polygons[0].map(up),
    tall = Math.max(...heights) - Math.min(...heights);
  if (angle > 360 + 1e-9 && !(tall < rise - 1e-7))
    throw new FeatureError(
      'turns-meet',
      `The profile is ${formatNumber(tall)} long along the axis and rises ${formatNumber(rise)} in a turn: one turn would run into the next. Give it a rise of more than ${formatNumber(tall)}, or make the profile shorter along the axis.`
    );
  // What a loop holds when it has turned: its first moment about the axis, times the angle. The rise adds
  // nothing, for along the axis the profile moves within its own plane.
  const radians = (angle * Math.PI) / 180,
    holds = (poly) =>
      (Math.abs(
        poly.reduce((m, p, i) => {
          const q = poly[(i + 1) % poly.length];
          return m + (off(p) + off(q)) * (off(p) * up(q) - off(q) * up(p));
        }, 0)
      ) /
        6) *
      radians;
  const o = toWorld(frame, axis.p),
    dir = mul(unit(sub(toWorld(frame, [axis.p[0] + axis.d[0], axis.p[1] + axis.d[1]]), o)), flip ? -1 : 1),
    turns = angle / 360,
    count = Math.max(1, Math.ceil(turns / TURNS_A_PIECE - 1e-9)),
    cuts = Array.from({ length: count + 1 }, (_, i) => (turns * i) / count); // pieces of one length: the kernel refuses some uneven ones ("Uncompatible wires")
  const at = (t) => add(o, mul(dir, (backwards ? turns - t : t) * rise)), // t turns from where the kernel begins
    way = backwards ? mul(dir, -1) : dir,
    ends = backwards ? ['end', 'start'] : ['start', 'end'];
  let done = null;
  try {
    own(profileFace(frame, region, 0).face); // refuses an outline that is not a valid face
    // The axis carries the outline, and a helix about it says how far it has turned.
    const spine = own(r.assembleWire(cuts.slice(1).map((t, i) => own(edgeLine(at(cuts[i]), at(t)))))),
      guide = own(r.assembleWire(cuts.slice(1).map((t, i) => own(helixArc(at(0), way, rise, cuts[i], t, left)))));
    const turned = (loop, poly) => {
      const origins = [],
        drawn = loopWire(frame, loop, true, 0, origins, own),
        ids = drawn.edges.map((edge) => {
          try {
            return originOf(edge, origins);
          } finally {
            edge.delete();
          }
        }),
        // backwards: the outline where it ends up, its edges in the same order
        wire = backwards ? own(drawn.clone().rotate(left ? -angle : angle, o, dir).translate(mul(dir, turns * rise))) : drawn,
        builder = own(new OC.BRepOffsetAPI_MakePipeShell(spine.wrapped));
      if (ids.some((id) => !id)) throw new FeatureError('profile-invalid', 'The kernel could not identify a profile edge.');
      let shape;
      try {
        builder.SetMode(guide.wrapped, false, OC.BRepFill_TypeOfContact.BRepFill_NoContact);
        builder.Add(wire.wrapped, false, false);
        builder.Build();
        if (!builder.MakeSolid()) throw new Error('not closed');
        shape = r.cast(builder.Shape());
      } catch (e) {
        if (e instanceof FeatureError || isFatal(e)) throw e;
        throw new FeatureError('invalid-result', 'The kernel could not turn this profile into a solid.', { detail: errorText(e) });
      }
      const indexed = indexShape(shape),
        faces = indexed.faces,
        labels = faces.map(() => []);
      try {
        const put = (raw, label) => {
          try {
            const i = indexed.find(raw);
            if (i >= 0) labels[i].push(label);
          } finally {
            raw.delete();
          }
        };
        put(builder.FirstShape(), `${fid}/${ends[0]}`);
        put(builder.LastShape(), `${fid}/${ends[1]}`);
        wire.edges.forEach((edge, i) => {
          try {
            for (const g of listToArray(builder.Generated(edge.wrapped))) put(g, `${fid}/side/${ids[i]}`);
          } finally {
            edge.delete();
          }
        });
        const want = holds(poly);
        if (labels.some((l) => !l.length) || !isValid(shape) || !(Math.abs(volume(shape) - want) <= 0.005 * want + 1e-6))
          throw new FeatureError('invalid-result', 'The turn with a rise did not produce a valid labelled solid.');
        return { shape, faces, labels };
      } catch (e) {
        faces.forEach((f) => f.delete());
        shape.delete();
        throw e;
      }
    };
    done = turned(loops[0], polygons[0]);
    for (let i = 1; i < loops.length; i++) {
      const hole = turned(loops[i], polygons[i]);
      try {
        const next = boolean('cut', done, hole, fid);
        dispose(done);
        done = next;
      } finally {
        dispose(hole);
      }
    }
    return { shape: done.shape, faces: done.faces, labels: done.labels };
  } catch (e) {
    if (done) dispose(done);
    throw e;
  } finally {
    own.end();
  }
}
function carry(builder, inputs, shape, fresh, fid) {
  const { faces, find } = indexShape(shape),
    sets = faces.map(() => new Set());
  try {
    for (const input of inputs)
      input.faces.forEach((face, i) => {
        if (builder.IsDeleted(face.wrapped)) return;
        const modified = listToArray(builder.Modified(face.wrapped));
        if (modified.length)
          for (const raw of modified) {
            const k = find(raw);
            if (k >= 0) input.labels[i].forEach((l) => sets[k].add(l));
            raw.delete();
          }
        else {
          const k = find(face.wrapped);
          if (k >= 0) input.labels[i].forEach((l) => sets[k].add(l));
        }
      });
    fresh?.(sets, find);
    for (const s of sets) if (!s.size) s.add(`${fid}/x`);
    return { shape, faces, labels: sets.map((s) => sortLabels([...s])), faceted: inputs.some(b => b.faceted) };
  } catch (e) {
    faces.forEach((f) => f.delete());
    shape.delete();
    throw e;
  }
}
export function boolean(op, a, b, fid) {
  const { OC, r } = kernel(),
    Builder = { cut: OC.BRepAlgoAPI_Cut, fuse: OC.BRepAlgoAPI_Fuse, common: OC.BRepAlgoAPI_Common }[
      op
    ],
    builder = new Builder(a.shape.wrapped, b.shape.wrapped);
  try {
    builder.Build();
    if (builder.HasErrors()) throw new FeatureError('kernel', 'The boolean operation failed.');
    // A small angle between STL triangles can be real. Merging them can invalidate a sound cut.
    builder.SimplifyResult(true, true, a.faceted || b.faceted ? 1e-9 : 1e-3);
    const out = carry(builder, [a, b], r.cast(builder.Shape()), null, fid);
    if (!isValid(out.shape)) {
      dispose(out);
      throw new FeatureError('invalid-result', 'The boolean operation produced invalid geometry.');
    }
    return out;
  } finally {
    builder.delete();
  }
}
// Neighbours already share exactly two vertices and use their edge in opposite directions.
// Give OCCT the very same edge twice, reversed on the second face. StlAPI_Reader reads only
// loose faces and grows the WASM heap with each read (see KERNEL_NOTES.md).
function addSTLShell(solid, shell) {
  const { OC } = kernel(), own = scope();
  try {
    const builder = own(new OC.TopoDS_Builder()), raw = own(new OC.TopoDS_Shell()),
      vertices = new Map(), edges = new Map();
    builder.MakeShell(raw);
    function vertex(p) {
      if (!vertices.has(p)) {
        const point = own(new OC.gp_Pnt(...p.xyz));
        vertices.set(p, own(own(new OC.BRepBuilderAPI_MakeVertex(point)).Vertex()));
      }
      return vertices.get(p);
    }
    function edge(a, b) {
      const back = edges.get(b.id + '/' + a.id);
      if (back) return own(OC.TopoDS.Edge(own(back.Reversed())));
      const e = own(own(new OC.BRepBuilderAPI_MakeEdge(vertex(a), vertex(b))).Edge());
      edges.set(a.id + '/' + b.id, e);
      return e;
    }
    for (const { v: [a, b, c] } of shell.faces) {
      const wire = own(own(new OC.BRepBuilderAPI_MakeWire(edge(a, b), edge(b, c), edge(c, a))).Wire()),
        face = own(own(new OC.BRepBuilderAPI_MakeFace(wire, true)).Face());
      builder.Add(raw, face);
    }
    raw.Closed(true);
    if (shell.cavity) raw.Reverse();
    solid.Add(raw);
  } finally {
    own.end();
  }
}

/** As for STEP, separate solids belong to one body and face numbers survive rebuilding. */
export function stlSolids(fid, bytes) {
  const { OC, r } = kernel(), own = scope();
  let shape, faces;
  try {
    const groups = stlShells(bytes),
      compound = groups.length > 1 ? own(new OC.TopoDS_Compound()) : null,
      builder = compound && own(new OC.TopoDS_Builder());
    if (compound) builder.MakeCompound(compound);
    let count = 0;
    for (const group of groups) {
      const mk = own(new OC.BRepBuilderAPI_MakeSolid());
      let expected = 0;
      for (const shell of group) {
        addSTLShell(mk, shell);
        count += shell.faces.length;
        expected += shell.cavity ? -shell.volume : shell.volume;
      }
      const solid = own(new r.Solid(mk.Solid())), v = volume(solid);
      if (!(v > 0 && Math.abs(v - expected) <= 1e-6 * expected) || !isValid(solid))
        throw new FeatureError('import-unreadable', 'The STL triangles do not form a valid solid with the expected volume.');
      if (compound) builder.Add(compound, solid.wrapped);
      else shape = solid.clone();
    }
    shape ??= r.cast(compound);
    faces = indexShape(shape).faces;
    if (faces.length !== count) throw new FeatureError('import-unreadable', 'The kernel could not keep every STL triangle.');
    return { shape, faces, labels: faces.map((_, i) => [`${fid}/face/${i}`]), faceted: true };
  } catch (e) {
    faces?.forEach(f => f.delete());
    shape?.delete();
    if (isFatal(e) || e instanceof FeatureError) throw e;
    throw new FeatureError('import-unreadable', 'The kernel could not make a solid from this STL file.', { detail: errorText(e) });
  } finally {
    own.end();
  }
}

/**
 * The solids of a STEP file. Only its solids: surfaces and curves that stand alone in it are left out.
 * Faces: `fid/face/<n>`, in the order the kernel gives them, which is the same every time the same text
 * is read (KERNEL_NOTES, "Reading STEP").
 * @param {string} text  the file
 */
export function stepSolids(fid, text) {
  const { OC, r } = kernel(),
    own = scope(),
    file = `import-${fid}-${Math.round(performance.now())}.step`;
  let shape = null;
  try {
    OC.FS.writeFile('/' + file, new TextEncoder().encode(text));
    const reader = own(new OC.STEPControl_Reader());
    let whole = null;
    try {
      reader.ReadFile(file); // its answer is an object whatever happened: what was read is asked for instead
      reader.TransferRoots();
      whole = r.cast(own(reader.OneShape()));
    } catch (e) {
      if (isFatal(e)) throw e;
      throw new FeatureError('import-unreadable', 'This is not a STEP file that the kernel can read.', { detail: errorText(e) });
    }
    const solids = whole.solids;
    if (!solids.length) {
      whole.delete();
      throw new FeatureError('import-empty', 'There is no solid in this STEP file: only surfaces or curves. CoreCAD works with solids.');
    }
    // one solid as it is; several as they are, together
    if (solids.length === 1 && whole.constructor.name === 'Solid') shape = whole;
    else {
      shape = solids.length === 1 ? solids[0].clone() : r.makeCompound(solids.map((s) => s.clone()));
      whole.delete();
    }
    solids.forEach((s) => s.delete());
    const faces = shape.faces;
    if (!(Math.abs(volume(shape)) > 0)) {
      faces.forEach((f) => f.delete());
      throw new FeatureError('import-empty', 'The solids in this STEP file have no volume.');
    }
    return { shape, faces, labels: faces.map((_, i) => [`${fid}/face/${i}`]) };
  } catch (e) {
    shape?.delete();
    throw e;
  } finally {
    try {
      OC.FS.unlink('/' + file);
    } catch {
      /* it was never written */
    }
    own.end();
  }
}
export function cylinder(fid, center, dir, radius, height) {
  const { r } = kernel(),
    shape = r.makeCylinder(radius, height, center, dir),
    faces = shape.faces;
  const labels = faces.map((f) => {
    if (f.geomType === 'CYLINDRE') return [`${fid}/wall`];
    const p = f.center,
      t = dot(sub(p.toTuple(), center), dir);
    p.delete();
    return [`${fid}/${Math.abs(t) < 1e-6 ? 'top' : 'bottom'}`];
  });
  return { shape, faces, labels };
}
const SIDES = [
  ['top', [0, 0, 1]],
  ['bottom', [0, 0, -1]],
  ['right', [1, 0, 0]],
  ['left', [-1, 0, 0]],
  ['back', [0, 1, 0]],
  ['front', [0, -1, 0]],
];
/** A box with its faces named by the side they are on. origin: 'base' (the middle of its
 *  bottom face), 'center' or 'corner' (its lowest corner) is at the part's origin. */
export function boxSolid(fid, size, origin = 'base') {
  const { r } = kernel(),
    [x, y, z] = size,
    lo = origin === 'corner' ? [0, 0, 0] : [-x / 2, -y / 2, origin === 'center' ? -z / 2 : 0];
  const shape = r.makeBox(lo, add(lo, size)),
    faces = shape.faces;
  const labels = faces.map((f) => {
    const v = f.normalAt(),
      n = v.toTuple();
    v.delete();
    return [`${fid}/${SIDES.find(([, d]) => dot(d, n) > 0.5)?.[0] ?? 'x'}`];
  });
  return { shape, faces, labels };
}
/** A cylinder along Z. origin: 'base' (the middle of its bottom face) or 'center'. */
export function cylinderSolid(fid, radius, height, origin = 'base') {
  const { r } = kernel(),
    z0 = origin === 'center' ? -height / 2 : 0,
    shape = r.makeCylinder(radius, height, [0, 0, z0], [0, 0, 1]),
    faces = shape.faces;
  const labels = faces.map((f) => {
    if (f.geomType === 'CYLINDRE') return [`${fid}/wall`];
    const p = f.center,
      top = p.toTuple()[2] > z0 + height / 2;
    p.delete();
    return [`${fid}/${top ? 'top' : 'bottom'}`];
  });
  return { shape, faces, labels };
}
/** A sphere. origin: 'base' (its lowest point) or 'center'. */
export function sphereSolid(fid, radius, origin = 'base') {
  const { r } = kernel();
  let shape = r.makeSphere(radius);
  if (origin !== 'center') shape = shape.translate([0, 0, radius]); // deletes the unmoved one
  const faces = shape.faces;
  return { shape, faces, labels: faces.map(() => [`${fid}/surface`]) };
}
/** The raw shape moved by a placement (twelve numbers, core/mat.js). The source stays alive. */
export function movedShape(shape, m) {
  const { OC, r } = kernel(),
    own = scope();
  try {
    const t = own(new OC.gp_Trsf());
    t.SetValues(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11]);
    const loc = own(new OC.TopLoc_Location(t));
    return r.cast(shape.wrapped.Moved(loc, false));
  } finally {
    own.end();
  }
}
/** A labelled body in another place: the same faces in the same order, with the same labels. */
export function placed(body, m) {
  const shape = movedShape(body.shape, m),
    faces = indexShape(shape).faces;
  if (faces.length !== body.faces.length) {
    faces.forEach((f) => f.delete());
    shape.delete();
    throw new FeatureError('kernel', 'A part could not be placed for the operation.');
  }
  return { shape, faces, labels: body.labels.map((l) => [...l]), faceted: body.faceted };
}
export function edgesOf(body) {
  if (body.edgeTable) return body.edgeTable;
  const { items: edges, find } = subshapes(body.shape, 'EDGE'),
    adj = edges.map(() => new Set());
  body.faces.forEach((f, i) => {
    for (const e of f.edges) {
      const j = find(e.wrapped);
      if (j >= 0) adj[j].add(i);
      e.delete();
    }
  });
  body.edgeTable = edges.map((e, i) => ({ e, i, faces: [...adj[i]], seam: adj[i].size < 2 }));
  return body.edgeTable;
}
export function blend(kind, fid, body, picks, size) {
  const { OC, r } = kernel(),
    b =
      kind === 'fillet'
        ? new OC.BRepFilletAPI_MakeFillet(body.shape.wrapped, OC.ChFi3d_FilletShape.ChFi3d_Rational)
        : new OC.BRepFilletAPI_MakeChamfer(body.shape.wrapped);
  try {
    for (const p of picks) b.Add(size, p.e.wrapped);
    b.Build();
    if (!b.IsDone())
      throw new FeatureError(
        'blend-failed',
        `The ${kind} cannot be built with ${
          kind === 'fillet' ? 'radius' : 'distance'
        } ${size} mm. Try a smaller size or fewer edges.`
      );
    const out = carry(
      b,
      [body],
      r.cast(b.Shape()),
      (sets, find) => {
        const keys = new Map();
        picks.forEach((p) => {
          const c = b.Contour(p.e.wrapped);
          if (c > 0 && !keys.has(c)) keys.set(c, p.k);
        });
        for (let c = 1; c <= b.NbContours(); c++)
          for (let j = 1; j <= b.NbEdges(c); j++) {
            const edge = b.Edge(c, j);
            for (const raw of listToArray(b.Generated(edge))) {
              const i = find(raw);
              if (i >= 0) sets[i].add(`${fid}/${keys.get(c) ?? 'x'}`);
              raw.delete();
            }
            edge.delete();
          }
      },
      fid
    );
    if (!countSolids(out.shape) || !isValid(out.shape)) {
      dispose(out);
      throw new FeatureError(
        'blend-failed',
        `The ${kind} is invalid at ${size} mm. Try a smaller size.`
      );
    }
    return out;
  } finally {
    b.delete();
  }
}
/**
 * A body hollowed out: the faces `open` (indices of its faces) taken away and every other face given a wall
 * `thickness` thick on its inside (KERNEL_NOTES, "Shell"). The outside stays as it was, with its labels.
 * The inner face of each face is labelled `fid/inner/<label>` for each label of that face, so that a later
 * feature can name "the inside of the bottom"; what an opened face became (the rim round the opening, in
 * its plane) keeps that face's labels and gets `fid/rim`.
 */
export function thickSolid(fid, body, open, thickness) {
  const { OC, r } = kernel(),
    own = scope(),
    mk = new OC.BRepOffsetAPI_MakeThickSolid();
  try {
    const list = own(new OC.NCollection_List_TopoDS_Shape());
    for (const i of open) list.Append(body.faces[i].wrapped);
    try {
      mk.MakeThickSolidByJoin(body.shape.wrapped, list, -thickness, 1e-3, OC.BRepOffset_Mode.BRepOffset_Skin, false, false, OC.GeomAbs_JoinType.GeomAbs_Arc, false);
    } catch (e) {
      if (isFatal(e)) throw e;
      throw new FeatureError('shell-failed', `The kernel could not hollow the body out with a wall of ${formatNumber(thickness)} mm: ${errorText(e)}. Try a thinner wall, or other faces to open.`);
    }
    if (!mk.IsDone()) throw new FeatureError('shell-failed', `The kernel could not hollow the body out with a wall of ${formatNumber(thickness)} mm. Try a thinner wall, or other faces to open.`);
    const out = carry(
      mk,
      [body],
      r.cast(mk.Shape()),
      (sets, find) => {
        body.faces.forEach((face, i) => {
          for (const raw of listToArray(mk.Generated(face.wrapped))) {
            const k = find(raw);
            if (k >= 0) body.labels[i].forEach((l) => sets[k].add(`${fid}/inner/${l}`));
            raw.delete();
          }
        });
        for (const i of open)
          for (const raw of listToArray(mk.Modified(body.faces[i].wrapped))) {
            const k = find(raw);
            if (k >= 0) sets[k].add(`${fid}/rim`);
            raw.delete();
          }
      },
      fid
    );
    if (countSolids(out.shape) !== 1 || !isValid(out.shape)) {
      dispose(out);
      throw new FeatureError('shell-failed', `A wall of ${formatNumber(thickness)} mm does not give one whole solid here. Try a thinner wall.`);
    }
    return out;
  } finally {
    mk.delete();
    own.end();
  }
}
/**
 * The mirror image of a body in the plane { n, d } (the points x with n . x = d), with its faces turned the
 * right way out (KERNEL_NOTES, "Mirror"). The image of each face is labelled `fid/image/<label>` for each
 * label of that face, so that a later feature can tell the image's end from the original's.
 */
export function mirrorImage(fid, body, plane) {
  const { OC, r } = kernel(),
    own = scope();
  try {
    const t = own(new OC.gp_Trsf()),
      at = plane.n.map((v) => v * plane.d);
    t.SetMirror(own(new OC.gp_Ax2(own(new OC.gp_Pnt(...at)), own(new OC.gp_Dir(...plane.n)))));
    const mk = own(new OC.BRepBuilderAPI_Transform(body.shape.wrapped, t, true, false)),
      shape = r.cast(mk.ModifiedShape(body.shape.wrapped));
    const { faces, find } = indexShape(shape),
      sets = faces.map(() => new Set());
    body.faces.forEach((face, i) => {
      for (const raw of listToArray(mk.Modified(face.wrapped))) {
        const k = find(raw);
        if (k >= 0) body.labels[i].forEach((l) => sets[k].add(`${fid}/image/${l}`));
        raw.delete();
      }
    });
    for (const s of sets) if (!s.size) s.add(`${fid}/x`);
    return { shape, faces, labels: sets.map((s) => sortLabels([...s])), faceted: body.faceted };
  } finally {
    own.end();
  }
}
/**
 * A profile carried along a path (KERNEL_NOTES, "Sweep"): each loop of the profile swept with
 * BRepOffsetAPI_MakePipeShell, right corners where the path turns sharply, the holes' sweeps cut out of the
 * outline's. `path`: { pieces, closed } in space, each piece { entity, kind: 'line', a, b } or
 * { entity, kind: 'arc', a, m, b } or { entity, kind: 'circle', c, r, n }, in order along the path.
 * Faces: `fid/side/<profile entity>` and `fid/along/<path entity>` for what each line or arc of the profile
 * makes along each piece of the path; `fid/start` and `fid/end` for the two ends of a path that is open.
 */
export function swept(fid, frame, region, path) {
  const { OC, r } = kernel(),
    own = scope();
  try {
    const spine = own(
      r.assembleWire(
        path.pieces.map((p) => own(p.kind === 'line' ? edgeLine(p.a, p.b) : p.kind === 'arc' ? edgeArc(p.a, p.m, p.b) : r.makeCircle(p.r, p.c, p.n)))
      )
    );
    const sweepLoop = (loop) => {
      for (const positive of [true, false]) {
        const origins = [],
          wire = loopWire(frame, loop, positive, 0, origins, own),
          mk = own(new OC.BRepOffsetAPI_MakePipeShell(spine.wrapped));
        mk.SetTransitionMode(OC.BRepBuilderAPI_TransitionMode.BRepBuilderAPI_RightCorner);
        mk.Add(wire.wrapped, false, false);
        try {
          mk.Build();
        } catch (e) {
          if (isFatal(e)) throw e;
          throw new FeatureError('sweep-failed', `The kernel could not carry the profile along this path: ${errorText(e)}. A profile larger than a bend of the path is round cannot follow it.`);
        }
        if (!mk.IsDone()) throw new FeatureError('sweep-failed', 'The kernel could not carry the profile along this path. A profile larger than a bend of the path is round cannot follow it.');
        mk.MakeSolid();
        const shape = r.cast(mk.Shape());
        if (volume(shape) < 0 && positive) {
          shape.delete(); // the loop ran the other way round to the path: once more, the other way
          continue;
        }
        const { faces, find } = indexShape(shape),
          labels = faces.map(() => []);
        const put = (raw, label) => {
          const i = find(raw);
          if (i >= 0) labels[i].push(label);
        };
        for (const edge of wire.edges) {
          const id = originOf(edge, origins);
          listToArray(mk.Generated(edge.wrapped)).forEach((raw, k) => {
            if (id) put(raw, `${fid}/side/${id}`);
            if (path.pieces[k]) put(raw, `${fid}/along/${path.pieces[k].entity}`);
            raw.delete();
          });
          edge.delete();
        }
        if (!path.closed) {
          put(mk.FirstShape(), `${fid}/start`);
          put(mk.LastShape(), `${fid}/end`);
        }
        return { shape, faces, labels: labels.map((l) => (l.length ? sortLabels(l) : [`${fid}/x`])) };
      }
      throw new FeatureError('sweep-failed', 'The sweep came out inside out.');
    };
    let out = sweepLoop(region.outer);
    for (const hole of region.holes) {
      const cutter = sweepLoop(hole),
        next = boolean('cut', out, cutter, fid);
      dispose(cutter);
      dispose(out);
      out = next;
    }
    if (!countSolids(out.shape) || !isValid(out.shape)) {
      dispose(out);
      throw new FeatureError('sweep-failed', 'The sweep does not give a whole solid: the profile may cross itself where the path bends. Try a smaller profile, or wider bends.');
    }
    return out;
  } finally {
    own.end();
  }
}
/**
 * A solid through outlines, in order (KERNEL_NOTES, "Loft"): `sections` are { sketch, frame, region } with
 * the region's outline (no holes). Smooth through them, or ruled: flat from one to the next.
 * Faces: `fid/side/<sketch>/<entity>` for what each line or arc of each outline makes, `fid/start` and
 * `fid/end` for the first and the last outline.
 */
export function lofted(fid, sections, ruled = false) {
  const { OC, r } = kernel(),
    own = scope();
  try {
    const wires = sections.map((s) => {
      const origins = [];
      return { s, origins, wire: loopWire(s.frame, s.region.outer, true, 0, origins, own) };
    });
    const build = (list) => {
      const mk = own(new OC.BRepOffsetAPI_ThruSections(true, ruled, 1e-6));
      for (const w of list) mk.AddWire(w.wire.wrapped);
      try {
        mk.Build();
      } catch (e) {
        if (isFatal(e)) throw e;
        throw new FeatureError('loft-failed', `The kernel could not make a solid through these outlines: ${errorText(e)}.`);
      }
      if (!mk.IsDone()) throw new FeatureError('loft-failed', 'The kernel could not make a solid through these outlines.');
      return { mk, shape: r.cast(mk.Shape()) };
    };
    let { mk, shape } = build(wires),
      back = false;
    if (volume(shape) < 0) {
      shape.delete(); // the outlines go the other way round to the way they follow each other: once more, the other way
      ({ mk, shape } = build([...wires].reverse()));
      back = true;
    }
    const { faces, find } = indexShape(shape),
      labels = faces.map(() => []);
    const put = (raw, label) => {
      const i = find(raw);
      if (i >= 0) labels[i].push(label);
    };
    for (const w of wires)
      for (const edge of w.wire.edges) {
        const id = originOf(edge, w.origins);
        for (const raw of listToArray(mk.Generated(edge.wrapped))) {
          if (id) put(raw, `${fid}/side/${w.s.sketch}/${id}`);
          raw.delete();
        }
        edge.delete();
      }
    put(mk.FirstShape(), `${fid}/${back ? 'end' : 'start'}`);
    put(mk.LastShape(), `${fid}/${back ? 'start' : 'end'}`);
    if (countSolids(shape) !== 1 || !isValid(shape)) {
      faces.forEach((f) => f.delete());
      shape.delete();
      throw new FeatureError('loft-failed', 'The loft does not give one whole solid: its sides may cross. Try outlines that are more alike, or set them further apart.');
    }
    return { shape, faces, labels: labels.map((l) => (l.length ? sortLabels(l) : [`${fid}/x`])) };
  } finally {
    own.end();
  }
}

/**
 * Exact solid intersection of two shapes already placed in world space, for interference checks.
 * Returns null when the shapes have no solid overlap above `minVolume` (ignoring surface/edge contact).
 */
export function intersectSolids(shapeA, shapeB, { minVolume = 1e-3, mesh = true } = {}) {
  const { OC, r } = kernel();
  let builder = null,
    shape = null;
  try {
    // OC.BRepAlgoAPI_Common(a, b) already performs Build() in its constructor; only build if not done.
    builder = new OC.BRepAlgoAPI_Common(shapeA.wrapped, shapeB.wrapped);
    if (!builder.IsDone()) builder.Build();
    if (!builder.IsDone() || builder.HasErrors()) {
      return { status: 'error', message: 'The kernel boolean intersection failed for this pair.' };
    }
    shape = r.cast(builder.Shape());
    const solids = shape.solids;
    if (!solids.length) return { status: 'none' };
    let target = null;
    try {
      // Keep only genuine solids so coplanar touching faces elsewhere never enter bounds or mesh.
      target = solids.length === 1 ? solids[0].clone() : r.makeCompound(solids.map((s) => s.clone()));
      const vol = Math.abs(volume(target));
      if (!Number.isFinite(vol)) {
        return { status: 'error', message: 'The intersection volume could not be measured.' };
      }
      if (!(vol > minVolume)) return { status: 'none' };
      const bbox = bounds(target);
      if (!mesh) return { status: 'hit', volume: vol, bbox, point: cornerOf(target, bbox) };
      const m = target.mesh({ tolerance: 0.03, angularTolerance: 0.3 }),
        e = target.meshEdges({ tolerance: 0.03, angularTolerance: 0.3 });
      return {
        status: 'hit',
        volume: vol,
        bbox,
        mesh: {
          positions: new Float32Array(m.vertices),
          normals: new Float32Array(m.normals),
          indices: new Uint32Array(m.triangles),
          edgeLines: new Float32Array(e.lines),
        },
      };
    } finally {
      target?.delete();
      solids.forEach((s) => s.delete());
    }
  } catch (e) {
    if (isFatal(e)) throw e;
    return { status: 'error', message: errorText(e) || 'The kernel could not check this pair.' };
  } finally {
    shape?.delete();
    builder?.delete();
  }
}

/**
 * The least distance between two sets of faces, each set where its matrix puts it, on the true surfaces:
 * { distance, pointA, pointB }, or null when the kernel finds none. It is a distance of surfaces: that
 * one solid is inside the other is not noticed here (intersectSolids).
 *
 * The kernel can miss the nearest place of two cylinders that are almost parallel, and give one farther along
 * them. Their axes say where it is, so that place is tried too. Everything raw is made and let go of here:
 * makeCompound and cast each leave a shape behind that holds on to the faces.
 */
export function facesDistance(facesA, matrixA, facesB, matrixB) {
  const { OC, r } = kernel(),
    own = scope(),
    xyz = (p) => [own(p).X(), p.Y(), p.Z()],
    set = (faces, m) => {
      const t = own(new OC.gp_Trsf()),
        whole = own(new OC.TopoDS_Compound()),
        builder = own(new OC.TopoDS_Builder());
      t.SetValues(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11]);
      const loc = own(new OC.TopLoc_Location(t));
      builder.MakeCompound(whole);
      const raw = faces.map((f) => own(f.wrapped.Moved(loc, false)));
      raw.forEach((f) => builder.Add(whole, f));
      return { whole, raw, cylinders: faces.flatMap((f, i) => (f.geomType === 'CYLINDRE' ? [cylinder(f, m, raw[i])] : [])) };
    },
    cylinder = (f, m, raw) => {
      const c = own(own(new OC.BRepAdaptor_Surface(f.wrapped, true)).Cylinder()),
        axis = own(c.Axis());
      return { raw, r: c.Radius(), p: Mat.point(m, xyz(axis.Location())), dir: Mat.dir(m, xyz(axis.Direction())) };
    },
    lies = (point, raw) => {
      const d = own(new OC.BRepExtrema_DistShapeShape(own(r.makeVertex(point)).wrapped, raw));
      return d.IsDone() && d.NbSolution() > 0 && d.Value() < 1e-6;
    };
  try {
    const A = set(facesA, matrixA),
      B = set(facesB, matrixB),
      d = own(new OC.BRepExtrema_DistShapeShape(A.whole, B.whole));
    let best = null;
    if (d.IsDone() && d.NbSolution() && Number.isFinite(d.Value()))
      best = { distance: d.Value(), pointA: xyz(d.PointOnShape1(1)), pointB: xyz(d.PointOnShape2(1)) };
    for (const a of A.cylinders)
      for (const b of B.cylinders)
        for (const near of cylinderPoints(a, b))
          if (near.distance < (best?.distance ?? Infinity) - 1e-9 && lies(near.pointA, a.raw) && lies(near.pointB, b.raw)) best = near;
    return best;
  } catch (e) {
    if (isFatal(e)) throw e;
    return null;
  } finally {
    own.end();
  }
}
/** The points of two cylinders straight between their axes where those are nearest, on either side of each. None when they are parallel. */
function cylinderPoints(a, b) {
  const w = sub(b.p, a.p),
    k = dot(a.dir, b.dir),
    den = 1 - k * k;
  if (den < 1e-12) return [];
  const s = (dot(w, a.dir) - k * dot(w, b.dir)) / den,
    t = (k * dot(w, a.dir) - dot(w, b.dir)) / den,
    p = add(a.p, mul(a.dir, s)),
    q = add(b.p, mul(b.dir, t)),
    between = sub(q, p),
    l = len(between);
  if (l < 1e-9) return [];
  const u = mul(between, 1 / l);
  return [1, -1].flatMap((i) =>
    [1, -1].map((j) => {
      const pointA = add(p, mul(u, i * a.r)),
        pointB = add(q, mul(u, j * b.r));
      return { distance: len(sub(pointB, pointA)), pointA, pointB };
    })
  );
}
/** A corner of a shape, the one nearest the middle of its box: a point that is in it, as the middle need not be. */
function cornerOf(shape, bbox) {
  const mid = [0, 1, 2].map((k) => (bbox[0][k] + bbox[1][k]) / 2),
    own = scope();
  let best = null;
  try {
    for (const e of shape.edges.map(own)) {
      const p = own(e.startPoint).toTuple(),
        d = len(sub(p, mid));
      if (!best || d < best.d) best = { p, d };
    }
  } finally {
    own.end();
  }
  return best?.p ?? null;
}

/**
 * Extracts exact 2D contours (outer loop and inner hole loops in mm) of a planar face in its
 * canonical 2D plane (looking onto the face from outside along -normal).
 * Analytic LINE and CIRCLE/ARC edges stay exact; other curves (splines, ellipses) become fine
 * 0.01 mm polylines. Optionally transforms 3D coordinates by a rigid world placement `matrix`.
 */
export function faceContours(face, matrix = null) {
  if (face.geomType !== 'PLANE') {
    throw new FeatureError(
      'not-planar',
      `Selected face is not flat (${String(face.geomType).toLowerCase()}): 2D export requires a flat face or a sketch.`
    );
  }
  const { OC } = kernel(),
    own = scope(),
    tuple = (v) => {
      const t = v.toTuple();
      v.delete();
      return t;
    },
    xyz = (p) => [p.X(), p.Y(), p.Z()],
    moved = !!(matrix && !Mat.isIdentity(matrix)),
    P = (p) => (moved ? Mat.point(matrix, p) : p),
    D = (v) => (moved ? Mat.dir(matrix, v) : v);

  try {
    const n = unit(D(tuple(face.normalAt()))),
      center = P(tuple(face.center)),
      frame = canonicalFrame(n, dot(n, center)),
      to2d = (p) => {
        const [u, v] = toLocal(frame, P(p));
        return [u, v];
      };

    const circleOf = (e) => {
      const s = scope();
      try {
        const c = s(s(new OC.BRepAdaptor_Curve(e.wrapped)).Circle());
        return { c: xyz(s(c.Location())), r: c.Radius() };
      } catch {
        return null;
      } finally {
        s.end();
      }
    };

    const extractWire = (wire, role) => {
      const pieces = [];
      for (const e of wire.edges) {
        own(e);
        const kind = e.geomType;
        if (kind === 'LINE') {
          const a = to2d(tuple(e.startPoint)),
            b = to2d(tuple(e.endPoint));
          if (distance(a, b) > 1e-7) pieces.push({ kind: 'line', a, b });
        } else if (kind === 'CIRCLE') {
          const info = circleOf(e);
          let c3 = info?.c,
            r = info?.r;
          if (!info && e.isClosed) {
            const p0 = tuple(e.pointAt(0)),
              p5 = tuple(e.pointAt(0.5));
            c3 = mul(add(p0, p5), 0.5);
            r = e.length / (2 * Math.PI);
          }
          if (c3 && r > 1e-7) {
            const c = to2d(c3);
            if (e.isClosed) {
              pieces.push({ kind: 'circle', c, r, ccw: true });
            } else {
              const a = to2d(tuple(e.startPoint)),
                b = to2d(tuple(e.endPoint)),
                m = to2d(tuple(e.pointAt(0.5)));
              if (distance(a, b) <= 1e-5 && e.length > Math.PI * r) {
                pieces.push({ kind: 'circle', c, r, ccw: true });
              } else {
                const a0 = angle(c, a),
                  am = angle(c, m),
                  a1 = angle(c, b),
                  ccw = mod(am - a0) < mod(a1 - a0);
                pieces.push({ kind: 'arc', a, b, c, r, ccw });
              }
            }
          }
        } else {
          // Non-analytic curve (ellipse, B-spline, Bezier, intersection curve): fine 2D polyline
          OC.BRepLib.BuildCurves3d(e.wrapped);
          const L = e.meshEdges({ tolerance: 0.01, angularTolerance: 0.05 }).lines;
          let cur = null;
          for (let i = 0; i + 5 < L.length; i += 6) {
            const p0 = to2d([L[i], L[i + 1], L[i + 2]]),
              p1 = to2d([L[i + 3], L[i + 4], L[i + 5]]);
            if (distance(p0, p1) <= 1e-7) continue;
            if (cur && distance(cur[cur.length - 1], p0) <= 1e-4) cur.push(p1);
            else {
              if (cur && cur.length >= 2) pieces.push({ kind: 'polyline', pts: cur });
              cur = [p0, p1];
            }
          }
          if (cur && cur.length >= 2) pieces.push({ kind: 'polyline', pts: cur });
        }
      }
      return chainPieces(pieces).map((chain) => ({ role, pieces: chain }));
    };

    // face.outerWire() deletes the face it is called on (KERNEL_NOTES.md): always clone first.
    const outerWire = own(face.clone().outerWire()),
      fInner = own(face.clone()),
      innerWires = fInner.innerWires().map((w) => own(w));

    const loops = [...extractWire(outerWire, 'outer')];
    for (const w of innerWires) loops.push(...extractWire(w, 'hole'));
    return { loops, normal: n, center };
  } finally {
    own.end();
  }
}
