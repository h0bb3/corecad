// Spike: mirror. Does BRepBuilderAPI_Transform make the mirror image of a solid in a plane, valid and with
// its faces turned the right way out, what does its history say about the faces, and does the image join
// with the original where they meet (a symmetric part made from its half)? Answers go back as one message.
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

/** The mirror image of `shape` in the plane through `p` with normal `n`, by BRepBuilderAPI_Transform. */
function mirrored(shape, p, n) {
  const t = new OC.gp_Trsf();
  const ax = new OC.gp_Ax2(new OC.gp_Pnt(...p), new OC.gp_Dir(...n));
  t.SetMirror(ax);
  const mk = new OC.BRepBuilderAPI_Transform(shape.wrapped, t, true, false); // as replicad's own transform makes it
  return mk;
}

try {
  await step('init kernel', async () => {
    OC = await opencascade();
    r.setOC(OC);
    return {
      transform: Object.getOwnPropertyNames(OC.BRepBuilderAPI_Transform.prototype).filter((k) => !k.startsWith('_')),
      setMirror: Object.getOwnPropertyNames(OC.gp_Trsf.prototype).filter((k) => /Mirror/.test(k)),
    };
  });

  await step('an L-shaped block mirrored in the plane x = 0', () => {
    const L = r.makeBox([10, 0, 0], [40, 20, 10]).fuse(r.makeBox([10, 0, 10], [20, 20, 30]));
    const mk = mirrored(L, [0, 0, 0], [1, 0, 0]),
      img = r.cast(mk.Shape());
    const faces = L.faces.map((f) => {
      const m = mk.Modified(f.wrapped);
      return listCount(m);
    });
    // the image face of the first face: is it where the mirror puts it, and does it face the mirrored way?
    const f0 = L.faces[0],
      m0 = mk.Modified(f0.wrapped),
      i0 = r.cast(m0.First());
    return {
      type: img.constructor.name,
      valid: valid(img),
      vol: vol(img),
      exact: vol(L),
      bbox: bbox(img),
      faces: img.faces.length,
      modifiedPerFace: faces,
      first: { from: f0.center.toTuple().map((v) => +v.toFixed(3)), to: i0.center.toTuple().map((v) => +v.toFixed(3)), nFrom: f0.normalAt().toTuple().map((v) => +v.toFixed(3)), nTo: i0.normalAt().toTuple().map((v) => +v.toFixed(3)) },
      sameOrder: img.faces.every((f, i) => Math.hypot(...['x', 'y', 'z'].map((k, j) => f.center[k] - [-1, 1, 1][j] * L.faces[i].center[k])) < 1e-9),
    };
  });

  await step('which way the faces of an image face: a point a little along normalAt, inside or outside the image', () => {
    const b = r.makeBox([10, 0, 0], [40, 20, 10]);
    const img = r.cast(mirrored(b, [0, 0, 0], [1, 0, 0]).Shape());
    const solidOf = (s) => (s.solids?.length ? s.solids[0] : s);
    const outside = (s, f) => {
      const c = f.center.toTuple(),
        n = f.normalAt().toTuple(),
        p = c.map((v, i) => v + 0.5 * n[i]);
      // no BRepClass3d_SolidClassifier in this build: a tiny cube there, and what it has in common with the solid
      const probe = r.makeBox(p.map((v) => v - 0.1), p.map((v) => v + 0.1));
      return vol(solidOf(s).clone().intersect(probe)) < 1e-6;
    };
    return {
      original: b.faces.map((f) => outside(b, f)),
      image: img.faces.map((f) => outside(img, f)),
      orientations: img.faces.map((f) => f.wrapped.Orientation_1?.() ?? f.wrapped.Orientation?.()).map((o) => (typeof o === 'object' ? o.value : o)),
      imageNormals: img.faces.map((f) => f.normalAt().toTuple().map((v) => +v.toFixed(3))),
      imageCenters: img.faces.map((f) => f.center.toTuple().map((v) => +v.toFixed(3))),
    };
  });

  await step('a half mirrored in its own cut face and joined: one solid, the seam gone', () => {
    const half = r.makeBox([0, 0, 0], [30, 20, 10]).cut(r.makeCylinder(4, 30, [20, 10, -10], [0, 0, 1]));
    const mk = mirrored(half, [0, 0, 0], [1, 0, 0]),
      img = r.cast(mk.Shape());
    const joined = half.fuse(img, { simplify: true });
    return { valid: valid(joined), type: joined.constructor.name, solids: joined.solids.length, vol: vol(joined), exact: +(2 * (6000 - Math.PI * 16 * 10)).toFixed(3), faces: joined.faces.length, bbox: bbox(joined) };
  });

  await step('a part mirrored in a slanted plane: the image is the same size', () => {
    const b = r.makeBox([0, 0, 0], [20, 10, 5]);
    const n = [1, 1, 0].map((v) => v / Math.SQRT2),
      mk = mirrored(b, [30, 0, 0], n),
      img = r.cast(mk.Shape());
    return { valid: valid(img), vol: vol(img), exact: 1000 };
  });

  await step('replicad’s own mirror, for comparison', () => {
    const b = r.makeBox([10, 0, 0], [40, 20, 10]);
    const img = b.clone().mirror('YZ');
    return { valid: valid(img), vol: vol(img), bbox: bbox(img) };
  });
} catch (e) {
  out.fatal = message(e);
}
postMessage(out);
