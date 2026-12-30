import * as M from './camera-math.js';
import { buildPickData, pickFace, pickEdge, projectEdges, countHits } from './pick3d.js';
import { halfSpaceIn, rayRange, cutOutline, edgesGone } from './section.js';
import { basePlane, canonicalFrame, toWorld } from '../core/plane.js';
import * as Mat from '../core/mat.js';
import { INK, pill, pillWidth, line as inkLine } from './annotate.js';
import { createXR, xrMode } from './xr.js';
import { shade, onTheme } from '../theme.js';
import { bedLines } from './printbed.js';
import { drawBalance } from './com.js';
import { PAIR_COLORS, drawClearance } from './clearance-line.js';
import { drawHoleAxes, holeColor } from './hole-line.js';
import { REGIONS, quatFor, facing, placeCube, cubeShape, hitCube, pointOn, drawCube } from './viewcube.js';

const GRID = () => shade('#dce4e5', '#2a3738'); // the squares under a sketch
/** How long the camera takes to a view chosen on the view cube, in ms, and how far a pixel turns the model when the cube is dragged. */
const TURN_MS = 280,
  CUBE_DRAG = Math.PI / 180;
/**
 * The lights of the screen. The key light, the fill and the rim go with the camera (`at`: to its right, up, and towards
 * the eye), so that a chamfer or a hole reads the same from every side; the sky stays over the model, whose up is Z.
 * Together they stay just under what would wash a light colour out. A headset has the light of the room instead.
 */
const LIGHTS = () => ({
  sky: { color: 0xffffff, ground: shade(0xa4b0b5, 0x94a1aa), intensity: 1.75 },
  key: { at: [0.7, 0.8, 0.75], color: 0xfffaf2, intensity: 2.2 },
  fill: { at: [-0.9, 0.05, 0.65], color: 0xe6f0ff, intensity: 0.8 },
  rim: { at: [-0.35, 0.6, -0.9], color: 0xffffff, intensity: shade(0.6, 1.1) },
});
/** How much the coloured faces of a check (overhangs, thin walls, draft) shine by themselves: they are told apart also on a side in shadow. */
const MARK_GLOW = 1.05;

/** Demand-rendered WebGL solids and a CSS-pixel canvas for sketch annotations. */
export function createViewport(host, callbacks = {}) {
  const surface = document.createElement('div'),
    canvas = document.createElement('canvas');
  surface.className = 'solid-surface';
  canvas.className = 'overlay';
  host.prepend(surface, canvas);
  const ctx = canvas.getContext('2d');
  let view = {
    target: [25, 20, 0],
    quat: M.quatLooking(...M.STANDARD.home),
    dist: 150,
    fov: 35,
    ortho: true,
  };
  let vp = { w: 1, h: 1 },
    bodies = [],
    pickBodies = [],
    picks = [],
    selected = [],
    hover = null,
    frame = null,
    drawOverlay = null,
    planes = true,
    origin = null,
    preview = null,
    ghosts = [],
    inverses = [],
    cut = null, // looking inside: the half of space that is drawn ({ n, d }: every p with n.p <= d), or null
    seeThrough = false, // the solids drawn see-through, every edge showing
    overhangMap = null, // overhang analysis: Map<bodyId, Uint32Array> of flagged triangle indices, or null
    overhangCache = new Map(), // bodyId -> { mesh, geo, mat, meshRef, indexBuf, indexAttr, count } for zero-upload updates
    overhangStyle = null, // { xr, cut, color } matching overhangCache materials
    bed = null, // a printer's build volume under the model: { lo, hi, over: [x, y, z] }, or null
    bedKey = '', // the bed that bedGroup holds
    balance = null, // center of mass, plumb line and support in world coordinates
    interferenceItems = [], // red overlap solids from checkInterference (empty when off or 0 hits)
    interferenceFocus = null, // index of the focused interference pair, or null for all equal
    clearance = null, // the pair of solids that is looked at in Clearance: { bodyA, bodyB, pointA, pointB, ... }
    holeMarks = null, // the holes shown by Holes: { chosen, marks: [{ body, mesh, faces, a, b, r, text? }] }, each in its solid's own frame
    geometries = [], // of the bodies as they are drawn, for their cut surfaces
    marked = [], // numbers and lines in space (labels()), for a headset and for a page that only shows
    markedText = '[]',
    sun = null, // the lights of the screen: { sky, key, fill, rim }
    room = [], // those of a headset's room: from above, and they stay when the model is turned
    cube = null, // the view cube as it was last drawn (viewcube.js), or null
    cubeHot = null, // what of it the mouse is on
    cubePress = null, // a mouse button or finger that went down on it: { id, touch, hit, from, last, moved }
    cubeChosen = null, // the last click on it: { at, t }
    cubeAway = false, // the page has put it away: a drawing lies over the model
    turning = null, // the camera on its way to a view chosen on the cube: { from, to, quat, t0 }
    queued = false;
  // world: everything of the model, in mm. On the screen it stands where it is; in a headset it is stood in the room.
  let T, renderer, scene, camera, solids, overhangGroup, highlights, toolGroup, interferenceGroup, holeGroup, bedGroup, cuts, clipPlane, modelClip, world, marks, xr;
  let xrMenu = [], // what the headset has besides the model, as the page says it: the switches of its plate,
    xrJoints = []; // and the joints that have handles there
  /** How the model is looked into. Neither while a sketch is drawn: there the plane of the sketch is what is looked at. */
  const active = () => (frame ? null : cut),
    through = () => seeThrough && !frame,
    /** The solids stand back for what is inside them: overlaps, or the walls of a chosen hole. */
    standBack = () => !frame && (interferenceItems.length > 0 || !!holeMarks?.chosen),
    clearancePair = () => (frame || !clearance ? '' : `${clearance.bodyA} ${clearance.bodyB}`),
    /** With draft angles shown the solids are plain grey: a part of its own green or red would read as an answer. */
    plain = () => !frame && !!draftLayer.map,
    bodyColor = (b) => (plain() ? 0xc3cccf : b.color ?? (b.chosen ? 0xa8d2c8 : b.instance ? 0xb9c4d6 : 0xbac8ca)),
    clips = () => (active() ? [clipPlane] : null);
  function aim() {
    // three.js draws where normal.p + constant >= 0; the plane is asked for in the scene's space, and in a
    // headset the model does not stand at the scene's origin
    if (!T || !cut) return;
    modelClip.set(new T.Vector3(-cut.n[0], -cut.n[1], -cut.n[2]), cut.d);
    clipPlane.copy(modelClip);
    if (xr?.active) clipPlane.applyMatrix4(world.matrixWorld);
  }
  /**
   * What lies exactly in the plane of the cut is all there or all gone. For a point in the plane the graphics
   * card's sum falls a hair to one side or the other, pixel by pixel: a face there was speckled with what lies
   * behind it, and with the cut surface. So the plane is asked about a hair away from the point: a hundred
   * thousandth of how far the point is from the eye, much less than a pixel.
   *   'solid': the material just under a surface, against its normal (which points out of the solid). A face in
   *            the plane stays when its solid lies in the half that stays, and goes with a solid that is taken away;
   *   'gone':  a line in the plane is not drawn: the outline of the cut has those that stay (section.js, cutOutline);
   *   'kept':  a line in the plane is drawn: what is chosen or pointed at.
   * A ray is asked the same way (pick3d.js, SKIN).
   */
  function sharp(material, how) {
    const hair = '( length( mvPosition.xyz ) * 1e-5 )',
      off = {
        solid: `vec3 cutOut = normalMatrix * normal; float cutLong = length( cutOut ); if ( cutLong > 0.0 ) vClipPosition += cutOut * ( ${hair} / cutLong );`,
        gone: `vClipPosition += clippingPlanes[ 0 ].xyz * ${hair};`,
        kept: `vClipPosition -= clippingPlanes[ 0 ].xyz * ${hair};`,
      }[how];
    material.onBeforeCompile = (shader) => {
      // Where a face ends on the plane, a pixel that it only partly covers is asked about at its middle, which may
      // lie past the face's edge and so on the other side of the plane: such pixels drew a thin line of a face
      // that is gone. 'centroid': asked about inside what the face covers. And the plane is the fragment shader's;
      // a line, which has no normal, needs it in the vertex shader too.
      const pars = '#if NUM_CLIPPING_PLANES > 0\n\tcentroid varying vec3 vClipPosition;\n\tuniform vec4 clippingPlanes[ NUM_CLIPPING_PLANES ];\n#endif';
      shader.vertexShader = shader.vertexShader
        .replace('#include <clipping_planes_pars_vertex>', pars)
        .replace('#include <clipping_planes_vertex>', `#include <clipping_planes_vertex>\n#if NUM_CLIPPING_PLANES > 0\n\t${off}\n#endif`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_pars_fragment>', pars);
    };
    material.customProgramCacheKey = () => 'sharp ' + how;
    return material;
  }
  const cutsOf = new WeakMap(); // a mesh -> Map(cut key -> what cutOf said of it)
  /** Of a body where the model is cut along half: the outline of the cut through it, and those of its edges that
   *  lie in the plane and are gone with it. Worked out once for a cut. */
  function cutOf(b, half) {
    const own = halfSpaceIn(half, b.matrix),
      key = [...own.n, own.d].join();
    let byKey = cutsOf.get(b.mesh);
    const had = byKey?.get(key);
    if (had) return had;
    const outline = cutOutline(b.mesh, own),
      made = { key, mesh: b.mesh, outline, gone: edgesGone(b.mesh, own, outline) };
    if (!byKey) cutsOf.set(b.mesh, (byKey = new Map()));
    if (byKey.size >= 8) byKey.clear();
    byKey.set(key, made);
    return made;
  }
  const cache = new Map();
  const dirty = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(() => render());
    }
  };
  function geometry(mesh) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(mesh.positions, 3));
    g.setAttribute('normal', new T.BufferAttribute(mesh.normals, 3));
    g.setIndex(new T.BufferAttribute(mesh.indices, 1));
    return g;
  }
  function free(group) {
    if (!group) return;
    for (const c of [...group.children]) {
      group.remove(c);
      c.geometry?.dispose();
      c.material?.dispose();
    }
  }
  /** Puts a three.js object where a body stands (b.matrix: twelve numbers, or nothing). */
  function place(object, m) {
    if (m && !Mat.isIdentity(m)) {
      object.matrixAutoUpdate = false;
      object.matrix.fromArray(Mat.toColumns16(m));
      object.matrixWorldNeedsUpdate = true;
    } else if (!object.matrixAutoUpdate) {
      object.matrix.identity();
      object.matrixAutoUpdate = true;
      object.matrixWorldNeedsUpdate = true;
    }
    return object;
  }
  let solidMeta = null;
  const faceSig = (fc) => (fc?.size ? [...fc.entries()].map(([k, v]) => `${k}:${v}`).join(',') : '');
  const canReuseSolids = (bs, tool, extra) =>
    !!(
      T &&
      solidMeta &&
      !tool &&
      !preview &&
      !extra.length &&
      !ghosts.length &&
      solidMeta.xr === through() &&
      solidMeta.dimmed === standBack() &&
      solidMeta.pair === clearancePair() &&
      solidMeta.plain === plain() &&
      solidMeta.cut === !!active() &&
      solidMeta.list.length === bs.length &&
      solids.children.length === bs.length * 2 &&
      bs.every((b, i) => {
        const s = solidMeta.list[i];
        return s.key === b.key && s.mesh === b.mesh && s.color === (b.color ?? null) && s.chosen === !!b.chosen && s.instance === !!b.instance && s.faces === faceSig(b.faceColors);
      })
    );
  function buildSolids() {
    if (!T) return;
    free(solids);
    free(toolGroup);
    geometries = [];
    const xr = through(),
      dimmed = standBack(),
      pair = clearancePair(),
      translucent = xr || dimmed || !!pair;
    solidMeta =
      !preview && !ghosts.length
        ? {
            xr,
            dimmed,
            pair,
            plain: plain(),
            cut: !!active(),
            list: bodies.map((b) => ({ key: b.key, mesh: b.mesh, color: b.color ?? null, chosen: !!b.chosen, instance: !!b.instance, faces: faceSig(b.faceColors) })),
          }
        : null;
    for (const b of bodies) {
      // A body's own colour (b.color), else the plain one; the selected part is tinted towards the accent.
      // Painted faces (b.faceColors: face number -> colour) are drawn through a colour for every vertex:
      // each face has vertices of its own.
      const g0 = geometry(b.mesh),
        tint = (c) => (b.chosen && !plain() ? c.lerp(new T.Color(0x35b89f), 0.18) : c),
        base = b.color ? tint(new T.Color(bodyColor(b))) : new T.Color(bodyColor(b)),
        // the two parts of a clearance have a colour each, and the others stand back
        side = pair ? [clearance.bodyA, clearance.bodyB].indexOf(b.id) : -1,
        painted = b.faceColors?.size > 0 && side < 0 && !plain();
      if (painted) {
        const colors = new Float32Array(b.mesh.positions.length),
          I = b.mesh.indices;
        for (let i = 0; i < colors.length; i += 3) colors.set([base.r, base.g, base.b], i);
        for (const [face, hex] of b.faceColors) {
          const c = tint(new T.Color(hex)),
            start = b.mesh.faceTris[2 * face],
            end = start + b.mesh.faceTris[2 * face + 1];
          for (let k = start; k < end; k++) colors.set([c.r, c.g, c.b], I[k] * 3);
        }
        g0.setAttribute('color', new T.BufferAttribute(colors, 3));
      }
      const mesh = new T.Mesh(
        g0,
        sharp(
          new T.MeshStandardMaterial({
            color: painted ? 0xffffff : side >= 0 ? PAIR_COLORS[side] : base,
            vertexColors: painted,
            metalness: 0.15,
            roughness: 0.55,
            side: T.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
            clippingPlanes: clips(),
            transparent: translucent,
            opacity: side >= 0 ? 0.5 : pair ? 0.1 : xr ? 0.3 : dimmed ? 0.34 : 1,
            depthWrite: !translucent,
          }),
          'solid'
        )
      );
      geometries.push(g0);
      solids.add(place(mesh, b.matrix));
      const g = new T.BufferGeometry(),
        segments = b.mesh.edgeSegs,
        lines = new Float32Array(segments.reduce((n, v, i) => n + (i % 2 ? v * 3 : 0), 0));
      let cursor = 0;
      for (let i = 0; i < segments.length; i += 2) {
        const n = segments[i + 1] * 3;
        lines.set(b.mesh.edgeLines.subarray(segments[i] * 3, segments[i] * 3 + n), cursor);
        cursor += n;
      }
      g.setAttribute('position', new T.BufferAttribute(lines, 3));
      solids.add(
        place(
          new T.LineSegments(
            g,
            sharp(new T.LineBasicMaterial({ color: b.chosen ? 0x0b7f6e : xr ? shade(0x41585d, 0x9fb5ba) : dimmed ? shade(0x4b6267, 0x8ea3a8) : 0x41585d, transparent: true, opacity: pair ? (side >= 0 ? 0.8 : 0.15) : b.chosen || xr ? 0.95 : dimmed ? 0.42 : 0.72, clippingPlanes: clips() }), 'gone')
          ),
          b.matrix
        )
      );
    }
    // Parts that are not part of the picture but are being worked with: a tool that was used up.
    for (const b of ghosts)
      toolGroup.add(
        place(
          new T.Mesh(
            geometry(b.mesh),
            sharp(new T.MeshBasicMaterial({ color: 0x5b83b8, transparent: true, opacity: 0.2, depthWrite: false, side: T.DoubleSide, clippingPlanes: clips() }), 'solid')
          ),
          b.matrix
        )
      );
    if (preview) {
      const mesh = new T.Mesh(
        geometry(preview),
        sharp(
          new T.MeshBasicMaterial({
            color: preview.op === 'cut' ? 0xe78a59 : 0x25ad91,
            transparent: true,
            opacity: 0.22,
            depthWrite: false,
            side: T.DoubleSide,
            clippingPlanes: clips(),
          }),
          'solid'
        )
      );
      toolGroup.add(place(mesh, preview.matrix));
    }
    buildCut();
    buildOverhangs();
    for (const layer of tierLayers) buildTiers(layer);
    buildInterference();
    buildHoles();
    dirty();
  }
  /** Clears and disposes all cached overhang meshes and GPU buffers. */
  function clearOverhangs() {
    if (overhangGroup) free(overhangGroup);
    overhangCache.clear();
    overhangStyle = null;
  }
  function sameIndices(buf, count, idx) {
    if (count !== idx.length) return false;
    for (let i = 0; i < count; i++) if (buf[i] !== idx[i]) return false;
    return true;
  }
  /** Highlights overhanging triangles directly over the solids (respecting Section clips, X-ray and theme).
   *  Reuses per-body GPU position/normal/index buffers in place so Animate and slider drags never re-upload geometry. */
  function buildOverhangs() {
    if (!T || !overhangGroup) return;
    if (!overhangMap || frame) {
      clearOverhangs();
      return;
    }
    const xr = through(),
      hasCut = !!active(),
      color = shade(0xe0482c, 0xf26444);
    if (overhangStyle && (overhangStyle.xr !== xr || overhangStyle.cut !== hasCut || overhangStyle.color !== color)) {
      clearOverhangs();
    }
    overhangStyle = { xr, cut: hasCut, color };

    const alive = new Set();
    for (const b of bodies) {
      const idx = overhangMap.get(b.id);
      const count = idx?.length ?? 0;
      let entry = overhangCache.get(b.id);
      if (entry && entry.meshRef !== b.mesh) {
        overhangGroup.remove(entry.mesh);
        entry.geo.dispose();
        entry.mat.dispose();
        overhangCache.delete(b.id);
        entry = null;
      }
      if (!entry) {
        if (!count) continue;
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.BufferAttribute(b.mesh.positions, 3));
        geo.setAttribute('normal', new T.BufferAttribute(b.mesh.normals, 3));
        const indexBuf = new Uint32Array(Math.max(b.mesh.indices.length, count));
        indexBuf.set(idx);
        const indexAttr = new T.BufferAttribute(indexBuf, 1);
        geo.setIndex(indexAttr);
        geo.setDrawRange(0, count);
        // Polygon offset (+0.5, +0.5) sits strictly between solid faces (+1, +1) and edge LineSegments (0, 0),
        // keeping edge lines crisp between adjacent coral-red faces while staying behind highlights (-2, -2).
        const mat = sharp(
          new T.MeshStandardMaterial({
            color,
            emissive: shade(0x6e1808, 0x85210e),
            emissiveIntensity: MARK_GLOW,
            metalness: 0.08,
            roughness: 0.48,
            side: xr ? T.DoubleSide : T.FrontSide,
            polygonOffset: true,
            polygonOffsetFactor: 0.5,
            polygonOffsetUnits: 0.5,
            clippingPlanes: clips(),
            transparent: xr,
            opacity: xr ? 0.58 : 1,
            depthWrite: !xr,
          }),
          'solid'
        );
        const mesh = new T.Mesh(geo, mat);
        mesh.userData.bodyId = b.id;
        mesh.renderOrder = 2;
        overhangGroup.add(place(mesh, b.matrix));
        overhangCache.set(b.id, { mesh, geo, mat, meshRef: b.mesh, indexBuf, indexAttr, count });
        alive.add(b.id);
        continue;
      }
      alive.add(b.id);
      place(entry.mesh, b.matrix);
      entry.mesh.visible = count > 0;
      if (count > 0) {
        if (count > entry.indexBuf.length) {
          entry.indexBuf = new Uint32Array(count);
          entry.indexBuf.set(idx);
          entry.indexAttr = new T.BufferAttribute(entry.indexBuf, 1);
          entry.geo.setIndex(entry.indexAttr);
          entry.count = count;
        } else if (!sameIndices(entry.indexBuf, entry.count, idx)) {
          entry.indexBuf.set(idx);
          entry.indexAttr.needsUpdate = true;
          entry.count = count;
        }
        entry.geo.setDrawRange(0, count);
      } else {
        entry.count = 0;
        entry.geo.setDrawRange(0, 0);
      }
    }
    for (const [bid, entry] of overhangCache) {
      if (!alive.has(bid)) {
        overhangGroup.remove(entry.mesh);
        entry.geo.dispose();
        entry.mat.dispose();
        overhangCache.delete(bid);
      }
    }
  }
  /** The coloured surfaces of an analysis drawn over the solids: each tier of a body has triangles of its own.
   *  A layer is { map: Map<bodyId, { [tier]: { positions, normals } }> | null, cache, style, group, tiers() }. */
  const tierLayer = (tiers) => ({ map: null, cache: new Map(), style: '', group: null, tiers });
  function clearTiers(layer) {
    if (layer.group) free(layer.group);
    layer.cache.clear();
    layer.style = '';
  }
  /** Draws a layer, respecting Section clips, X-ray and theme, and reusing GPU buffers across slider drags and Animate. */
  function buildTiers(layer) {
    const { group, cache } = layer;
    if (!T || !group) return;
    if (!layer.map || frame) {
      clearTiers(layer);
      return;
    }
    const xr = through(),
      tiers = layer.tiers(),
      style = JSON.stringify([xr, !!active(), tiers.map((t) => t.color)]);
    if (layer.style && layer.style !== style) clearTiers(layer);
    layer.style = style;

    const alive = new Set();

    for (const b of bodies) {
      const rec = layer.map.get(b.id);
      for (const tier of tiers) {
        const chunk = rec?.[tier.key],
          pos = chunk?.positions,
          nor = chunk?.normals,
          vertCount = pos?.length ? (pos.length / 3) | 0 : 0,
          cacheKey = `${b.id}:${tier.key}`;
        let entry = cache.get(cacheKey);
        if (entry && entry.meshRef !== b.mesh) {
          group.remove(entry.mesh);
          entry.geo.dispose();
          entry.mat.dispose();
          cache.delete(cacheKey);
          entry = null;
        }
        if (!entry) {
          if (!vertCount) continue;
          const geo = new T.BufferGeometry();
          const posBuf = new Float32Array(pos.length);
          const norBuf = new Float32Array(nor.length);
          posBuf.set(pos);
          norBuf.set(nor);
          const posAttr = new T.BufferAttribute(posBuf, 3);
          const norAttr = new T.BufferAttribute(norBuf, 3);
          geo.setAttribute('position', posAttr);
          geo.setAttribute('normal', norAttr);
          geo.setDrawRange(0, vertCount);
          const mat = sharp(
            new T.MeshStandardMaterial({
              color: tier.color,
              emissive: tier.emissive,
              emissiveIntensity: MARK_GLOW,
              metalness: 0.08,
              roughness: 0.48,
              side: xr ? T.DoubleSide : T.FrontSide,
              polygonOffset: true,
              polygonOffsetFactor: tier.offset,
              polygonOffsetUnits: tier.offset,
              clippingPlanes: clips(),
              transparent: xr,
              opacity: xr ? 0.62 : 1,
              depthWrite: !xr,
            }),
            'solid'
          );
          const mesh = new T.Mesh(geo, mat);
          mesh.userData.bodyId = b.id;
          mesh.renderOrder = tier.renderOrder;
          group.add(place(mesh, b.matrix));
          cache.set(cacheKey, { mesh, geo, mat, meshRef: b.mesh, posBuf, norBuf, posAttr, norAttr, vertCount, srcRef: pos });
          alive.add(cacheKey);
          continue;
        }
        alive.add(cacheKey);
        place(entry.mesh, b.matrix);
        entry.mesh.visible = vertCount > 0;
        if (vertCount > 0) {
          if (entry.srcRef !== pos) {
            entry.geo.boundingSphere = null; // else it is left out of the picture by where the old triangles were
            if (pos.length > entry.posBuf.length) {
              entry.geo.dispose(); // the smaller buffers on the graphics card
              entry.posBuf = new Float32Array(pos.length);
              entry.norBuf = new Float32Array(nor.length);
              entry.posBuf.set(pos);
              entry.norBuf.set(nor);
              entry.posAttr = new T.BufferAttribute(entry.posBuf, 3);
              entry.norAttr = new T.BufferAttribute(entry.norBuf, 3);
              entry.geo.setAttribute('position', entry.posAttr);
              entry.geo.setAttribute('normal', entry.norAttr);
            } else {
              entry.posBuf.set(pos);
              entry.norBuf.set(nor);
              entry.posAttr.needsUpdate = true;
              entry.norAttr.needsUpdate = true;
            }
            entry.srcRef = pos;
          }
          entry.vertCount = vertCount;
          entry.geo.setDrawRange(0, vertCount);
        } else {
          entry.vertCount = 0;
          entry.srcRef = null;
          entry.geo.setDrawRange(0, 0);
        }
      }
    }

    for (const [cacheKey, entry] of cache) {
      if (!alive.has(cacheKey)) {
        group.remove(entry.mesh);
        entry.geo.dispose();
        entry.mat.dispose();
        cache.delete(cacheKey);
      }
    }
  }
  function showTiers(layer, map) {
    const next = map ?? null,
      was = plain();
    if (layer.map === next) return;
    layer.map = next;
    if (was !== plain()) {
      buildSolids(); // and the layers with them
      highlightsNow();
    } else buildTiers(layer);
    dirty();
  }
  // Polygon offsets lie between the solid faces (1) and their edge lines (0), so the edges stay crisp.
  const thinLayer = tierLayer(() => [
      { key: 'critical', color: shade(0xd91f48, 0xff476f), emissive: shade(0x700a24, 0x8f1232), renderOrder: 4, offset: 0.35 },
      { key: 'warning', color: shade(0xe88b14, 0xffae34), emissive: shade(0x733e00, 0x8a4d06), renderOrder: 3, offset: 0.4 },
    ]),
    draftLayer = tierLayer(() => [
      { key: 'undercut', color: shade(0xe0482c, 0xf26444), emissive: shade(0x6e1808, 0x85210e), renderOrder: 4, offset: 0.6 },
      { key: 'insufficient', color: shade(0xe88b14, 0xffae34), emissive: shade(0x733e00, 0x8a4d06), renderOrder: 3, offset: 0.6 },
      { key: 'positive', color: shade(0x35a06a, 0x4fc088), emissive: shade(0x0c3d24, 0x14502f), renderOrder: 2, offset: 0.6 },
    ]),
    tierLayers = [thinLayer, draftLayer];
  /** The plate and the frame of the build volume (printbed.js), whole even where the model is cut open. */
  function buildBed() {
    if (!T) return;
    const key = bed && !frame ? JSON.stringify([bed.lo, bed.hi, bed.over, shade(0, 1)]) : '';
    if (key === bedKey) return;
    bedKey = key;
    free(bedGroup);
    if (!key) return;
    const { lo, hi, over } = bed,
      lines = bedLines(bed),
      plate = new T.Mesh(
        new T.PlaneGeometry(hi[0] - lo[0], hi[1] - lo[1]),
        // Pushed back from what stands on it, so that the model's underside seen from below is not speckled with it.
        new T.MeshBasicMaterial({ color: shade(0x4f7f86, 0x7fb0b5), transparent: true, opacity: 0.16, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 })
      ),
      add = (points, color, opacity) => {
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.BufferAttribute(new Float32Array(points), 3));
        const object = new T.LineSegments(g, new T.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
        object.renderOrder = -1; // before see-through solids, which are then drawn over it
        bedGroup.add(object);
      };
    plate.position.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]);
    plate.renderOrder = -2;
    bedGroup.add(plate);
    add(lines.minor, shade(0x5c7f86, 0x86a9ae), 0.3);
    add(lines.major, shade(0x3f6870, 0xa0c4c8), 0.7);
    // the edges along an axis the model is too long for are in the warning's colour
    lines.frame.forEach((points, i) => (over[i] > 0 ? add(points, shade(0xc8401f, 0xff8a66), 1) : add(points, shade(0x4b727a, 0x93b7bc), 0.6)));
  }
  /** Bright-red volumetric solids showing every detected interference pair. */
  function buildInterference() {
    if (!T) return;
    free(interferenceGroup);
    if (frame || !interferenceItems.length) return;
    interferenceItems.forEach((item, idx) => {
      if (!item?.mesh?.positions?.length || !item.mesh.indices?.length) return;
      const focused = interferenceFocus === null || interferenceFocus === idx,
        g = geometry(item.mesh),
        mesh = new T.Mesh(
          g,
          sharp(
            new T.MeshStandardMaterial({
              color: focused ? 0xe52b2b : 0xd94848,
              emissive: focused ? 0x6b0b0b : 0x400909,
              emissiveIntensity: focused ? 0.45 : 0.25,
              metalness: 0.05,
              roughness: 0.38,
              side: T.DoubleSide,
              // Always draw in the transparent pass after translucent bodies so internal overlaps stay vivid red.
              transparent: true,
              opacity: focused ? 1 : 0.38,
              depthWrite: focused,
              polygonOffset: true,
              polygonOffsetFactor: -1,
              polygonOffsetUnits: -1,
              clippingPlanes: clips(),
            }),
            'solid'
          )
        );
      mesh.renderOrder = focused ? 1016 : 1014;
      interferenceGroup.add(mesh);
      if (item.mesh.edgeLines?.length) {
        const eg = new T.BufferGeometry();
        eg.setAttribute('position', new T.BufferAttribute(item.mesh.edgeLines, 3));
        const edges = new T.LineSegments(
          eg,
          sharp(
            new T.LineBasicMaterial({
              color: focused ? shade(0x8e0f0f, 0xff9a9a) : shade(0xb54444, 0xd87b7b),
              transparent: true,
              opacity: focused ? 0.92 : 0.4,
              clippingPlanes: clips(),
            }),
            'gone'
          )
        );
        edges.renderOrder = focused ? 1017 : 1015;
        interferenceGroup.add(edges);
      }
    });
  }
  /** The walls of holes: over the solids while all are shown, through them once one or some are chosen. */
  function buildHoles() {
    if (!T) return;
    free(holeGroup);
    if (frame || !holeMarks) return;
    const { chosen, marks: list } = holeMarks,
      xr = through() || chosen,
      color = holeColor();
    for (const b of bodies) {
      const faces = [...new Set(list.flatMap((m) => (m.body === b.id && m.mesh === b.mesh ? m.faces : [])))],
        { positions: P, normals: N, indices: I, faceTris } = b.mesh,
        size = faces.reduce((n, f) => n + faceTris[2 * f + 1], 0);
      if (!size) continue;
      const pos = new Float32Array(3 * size),
        nor = new Float32Array(3 * size);
      let at = 0;
      for (const f of faces)
        for (let k = faceTris[2 * f]; k < faceTris[2 * f] + faceTris[2 * f + 1]; k++, at += 3)
          for (let j = 0; j < 3; j++) {
            pos[at + j] = P[3 * I[k] + j];
            nor[at + j] = N[3 * I[k] + j];
          }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.BufferAttribute(nor, 3));
      const mesh = new T.Mesh(
        g,
        sharp(
          new T.MeshStandardMaterial({
            color,
            emissive: color,
            emissiveIntensity: 0.25,
            metalness: 0.05,
            roughness: 0.45,
            side: xr ? T.DoubleSide : T.FrontSide,
            polygonOffset: true,
            polygonOffsetFactor: 0.2,
            polygonOffsetUnits: 0.2,
            clippingPlanes: clips(),
            transparent: xr, // drawn after the see-through solids, which would else wash it out
          }),
          'solid'
        )
      );
      mesh.userData.bodyId = b.id;
      mesh.renderOrder = xr ? 1015 : 5;
      holeGroup.add(place(mesh, b.matrix));
    }
  }
  /** The cut surfaces of the bodies and their outlines, where the model is cut open. Made again when the cut moves. */
  function buildCut() {
    if (!T) return;
    for (const c of [...cuts.children]) {
      cuts.remove(c);
      if (c.userData.own) c.geometry.dispose(); // the others are the bodies' own geometry
      c.material.dispose();
    }
    const half = active();
    if (!half || !bodies.length) return;
    const boxes = bodies.map((b) => (b.matrix ? Mat.box(b.matrix, b.bbox) : b.bbox)),
      lo = [0, 1, 2].map((i) => Math.min(...boxes.map((b) => b[0][i]))),
      hi = [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b[1][i]))),
      centre = M.mul(M.add(lo, hi), 0.5),
      onPlane = M.sub(centre, M.mul(half.n, M.dot(half.n, centre) - half.d)),
      size = Math.max(10, M.len(M.sub(hi, lo))) * 4,
      turn = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(...half.n));
    bodies.forEach((b, i) => {
      // Of the faces that are left of a closed solid, a pixel that looks into the cut has one more
      // turned away from the eye than towards it: counted in the stencil buffer, body by body, and
      // a sheet in the plane is drawn where the count is not nothing.
      const order = 10 + i;
      for (const [side, op] of [
        [T.BackSide, T.IncrementWrapStencilOp],
        [T.FrontSide, T.DecrementWrapStencilOp],
      ]) {
        const counted = new T.Mesh(
          geometries[i],
          sharp(
            new T.MeshBasicMaterial({
              side,
              clippingPlanes: [clipPlane],
              depthWrite: false,
              depthTest: false,
              colorWrite: false,
              stencilWrite: true,
              stencilFunc: T.AlwaysStencilFunc,
              stencilFail: op,
              stencilZFail: op,
              stencilZPass: op,
            }),
            'solid' // the faces that are left are the ones that are drawn
          )
        );
        counted.renderOrder = order;
        cuts.add(place(counted, b.matrix));
      }
      const sheet = new T.Mesh(
        new T.PlaneGeometry(size, size),
        new T.MeshBasicMaterial({
          // the body's own colour, darker: material that was cut through
          color: new T.Color(bodyColor(b)).multiplyScalar(0.55),
          side: T.DoubleSide,
          stencilWrite: true,
          stencilRef: 0,
          stencilFunc: T.NotEqualStencilFunc,
          stencilFail: T.ReplaceStencilOp,
          stencilZFail: T.ReplaceStencilOp,
          stencilZPass: T.ReplaceStencilOp,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        })
      );
      sheet.userData.own = true;
      sheet.position.fromArray(onPlane);
      sheet.quaternion.copy(turn);
      sheet.renderOrder = order + 0.5;
      sheet.onAfterRender = (r) => r.clearStencil();
      cuts.add(sheet);
      const outline = cutOf(b, half).outline;
      if (outline.length) {
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.BufferAttribute(outline, 3));
        const lines = new T.LineSegments(g, new T.LineBasicMaterial({ color: 0x1f2f33 }));
        lines.userData.own = true;
        lines.renderOrder = order + 0.6;
        cuts.add(place(lines, b.matrix));
      }
    });
  }
  function highlightsNow() {
    if (!T) return;
    free(highlights);
    for (const h of [...selected, ...(hover ? [hover] : [])]) {
      const b = pickBodies.find((b) => b.id === h.body);
      if (!b) continue;
      const m = b.mesh,
        color = h === hover ? 0xf1a449 : 0x05a18b;
      let g = new T.BufferGeometry(),
        object;
      if (h.type === 'face') {
        g.setAttribute('position', new T.BufferAttribute(m.positions, 3));
        g.setAttribute('normal', new T.BufferAttribute(m.normals, 3)); // for the cut: a face is there where its solid is
        const a = m.faceTris[2 * h.face],
          n = m.faceTris[2 * h.face + 1];
        g.setIndex(new T.BufferAttribute(m.indices.slice(a, a + n), 1));
        object = new T.Mesh(
          g,
          sharp(
            new T.MeshBasicMaterial({
              // over draft angles a face is only lifted: an orange or a green one would read as another answer
              color: plain() ? 0xffffff : color,
              transparent: true,
              opacity: !plain() ? 0.35 : h === hover ? 0.2 : 0.35,
              side: T.DoubleSide,
              depthWrite: false,
              polygonOffset: true,
              polygonOffsetFactor: -2,
              polygonOffsetUnits: -2,
              clippingPlanes: clips(),
            }),
            'solid'
          )
        );
      } else if (h.type === 'edge') {
        const a = m.edgeSegs[2 * h.edge] * 3,
          n = m.edgeSegs[2 * h.edge + 1] * 3;
        g.setAttribute('position', new T.BufferAttribute(m.edgeLines.slice(a, a + n), 3));
        // in the plane of the cut it is there, unless its solid is taken away
        object = new T.LineSegments(g, sharp(new T.LineBasicMaterial({ color, depthTest: false, clippingPlanes: clips() }), active() && cutOf(b, active()).gone.has(h.edge) ? 'gone' : 'kept'));
      }
      if (object) {
        object.renderOrder = 5;
        highlights.add(place(object, b.matrix));
      } else g.dispose();
    }
  }
  function line(points, color, width = 1, dash = []) {
    ctx.beginPath();
    points.forEach((p, i) => {
      const s = M.project(view, vp, p);
      if (i) ctx.lineTo(s[0], s[1]);
      else ctx.moveTo(s[0], s[1]);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  /** Which lights are lit: the screen's, or the room's of a headset. */
  function lit(screen) {
    for (const light of Object.values(sun)) light.visible = screen;
    for (const light of room) light.visible = !screen;
  }
  function tuneLights() {
    if (!sun) return;
    for (const [name, { at, color, ground, intensity }] of Object.entries(LIGHTS())) {
      const light = sun[name];
      light.color.set(color);
      light.groundColor?.set(ground);
      light.intensity = intensity;
      if (at) light.userData.at = at;
    }
  }
  /** The numbers and lines in space, as objects of the scene: what a headset shows of them. */
  function buildMarks() {
    if (!T) return;
    for (const c of [...marks.children]) {
      marks.remove(c);
      c.geometry?.dispose();
      c.material.map?.dispose();
      c.material.dispose();
    }
    if (!xr?.active) return;
    for (const m of marked) {
      const style = INK[m.kind] ?? INK.reference;
      if (m.line) {
        const g = new T.BufferGeometry().setFromPoints(m.line.map((p) => new T.Vector3(...p))),
          object = new T.Line(g, new T.LineBasicMaterial({ color: style.ink, depthTest: false, transparent: true }));
        object.renderOrder = 20;
        marks.add(object);
      } else if (m.text) {
        const plate = document.createElement('canvas'),
          c = plate.getContext('2d'),
          k = 4,
          w = pillWidth(c, m.text) + 4;
        plate.width = Math.ceil(w * k);
        plate.height = 22 * k;
        c.scale(k, k);
        pill(c, m.text, w / 2, 11, style);
        const sprite = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(plate), depthTest: false, transparent: true }));
        sprite.position.set(...m.at);
        sprite.userData.aspect = w / 22;
        sprite.renderOrder = 21;
        marks.add(sprite);
      }
    }
  }
  /** The same on the screen, for a page that has no drawing of its own. */
  function drawMarks() {
    const S = (p) => M.project(view, vp, p);
    for (const m of marked) if (m.line) inkLine(ctx, m.line.map(S), INK[m.kind] ?? INK.reference, { width: m.width ?? 1.4, ticks: m.ticks ?? [], dash: m.dash ?? [] });
    for (const m of marked)
      if (m.text) {
        const s = S(m.at);
        pill(ctx, m.text, s[0], s[1] - (m.lift ?? 0), INK[m.kind] ?? INK.reference);
      }
  }
  /** picture: for a picture of the view (snapshot), which has no button in it. */
  function render(picture = false) {
    queued = false;
    if (xr?.active) return; // the headset draws, frame by frame
    turnOn();
    layCube(); // before what is drawn over the model, which keeps out from under it
    ctx.clearRect(0, 0, vp.w, vp.h);
    if (renderer) {
      for (const name of ['key', 'fill', 'rim']) sun[name].position.fromArray(M.qrot(view.quat, sun[name].userData.at));
      const h = view.dist * M.tanHalf(view),
        aspect = vp.w / vp.h,
        near = Math.max(0.001, view.dist / 1000),
        far = Math.max(1000, view.dist * 20);
      camera = view.ortho
        ? // a build volume seen from close by reaches behind the eye, and a parallel view shows what is there too
          new T.OrthographicCamera(-h * aspect, h * aspect, h, -h, bed ? -far : near, far)
        : new T.PerspectiveCamera(view.fov, aspect, near, far);
      camera.position.fromArray(M.eye(view));
      camera.quaternion.fromArray(view.quat);
      camera.updateMatrixWorld();
      renderer.render(scene, camera);
    }
    if (frame) {
      const mm = M.mmPerPx(view, vp),
        step = 10 ** Math.floor(Math.log10(mm * 85)),
        a = M.planePoint(view, vp, 0, 0, frame),
        b = M.planePoint(view, vp, vp.w, vp.h, frame);
      if (a && b) {
        const x0 = Math.min(a[0], b[0]),
          x1 = Math.max(a[0], b[0]),
          y0 = Math.min(a[1], b[1]),
          y1 = Math.max(a[1], b[1]);
        for (let x = Math.floor(x0 / step) * step; x <= x1; x += step)
          line(
            [toWorld(frame, [x, y0]), toWorld(frame, [x, y1])],
            Math.abs(x) < 1e-8 ? shade('#cf9290', '#955d5b') : GRID()
          );
        for (let y = Math.floor(y0 / step) * step; y <= y1; y += step)
          line(
            [toWorld(frame, [x0, y]), toWorld(frame, [x1, y])],
            Math.abs(y) < 1e-8 ? shade('#88b9a1', '#43725c') : GRID()
          );
      }
    } else if (planes) {
      for (const [i, name] of ['XY', 'XZ', 'YZ'].entries()) {
        const p = basePlane(name),
          f = origin ? Mat.frame(origin, canonicalFrame(p.n, p.d)) : canonicalFrame(p.n, p.d),
          coords = [
            [-15, -15],
            [50, -15],
            [50, 50],
            [-15, 50],
            [-15, -15],
          ].map((p) => toWorld(f, p));
        line(coords, shade(['#a5b6c1', '#b9aaa0', '#a1bfb4'], ['#566d7b', '#7a6b61', '#4a6f62'])[i], 1, [5, 4]);
        const s = M.project(view, vp, toWorld(f, [50, 50]));
        ctx.fillStyle = '#778a91';
        ctx.font = '11px system-ui';
        ctx.fillText(name, s[0] + 5, s[1]);
      }
    }
    if (balance && !frame) drawBalance(ctx, api, balance);
    if (clearance && !frame) drawClearance(ctx, api, clearance);
    if (holeMarks?.chosen && !frame)
      drawHoleAxes(
        ctx,
        api,
        holeMarks.marks.flatMap((m) => {
          const b = bodies.find((x) => x.id === m.body && x.mesh === m.mesh),
            at = (p) => (b.matrix ? Mat.point(b.matrix, p) : p);
          return b ? [{ ...m, a: at(m.a), b: at(m.b) }] : [];
        }),
        active()
      );
    drawOverlay?.(ctx, api);
    if (callbacks.marks) drawMarks();
    if (cube) drawCube(ctx, cube, picture ? null : cubeHot, !picture);
  }
  // ---- the view cube
  // A list for the keyboard and for a screen reader: it has every view the cube has, and is seen while it has the focus.
  const cubeList = document.createElement('select');
  cubeList.className = 'cube-list';
  cubeList.hidden = true;
  cubeList.title = 'Turn the camera to a view of the cube';
  cubeList.setAttribute('aria-label', 'View cube');
  cubeList.append(
    new Option('Turn to…', ''),
    ...[
      ['Faces', 'face'],
      ['Corners', 'corner'],
      ['Edges', 'edge'],
    ].map(([label, kind]) => {
      const group = document.createElement('optgroup');
      group.label = label;
      group.append(...REGIONS.filter((r) => r.kind === kind).map((r) => new Option(r.name, r.id)));
      return group;
    })
  );
  cubeList.addEventListener('change', () => cubeList.value && turnTo(cubeList.value));
  canvas.after(cubeList);
  /** What lies over the view, where the cube cannot stand. */
  function overView() {
    const own = canvas.getBoundingClientRect();
    return (callbacks.over?.() ?? [])
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width && r.height)
      .map((r) => ({ left: r.left - own.left, top: r.top - own.top, right: r.right - own.left, bottom: r.bottom - own.top }));
  }
  /** A sketch, a drawing or a headset has the view. Asked of the mode itself: the cube is not gone until the next picture. */
  const cubeGone = () => !!frame || cubeAway || !!xr?.active;
  function layCube() {
    const at = cubeGone() ? null : placeCube(vp, overView()),
      was = cube;
    cube = at && { ...cubeShape(view, at), above: at.above };
    // it made room for something: no longer a click
    if (cubePress && (!cube || !was || was.x !== cube.x || was.y !== cube.y || was.size !== cube.size)) cubePress.hit = null;
    if (!cube) pointCube(null);
    if (cubeList.hidden === !!cube) cubeList.hidden = !cube;
    if (!cube) return;
    if (cubeHot && !cubePress && !turning) pointCube(cubeAt(last)); // it has turned under a mouse that rests
    const top = cube.above ? cube.y - 28 : cube.y + cube.size - 26;
    cubeList.style.left = cube.x + 'px';
    cubeList.style.top = top + 'px';
    cubeList.style.width = cube.size + 'px';
    const now = turning ? turning.name : facing(view.quat) ?? '';
    if (cubeList.value !== now) cubeList.value = now;
  }
  const calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  /** Turns the camera to a view of the cube ('top', 'top-front-right', 'home'), on the way there unless the person wants less motion. */
  function turnTo(name) {
    const to = quatFor(name);
    if (!to || frame) return;
    turning = null;
    if (calm?.matches) view = { ...view, quat: to };
    else turning = { from: view.quat, to, quat: view.quat, name: name === 'home' ? facing(to) : name, t0: null };
    moved();
  }
  /** The next step of that. It has only the camera's turn: Fit, a pan or a zoom on the way goes with it, and another turn ends it. */
  function turnOn() {
    if (!turning) return;
    if (frame || view.quat !== turning.quat) return void (turning = null);
    const now = performance.now(),
      t = Math.min(1, (now - (turning.t0 ??= now)) / TURN_MS);
    turning.quat = t < 1 ? M.slerp(turning.from, turning.to, t * t * (3 - 2 * t)) : turning.to;
    view = { ...view, quat: turning.quat };
    if (t < 1) dirty();
    else turning = null;
    callbacks.camera?.();
  }
  /** What of the cube is under a pixel, or null. */
  const cubeAt = (p, e) => (cube && !cubeGone() ? hitCube(cube, ...p, e?.pointerType === 'touch') : null);
  function pointCube(hit) {
    if (hit === cubeHot) return;
    if (hit && !cubeHot) callbacks.leave?.(); // what lies behind the cube is not pointed at
    cubeHot = hit;
    canvas.style.cursor = hit ? 'pointer' : '';
    canvas.title = hit ? `${hit === 'home' ? 'Isometric' : REGIONS.find((r) => r.id === hit).name} view · drag the cube to turn the model` : '';
    dirty();
  }
  /** Whether a pixel is where the cube was just clicked. It has turned since, and the second click of a double-click, or a
   *  hand that shakes, means neither another side of it nor the model behind. */
  const cubeAgain = (p, e) => !!cubeChosen && !cubeGone() && performance.now() - cubeChosen.t < 500 && Math.hypot(p[0] - cubeChosen.at[0], p[1] - cubeChosen.at[1]) <= (e.pointerType === 'touch' ? 14 : 8);
  function cubeDown(e, p) {
    if (e.button !== 0 || e.altKey) return false;
    const again = cubeAgain(p, e),
      hit = cubeAt(p, e);
    if (!hit && !again) return false;
    pointCube(hit);
    if (again) cubeChosen = { at: p, t: performance.now() };
    cubePress = { id: e.pointerId, touch: e.pointerType === 'touch', hit: again ? null : hit, from: p, last: p, moved: false };
    return true;
  }
  function cubeMove(e, p) {
    if (cubeGone()) return;
    last = p;
    if (!cubePress.moved && Math.hypot(p[0] - cubePress.from[0], p[1] - cubePress.from[1]) <= (cubePress.touch ? 8 : 4)) return;
    if (!cubePress.moved) {
      cubePress.moved = true;
      canvas.style.cursor = 'grabbing';
    }
    view = M.orbit(view, p[0] - cubePress.last[0], p[1] - cubePress.last[1], view.target, CUBE_DRAG);
    cubePress.last = p;
    moved();
  }
  /** p null: the press was called off. */
  function cubeUp(e, p) {
    const { hit, moved: dragged, touch } = cubePress;
    cubePress = null;
    if (p) last = p;
    if (dragged) layCube(); // as it stands now, not as it was drawn last
    const now = p && cubeAt(p, e);
    if (hit && !dragged && now === hit) {
      cubeChosen = { at: p, t: performance.now() };
      turnTo(hit);
    }
    canvas.style.cursor = '';
    cubeHot = null;
    canvas.title = '';
    if (now && !touch) pointCube(now);
    dirty();
  }
  function resize() {
    const rect = host.getBoundingClientRect();
    vp = { w: rect.width, h: rect.height };
    const dpr = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(vp.w * dpr);
    canvas.height = Math.round(vp.h * dpr);
    canvas.style.width = vp.w + 'px';
    canvas.style.height = vp.h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!xr?.active) renderer?.setSize(vp.w, vp.h);
    dirty();
  }
  /** A ray of the world in the frame of body i (placements are rigid: distances along it are the same). */
  const rayIn = (i, ray) => (inverses[i] ? { o: Mat.point(inverses[i], ray.o), d: Mat.dir(inverses[i], ray.d) } : ray);
  /** What is under a pixel. A hit's `point` is in the frame of the body's part (where its faces
   *  and references are); `world` is the same point in space; `key` names the exact geometry the
   *  face or edge number belongs to (it is another body's once the model is rebuilt). */
  /** What a ray meets first of what is drawn: a face ({ i, face, t, point }, i the body's number and
   *  point in its frame), or where the model is cut open the cut surface of a body ({ i, cut: true, t });
   *  null when it meets nothing. */
  function first(ray) {
    const half = active();
    let t0 = 0,
      t1 = Infinity;
    if (half) {
      const range = rayRange(half, ray);
      if (!range) return null;
      [t0, t1] = range;
      // Coming into what is left from inside a solid: what is seen there is its cut surface.
      if (t0 > 0)
        for (let i = 0; i < pickBodies.length; i++)
          if (countHits(pickBodies[i].mesh, picks[i], rayIn(i, ray), t0) % 2) return { i, cut: true, t: t0 };
    }
    const from = t0 > 0 ? { o: M.add(ray.o, M.mul(ray.d, t0)), d: ray.d } : ray;
    let best = null;
    for (let i = 0; i < pickBodies.length; i++) {
      const hit = pickFace(pickBodies[i].mesh, picks[i], rayIn(i, from), t1 - t0);
      if (hit && (!best || hit.t + t0 < best.t)) best = { i, ...hit, t: hit.t + t0 };
    }
    return best;
  }
  /** cam: another camera than the view's own ({ view, vp }): a hand's ray in a headset, or the camera of a page that only shows. */
  function pick(x, y, filter = 'all', hidden = false, cam = null) {
    const view = cam?.view ?? api.view, // eslint-disable-line no-shadow
      vp = cam?.vp ?? api.vp; // eslint-disable-line no-shadow
    const ray = M.ray(view, vp, x, y),
      half = active(),
      front = first(ray);
    let face = null,
      edge = null;
    if (front && !front.cut) {
      const b = pickBodies[front.i];
      face = {
        type: 'face',
        body: b.id,
        key: b.key,
        face: front.face,
        tri: front.tri,
        t: front.t,
        point: front.point,
        world: b.matrix ? Mat.point(b.matrix, front.point) : front.point,
      };
    }
    if (filter !== 'face')
      for (let i = 0; i < pickBodies.length; i++) {
        const b = pickBodies[i],
          hit = pickEdge(b.mesh, projectEdges(b.mesh, view, vp, b.matrix), x, y, 8, half && halfSpaceIn(half, b.matrix), half && cutOf(b, half).gone);
        if (!hit) continue;
        const world = b.matrix ? Mat.point(b.matrix, hit.point) : hit.point,
          depth = M.dot(M.sub(world, ray.o), ray.d),
          tolerance = Math.max(0.01, M.mmPerPx(view, vp) * 2);
        // See-through, every edge is seen. Otherwise an edge behind what the ray meets first is hidden.
        if (!hidden && !through() && front && depth > front.t + tolerance) {
          // At silhouettes a subpixel rounding change can put the ray just inside
          // the solid. Test a tiny neighbourhood of the edge itself, not the mouse.
          const s = M.project(view, vp, world),
            visible = [
              [0.75, 0],
              [-0.75, 0],
              [0, 0.75],
              [0, -0.75],
            ].some(([dx, dy]) => {
              const r = M.ray(view, vp, s[0] + dx, s[1] + dy),
                z = M.dot(M.sub(world, r.o), r.d),
                f = first(r);
              return !f || f.t >= z - tolerance;
            });
          if (!visible) continue;
        }
        if (!edge || hit.distPx < edge.distPx) edge = { type: 'edge', body: b.id, key: b.key, ...hit, world };
      }
    return filter === 'edge' ? edge : edge ?? face;
  }
  let navigation = null,
    pressed = null, // on a page that only shows (callbacks.viewer): where the button went down; dragging from there turns the model
    last = [0, 0];
  // Fingers (a phone, a tablet): one finger turns the model, two pinch to zoom and move it, a tap is a click.
  // Where the page draws or holds a handle under the finger (callbacks.touchDraws), one finger is the mouse;
  // on a page that only shows, so is the mouse on such a handle (it does not turn the model).
  const fingers = new Map(); // pointerId -> where it is
  // One thing at a time: whoever is down first has the view (several fingers together, but not a mouse and a finger). Another
  // pointer is deaf: it means nothing until it is let go, also when that is after the first one. So is every pointer that is
  // down when the view is taken over by something else.
  const roles = new Map(); // pointerId -> 'cube', 'finger', 'mouse' or 'deaf', from its press to its release
  let quiet = false; // the finger just let go meant nothing to the page, and the browser may still make a click of it
  function takeOver() {
    const held = drawing !== null || (!navigation && [...roles.values()].includes('mouse'));
    for (const id of roles.keys()) roles.set(id, 'deaf');
    fingers.clear();
    navigation = pressed = tap = pinch = drawing = cubePress = null;
    if (held) callbacks.taken?.(); // now, before anything is built on what was being dragged
  }
  let tap = null, // the one finger down that has not moved yet: { id, p, e }
    pinch = null, // two fingers: { d, mid } as they were
    drawing = null; // the finger that is the mouse
  const two = () => {
    const [a, b] = [...fingers.values()];
    return { d: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
  };
  const moved = () => {
    dirty();
    callbacks.camera?.();
  };
  function fingerDown(e, p) {
    if (drawing !== null) return; // a second finger while drawing is not a gesture
    if (!fingers.size && callbacks.touchDraws?.(p)) {
      drawing = e.pointerId;
      callbacks.move?.(p, e);
      callbacks.down?.(p, e);
      return;
    }
    fingers.set(e.pointerId, p);
    if (fingers.size === 1) tap = { id: e.pointerId, p, e };
    else {
      tap = null;
      pinch = two();
    }
  }
  function fingerMove(e, p) {
    if (e.pointerId === drawing) return callbacks.move?.(p, e);
    const before = fingers.get(e.pointerId);
    if (!before) return;
    fingers.set(e.pointerId, p);
    if (fingers.size >= 2) {
      const now = two();
      if (pinch) {
        const v = M.zoomAt(M.pan(view, vp, now.mid[0] - pinch.mid[0], now.mid[1] - pinch.mid[1]), vp, ...now.mid, pinch.d / now.d);
        if (v.dist > 0.01 && v.dist < 1e6) view = v;
        moved();
      }
      pinch = now;
      return;
    }
    if (tap && Math.hypot(p[0] - tap.p[0], p[1] - tap.p[1]) <= 8) return;
    tap = null;
    view = M.orbit(view, p[0] - before[0], p[1] - before[1]);
    moved();
  }
  function fingerUp(e, p, cancelled) {
    if (e.pointerId === drawing) {
      drawing = null;
      if (cancelled) callbacks.cancel?.();
      else callbacks.up?.(p, e);
      return;
    }
    if (!fingers.delete(e.pointerId)) return;
    if (!cancelled && tap?.id === e.pointerId) {
      // a tap: what a click is, where the finger was put down
      callbacks.move?.(tap.p, tap.e);
      callbacks.down?.(tap.p, tap.e);
      callbacks.up?.(tap.p, e);
    }
    tap = null;
    pinch = fingers.size >= 2 ? two() : null;
  }
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // A drag out of the view selected the words of the page, and the next one was the browser's own drag of that selection.
  canvas.addEventListener('mousedown', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus();
    const p = local(e),
      touch = e.pointerType === 'touch';
    quiet = false;
    if (roles.has(e.pointerId)) release(e, null); // it was let go without a word of it
    const others = [...roles.values()].filter((r) => r !== 'deaf'),
      pinches = touch && (cubePress ? cubePress.touch && !cubeGone() : others.every((r) => r === 'finger'));
    canvas.setPointerCapture(e.pointerId);
    if (others.length && !pinches) return void roles.set(e.pointerId, 'deaf');
    last = p;
    if (cubePress) {
      // two fingers, of which the first is on the cube: they pinch, as anywhere
      fingers.set(cubePress.id, cubePress.last);
      roles.set(cubePress.id, 'finger');
      cubePress = null;
      pointCube(null);
    } else if (!others.length && cubeDown(e, p)) return void roles.set(e.pointerId, 'cube');
    roles.set(e.pointerId, touch ? 'finger' : 'mouse');
    if (touch) return fingerDown(e, p);
    if (e.button === 1 || e.button === 2 || e.altKey) navigation = { pan: e.button === 1 || e.shiftKey || !!frame };
    else {
      callbacks.down?.(p, e);
      if (e.button === 0 && callbacks.viewer && !callbacks.touchDraws?.(p)) pressed = p;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = local(e);
    // a mouse with no button down that still has a role: its release went by unseen
    if (roles.has(e.pointerId) && e.pointerType !== 'touch' && !e.buttons) release(e, null);
    const role = roles.get(e.pointerId);
    if (role === 'deaf') return;
    if (role === 'cube') return cubeMove(e, p);
    if (e.pointerType === 'touch') return role && fingerMove(e, p);
    if (!role) {
      // a mouse that is pushed while a finger works, or whose button went down elsewhere or for something that was called off
      if (e.buttons || [...roles.values()].some((r) => r !== 'deaf')) return;
      pointCube(cubeAt(p, e));
      if (cubeHot || cubeAgain(p, e)) return void (last = p);
    }
    if (!navigation && pressed && Math.hypot(p[0] - pressed[0], p[1] - pressed[1]) > 5) navigation = { pan: e.shiftKey };
    if (navigation) {
      view = navigation.pan
        ? M.pan(view, vp, p[0] - last[0], p[1] - last[1])
        : M.orbit(view, p[0] - last[0], p[1] - last[1]);
      dirty();
      callbacks.camera?.();
    } else callbacks.move?.(p, e);
    last = p;
  });
  /** A pointer is let go at p, or (p null) what it did is called off. One without a role did not begin here, and means nothing. */
  function release(e, p) {
    const role = roles.get(e.pointerId);
    roles.delete(e.pointerId);
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    if (!role) return;
    if (e.pointerType === 'touch' && (role === 'cube' || role === 'deaf')) quiet = true;
    if (role === 'cube') return cubeUp(e, p);
    if (role === 'finger') return fingerUp(e, p, !p);
    if (role !== 'mouse') return;
    const turned = navigation;
    navigation = pressed = null;
    if (turned) return;
    if (p) callbacks.up?.(p, e);
    else callbacks.cancel?.();
  }
  canvas.addEventListener('pointerup', (e) => release(e, local(e)));
  canvas.addEventListener('pointercancel', (e) => release(e, null));
  canvas.addEventListener('lostpointercapture', (e) => release(e, null)); // after a release it has no role any more
  // what the page puts where the finger was (a card, a row) is not clicked by a finger that let go of the cube, or that meant nothing
  canvas.addEventListener('touchend', (e) => {
    if (quiet && e.cancelable) e.preventDefault();
    quiet = false;
  }, { passive: false });
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'touch') return;
    if (!cubePress) pointCube(null);
    callbacks.leave?.();
  });
  canvas.addEventListener('dblclick', (e) => cubeAt(local(e), e) || cubeAgain(local(e), e) || callbacks.double?.(local(e), e));
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const p = local(e);
      const v = M.zoomAt(
        view,
        vp,
        ...p,
        Math.exp(Math.max(-200, Math.min(200, e.deltaY)) * 0.0015)
      );
      if (v.dist > 0.01 && v.dist < 1e6) view = v;
      dirty();
      callbacks.camera?.();
    },
    { passive: false }
  );
  function local(e) {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  let startError = '';
  const api = {
    canvas,
    get startError() {
      return startError;
    },
    get vp() {
      return vp;
    },
    get view() {
      return view;
    },
    set view(v) {
      view = v;
      dirty();
    },
    dirty,
    /** Where a point of space is on the screen. The answer remembers the point (`w`), so that what is drawn
     *  there can also be put into space (annotate.js). */
    project: (p) => {
      const s = M.project(view, vp, p);
      s.w = p;
      return s;
    },
    sketchPoint: (p) => (frame ? M.planePoint(view, vp, ...p, frame) : null),
    screen: (p) => M.project(view, vp, toWorld(frame, p)),
    get mmPerPx() {
      return M.mmPerPx(view, vp);
    },
    get pickBodies() {
      return pickBodies;
    },
    /** bs: what is drawn; source: what can be picked (the model before a feature, while it is
     *  edited). Each body may have `matrix`: where it stands (twelve numbers, core/mat.js).
     *  tool: a translucent solid of the feature being edited; extra: translucent parts beside the picture. */
    setBodies(bs, tool = null, source = bs, extra = []) {
      const reuse = canReuseSolids(bs, tool, extra);
      bodies = bs;
      pickBodies = source;
      preview = tool;
      ghosts = extra;
      inverses = source.map((b) => (b.matrix && !Mat.isIdentity(b.matrix) ? Mat.invert(b.matrix) : null));
      picks = source.map((b) => {
        if (!cache.has(b.key)) cache.set(b.key, buildPickData(b.mesh));
        return cache.get(b.key);
      });
      if (cache.size > 100) cache.clear();
      if (reuse) {
        for (let i = 0; i < bodies.length; i++) {
          place(solids.children[2 * i], bodies[i].matrix);
          place(solids.children[2 * i + 1], bodies[i].matrix);
        }
        const coloured = [overhangGroup, holeGroup, ...tierLayers.map((l) => l.group)].flatMap((g) => g?.children ?? []);
        if (coloured.length) {
          const byId = new Map(bodies.map((b) => [b.id, b.matrix]));
          for (const c of coloured) place(c, byId.get(c.userData.bodyId));
        }
        buildCut();
      } else buildSolids();
      highlightsNow();
      dirty();
    },
    select(hs) {
      selected = hs;
      highlightsNow();
      dirty();
    },
    hover(h) {
      hover = h;
      highlightsNow();
      dirty();
    },
    pick,
    /** Cuts the model open for looking inside: what is drawn, and what can be pointed at, is every
     *  point p with n.p <= d of half = { n, d } (section.js), with the cut surfaces filled in. null: whole again. */
    section(half) {
      const was = !!cut;
      cut = half;
      xr?.cut(cut); // in the headset the plate has the cut's plane, and a stick moves it
      aim();
      if (was !== !!cut) buildSolids();
      else buildCut();
      highlightsNow();
      dirty();
    },
    /** Draws the solids see-through, with every edge showing (and every edge can then be pointed at). */
    xray(on) {
      if (seeThrough === !!on) return;
      seeThrough = !!on;
      buildSolids();
      highlightsNow();
      dirty();
    },
    /** Highlights overhanging triangles per body id (`Map<string, Uint32Array>`), or null to hide. */
    overhangs(map) {
      const next = map ?? null;
      if (overhangMap === next) return;
      overhangMap = next;
      buildOverhangs();
      dirty();
    },
    /** Highlights thin-wall triangles per body id (`Map<string, { critical, warning }>`), or null to hide. */
    thickness: (map) => showTiers(thinLayer, map),
    /** Colours surfaces by draft per body id (`Map<string, { positive, insufficient, undercut }>`), or null to hide. */
    draftAngles: (map) => showTiers(draftLayer, map),
    /** Highlights interference overlap solids in bright red while dimming other bodies translucent. */
    interference(items, focus = null) {
      const next = Array.isArray(items) ? items : [],
        wasDim = interferenceItems.length > 0,
        nowDim = next.length > 0;
      interferenceItems = next;
      interferenceFocus = typeof focus === 'number' && focus >= 0 && focus < next.length ? focus : null;
      if (wasDim !== nowDim) buildSolids();
      else buildInterference();
      dirty();
    },
    /** Draws a printer's plate and build volume: { lo, hi, over } (printbed.js, printbedFor), or null to take it away. */
    bed(next) {
      bed = next ?? null;
      buildBed();
      dirty();
    },
    balance(next) {
      balance = next;
      dirty();
    },
    /** Shows one pair of solids and the line between their nearest points (clearance.js), or (null) all as they are. */
    clearance(next) {
      const was = clearancePair();
      clearance = next ?? null;
      if (was !== clearancePair()) buildSolids();
      dirty();
    },
    /** Shows the walls of holes ({ chosen, marks }), with their axes and the solids see-through when they are chosen; null: none. */
    holes(next) {
      const was = standBack();
      holeMarks = next?.marks.length ? next : null;
      if (was !== standBack()) buildSolids();
      else buildHoles();
      dirty();
    },
    get holesShown() {
      return !!holeMarks;
    },
    /** The body whose cut surface is under a pixel (its id), or null. */
    cutAt(x, y, cam = null) {
      const f = first(M.ray(cam?.view ?? view, cam?.vp ?? vp, x, y));
      return f?.cut ? pickBodies[f.i].id : null;
    },
    overlay(fn) {
      drawOverlay = fn;
      dirty();
    },
    /** Draws what is drawn over the model now, not at the next frame: in a headset there is no next frame of the screen. */
    redraw() {
      ctx.clearRect(0, 0, vp.w, vp.h);
      drawOverlay?.(ctx, api);
    },
    /** Numbers and lines in space: [{ line: [[x, y, z], ...], kind, width?, ticks?, dash? } | { text, at: [x, y, z], kind, lift? }],
     *  kind one of annotate.js's INK. A headset shows them; so does the screen of a page made with `marks: true`. */
    labels(list) {
      const text = JSON.stringify(list ?? []);
      if (text === markedText) return; // the same again, as while a hand rests: nothing is made anew
      markedText = text;
      marked = list ?? [];
      buildMarks();
      dirty();
    },
    /** The headset: mode() says how this browser can show the model in one ('immersive-ar', 'immersive-vr' or null). */
    xr: {
      mode: () => xrMode(),
      enter: async () => {
        if (!xr) throw new Error('The 3D view has not started yet.');
        const mode = await xr.enter();
        takeOver();
        lit(false);
        bedGroup.visible = false; // the plate with the switches stands there
        aim();
        buildMarks();
        layCube(); // away, with its list
        api.redraw();
        return mode;
      },
      exit: () => xr?.exit(),
      get active() {
        return !!xr?.active;
      },
      get scale() {
        return xr?.scale ?? '1 : 1';
      },
      /** The switches of the plate that stands under the model in the headset: [{ id, label, on }]. One that is set
       *  there is told to xrButton(id); 'section' cuts the model open or makes it whole (xrSection), and so do the
       *  plane and the other half in the row the plate has while the model is cut, and a stick pushed sideways. */
      menu(items) {
        xrMenu = items ?? [];
        xr?.menu(xrMenu);
      },
      /** The joints that have handles in the headset: [{ part, type, at, along, value, own }] (view/joint-handle.js).
       *  One that a hand moves is told to xrJoint(part, value, done). */
      joints(list) {
        xrJoints = list ?? [];
        xr?.joints(xrJoints);
      },
      /** For the tests: where in the room a hand has to point (view/xr.js, room). */
      get room() {
        return xr?.room ?? { says: [], help: [], close: null, switches: [], cut: null, handles: [] };
      },
    },
    planes(on) {
      planes = on;
      dirty();
    },
    /** Where the origin planes are drawn: the placement of the part whose planes they are (or nothing). */
    origin(at) {
      origin = at && !Mat.isIdentity(at) ? at : null;
      dirty();
    },
    setFrame(f, box) {
      const other = !f !== !frame;
      frame = f;
      if (other) takeOver();
      if (f) {
        view = { ...M.lookAtFrame(view, f), ortho: true };
        if (box) view = M.fitInPlane(view, vp, f, box);
      }
      if (cut || seeThrough || interferenceItems.length || clearance || holeMarks || draftLayer.map) {
        // neither is shown while a sketch is drawn
        buildSolids();
        highlightsNow();
      } else {
        if (overhangMap || overhangCache.size) buildOverhangs();
        for (const layer of tierLayers) if (layer.map || layer.cache.size) buildTiers(layer);
      }
      buildBed();
      dirty();
    },
    standard(name) {
      const q = M.STANDARD[name];
      if (q) {
        view = { ...view, quat: M.quatLooking(...q) };
        dirty();
      }
    },
    fit(customBoxes = null) {
      if (frame) return;
      const boxes = customBoxes ?? bodies.map((b) => (b.matrix ? Mat.box(b.matrix, b.bbox) : b.bbox));
      if (!boxes.length) {
        view = { ...view, target: [20, 15, 0], dist: 160 };
      } else {
        const lo = [0, 1, 2].map((i) => Math.min(...boxes.map((b) => b[0][i]))),
          hi = [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b[1][i])));
        view = M.fitSphere(
          view,
          vp,
          M.mul(M.add(lo, hi), 0.5),
          Math.max(1, M.len(M.sub(hi, lo)) / 2)
        );
      }
      dirty();
    },
    fitSketch(box) {
      if (frame) {
        view = M.fitInPlane(view, vp, frame, box);
        dirty();
      }
    },
    /** The view cube: `away` puts it away while something else has the place of the view; for the tests, where it stands
     *  and a pixel of a part of it (null when that is turned away). */
    cube: {
      get away() {
        return cubeAway;
      },
      set away(on) {
        const other = cubeAway !== !!on;
        cubeAway = !!on;
        if (other) takeOver();
        dirty();
      },
      get box() {
        return cube && { x: cube.x, y: cube.y, size: cube.size };
      },
      get hot() {
        return cubeHot;
      },
      get turning() {
        return !!turning;
      },
      at: (id) => cube && pointOn(cube, id),
    },
    /** The view as one picture: the solids and what is drawn over them, on `background` (left out: the page's own, light or dark). */
    snapshot(background = shade('#edf2f2', '#212b2b')) {
      render(true); // now: a WebGL canvas can only be read in the same task that drew it
      const out = document.createElement('canvas');
      out.width = canvas.width;
      out.height = canvas.height;
      const g = out.getContext('2d');
      g.fillStyle = background;
      g.fillRect(0, 0, out.width, out.height);
      if (renderer) g.drawImage(renderer.domElement, 0, 0, out.width, out.height);
      g.drawImage(canvas, 0, 0);
      dirty();
      return out;
    },
    toggleProjection() {
      if (!frame) view = { ...view, ortho: !view.ortho };
      dirty();
      return view.ortho;
    },
  };
  new ResizeObserver(resize).observe(host);
  // what lies over the view comes, goes and grows without the camera moving: the cube makes room for it
  const overSizes = new ResizeObserver(dirty);
  for (const el of callbacks.over?.() ?? []) overSizes.observe(el);
  onTheme(() => {
    tuneLights();
    buildBed();
    buildSolids(); // the edges of a see-through body are drawn against the page
    highlightsNow();
    dirty();
  });
  canvas.tabIndex = 0;
  canvas.setAttribute(
    'aria-label',
    'Model viewport. Right drag to orbit; middle drag or Shift-right drag to pan; scroll to zoom.'
  );
  import('https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js')
    .then((three) => {
      // Builders use T as their guard. With WebGL disabled the worker can still build and export solids.
      try {
        renderer = new three.WebGLRenderer({ antialias: true, alpha: true, stencil: true });
      } catch {
        throw Error('WebGL 2 could not start. Enable hardware acceleration or try another browser.');
      }
      T = three;
      renderer.localClippingEnabled = true;
      clipPlane = new T.Plane();
      modelClip = new T.Plane();
      aim();
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      surface.append(renderer.domElement);
      scene = new T.Scene();
      const lamp = new T.DirectionalLight(0xffffff, 3);
      lamp.position.set(0.6, 2, 1); // a headset's space has Y up
      room = [new T.HemisphereLight(0xffffff, 0x75838c, 2.8), lamp];
      sun = { sky: new T.HemisphereLight(), key: new T.DirectionalLight(), fill: new T.DirectionalLight(), rim: new T.DirectionalLight() };
      sun.sky.position.set(0, 0, 1); // the model's up, not three.js's
      scene.add(...room, ...Object.values(sun));
      tuneLights();
      lit(true);
      solids = new T.Group();
      overhangGroup = new T.Group();
      for (const layer of tierLayers) layer.group = new T.Group();
      highlights = new T.Group();
      toolGroup = new T.Group();
      interferenceGroup = new T.Group();
      holeGroup = new T.Group();
      bedGroup = new T.Group();
      cuts = new T.Group();
      marks = new T.Group();
      world = new T.Group();
      world.add(bedGroup, solids, overhangGroup, ...tierLayers.map((l) => l.group), cuts, highlights, toolGroup, interferenceGroup, holeGroup, marks);
      scene.add(world);
      xr = createXR({
        T,
        renderer,
        scene,
        world,
        hooks: {
          box() {
            const boxes = bodies.map((b) => (b.matrix ? Mat.box(b.matrix, b.bbox) : b.bbox));
            return boxes.length ? [[0, 1, 2].map((i) => Math.min(...boxes.map((b) => b[0][i]))), [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b[1][i])))] : null;
          },
          first,
          frame(head, factor) {
            if (cut) clipPlane.copy(modelClip).applyMatrix4(world.matrixWorld);
            // a number is as big to the eye wherever it stands: about a degree and a half high
            const at = new T.Vector3();
            for (const m of marks.children)
              if (m.isSprite) {
                const h = Math.min(0.2, Math.max(0.004, m.getWorldPosition(at).distanceTo(head) * 0.028)) / factor;
                m.scale.set(h * m.userData.aspect, h, 1);
              }
          },
          point: (cam) => callbacks.xrPoint?.(cam),
          click: (cam, e) => callbacks.xrClick?.(cam, e),
          section: (s) => callbacks.xrSection?.(s),
          button: (name) => callbacks.xrButton?.(name),
          joint: (part, value, done) => callbacks.xrJoint?.(part, value, done),
          ended() {
            lit(true);
            bedGroup.visible = true;
            aim();
            buildMarks();
            resize();
            callbacks.xrEnded?.();
          },
        },
      });
      xr.menu(xrMenu);
      xr.joints(xrJoints);
      xr.cut(cut);
      resize();
      buildBed();
      buildSolids();
      highlightsNow();
      callbacks.ready?.();
    })
    .catch((e) => {
      // An error in the first scene or the ready callback does not rule out later pictures.
      if (renderer) return callbacks.error?.('An error occurred while starting the 3D view. ' + e.message);
      startError = '3D view unavailable. ' + e.message;
      if (!callbacks.errorBox) return callbacks.error?.(startError);
      callbacks.errorBox.textContent = startError;
      callbacks.errorBox.hidden = false;
    });
  resize();
  return api;
}
