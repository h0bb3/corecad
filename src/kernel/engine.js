import { hash64, geometryKey } from '../core/hash.js';
import * as Mat from '../core/mat.js';
import { upgrade } from '../doc/schema.js';
import { partById, worldOf, contentOf, consumedIn, buildOrder, sceneOf, appearanceOf, descendantsOf } from '../doc/parts.js';
import { evaluate, emptyState } from './features.js';
import { packBody, meshOf, topoOf } from './topo.js';
import { weld, package3mf } from './threemf.js';
import { packageGlb } from './glb.js';
import { zip } from '../core/zip.js';
import { dispose, movedShape, bounds, intersectSolids, facesDistance, faceContours } from './shapes.js';
import { MIN_INTERFERENCE_VOLUME, boxesOverlap, sortInterferences } from '../view/interference.js';
import { DEFAULT_CLEARANCE_MM, MESH_DEVIATION, boxesWithin, classifyClearance, indexMesh, meshDistance, nearFaces, sortClearances } from '../view/clearance.js';
import { kernel, heapBytes, errorText, isFatal, scope } from './occ.js';
import { gunzipBytes, gunzipText } from '../core/pack.js';
import { STL_BYTES } from '../core/stl.js';
import { BBOX_GROW } from '../core/tol.js';

/** A colour as the kernel must be given it for a STEP file to hold the colour that was meant: the kernel
 *  takes the numbers as linear light and writes them out encoded, so they are decoded first. */
function forStep(hex) {
  const linear = (i) => {
    const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255,
      l = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    return Math.round(l * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return '#' + linear(0) + linear(1) + linear(2);
}

/**
 * Builds the model. Every part has its own history: its features, in document order, starting
 * from nothing. Parts are built in an order that puts a part after the parts its combine
 * features take as tools. A prefix cache with explicit ownership keeps what did not change;
 * cache entries share immutable body states.
 *
 * A job may look back in one history: `roll: { part, count }` builds only the first `count`
 * features of that part (the others are 'rolled'), every other part in full. `count` alone is
 * the same over the whole feature list, for a project of one part.
 */
export function createEngine(post) {
  const cache = new Map(),
    owned = new Set();
  let pinned = new Set(),
    latest = 0,
    latestInterference = 0,
    latestClearance = 0,
    delay = 0,
    lastBodies = [];
  const channel = new MessageChannel(),
    yields = [];
  channel.port1.onmessage = () => yields.shift()?.();
  const yieldNow = () =>
    new Promise((resolve) => {
      yields.push(resolve);
      channel.port2.postMessage(0);
    });
  const own = (x) => {
    owned.add(x);
    return x;
  };
  function collect(capacity = 96) {
    for (const key of cache.keys()) {
      if (cache.size <= capacity) break;
      if (!pinned.has(key)) cache.delete(key);
    }
    const live = new Set([
      ...lastBodies,
      ...[...cache.values()].flatMap((e) => [...e.state.bodies, ...(e.tool ? [e.tool] : [])]),
    ]);
    for (const b of owned)
      if (!live.has(b)) {
        dispose(b);
        owned.delete(b);
      }
  }
  /** Unpacked imports by format and packed content, shared by copies of a part. */
  const unpacked = new Map();
  async function rebuild(job, exporting = false) {
    const doc = upgrade(job.doc),
      features = doc.features,
      limit = Math.min(job.count ?? features.length, features.length),
      roll = job.roll ?? null,
      start = performance.now();
    const superseded = () => {
      collect();
      return { status: 'superseded', seq: job.seq };
    };
    const world = worldOf(doc),
      consumed = consumedIn(doc),
      { order, cyclic } = buildOrder(doc);
    // Features are built synchronously. Unpack once before the build, even with several copies.
    const imported = new Map(), needed = new Set();
    for (const f of features) {
      const packed = f.type === 'import' ? f.data?.gzip : null;
      if (typeof packed !== 'string') continue;
      const key = f.format + ':' + packed;
      needed.add(key);
      if (!unpacked.has(key)) {
        const stl = f.format === 'stl';
        if (stl && packed.length > 2 * STL_BYTES) continue;
        const data = stl ? gunzipBytes(packed, STL_BYTES) : gunzipText(packed);
        unpacked.set(key, await data.catch(() => null));
      }
      imported.set(f.id, unpacked.get(key));
    }
    for (const key of unpacked.keys()) if (!needed.has(key)) unpacked.delete(key);
    const results = new Map(),
      keys = [],
      final = new Map(), // part id -> { state, key }
      used = new Map(); // tool part -> the part whose combine used it up
    let recomputed = 0,
      evaluated = 0,
      focus = null; // { part, before: ModelState, tool, feature }
    const total = features.filter((f, i) => i < limit).length;

    /** The bodies a combine feature of `part` works with, and text that changes when they do. */
    function toolsFor(f, part) {
      const tools = [];
      let text = '';
      const base = Mat.invert(world.get(part.id));
      for (const t of f.tools ?? []) {
        const toolPart = partById(doc, t);
        if (!toolPart) return { error: { code: 'tool-lost', message: 'A part this was combined with no longer exists. Edit the feature and choose the parts again.' } };
        for (const item of contentOf(doc, t, consumed)) {
          if (item.from === part.id || cyclic.has(part.id) && cyclic.has(item.from))
            return { error: { code: 'tool-cycle', message: 'A part cannot be combined with something that is built from it.' } };
          const built = final.get(item.from);
          if (!built) return { error: { code: 'tool-cycle', message: 'A part cannot be combined with something that is built from it.' } };
          const matrix = Mat.mul(base, Mat.mul(world.get(t), item.rel));
          for (const body of built.state.bodies) {
            tools.push({ body, matrix });
            text += `\n${body.key}@${Mat.key(matrix)}`;
          }
        }
      }
      if (!tools.length) return { error: { code: 'no-tool', message: 'The parts to combine with have no solid.' } };
      return { tools, text };
    }

    const globalIndex = new Map(features.map((f, i) => [f.id, i]));
    for (const partId of order) {
      const part = partById(doc, partId);
      let state = emptyState(),
        key = '0',
        index = 0;
      for (const f of features) {
        if (f.part !== partId) continue;
        const at = index++;
        if (globalIndex.get(f.id) >= limit || (roll && roll.part === partId && at >= roll.count)) continue;
        let tools = null,
          toolError = null,
          extra = '';
        if (f.type === 'combine' && !f.suppressed) {
          const t = toolsFor(f, part);
          if (t.error) {
            toolError = t.error;
            extra = '\n!' + t.error.code;
          } else {
            tools = t.tools;
            extra = t.text;
          }
        }
        const before = state;
        // a thread is built otherwise for a drawing (features.js, threadForDrawing): kept apart in the cache
        if (job.drawing && f.type === 'revolve' && f.rise > 0) extra += '\n#drawing';
        key = hash64(key + '\n' + geometryKey(f) + extra);
        keys.push(key);
        await yieldNow();
        if (!exporting && latest !== job.seq) return superseded();
        let entry = cache.get(key);
        const cached = !!entry;
        if (!entry) {
          post({ type: 'progress', seq: job.seq, featureId: f.id, index: evaluated, total, key });
          if (delay) await new Promise((r) => setTimeout(r, delay));
          if (!exporting && latest !== job.seq) return superseded();
          const t = performance.now();
          recomputed++;
          try {
            if (job.poison?.includes(key))
              throw Error(
                'This operation was stopped or crashed the kernel. Change its parameters to retry.'
              );
            if (f.suppressed) entry = { state, result: { id: f.id, status: 'suppressed' } };
            else {
              const out = evaluate(f, state, { key, own, tools, toolError, imported, drawing: !!job.drawing });
              entry = {
                ...out,
                result: { id: f.id, status: out.result.code ? 'warning' : 'ok', ...out.result },
              };
            }
          } catch (e) {
            if (isFatal(e)) {
              e.during = { featureId: f.id, key };
              throw e;
            }
            entry = {
              state,
              result: {
                id: f.id,
                status: 'error',
                code: e.code ?? 'kernel',
                message: errorText(e),
                ...e.data,
              },
            };
          }
          entry.result.ms = performance.now() - t;
          cache.set(key, entry);
        } else {
          cache.delete(key);
          cache.set(key, entry);
        }
        state = entry.state;
        evaluated++;
        results.set(f.id, { ...entry.result, cached });
        if (f.type === 'combine' && !f.keep && ['ok', 'warning'].includes(entry.result.status))
          for (const t of f.tools) if (!used.has(t)) used.set(t, partId);
        // The feature being looked at: the last one built of the part looked back in, or (with
        // `count` alone) the last one of the whole list.
        if (roll ? roll.part === partId : globalIndex.get(f.id) === limit - 1)
          focus = { part: partId, before, tool: entry.tool, feature: f };
      }
      final.set(partId, { state, key });
    }
    if (!exporting && latest !== job.seq) return superseded();
    const out = features.map((f) => {
      if (results.has(f.id)) return results.get(f.id);
      const part = partById(doc, f.part);
      if (!part || part.link)
        return { id: f.id, status: 'error', code: 'no-part', message: 'This feature belongs to no part.', cached: false, ms: 0 };
      return { id: f.id, status: 'rolled', cached: false, ms: 0 };
    });
    const bodiesOf = (swap = null) =>
      doc.parts.flatMap((p) =>
        p.link ? [] : (swap?.part === p.id ? swap.state : final.get(p.id)?.state ?? emptyState()).bodies.map((b) => ({ body: b, part: p.id }))
      );
    const all = bodiesOf();
    lastBodies = all.map((x) => x.body);
    if (job.purpose === 'commit') pinned = new Set(keys);
    const capacity = Math.max(96, features.length * 3);
    if (exporting) {
      collect(capacity);
      return { doc, features: out, bodies: all, used };
    }
    const pack = (list) => list.map(({ body, part }) => ({ ...packBody(body), part }));
    const result = {
      status: 'done',
      seq: job.seq,
      tag: job.tag,
      count: limit,
      features: out,
      bodies: pack(all),
      used: Object.fromEntries(used),
      ...(job.before ? { before: pack(focus ? bodiesOf({ part: focus.part, state: focus.before }) : all) } : {}),
      stats: {
        recomputed,
        cached: evaluated - recomputed,
        ms: performance.now() - start,
        heap: heapBytes(),
      },
    };
    if (job.tool && focus?.tool) {
      const mesh = packBody(focus.tool).mesh;
      result.tool = {
        positions: mesh.positions,
        normals: mesh.normals,
        indices: mesh.indices,
        op: focus.feature.operation ?? 'cut',
        part: focus.part,
      };
    }
    collect(capacity);
    result.stats.prefixes = cache.size;
    result.stats.ownedShapes = owned.size;
    return result;
  }
  return {
    setLatest: (seq) => {
      latest = seq;
    },
    setLatestInterference: (seq) => {
      latestInterference = seq;
    },
    setLatestClearance: (seq) => {
      latestClearance = seq;
    },
    debug: (ms) => {
      delay = Math.max(0, Math.min(ms, 2000));
    },
    rebuild,
    /**
     * The visible solids, each where it stands in the world, as a file. One object for every part that
     * shows something, with the part's name and colour:
     *   '3mf'  a package for slicers: named objects, their colours and the colours of painted faces
     *   'glb'  named meshes with part and face materials for 3D viewers
     *   'step' exact solids, named and coloured
     *   'stl'  a mesh; with job.split and more than one part, a zip of one STL for each part
     *          (an STL file cannot tell one object from another)
     * job.parts: only these parts and what stands under them, instead of everything.
     */
    async export(job) {
      const { doc, features, bodies, used } = await rebuild({ ...job, count: undefined, roll: null }, true),
        { r } = kernel();
      if (features.some((f) => f.status === 'error'))
        throw Error('Resolve failed features before exporting the part.');
      const only = job.parts ? new Set(job.parts.flatMap((id) => [id, ...descendantsOf(doc, id)])) : null,
        items = sceneOf(doc, bodies.map(({ body, part }) => ({ id: body.id, part, body })), used).filter(
          (it) => (!job.bodies || job.bodies.includes(it.id) || job.bodies.includes(it.source)) && (!only || only.has(it.part))
        );
      if (!items.length)
        throw Error(
          only
            ? `${job.parts.map((id) => partById(doc, id)?.name ?? id).join(', ')} shows no solid to export: it is empty, hidden, or was used up as a tool.`
            : 'There are no visible solids to export.'
        );
      if (!['3mf', 'glb', 'step', 'stl'].includes(job.format)) throw Error('Choose 3MF, GLB, STL or STEP.');
      // The parts, in the order of the document, each with what it shows and a name of its own.
      const objects = [],
        byPart = new Map(),
        taken = new Set();
      for (const it of items) {
        if (!byPart.has(it.part)) {
          const base = partById(doc, it.part)?.name ?? 'Part';
          let name = base;
          for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
          taken.add(name);
          byPart.set(it.part, { name, items: [] });
          objects.push(byPart.get(it.part));
        }
        byPart.get(it.part).items.push(it);
      }
      const look = (it) => appearanceOf(doc, it, topoOf(it.body).faces),
        MESH = { tolerance: 0.02, angularTolerance: 0.2 };
      if (job.format === '3mf' || job.format === 'glb') {
        const glb = job.format === 'glb',
          colors = [],
          colorOf = (hex) => {
            const c = hex.toLowerCase();
            if (!colors.includes(c)) colors.push(c);
            return colors.indexOf(c);
          };
        const out = objects.map((o) => {
          const mesh = { vertices: [], normals: [], triangles: [], colors: [] };
          let own = null;
          for (const it of o.items) {
            const m = it.body.shape.mesh(MESH),
              a = look(it),
              faceOf = new Map(it.body.faces.map((f, i) => [f.hashCode, i])),
              tri = new Int32Array(m.triangles.length / 3).fill(-1);
            own ??= a.color;
            for (const g of m.faceGroups) {
              const hex = a.faces.get(faceOf.get(g.faceId));
              if (hex) tri.fill(colorOf(hex), g.start / 3, (g.start + g.count) / 3);
            }
            const placed = (values, transform) => {
              if (Mat.isIdentity(it.matrix)) return values;
              const result = new Float64Array(values.length);
              for (let i = 0; i < values.length; i += 3)
                result.set(transform(it.matrix, [values[i], values[i + 1], values[i + 2]]), i);
              return result;
            };
            // Welding across faces would lose the different normals at a sharp edge.
            if (glb) for (const n of placed(m.normals, Mat.dir)) mesh.normals.push(n);
            const vertices = placed(m.vertices, Mat.point),
              w = glb ? { vertices, triangles: m.triangles, colors: tri } : weld(vertices, m.triangles, (t) => tri[t]),
              offset = mesh.vertices.length / 3;
            for (const v of w.vertices) mesh.vertices.push(v);
            for (const i of w.triangles) mesh.triangles.push(i + offset);
            for (const c of w.colors) mesh.colors.push(c);
          }
          // A part without a colour that has painted faces still needs one for the rest of it.
          const painted = mesh.colors.some((c) => c >= 0);
          return { name: o.name, color: own ? colorOf(own) : painted ? colorOf('#bac8ca') : -1, ...mesh };
        });
        const write = glb ? packageGlb : package3mf;
        return write({ title: doc.meta?.name ?? 'CoreCAD', objects: out, colors }).buffer;
      }
      const placed = (it) => (Mat.isIdentity(it.matrix) ? it.body.shape.clone() : movedShape(it.body.shape, it.matrix)),
        made = [],
        keep = (shape) => (made.push(shape), shape);
      try {
        if (job.format === 'step')
          return await r
            .exportSTEP(
              objects.flatMap((o) =>
                o.items.map((it, i) => ({
                  shape: keep(placed(it)),
                  name: (!it.instance && doc.bodies[it.id]?.name) || (o.items.length > 1 ? `${o.name} ${i + 1}` : o.name),
                  ...(look(it).color ? { color: forStep(look(it).color) } : {}),
                }))
              )
            )
            .arrayBuffer();
        const stl = async (its) => {
          const compound = r.makeCompound(its.map((it) => keep(placed(it))));
          try {
            return await compound.blobSTL({ binary: true, ...MESH }).arrayBuffer();
          } finally {
            compound.delete();
          }
        };
        if (!job.split || objects.length < 2) return await stl(items);
        const files = [];
        for (const o of objects) files.push({ name: o.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') + '.stl', data: new Uint8Array(await stl(o.items)) });
        return zip(files).buffer;
      } finally {
        for (const shape of made) {
          try {
            shape.delete();
          } catch {
            /* already deleted */
          }
        }
      }
    },
    /**
     * The lines of views of parts, for a drawing: what OpenCascade's hidden-line removal (HLRBRep_Algo) sees
     * of the solids of job.parts (and what stands under them), where they stand, looking from each of
     * job.looks: { [name]: { dir, x } }, `dir` towards the eye and `x` across. Each view is
     * { visible, smooth, hidden }, lists of polylines [x0, y0, x1, y1, ...] in mm along x and up (dir × x),
     * from the origin of space: `visible` the sharp edges and outlines that are seen, `smooth` where faces
     * meet without a corner (the edge of a fillet), `hidden` the edges and outlines behind the solid.
     * job.hidden: the looks whose hidden lines are wanted.
     */
    async views(job) {
      const { doc, features, bodies, used } = await rebuild({ ...job, count: undefined, roll: null, drawing: true }, true),
        { OC, r } = kernel();
      if (features.some((f) => f.status === 'error')) throw Error('Resolve failed features before drawing the part.');
      // the threads of the parts drawn, where they stand: the sheet draws them as ISO 6410 has it
      const placedAt = worldOf(doc),
        inParts = new Set(job.parts.flatMap((id) => [id, ...descendantsOf(doc, id)])),
        threads = features.flatMap((x) => {
          const part = x.thread && doc.features.find((g) => g.id === x.id)?.part;
          if (!part || !inParts.has(part)) return [];
          const m = placedAt.get(part);
          return [{ ...x.thread, p0: Mat.point(m, x.thread.p0), p1: Mat.point(m, x.thread.p1) }];
        });
      const only = new Set(job.parts.flatMap((id) => [id, ...descendantsOf(doc, id)])),
        items = sceneOf(doc, bodies.map(({ body, part }) => ({ id: body.id, part, body })), used).filter((it) => only.has(it.part)),
        out = {},
        none = () => ({ visible: [], smooth: [], hidden: [] });
      if (!items.length) {
        for (const look of Object.keys(job.looks)) out[look] = none();
        return out;
      }
      const s = scope(),
        made = items.map((it) => s(Mat.isIdentity(it.matrix) ? it.body.shape.clone() : movedShape(it.body.shape, it.matrix))),
        compound = s(r.makeCompound(made));
      /** The edges of a result as polylines; a curve is cut into short straight pieces. */
      const lines = (shape) => {
        const list = [];
        if (!shape || shape.IsNull()) return list;
        const c = s(r.cast(shape));
        for (const e of c.edges) {
          s(e);
          OC.BRepLib.BuildCurves3d(e.wrapped);
          const m = e.meshEdges({ tolerance: 0.01, angularTolerance: 0.1 }),
            L = m.lines;
          // pieces end to end; a gap starts another polyline
          let cur = null;
          for (let i = 0; i + 5 < L.length; i += 6) {
            const x0 = L[i],
              y0 = L[i + 1],
              x1 = L[i + 3],
              y1 = L[i + 4];
            if (cur && Math.abs(cur.at(-2) - x0) < 1e-9 && Math.abs(cur.at(-1) - y0) < 1e-9) cur.push(x1, y1);
            else {
              if (cur) list.push(Float32Array.from(cur));
              cur = [x0, y0, x1, y1];
            }
          }
          if (cur) list.push(Float32Array.from(cur));
        }
        return list;
      };
      try {
        for (const [look, cam] of Object.entries(job.looks)) {
          // a section: what lies on the eye's side of its plane is taken away first, and the faces the
          // plane makes are given as outlines (for hatching), in the view's own mm
          let shape = compound,
            cut = [];
          if (cam.cut) {
            const B = 1e5,
              lo = [-B, -B, -B],
              hi = [B, B, B],
              i = cam.cut.n.findIndex((x) => Math.abs(x) > 0.5);
            if (cam.cut.n[i] > 0) lo[i] = cam.cut.c;
            else hi[i] = -cam.cut.c;
            shape = s(s(compound.clone()).cut(s(r.makeBox(lo, hi))));
            const X = cam.x,
              Y = [cam.dir[1] * X[2] - cam.dir[2] * X[1], cam.dir[2] * X[0] - cam.dir[0] * X[2], cam.dir[0] * X[1] - cam.dir[1] * X[0]],
              dot3 = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
            for (const f of shape.faces) {
              s(f);
              if (f.geomType !== 'PLANE') continue;
              const nv = s(f.normalAt()),
                n = [nv.x, nv.y, nv.z];
              if (Math.abs(dot3(n, cam.cut.n)) < 1 - 1e-6) continue;
              const m = f.meshEdges({ tolerance: 0.01, angularTolerance: 0.1 }).lines;
              if (!m.length || Math.abs(dot3([m[0], m[1], m[2]], cam.cut.n) - cam.cut.c) > 1e-4) continue;
              for (let k = 0; k + 5 < m.length; k += 6) {
                const a = [m[k], m[k + 1], m[k + 2]],
                  b = [m[k + 3], m[k + 4], m[k + 5]];
                cut.push(Float32Array.of(dot3(a, X), dot3(a, Y), dot3(b, X), dot3(b, Y)));
              }
            }
          }
          const v = s(new r.ProjectionCamera([0, 0, 0], cam.dir, cam.x)),
            algo = s(new OC.HLRBRep_Algo());
          algo.Add(shape.wrapped, 0);
          algo.Projector(s(new OC.HLRAlgo_Projector(v.wrapped)));
          algo.Update();
          algo.Hide();
          const hlr = s(new OC.HLRBRep_HLRToShape(algo)),
            want = job.hidden?.includes(look);
          out[look] = {
            visible: [...lines(hlr.VCompound()), ...lines(hlr.OutLineVCompound())],
            smooth: lines(hlr.Rg1LineVCompound()),
            hidden: want ? [...lines(hlr.HCompound()), ...lines(hlr.OutLineHCompound())] : [],
            ...(cam.cut ? { cut } : {}),
            threads,
          };
        }
      } finally {
        s.end();
      }
      return out;
    },
    /**
     * Checks all visible solids in the assembled model (true world matrices including current joint
     * positions, independent of Explode) for volumetric overlap above `minVolume` (default 1e-3 mm³).
     */
    async checkInterference(job) {
      const { doc, bodies, used } = await rebuild({ ...job, count: undefined, roll: null }, true),
        minVolume = Number.isFinite(job.minVolume) && job.minVolume >= 0 ? job.minVolume : MIN_INTERFERENCE_VOLUME,
        includeMesh = job.mesh !== false,
        cancellable = !!job.cancellable,
        superseded = () => cancellable && (latest > job.seq || latestInterference > job.seq),
        items = sceneOf(doc, bodies.map(({ body, part }) => ({ id: body.id, part, body })), used),
        n = items.length,
        totalPairs = (n * (n - 1)) / 2;
      if (superseded()) return { status: 'superseded', seq: job.seq };
      if (n < 2) {
        return { pairs: [], unchecked: [], totalVolume: 0, checkedSolids: n, checkedPairs: 0, threshold: minVolume };
      }
      const boxes = items.map((it) => {
        const local = it.body.measures?.bbox ?? bounds(it.body.shape);
        return Mat.isIdentity(it.matrix) ? local : Mat.box(it.matrix, local);
      });
      const candidates = [];
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++)
          if (boxesOverlap(boxes[i], boxes[j])) candidates.push([i, j]);
      if (!candidates.length) {
        return { pairs: [], unchecked: [], totalVolume: 0, checkedSolids: n, checkedPairs: totalPairs, threshold: minVolume };
      }
      const placedShapes = new Map();
      const shapeAt = (idx) => {
        if (!placedShapes.has(idx)) {
          const it = items[idx];
          placedShapes.set(idx, Mat.isIdentity(it.matrix) ? it.body.shape.clone() : movedShape(it.body.shape, it.matrix));
        }
        return placedShapes.get(idx);
      };
      const pairs = [],
        unchecked = [];
      try {
        for (const [i, j] of candidates) {
          await yieldNow();
          if (superseded()) return { status: 'superseded', seq: job.seq };
          const hit = intersectSolids(shapeAt(i), shapeAt(j), { minVolume, mesh: includeMesh });
          if (hit.status === 'none') continue;
          const a = items[i],
            b = items[j],
            nameA = partById(doc, a.part)?.name ?? a.part,
            nameB = partById(doc, b.part)?.name ?? b.part,
            bodyNameA = (!a.instance && doc.bodies?.[a.id]?.name) || null,
            bodyNameB = (!b.instance && doc.bodies?.[b.id]?.name) || null,
            meta = {
              partA: a.part,
              partB: b.part,
              nameA,
              nameB,
              bodyA: a.id,
              bodyB: b.id,
              ...(bodyNameA ? { bodyNameA } : {}),
              ...(bodyNameB ? { bodyNameB } : {}),
            };
          if (hit.status === 'error') {
            unchecked.push({ ...meta, error: hit.message });
            continue;
          }
          pairs.push({
            ...meta,
            volume: hit.volume,
            bbox: hit.bbox,
            ...(hit.mesh ? { mesh: hit.mesh } : {}),
          });
        }
      } finally {
        for (const s of placedShapes.values()) {
          try {
            s.delete();
          } catch {
            /* already deleted */
          }
        }
      }
      if (superseded()) return { status: 'superseded', seq: job.seq };
      const sorted = sortInterferences(pairs),
        totalVolume = sorted.reduce((sum, p) => sum + p.volume, 0);
      return {
        pairs: sorted,
        unchecked,
        totalVolume,
        checkedSolids: n,
        checkedPairs: totalPairs,
        threshold: minVolume,
      };
    },
    /**
     * The pairs of solids nearer to each other than `minMm`, tightest first, each with its least distance and
     * the two points it lies between. `job.solids` ([{ id, source?, part, matrix }]) are the solids to compare and
     * where they stand, as the page shows them (Show alone, a joint being moved); left out: the visible ones.
     *
     * The display meshes say which pairs and which of their faces are near. The kernel then measures those faces,
     * as the gap of a round fit is no larger than what a mesh leaves out. Solid in solid is asked of the same
     * boolean as in checkInterference, so that the two never disagree.
     */
    async checkClearance(job) {
      const { doc, bodies, used } = await rebuild({ ...job, count: undefined, roll: job.roll ?? null }, true),
        minMm = job.minMm ?? DEFAULT_CLEARANCE_MM,
        superseded = () => !!job.cancellable && (latest > job.seq || latestClearance > job.seq),
        built = new Map(bodies.map(({ body, part }) => [body.id, { body, part }])),
        items = job.solids
          ? job.solids.map((s) => ({ ...s, body: built.get(s.source ?? s.id)?.body }))
          : sceneOf(doc, bodies.map(({ body, part }) => ({ id: body.id, part, body })), used),
        n = items.length,
        out = { minMm, checkedSolids: n, checkedPairs: (n * (n - 1)) / 2 },
        pairs = [],
        unchecked = [],
        boxes = items.map((it) => it.body && Mat.box(it.matrix, it.body.measures?.bbox ?? bounds(it.body.shape))),
        indexed = [],
        placedShapes = [],
        indexAt = (i) => (indexed[i] ??= indexMesh(meshOf(items[i].body), items[i].matrix)),
        // a mesh has single precision: far from the origin of its part it is off by more than its chords
        coarse = (it) => 2 ** -22 * Math.max(...(it.body.measures?.bbox ?? bounds(it.body.shape)).flat().map(Math.abs)),
        shapeAt = (i) => (placedShapes[i] ??= movedShape(items[i].body.shape, items[i].matrix));
      if (items.some((it) => !it.body)) throw Error('A visible solid could not be found in the model. Try again when it has been built.');
      try {
        for (let i = 0; i < n; i++)
          for (let j = i + 1; j < n; j++) {
            if (!boxesWithin(boxes[i], boxes[j], minMm + BBOX_GROW)) continue;
            await yieldNow();
            if (superseded()) return { status: 'superseded', seq: job.seq };
            const [a, b] = [items[i], items[j]],
              name = (x) => (!x.instance && doc.bodies?.[x.id]?.name) || null,
              row = {
                partA: a.part,
                partB: b.part,
                nameA: partById(doc, a.part)?.name ?? a.part,
                nameB: partById(doc, b.part)?.name ?? b.part,
                bodyA: a.id,
                bodyB: b.id,
                ...(name(a) ? { bodyNameA: name(a) } : {}),
                ...(name(b) ? { bodyNameB: name(b) } : {}),
              },
              A = indexAt(i),
              B = indexAt(j),
              slack = MESH_DEVIATION + coarse(a) + coarse(b),
              mesh = meshDistance(A, B, minMm + slack);
            if (boxesOverlap(boxes[i], boxes[j])) {
              const both = intersectSolids(shapeAt(i), shapeAt(j), { minVolume: MIN_INTERFERENCE_VOLUME, mesh: false });
              if (both.status === 'error') {
                unchecked.push({ ...row, error: both.message });
                continue;
              }
              if (both.status === 'hit') {
                // a point that is in both: the middle of what they share may be in the hole of a ring
                const at = both.point ?? [0, 1, 2].map((k) => (both.bbox[0][k] + both.bbox[1][k]) / 2);
                pairs.push({ ...row, status: 'overlap', distance: 0, volume: both.volume, pointA: at, pointB: [...at] });
                continue;
              }
            }
            if (!mesh) continue; // farther apart than the limit, whatever the meshes leave out
            const near = nearFaces(A, B, mesh.distance + slack),
              facesOf = (it, set) => [...set].filter((f) => f >= 0).map((f) => it.body.faces[f]),
              exact = facesDistance(facesOf(a, near.a), a.matrix, facesOf(b, near.b), b.matrix),
              // its points lie on the surfaces, so it is never too short; longer than the meshes allow, it missed the nearest place
              sure = exact && exact.distance <= mesh.distance + slack,
              gap = sure ? exact : { ...mesh, approximate: true },
              status = classifyClearance(gap, minMm);
            if (status !== 'clear') pairs.push({ ...row, ...gap, status });
          }
      } finally {
        placedShapes.forEach((s) => s?.delete());
      }
      if (superseded()) return { status: 'superseded', seq: job.seq };
      return { ...out, pairs: sortClearances(pairs), unchecked };
    },
    clear() {
      cache.clear();
      pinned.clear();
      lastBodies = [];
      collect();
    },
    /**
     * Exact 2D contours (outer loop and inner holes in mm) of a planar face on a built body,
     * projected into the face's canonical local 2D plane. Respects `job.roll` (rolled-back
     * history) and verifies `job.key` so a stale face index can never match the wrong solid.
     */
    async faceContours(job) {
      const { doc, features, bodies } = await rebuild(
        { ...job, count: job.count, roll: job.roll ?? null },
        true
      );
      if (features.some((f) => f.status === 'error'))
        throw Error('Resolve failed features before exporting.');
      const entry = bodies.find((b) => b.body.id === job.body);
      if (!entry) throw Error(`Body "${job.body}" was not found in the built model.`);
      if (job.key && entry.body.key !== job.key)
        throw Error('The selected face no longer matches the built solid. Select the face again and retry.');
      const face = entry.body.faces[job.face];
      if (!face) throw Error(`Body ${job.body} has no face ${job.face} (it has ${entry.body.faces.length}).`);
      const matrix = job.matrix ?? worldOf(doc).get(entry.part) ?? null;
      return faceContours(face, matrix);
    },
  };
}
