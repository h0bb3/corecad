// Spike: sweep. Does BRepOffsetAPI_MakePipe (and MakePipeShell) carry a flat profile along a path of
// lines and arcs into a valid solid, how exact is it, what happens at a sharp corner of the path, and what
// does its history say (which face each edge of the profile makes along each edge of the path, the ends)?
// Answers go back as one message.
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
const bbox = (s) => {
  const b = s.boundingBox;
  try {
    return b.bounds.map((p) => p.map((v) => +v.toFixed(3)));
  } finally {
    b.delete();
  }
};
const listCount = (l) => l.Size();
/** A circle of radius `rad` round `c` in the plane with normal `n`: the face of a profile. */
const disc = (c, rad, n) => r.makeFace(r.assembleWire([r.makeCircle(rad, c, n)]));
const pathOf = (...edges) => r.assembleWire(edges);

/** MakePipe of a profile face along a path wire; then the solid, and what its history says. */
function pipe(path, profile) {
  const mk = new OC.BRepOffsetAPI_MakePipe(path.wrapped, profile.wrapped);
  mk.Build?.();
  return mk;
}

try {
  await step('init kernel', async () => {
    OC = await opencascade();
    r.setOC(OC);
    return {
      pipe: Object.getOwnPropertyNames(OC.BRepOffsetAPI_MakePipe.prototype).filter((k) => !k.startsWith('_')),
      pipeShell: Object.getOwnPropertyNames(OC.BRepOffsetAPI_MakePipeShell.prototype).filter((k) => !k.startsWith('_')),
      transitions: Object.keys(OC.BRepBuilderAPI_TransitionMode ?? {}),
    };
  });

  await step('a circle r 3 along a straight line 50 long: a rod', () => {
    const mk = pipe(pathOf(r.makeLine([0, 0, 0], [0, 50, 0])), disc([0, 0, 0], 3, [0, 1, 0])),
      s = r.cast(mk.Shape());
    return { done: mk.IsDone(), type: s.constructor.name, valid: valid(s), vol: vol(s), exact: +(Math.PI * 9 * 50).toFixed(3), faces: s.faces.length, bbox: bbox(s) };
  });

  await step('a circle r 3 along a line, a quarter bend of radius 20, a line: a bent pipe', () => {
    const a = r.makeLine([0, 0, 0], [0, 30, 0]),
      bend = r.makeThreePointArc([0, 30, 0], [20 - 20 * Math.cos(Math.PI / 4), 30 + 20 * Math.sin(Math.PI / 4), 0], [20, 50, 0]),
      b = r.makeLine([20, 50, 0], [60, 50, 0]);
    const path = pathOf(a, bend, b),
      profile = disc([0, 0, 0], 3, [0, 1, 0]),
      mk = pipe(path, profile),
      s = r.cast(mk.Shape());
    // its history: the face each edge of the profile makes along each edge of the path, and the two ends
    let generated = null,
      ends = null;
    try {
      generated = path.edges.map((pe) => profile.edges.map((fe) => {
        const g = mk.Generated(pe.wrapped, fe.wrapped);
        return g.IsNull?.() ? 0 : 1;
      }));
    } catch (e) {
      generated = 'Generated(spine, profile): ' + message(e);
    }
    try {
      ends = { first: r.cast(mk.FirstShape()).constructor.name, last: r.cast(mk.LastShape()).constructor.name };
    } catch (e) {
      ends = 'FirstShape/LastShape: ' + message(e);
    }
    return { done: mk.IsDone(), valid: valid(s), vol: vol(s), exact: +(Math.PI * 9 * (30 + (Math.PI / 2) * 20 + 40)).toFixed(3), faces: s.faces.length, generated, ends };
  });

  await step('a square 6 x 6 along two lines that meet at a right angle (a sharp corner), MakePipe', () => {
    const path = pathOf(r.makeLine([0, 0, 0], [0, 30, 0]), r.makeLine([0, 30, 0], [30, 30, 0]));
    const sq = r.makeFace(r.assembleWire([r.makeLine([-3, 0, -3], [3, 0, -3]), r.makeLine([3, 0, -3], [3, 0, 3]), r.makeLine([3, 0, 3], [-3, 0, 3]), r.makeLine([-3, 0, 3], [-3, 0, -3])]));
    const mk = pipe(path, sq),
      s = r.cast(mk.Shape());
    return { done: mk.IsDone(), valid: valid(s), vol: vol(s), mitred: 36 * 60, faces: s.faces.length };
  });

  await step('the same with MakePipeShell, right corners', () => {
    const path = pathOf(r.makeLine([0, 0, 0], [0, 30, 0]), r.makeLine([0, 30, 0], [30, 30, 0]));
    const w = r.assembleWire([r.makeLine([-3, 0, -3], [3, 0, -3]), r.makeLine([3, 0, -3], [3, 0, 3]), r.makeLine([3, 0, 3], [-3, 0, 3]), r.makeLine([-3, 0, 3], [-3, 0, -3])]);
    const mk = new OC.BRepOffsetAPI_MakePipeShell(path.wrapped);
    mk.SetTransitionMode(OC.BRepBuilderAPI_TransitionMode.BRepBuilderAPI_RightCorner);
    mk.Add_1 ? mk.Add_1(w.wrapped, false, false) : mk.Add(w.wrapped, false, false);
    mk.Build();
    mk.MakeSolid();
    const s = r.cast(mk.Shape());
    return { done: mk.IsDone(), type: s.constructor.name, valid: valid(s), vol: vol(s), mitred: 36 * 60, faces: s.faces.length };
  });

  /** MakePipeShell of one wire along a path, right corners, made solid. */
  const shell = (path, wire) => {
    const mk = new OC.BRepOffsetAPI_MakePipeShell(path.wrapped);
    mk.SetTransitionMode(OC.BRepBuilderAPI_TransitionMode.BRepBuilderAPI_RightCorner);
    mk.Add(wire.wrapped, false, false);
    mk.Build();
    mk.MakeSolid();
    return mk;
  };
  await step('MakePipeShell along the bent path: as exact; its history per edge of the profile; its ends', () => {
    const a = r.makeLine([0, 0, 0], [0, 30, 0]),
      bend = r.makeThreePointArc([0, 30, 0], [20 - 20 * Math.cos(Math.PI / 4), 30 + 20 * Math.sin(Math.PI / 4), 0], [20, 50, 0]),
      b = r.makeLine([20, 50, 0], [60, 50, 0]);
    const w = r.assembleWire([r.makeCircle(3, [0, 0, 0], [0, 1, 0])]),
      mk = shell(pathOf(a, bend, b), w),
      s = r.cast(mk.Shape());
    const perEdge = w.edges.map((e) => listCount(mk.Generated(e.wrapped)));
    return { done: mk.IsDone(), type: s.constructor.name, valid: valid(s), vol: vol(s), exact: +(Math.PI * 9 * (30 + (Math.PI / 2) * 20 + 40)).toFixed(3), faces: s.faces.length, perEdge, first: r.cast(mk.FirstShape()).constructor.name, last: r.cast(mk.LastShape()).constructor.name };
  });
  await step('MakePipeShell, a square round the sharp corner: what each side of the square makes', () => {
    const path = pathOf(r.makeLine([0, 0, 0], [0, 30, 0]), r.makeLine([0, 30, 0], [30, 30, 0]));
    const w = r.assembleWire([r.makeLine([-3, 0, -3], [3, 0, -3]), r.makeLine([3, 0, -3], [3, 0, 3]), r.makeLine([3, 0, 3], [-3, 0, 3]), r.makeLine([-3, 0, 3], [-3, 0, -3])]);
    const mk = shell(path, w),
      s = r.cast(mk.Shape());
    const found = (raw) => s.faces.findIndex((f) => f.wrapped.IsSame(raw));
    const perEdge = w.edges.map((e) => {
      const l = mk.Generated(e.wrapped),
        out = [];
      while (!l.IsEmpty()) {
        out.push(found(l.First()));
        l.RemoveFirst();
      }
      return out;
    });
    const firstFace = found(mk.FirstShape()),
      lastFace = found(mk.LastShape());
    return { valid: valid(s), vol: vol(s), faces: s.faces.length, perEdge, firstFace, lastFace };
  });
  await step('MakePipeShell round a closed circle: a ring', () => {
    const w = r.assembleWire([r.makeCircle(3, [30, 0, 0], [0, 1, 0])]),
      mk = shell(pathOf(r.makeCircle(30, [0, 0, 0], [0, 0, 1])), w),
      s = r.cast(mk.Shape());
    return { done: mk.IsDone(), type: s.constructor.name, valid: valid(s), vol: vol(s), exact: +(2 * Math.PI * Math.PI * 30 * 9).toFixed(3), faces: s.faces.length };
  });
  await step('MakePipeShell, a tube: the outer swept, the hole swept, one cut from the other', () => {
    const path = pathOf(r.makeLine([0, 0, 0], [0, 30, 0]), r.makeLine([0, 30, 0], [30, 30, 0]));
    const outer = r.cast(shell(path, r.assembleWire([r.makeCircle(5, [0, 0, 0], [0, 1, 0])])).Shape()),
      inner = r.cast(shell(path, r.assembleWire([r.makeCircle(3, [0, 0, 0], [0, 1, 0])])).Shape()),
      s = outer.cut(inner);
    return { valid: valid(s), vol: vol(s), outer: vol(outer), inner: vol(inner) };
  });

  await step('a circle r 3 round a closed circle of radius 30: a ring', () => {
    const path = pathOf(r.makeCircle(30, [0, 0, 0], [0, 0, 1]));
    const mk = pipe(path, disc([30, 0, 0], 3, [0, 1, 0])),
      s = r.cast(mk.Shape());
    return { done: mk.IsDone(), type: s.constructor.name, valid: valid(s), vol: vol(s), exact: +(2 * Math.PI * Math.PI * 30 * 9).toFixed(3), faces: s.faces.length };
  });

  await step('a profile that is not at the start of the path: where does the solid go?', () => {
    const mk = pipe(pathOf(r.makeLine([0, 0, 0], [0, 50, 0])), disc([10, 0, 0], 3, [0, 1, 0])),
      s = r.cast(mk.Shape());
    return { valid: valid(s), vol: vol(s), bbox: bbox(s) };
  });

  await step('a profile with a hole (a tube)', () => {
    const face = r.makeFace(r.assembleWire([r.makeCircle(5, [0, 0, 0], [0, 1, 0])]), [r.assembleWire([r.makeCircle(3, [0, 0, 0], [0, -1, 0])])]);
    const mk = pipe(pathOf(r.makeLine([0, 0, 0], [0, 40, 0])), face),
      s = r.cast(mk.Shape());
    return { valid: valid(s), vol: vol(s), exact: +(Math.PI * 16 * 40).toFixed(3), faces: s.faces.length };
  });
} catch (e) {
  out.fatal = message(e);
}
postMessage(out);
