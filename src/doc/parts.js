// Parts: the objects of a project. Each part has its own feature history (the features whose
// `part` is its id, in document order), a placement relative to its parent, and may have
// children that move with it. A part with `link` has no history: it shows what another part
// shows, in its own place (a linked copy). A part with `group` is a group: a container with a
// place of its own and no shape, for the parts that stand under it.
//
// Pure functions of the document, used by the page and by the kernel worker alike.
import * as Mat from '../core/mat.js';
import { numbersBroughtIn, addNumbers } from './numbers.js';

/** @typedef {{ id: string, name: string, parent: string | null, pos: number[], rot: number[],
 *              hidden?: boolean, link?: string, group?: true, color?: string, paint?: Paint[], material?: string,
 *              joint?: import('./joints.js').Joint, pin?: import('./loops.js').Pin, description?: string }} Part
 *  group: a container: it has a place and holds parts, and never has features of its own.
 *  color: '#rrggbb', the colour of the whole part (of a group: of what is in it that has none of its
 *  own). paint: faces that have a colour of their own. joint: how it moves where it stands
 *  (doc/joints.js). pin: a line of it held on a line of another part, closing a loop of joints
 *  (doc/loops.js). description: what it is, what it is for and why it is made so, for whoever
 *  reads the model next (a person or an agent), as a comment is in code. */
/** A face with a colour of its own: the face by the labels it carried when it was painted, on the body it was on.
 *  @typedef {{ body: string, labels: string[], color: string }} Paint */

export const PART_ID = /^o[1-9][0-9]*$/;
export const COLOR = /^#[0-9a-f]{6}$/i;
export const partById = (doc, id) => doc.parts.find((p) => p.id === id);
export const featuresOf = (doc, id) => doc.features.filter((f) => f.part === id);
export const childrenOf = (doc, id) => doc.parts.filter((p) => (p.parent ?? null) === id);
/** How a joint moves its part from where it stands at 0, in the part's own frame. */
export function jointMatrix(j) {
  if (!j?.value) return Mat.IDENTITY;
  return j.type === 'slider' ? Mat.shift(j.axis.map((v) => v * j.value)) : Mat.turn(j.axis, j.value, j.at);
}
/** Where a part stands in its parent: its placement, and its joint as far as it has moved. */
export const localOf = (part) => (part.joint?.value ? Mat.mul(Mat.fromPlacement(part.pos, part.rot), jointMatrix(part.joint)) : Mat.fromPlacement(part.pos, part.rot));
/** The position and rotation that stand a part at `local` in its parent, its joint where it is. */
export const placementAt = (part, local) => Mat.toPlacement(part.joint?.value ? Mat.mul(local, Mat.invert(jointMatrix(part.joint))) : local);

/** The ids of a part's parent, grandparent, ... (stops at a loop, which validation refuses). */
export function ancestorsOf(doc, id) {
  const out = [];
  for (let p = partById(doc, id)?.parent; p && !out.includes(p) && p !== id; p = partById(doc, p)?.parent) out.push(p);
  return out;
}

/** The ids of everything under a part, nearest first. */
export function descendantsOf(doc, id) {
  const out = [];
  for (let i = -1; i < out.length; i++)
    for (const c of childrenOf(doc, i < 0 ? id : out[i])) if (c.id !== id && !out.includes(c.id)) out.push(c.id);
  return out;
}

/** Parents before children, siblings in document order: the order of the browser's tree. */
export function treeOrder(doc) {
  const out = [],
    walk = (parent, depth) => {
      for (const p of childrenOf(doc, parent))
        if (!out.some((x) => x.part === p)) {
          out.push({ part: p, depth });
          walk(p.id, depth + 1);
        }
    };
  walk(null, 0);
  // Parts whose parent is missing are shown at the top level rather than lost.
  for (const p of doc.parts) if (!out.some((x) => x.part === p)) out.push({ part: p, depth: 0 });
  return out;
}

const worlds = new WeakMap();
/** Where every part stands in the world: Map id -> matrix. */
export function worldOf(doc) {
  let map = worlds.get(doc);
  if (map) return map;
  map = new Map();
  const visit = (p, seen) => {
    if (map.has(p.id)) return map.get(p.id);
    const parent = p.parent && !seen.includes(p.parent) ? partById(doc, p.parent) : null;
    const m = parent ? Mat.mul(visit(parent, [...seen, p.id]), localOf(p)) : localOf(p);
    map.set(p.id, m);
    return m;
  };
  for (const p of doc.parts) visit(p, []);
  worlds.set(doc, map);
  return map;
}

/** A new part and the document with its counter advanced (the part is not yet in it). */
export function makePart(doc, data = {}) {
  const id = 'o' + ((doc.pseq ?? 0) + 1),
    base = data.base ?? 'Part';
  const n = 1 + Math.max(0, ...doc.parts.map((p) => (p.name.startsWith(base + ' ') ? Number(p.name.slice(base.length + 1).match(/^(\d+)$/)?.[1] ?? 0) : 0)));
  const { base: _, ...rest } = data;
  return {
    part: { id, name: `${base} ${n}`, parent: null, pos: [0, 0, 0], rot: [0, 0, 0], ...rest },
    doc: { ...doc, pseq: (doc.pseq ?? 0) + 1 },
  };
}

export function addPart(doc, part) {
  if (partById(doc, part.id)) throw Error('Part id already exists.');
  return { ...doc, pseq: Math.max(doc.pseq ?? 0, Number(part.id.slice(1))), parts: [...doc.parts, part] };
}

export const updatePart = (doc, id, patch) => ({
  ...doc,
  parts: doc.parts.map((p) => (p.id === id ? (typeof patch === 'function' ? patch(p) : { ...p, ...patch, id: p.id }) : p)),
});

/** Removes a part, everything under it, and their features. */
export function removePart(doc, id) {
  const gone = new Set([id, ...descendantsOf(doc, id)]),
    features = doc.features.filter((f) => !gone.has(f.part)),
    bodies = { ...doc.bodies };
  for (const f of doc.features) if (gone.has(f.part)) delete bodies[f.id];
  // a drawing shows one part: it goes with it
  const drawings = doc.drawings?.filter((d) => !gone.has(d.part));
  return dropLoose({ ...doc, parts: doc.parts.filter((p) => !gone.has(p.id)), features, bodies, ...(drawings ? { drawings } : {}) });
}

/** What hangs on something that is not there any more: a joint that follows one that is gone (its part,
 *  or its joint) moves on its own from where it stands; a pin on a part that is gone is taken off. */
export function dropLoose(doc) {
  const looseFollow = (p) => p.joint?.follows && !partById(doc, p.joint.follows.part)?.joint,
    loosePin = (p) => p.pin && !partById(doc, p.pin.on.part);
  if (!doc.parts.some((p) => looseFollow(p) || loosePin(p))) return doc;
  return {
    ...doc,
    parts: doc.parts.map((p) => {
      let q = p;
      if (looseFollow(q)) {
        const { follows: _, ...joint } = q.joint;
        q = { ...q, joint };
      }
      if (loosePin(q)) {
        const { pin: _, ...rest } = q;
        q = rest;
      }
      return q;
    }),
  };
}

/** What would be left hanging if a part were removed: linked copies of it (or of anything under
 *  it) elsewhere, and combine features elsewhere that use it. */
export function partDependents(doc, id) {
  const gone = new Set([id, ...descendantsOf(doc, id)]);
  return {
    links: doc.parts.filter((p) => p.link && gone.has(p.link) && !gone.has(p.id)).map((p) => p.id),
    features: doc.features.filter((f) => f.type === 'combine' && !gone.has(f.part) && (f.tools ?? []).some((t) => gone.has(t))).map((f) => f.id),
  };
}

/** A new group holding parts that are already there, each staying where it is in space. The group
 *  stands where the first of them stood in the tree. */
export function groupParts(doc, ids, data = {}) {
  const first = partById(doc, ids[0]),
    made = makePart(doc, { base: 'Group', group: true, parent: first?.parent ?? null, ...data });
  let next = addPart(made.doc, made.part);
  if (first && (made.part.parent ?? null) === (first.parent ?? null)) {
    // in the list too, the group takes the place of the first part it holds
    const rest = next.parts.filter((p) => p.id !== made.part.id),
      at = rest.findIndex((p) => p.id === first.id);
    next = { ...next, parts: [...rest.slice(0, at), made.part, ...rest.slice(at)] };
  }
  for (const id of ids) next = setParent(next, id, made.part.id);
  return { doc: next, id: made.part.id };
}

/** Takes a group away and leaves what was in it where it is, under what the group stood under. */
export function ungroup(doc, id) {
  const g = partById(doc, id);
  if (!g?.group) throw Error('This is not a group.');
  // What takes the group as a whole would be left with nothing.
  const links = doc.parts.filter((p) => p.link === id),
    combines = doc.features.filter((f) => f.type === 'combine' && (f.tools ?? []).includes(id));
  if (links.length || combines.length)
    throw Error(
      `${[...links.map((p) => `the linked copy ${p.name} (${p.id})`), ...combines.map((f) => `${f.name} (${f.id})`)].join(', ')} ${
        links.length + combines.length > 1 ? 'use' : 'uses'
      } ${g.name} as a whole: delete or change ${links.length + combines.length > 1 ? 'them' : 'it'} first.`
    );
  let next = doc;
  for (const child of childrenOf(doc, id)) next = setParent(next, child.id, g.parent ?? null);
  return dropLoose({ ...next, parts: next.parts.filter((p) => p.id !== id) });
}

/** The group new parts go into when `id` is what is selected: a selected group itself, the group a
 *  selected part stands in, else none (the top of the project). */
export function containerOf(doc, id) {
  const p = partById(doc, id);
  if (p?.group) return p.id;
  return partById(doc, p?.parent)?.group ? p.parent : null;
}

/** Moves a part under another (or to the top with null). keepWorld: it stays where it is in space. */
export function setParent(doc, id, parent, keepWorld = true) {
  const part = partById(doc, id);
  if (!part) throw Error(`There is no part "${id}".`);
  parent = parent ?? null;
  if (parent !== null) {
    if (!partById(doc, parent)) throw Error(`There is no part "${parent}".`);
    if (parent === id || descendantsOf(doc, id).includes(parent)) throw Error('A part cannot be placed under itself.');
  }
  if ((part.parent ?? null) === parent) return doc;
  let placement = {};
  if (keepWorld) {
    const world = worldOf(doc),
      local = parent ? Mat.mul(Mat.invert(world.get(parent)), world.get(id)) : world.get(id);
    placement = placementAt(part, local);
    // A translated parent can leave the orientation unchanged. Keep the
    // original Euler representation (e.g. 270° instead of -90°) and formulas.
    if (part.formulas) {
      const old = localOf(part);
      if (local.every((v, i) => i % 4 === 3 || Math.abs(v - old[i]) < 1e-12)) placement.rot = part.rot;
    }
  }
  return updatePart(doc, id, { parent, ...placement });
}

/** Gives a part the world placement `m`, whatever its parent. */
export function setWorld(doc, id, m) {
  const part = partById(doc, id),
    world = worldOf(doc),
    local = part.parent ? Mat.mul(Mat.invert(world.get(part.parent)), m) : m;
  return updatePart(doc, id, placementAt(part, local));
}

/** Parts that a combine feature (not suppressed, not keeping its tools) uses up: Map tool -> the part using it. */
export function consumedIn(doc) {
  const out = new Map();
  for (const f of doc.features)
    if (f.type === 'combine' && !f.suppressed && !f.keep) for (const t of f.tools ?? []) if (!out.has(t)) out.set(t, f.part);
  return out;
}

/**
 * What a part contains, as solids: its own bodies and those of everything under it that has
 * not been used up as a tool, a linked copy standing for what it links to.
 * @returns {{ from: string, rel: number[] }[]}  the bodies of part `from`, placed by `rel` in this part's frame
 */
export function contentOf(doc, id, consumed = consumedIn(doc), stack = []) {
  const part = partById(doc, id);
  if (!part || stack.includes(id)) return [];
  const next = [...stack, id],
    out = part.link ? contentOf(doc, part.link, consumed, next) : [{ from: id, rel: Mat.IDENTITY }];
  for (const child of childrenOf(doc, id)) {
    if (consumed.has(child.id)) continue;
    const local = localOf(child);
    for (const item of contentOf(doc, child.id, consumed, next)) out.push({ from: item.from, rel: Mat.mul(local, item.rel) });
  }
  return out;
}

/** The parts whose finished bodies a part's combine features need. */
export function toolSources(doc, id, consumed = consumedIn(doc)) {
  const out = new Set();
  for (const f of doc.features)
    if (f.part === id && f.type === 'combine' && !f.suppressed)
      for (const t of f.tools ?? []) for (const item of contentOf(doc, t, consumed)) out.add(item.from);
  return out;
}

/** The parts with a history, each after the parts it takes tools from. `cyclic`: parts that
 *  would be built from themselves. */
export function buildOrder(doc) {
  const consumed = consumedIn(doc),
    state = new Map(),
    order = [],
    cyclic = new Set();
  const visit = (id, path) => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) {
      for (const x of path.slice(path.indexOf(id))) cyclic.add(x);
      return;
    }
    state.set(id, 1);
    for (const d of toolSources(doc, id, consumed)) if (partById(doc, d)) visit(d, [...path, id]);
    state.set(id, 2);
    order.push(id);
  };
  for (const p of doc.parts) if (!p.link) visit(p.id, []);
  return { order, cyclic };
}

/**
 * What is to be seen (and exported): one item per body per place it appears.
 * @param {{ id: string, part: string }[]} bodies  the bodies the kernel built, each with its part
 * @param {Map<string, string>} used  parts used up by a combine that was built (from the build)
 * @returns {object[]}  each body, with `matrix` (where it stands in the world); the bodies of a
 *   linked copy also with `instance: true`, their own `id`, `source` (the body's id) and `from`
 */
export function sceneOf(doc, bodies, used = new Map()) {
  const world = worldOf(doc),
    consumed = consumedIn(doc),
    byPart = new Map();
  for (const b of bodies) {
    if (!byPart.has(b.part)) byPart.set(b.part, []);
    byPart.get(b.part).push(b);
  }
  const shown = (part) => [part.id, ...ancestorsOf(doc, part.id)].every((id) => !partById(doc, id)?.hidden && !used.has(id));
  const items = [];
  for (const part of doc.parts) {
    if (!shown(part)) continue;
    const W = world.get(part.id);
    if (part.link)
      contentOf(doc, part.link, consumed).forEach((item, i) => {
        for (const b of byPart.get(item.from) ?? [])
          items.push({ ...b, id: `${part.id}~${i}~${b.id}`, part: part.id, source: b.id, from: item.from, instance: true, matrix: Mat.mul(W, item.rel) });
      });
    else for (const b of byPart.get(part.id) ?? []) if (!doc.bodies?.[b.id]?.hidden) items.push({ ...b, matrix: W });
  }
  return items;
}

// ------------------------------------------------------------------ colours
const sameLabels = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
const overlap = (a, b) => {
  const n = a.filter((x) => b.includes(x)).length;
  return n / (a.length + b.length - n || 1);
};

/** Gives a part a colour ('#rrggbb'), or with null takes it away. */
export const setPartColor = (doc, id, color) =>
  updatePart(doc, id, (p) => {
    const { color: _, ...rest } = p;
    return color ? { ...rest, color: color.toLowerCase() } : rest;
  });

/**
 * Gives faces of a part a colour of their own, or with null takes theirs away.
 * @param {{ body: string, labels: string[] }[]} faces  each face by the body it is on and its labels (BodyOut.mesh.faces[i].labels)
 */
export function paintFaces(doc, id, faces, color) {
  return updatePart(doc, id, (p) => {
    const { paint = [], ...rest } = p,
      kept = paint.filter((x) => !faces.some((f) => f.body === x.body && sameLabels(f.labels, x.labels))),
      next = color ? [...kept, ...faces.map((f) => ({ body: f.body, labels: [...f.labels], color: color.toLowerCase() }))] : kept;
    return next.length ? { ...rest, paint: next } : rest;
  });
}

/**
 * How a shown body looks: its colour, and the colours of the faces that were painted.
 * @param {object} item   an item of sceneOf (for a linked copy, the copy's own colour goes over the original's;
 *                        the original's painted faces show through)
 * @param {{ labels: string[] }[]} faces  the faces of that body
 * @returns {{ color: string | null, faces: Map<number, string> }}  faces: face number -> colour
 */
export function appearanceOf(doc, item, faces) {
  const shown = partById(doc, item.part),
    owner = item.instance ? partById(doc, item.from) : shown,
    body = item.source ?? item.id,
    painted = new Map();
  for (const p of owner?.paint ?? []) {
    if (p.body !== body) continue;
    // The faces that carry most of the labels it had: a face that was split is painted in all its pieces.
    let best = 0,
      hits = [];
    faces.forEach((f, i) => {
      const s = overlap(p.labels, f.labels);
      if (s > best + 1e-12) {
        best = s;
        hits = [i];
      } else if (s > 0 && Math.abs(s - best) <= 1e-12) hits.push(i);
    });
    for (const i of hits) painted.set(i, p.color);
  }
  // A part without a colour takes the colour of what it stands under: a colour given to a group is
  // the colour of everything in it that has none of its own. In a linked copy the copy's colour goes
  // first, then the original's own (up to the part that was copied), then what the copy stands under,
  // and last what the original stands under: a copy looks like its original unless told otherwise.
  const up = (p, stop) => {
    for (let q = p, n = 0; q && n < 64; q = partById(doc, q.parent), n++) {
      if (q.color) return q.color;
      if (q.id === stop) break;
    }
    return null;
  };
  return {
    color: shown?.color ?? (item.instance ? up(owner, shown?.link) : null) ?? up(shown) ?? (item.instance ? up(partById(doc, shown?.link)) : null) ?? null,
    faces: painted,
  };
}

// ------------------------------------------------------------------ copies
const FEATURE_REF = /^(f[1-9][0-9]*)(\/.*)?$/;
/** Every string in `value` that names a feature of `features` (an id, or a face label that starts
 *  with one, and the ids inside such a label: a shell's inner face is `f9/inner/f2/start`) or a part
 *  of `parts` is renamed. Names given by people, and formulas of named numbers, are left alone. */
export function renameRefs(value, features, parts, key = '') {
  return renamed(value, features, parts, key);
}
function renamed(value, features, parts, key = '') {
  if (typeof value === 'string') {
    if (key === 'name' || key === 'formula') return value;
    const m = FEATURE_REF.exec(value);
    if (m && features.has(m[1])) return features.get(m[1]) + (m[2] ?? '').replace(/\/(f[1-9][0-9]*)(?=\/|$)/g, (s, id) => '/' + (features.get(id) ?? id));
    return parts.get(value) ?? value;
  }
  if (Array.isArray(value)) return value.map((v) => renamed(v, features, parts, key));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'formulas' ? v : renamed(v, features, parts, k)]));
  return value;
}

const copyName = (doc, name) => {
  const base = name.replace(/ copy( \d+)?$/, '');
  for (let n = 1; ; n++) {
    const candidate = base + ' copy' + (n > 1 ? ' ' + n : '');
    if (!doc.parts.some((p) => p.name === candidate)) return candidate;
  }
};

/**
 * A copy of a part. linked: a part that shows the original wherever it is placed and changes
 * with it. Otherwise a copy of its own: the part, everything under it and all their features,
 * with new ids, free to change. The copy stands where the original stands.
 * @returns {{ doc: object, id: string }}
 */
export function copyPart(doc, id, { linked = false } = {}) {
  const source = partById(doc, id);
  if (!source) throw Error(`There is no part "${id}".`);
  if (linked || source.link) {
    const made = makePart(doc, {
      name: copyName(doc, source.name),
      parent: source.parent ?? null,
      pos: [...source.pos],
      rot: [...source.rot],
      ...(source.formulas ? { formulas: { ...source.formulas } } : {}),
      link: source.link ?? source.id,
      ...(source.joint ? { joint: structuredClone(source.joint) } : {}),
      ...(source.description ? { description: source.description } : {}),
    });
    return { doc: addPart(made.doc, made.part), id: made.part.id };
  }
  const ids = [id, ...descendantsOf(doc, id)],
    parts = new Map(),
    features = new Map();
  let pseq = doc.pseq ?? 0,
    seq = doc.seq;
  for (const p of ids) parts.set(p, 'o' + ++pseq);
  for (const f of doc.features) if (parts.has(f.part)) features.set(f.id, 'f' + ++seq);
  const newParts = ids.map((p) => {
    const old = partById(doc, p),
      { pin, ...copy } = renamed(old, features, parts),
      // a pin on a part copied with it is the copy's; one on a part outside would close a loop it is not in
      own = pin && parts.has(old.pin.on.part) ? { ...copy, pin } : copy;
    return p === id ? { ...own, name: copyName(doc, old.name), parent: old.parent ?? null } : own;
  });
  const newFeatures = doc.features.filter((f) => parts.has(f.part)).map((f) => renamed(f, features, parts));
  const bodies = { ...doc.bodies };
  for (const [from, to] of features) if (doc.bodies?.[from]) bodies[to] = structuredClone(doc.bodies[from]);
  return {
    doc: { ...doc, seq, pseq, parts: [...doc.parts, ...newParts], features: [...doc.features, ...newFeatures], bodies },
    id: parts.get(id),
    features,
  };
}

/**
 * The parts of another project, put into this one: every part and every feature of it with a new id, and
 * everything in them that names one of them renamed with it. They stand where they stood there. A name
 * that this project has already gets a number after it. When more than one part of it stands on its own
 * (under no other), they come in a new group named `label`, so that what came in can be moved, hidden
 * or taken away as one.
 * @returns {{ doc: object, parts: string[], group: string | null }} parts: those that stood on their own
 */
export function importParts(doc, other, label = other.meta?.name ?? 'Imported') {
  const parts = new Map(),
    features = new Map(),
    taken = new Set(doc.parts.map((p) => p.name));
  let pseq = doc.pseq ?? 0,
    seq = doc.seq;
  for (const p of other.parts) parts.set(p.id, 'o' + ++pseq);
  for (const f of other.features) features.set(f.id, 'f' + ++seq);
  const named = (name) => {
    let free = name;
    for (let n = 2; taken.has(free); n++) free = `${name} (${n})`;
    taken.add(free);
    return free;
  };
  let newParts = other.parts.map((p) => ({ ...renamed(p, features, parts), name: named(p.name) }));
  // its named numbers come with it: one that is here already with the same value is shared, another is renamed
  const brought = numbersBroughtIn(doc, other, other.features.map((f) => renamed(f, features, parts)), newParts),
    newFeatures = brought.features,
    bodies = { ...doc.bodies };
  for (const [from, to] of features) if (other.bodies?.[from]) bodies[to] = structuredClone(other.bodies[from]);
  newParts = brought.parts;
  const top = newParts.filter((p) => (p.parent ?? null) === null).map((p) => p.id);
  let group = null;
  if (top.length > 1) {
    group = 'o' + ++pseq;
    newParts = [{ id: group, name: named(label), parent: null, pos: [0, 0, 0], rot: [0, 0, 0], group: true }, ...newParts.map((p) => (top.includes(p.id) ? { ...p, parent: group } : p))];
  }
  return { doc: addNumbers({ ...doc, seq, pseq, parts: [...doc.parts, ...newParts], features: [...doc.features, ...newFeatures], bodies }, brought.numbers), parts: top, group, numbers: brought.numbers.map((n) => n.name) };
}

/** Turns a linked copy into a copy of its own, in the same place and under the same name. */
export function unlinkPart(doc, id) {
  const link = partById(doc, id);
  if (!link?.link) throw Error('This part is not a linked copy.');
  if (!partById(doc, link.link)) throw Error('The part this copy is linked to no longer exists.');
  const copied = copyPart(doc, link.link);
  let next = updatePart(copied.doc, copied.id, (p) => {
    const { hidden, joint, description, pin, formulas, ...rest } = p;
    // the copy's own joint, pin and description, not the original's
    return {
      ...rest,
      name: link.name,
      parent: link.parent ?? null,
      pos: [...link.pos],
      rot: [...link.rot],
      ...(link.formulas ? { formulas: { ...link.formulas } } : {}),
      ...(link.hidden ? { hidden: true } : {}),
      ...(link.joint ? { joint: structuredClone(link.joint) } : {}),
      ...(link.description ? { description: link.description } : {}),
      ...(link.pin ? { pin: structuredClone(link.pin) } : {}),
    };
  });
  // What stood under the link now stands under the copy, what followed its joint follows the copy's, and
  // what was pinned to it is pinned to the copy; other links to the link's source are untouched.
  const onCopy = (p) => {
    let q = p.joint?.follows?.part === id ? { ...p, joint: { ...p.joint, follows: { ...p.joint.follows, part: copied.id } } } : p;
    if (q.pin?.on.part === id) q = { ...q, pin: { ...q.pin, on: { ...q.pin.on, part: copied.id } } };
    return q;
  };
  next = { ...next, parts: next.parts.filter((p) => p.id !== id).map((p) => onCopy(p.parent === id ? { ...p, parent: copied.id } : p)) };
  next = { ...next, features: next.features.map((f) => (f.type === 'combine' && f.tools?.includes(id) ? { ...f, tools: f.tools.map((t) => (t === id ? copied.id : t)) } : f)) };
  // a note on the link is now on the copy: its face or edge named by the copy's own features
  if (next.notes?.some((n) => n.target.part === id)) {
    const fid = (v) => (typeof v === 'string' ? v.replace(/^f\d+/, (f) => copied.features.get(f) ?? f) : Array.isArray(v) ? v.map(fid) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fid(x)])) : v);
    next = {
      ...next,
      notes: next.notes.map((n) => {
        if (n.target.part !== id) return n;
        const { face, edge, body, ...t } = n.target;
        return { ...n, target: { ...t, part: copied.id, ...(body ? { body: fid(body) } : {}), ...(face ? { face: fid(face) } : {}), ...(edge ? { edge: fid(edge) } : {}) } };
      }),
    };
  }
  return { doc: next, id: copied.id };
}
