// Spike: loft. Does BRepOffsetAPI_ThruSections make a valid solid through closed outlines on parallel
// planes, ruled and smooth, how exact is it, what happens between a square and a circle (different numbers of
// edges), and what does its history say about the faces? Answers go back as one message.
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
const listCount = (l) => l.Size();
const square = (side, z, cx = 0, cy = 0) => {
  const h = side / 2,
    p = [[cx - h, cy - h, z], [cx + h, cy - h, z], [cx + h, cy + h, z], [cx - h, cy + h, z]];
  return r.assembleWire(p.map((q, i) => r.makeLine(q, p[(i + 1) % 4])));
};
const ring = (rad, z) => r.assembleWire([r.makeCircle(rad, [0, 0, z], [0, 0, 1])]);

/** ThruSections through wires, in order. */
function loft(wires, ruled = false) {
  const mk = new OC.BRepOffsetAPI_ThruSections(true, ruled, 1e-6);
  for (const w of wires) mk.AddWire(w.wrapped);
  mk.Build();
  return mk;
}

try {
  await step('init kernel', async () => {
    OC = await opencascade();
    r.setOC(OC);
    return { thru: Object.getOwnPropertyNames(OC.BRepOffsetAPI_ThruSections.prototype).filter((k) => !k.startsWith('_')) };
  });

  await step('a square 20 at z 0 to a square 10 at z 10, ruled: a frustum of a pyramid', () => {
    const a = square(20, 0),
      b = square(10, 10),
      mk = loft([a, b], true),
      s = r.cast(mk.Shape());
    const perEdge = a.edges.map((e) => listCount(mk.Generated(e.wrapped)));
    let ends = null;
    try {
      ends = [r.cast(mk.FirstShape()).constructor.name, r.cast(mk.LastShape()).constructor.name];
    } catch (e) {
      ends = message(e);
    }
    return { done: mk.IsDone(), type: s.constructor.name, valid: valid(s), vol: vol(s), exact: +((10 / 3) * (400 + 100 + 200)).toFixed(3), faces: s.faces.length, perEdge, perEdgeLast: b.edges.map((e) => listCount(mk.Generated(e.wrapped))), ends };
  });

  await step('the same, smooth (two sections: the same solid?)', () => {
    const mk = loft([square(20, 0), square(10, 10)], false),
      s = r.cast(mk.Shape());
    return { valid: valid(s), vol: vol(s), exact: +((10 / 3) * 700).toFixed(3) };
  });

  await step('a circle r 10 to a circle r 5, 10 apart: a cone frustum', () => {
    const mk = loft([ring(10, 0), ring(5, 10)]),
      s = r.cast(mk.Shape());
    return { valid: valid(s), vol: vol(s), exact: +((Math.PI * 10 / 3) * (100 + 50 + 25)).toFixed(3), faces: s.faces.length };
  });

  await step('a square 20 to a circle r 8, 20 apart: different numbers of edges', () => {
    const a = square(20, 0),
      b = ring(8, 20),
      mk = loft([a, b]),
      s = r.cast(mk.Shape());
    return { valid: valid(s), vol: vol(s), between: [+(Math.PI * 64 * 20).toFixed(1), 400 * 20], faces: s.faces.length, perEdge: a.edges.map((e) => listCount(mk.Generated(e.wrapped))), perEdgeLast: b.edges.map((e) => listCount(mk.Generated(e.wrapped))) };
  });

  await step('three squares, 20, 10, 20 at z 0, 10, 20: smooth and ruled', () => {
    const smooth = r.cast(loft([square(20, 0), square(10, 10), square(20, 20)]).Shape()),
      ruled = r.cast(loft([square(20, 0), square(10, 10), square(20, 20)], true).Shape());
    return { smooth: { valid: valid(smooth), vol: vol(smooth), faces: smooth.faces.length }, ruled: { valid: valid(ruled), vol: vol(ruled), exact: +(2 * (10 / 3) * 700).toFixed(3), faces: ruled.faces.length } };
  });

  await step('a square turned 45 degrees from the one below: does it twist?', () => {
    const p = [[10, 0, 10], [0, 10, 10], [-10, 0, 10], [0, -10, 10]].map((q) => q);
    const turned = r.assembleWire(p.map((q, i) => r.makeLine(q, p[(i + 1) % 4])));
    const s = r.cast(loft([square(20, 0), turned], true).Shape());
    return { valid: valid(s), vol: vol(s), faces: s.faces.length };
  });

  await step('sections on non-parallel planes (a bend)', () => {
    const p = [[20, -5, 0], [20, 5, 0], [20, 5, 10], [20, -5, 10]];
    const side = r.assembleWire(p.map((q, i) => r.makeLine(q, p[(i + 1) % 4])));
    const s = r.cast(loft([square(10, 0), side]).Shape());
    return { valid: valid(s), vol: vol(s), faces: s.faces.length };
  });
} catch (e) {
  out.fatal = message(e);
}
postMessage(out);
