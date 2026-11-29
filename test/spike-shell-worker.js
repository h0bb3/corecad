// Spike: shell. Does BRepOffsetAPI_MakeThickSolid hollow a solid out with some faces opened, how is it
// called in this build, how exact is it, and what does its history say about the faces (which are kept,
// which are new, and where each new one came from)? Answers go back as one message.
import opencascade from 'https://cdn.jsdelivr.net/npm/replicad-opencascadejs@1.2.1/dist/replicad_single.js';
import * as r from 'https://cdn.jsdelivr.net/npm/replicad@1.2.1/dist/replicad.js';

const out = { steps: [] };
let OC;
const message = (e) => {
  if (e instanceof WebAssembly.Exception) {
    try {
      const m = OC.getExceptionMessage?.(e);
      if (m) return 'OCCT: ' + [].concat(m).join(' ');
    } catch {
      /* fall through */
    }
    return 'OCCT exception (no message)';
  }
  return String(e?.message ?? e);
};
const step = async (name, fn) => {
  const t0 = performance.now();
  try {
    const v = await fn();
    out.steps.push({ name, ms: Math.round(performance.now() - t0), ok: true, v });
    return v;
  } catch (e) {
    out.steps.push({ name, ms: Math.round(performance.now() - t0), ok: false, error: message(e) + ' ' + String(e?.stack ?? '').split('\n').slice(1, 4).join(' | ') });
    return null;
  }
};
const vol = (s) => +r.measureVolume(s).toFixed(3);
const valid = (shape) => {
  const a = new OC.BRepCheck_Analyzer(shape.wrapped ?? shape, true, false, false);
  try {
    return a.IsValid();
  } finally {
    a.delete();
  }
};
/** The first of these classes that this build has (older builds number their overloads). */
const ctor = (...names) => {
  for (const n of names) if (OC[n]) return OC[n];
  throw Error('this build has none of ' + names.join(', '));
};
// a list of shapes is NCollection_List_TopoDS_Shape in this build (as replicad's own shell makes it)
const listOf = (shapes) => {
  const l = new OC.NCollection_List_TopoDS_Shape();
  for (const s of shapes) l.Append(s.wrapped ?? s);
  return l;
};
const listCount = (l) => l.Size();
const normalOf = (face) => {
  try {
    return face.normalAt().toTuple().map((v) => +v.toFixed(3));
  } catch {
    return null;
  }
};
const box = (x, y, z) => r.makeBox([0, 0, 0], [x, y, z]);
const topOf = (s) => s.faces.reduce((a, f) => (f.center.z > a.center.z ? f : a));

/** The thick solid of `shape` with `open` faces removed, `t` thick (negative: inward), by join. */
function thick(shape, open, t, join = 'arc') {
  const mk = new OC.BRepOffsetAPI_MakeThickSolid();
  const J = join === 'arc' ? OC.GeomAbs_JoinType.GeomAbs_Arc : OC.GeomAbs_JoinType.GeomAbs_Intersection;
  mk.MakeThickSolidByJoin(shape.wrapped, listOf(open), t, 1e-3, OC.BRepOffset_Mode.BRepOffset_Skin, false, false, J, false);
  return mk;
}
/** What the history of a builder says of each face of `shape`, and of its edges. */
function history(mk, shape) {
  const faces = shape.faces.map((f, i) => {
    const deleted = mk.IsDeleted(f.wrapped),
      modified = listCount(mk.Modified(f.wrapped)),
      generated = listCount(mk.Generated(f.wrapped));
    return { i, n: normalOf(f), deleted, modified, generated };
  });
  const edges = shape.edges.map((e) => listCount(mk.Generated(e.wrapped))).reduce((a, b) => a + b, 0);
  return { faces, edgesGenerated: edges };
}

try {
  await step('init kernel', async () => {
    OC = await opencascade();
    r.setOC(OC);
    return {
      makeThick: Object.getOwnPropertyNames(OC.BRepOffsetAPI_MakeThickSolid.prototype).filter((k) => !k.startsWith('_')),
      modes: Object.keys(OC.BRepOffset_Mode ?? {}),
      joins: Object.keys(OC.GeomAbs_JoinType ?? {}),
      lists: Object.keys(OC).filter((k) => /ListOfShape|ProgressRange/.test(k)),
    };
  });

  await step('the shell of replicad itself, for comparison: a box with its top open, 2 mm inward', () => {
    const b = box(60, 40, 20),
      s = b.shell(-2, (f) => f.inPlane('XY', 20));
    return { type: s.constructor.name, valid: valid(s), vol: vol(s), exact: 60 * 40 * 20 - 56 * 36 * 18, faces: s.faces.length };
  });

  await step('a box 60 x 40 x 20 with its top open, 2 mm inward', () => {
    const b = box(60, 40, 20),
      mk = thick(b, [topOf(b)], -2),
      s = r.cast(mk.Shape());
    return { done: mk.IsDone(), type: s.constructor.name, valid: valid(s), vol: vol(s), exact: 60 * 40 * 20 - 56 * 36 * 18, faces: s.faces.length, history: history(mk, b) };
  });

  await step('the same, 2 mm outward', () => {
    const b = box(60, 40, 20),
      mk = thick(b, [topOf(b)], 2),
      s = r.cast(mk.Shape());
    return { done: mk.IsDone(), valid: valid(s), vol: vol(s), exact: 64 * 44 * 22 - 60 * 40 * 20, faces: s.faces.length };
  });

  await step('a box with top and front open, 2 mm inward (an open-fronted drawer)', () => {
    const b = box(60, 40, 20),
      front = b.faces.reduce((a, f) => (f.center.y < a.center.y ? f : a)),
      mk = thick(b, [topOf(b), front], -2),
      s = r.cast(mk.Shape());
    return { done: mk.IsDone(), valid: valid(s), vol: vol(s), exact: 60 * 40 * 20 - 56 * 38 * 18, faces: s.faces.length };
  });

  await step('a plate with a round hole through it, top open, 1.5 mm inward', () => {
    const b = box(60, 40, 10).cut(r.makeCylinder(6, 30, [30, 20, -10], [0, 0, 1])),
      mk = thick(b, [topOf(b)], -1.5),
      s = r.cast(mk.Shape());
    return { done: mk.IsDone(), valid: valid(s), vol: vol(s), faces: s.faces.length, history: history(mk, b) };
  });

  await step('a box with filleted upright edges, top open, 2 mm inward (arc join)', () => {
    const b = box(60, 40, 20).fillet(4, (e) => e.inDirection('Z')),
      mk = thick(b, [topOf(b)], -2),
      s = r.cast(mk.Shape());
    return { done: mk.IsDone(), valid: valid(s), vol: vol(s), faces: s.faces.length };
  });

  await step('a cylinder with its top open, 1 mm inward', () => {
    const c = r.makeCylinder(10, 30, [0, 0, 0], [0, 0, 1]),
      mk = thick(c, [topOf(c)], -1),
      s = r.cast(mk.Shape());
    return { done: mk.IsDone(), valid: valid(s), vol: vol(s), exact: +(Math.PI * (100 * 30 - 81 * 29)).toFixed(3), faces: s.faces.length };
  });

  await step('nothing opened: a closed box made hollow (offset shape, then cut)', () => {
    const b = box(60, 40, 20);
    const mk = new OC.BRepOffsetAPI_MakeOffsetShape();
    mk.PerformByJoin(b.wrapped, -2, 1e-3, OC.BRepOffset_Mode.BRepOffset_Skin, false, false, OC.GeomAbs_JoinType.GeomAbs_Arc, false);
    const inner = r.cast(mk.Shape());
    return { done: mk.IsDone(), innerType: inner.constructor.name, innerVol: vol(inner) };
  });

  await step('thicker than the box is deep: what it says', () => {
    const b = box(60, 40, 3),
      mk = thick(b, [topOf(b)], -5),
      s = r.cast(mk.Shape());
    return { done: mk.IsDone(), valid: valid(s), vol: vol(s), faces: s.faces.length };
  });
} catch (e) {
  out.fatal = message(e);
}
postMessage(out);
