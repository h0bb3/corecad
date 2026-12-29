// Linked imports: the parts of a shared file (src/share/), brought into a project as they are in
// one version of that file, and kept as they are there. A linked import is a group with a
// `source`: the link to the file, its name and the version it shows, and which of the file's ids
// became which ids here. What is in the group cannot be changed in the project (libraryRefusal says
// why when something would); the group itself is moved, named, coloured and hidden like any other.
// A newer version replaces what is in it, keeping the ids of what is still there (updateImport), so
// that what the project builds on it (a linked copy, a cut, a drawing) goes on pointing at it.
// unlink_part makes it the project's own.
//
// Pure functions of the document.
import { partById, descendantsOf, renameRefs, copyPart, setParent } from './parts.js';
import { unposed, keepValues, settleFollowers } from './joints.js';
import { withoutFormulas, withoutPartFormulas } from './numbers.js';

/** @typedef {{ link: string, name: string, version: number, parts: Record<string, string>, features: Record<string, string> }} Source
 *  link: a view link to the file (src/share/client.js). parts, features: the file's id -> the id here. */

/** The linked import a part is in: the outermost group with a source that it is or stands under, or null. */
export function importOf(doc, id) {
  let found = null;
  for (let p = partById(doc, id), n = 0; p && n < 256; p = p.parent ? partById(doc, p.parent) : null, n++) if (p.source) found = p;
  return found;
}

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const sourceText = (g) => `"${g.name}", a linked import of version ${g.source.version} of "${g.source.name}"`;
const howTo = 'It is changed in that file and brought in with update_import, or made the project\'s own first with unlink_part.';

/**
 * Why `after` may not follow `before`, or null when it may: something in a linked import changed
 * while the import stayed what it was (the same version of the same file). The import itself may be
 * moved, named, coloured, hidden, taken away, updated or unlinked, and what is in it moved on its
 * joints (a door of a library cabinet opened): that is where it stands, not what it is.
 */
export function libraryRefusal(before, after) {
  for (const g of before.parts) {
    if (!g.source || importOf(before, g.id) !== g) continue;
    const now = partById(after, g.id);
    if (!now?.source || !same(now.source, g.source)) continue;
    const was = descendantsOf(before, g.id),
      is = descendantsOf(after, g.id);
    const added = is.find((id) => !was.includes(id)),
      gone = was.find((id) => !is.includes(id));
    if (added) return `${partById(after, added).name} cannot be put into ${sourceText(g)}. ${howTo}`;
    if (gone) return `${partById(before, gone).name} cannot be taken out of ${sourceText(g)}. ${howTo}`;
    for (const id of was) {
      const x = partById(before, id);
      if (!same(unposed(x), unposed(partById(after, id)))) return `${x.name} is part of ${sourceText(g)}. ${howTo}`;
    }
    const inside = new Set(was),
      fa = before.features.filter((f) => inside.has(f.part)),
      fb = after.features.filter((f) => inside.has(f.part)),
      ids = (list) => list.map((f) => f.id).join();
    const f =
      ids(fa) !== ids(fb)
        ? fb.find((x) => !fa.some((y) => y.id === x.id)) ?? fa.find((x) => !fb.some((y) => y.id === x.id)) ?? fb[0]
        : fa.find((x, i) => !same(x, fb[i]) || !same(before.bodies?.[x.id], after.bodies?.[x.id]));
    if (f) return `${f.name} of ${(partById(after, f.part) ?? partById(before, f.part))?.name} is part of ${sourceText(g)}. ${howTo}`;
  }
  return null;
}

/** Names already taken outside `except` (a set of part ids). */
const namesOutside = (doc, except) => new Set(doc.parts.filter((p) => !except.has(p.id)).map((p) => p.name));

/**
 * The parts of `other` (a project) with ids of this project: those in `parts` and `features` keep
 * the id given there, the others get new ones. The top ones stand under `group`.
 */
function placed(doc, other, group, known) {
  const parts = new Map(),
    features = new Map(),
    taken = namesOutside(doc, new Set(descendantsOf(doc, group)));
  let pseq = doc.pseq ?? 0,
    seq = doc.seq;
  const used = new Set(doc.parts.map((p) => p.id));
  for (const p of other.parts) parts.set(p.id, known.parts[p.id] && !used.has(known.parts[p.id]) ? known.parts[p.id] : 'o' + ++pseq);
  const usedF = new Set(doc.features.map((f) => f.id));
  for (const f of other.features) features.set(f.id, known.features[f.id] && !usedF.has(known.features[f.id]) ? known.features[f.id] : 'f' + ++seq);
  const named = (name) => {
    let free = name;
    for (let n = 2; taken.has(free); n++) free = `${name} (${n})`;
    taken.add(free);
    return free;
  };
  const newParts = other.parts.map((p) => {
    const q = { ...withoutPartFormulas(renameRefs(p, features, parts)), name: named(p.name) };
    return (p.parent ?? null) === null ? { ...q, parent: group } : q;
  });
  // its sizes as the file has them: the named numbers they are worked out from are the file's, not this project's
  const newFeatures = other.features.map((f) => withoutFormulas(renameRefs(f, features, parts))),
    bodies = {};
  for (const [from, to] of features) if (other.bodies?.[from]) bodies[to] = structuredClone(other.bodies[from]);
  return { parts: newParts, features: newFeatures, bodies, pseq, seq, map: { parts: Object.fromEntries(parts), features: Object.fromEntries(features) } };
}

/**
 * A linked import of a version of a shared file: a new group named `name` holding its parts, where
 * they stood in the file.
 * @param {object} other  the file's project
 * @param {{ link: string, name: string, version: number }} from
 * @returns {{ doc: object, id: string }}  id: the group
 */
export function addImport(doc, other, from, name = from.name) {
  const id = 'o' + ((doc.pseq ?? 0) + 1),
    start = { ...doc, pseq: (doc.pseq ?? 0) + 1 },
    taken = new Set(doc.parts.map((p) => p.name));
  let label = name;
  for (let n = 2; taken.has(label); n++) label = `${name} (${n})`;
  const group = { id, name: label, parent: null, pos: [0, 0, 0], rot: [0, 0, 0], group: true };
  const p = placed({ ...start, parts: [...start.parts, group] }, other, id, { parts: {}, features: {} });
  return {
    doc: {
      ...start,
      seq: p.seq,
      pseq: p.pseq,
      parts: [...doc.parts, { ...group, source: { link: from.link, name: from.name, version: from.version, ...p.map } }, ...p.parts],
      features: [...doc.features, ...p.features],
      bodies: { ...doc.bodies, ...p.bodies },
    },
    id,
  };
}

/** What outside a linked import uses a part or feature of it: linked copies, combines, drawings. */
function usersOf(doc, partIds) {
  const out = [];
  for (const p of doc.parts) if (p.link && partIds.has(p.link) && !partIds.has(p.id)) out.push(`the linked copy ${p.name}`);
  for (const f of doc.features)
    if (f.type === 'combine' && !partIds.has(f.part) && (f.tools ?? []).some((t) => partIds.has(t))) out.push(`${f.name} of ${partById(doc, f.part)?.name ?? f.part}`);
  for (const d of doc.drawings ?? []) if (partIds.has(d.part)) out.push(`the drawing ${d.name}`);
  for (const p of doc.parts) if (p.joint?.follows && partIds.has(p.joint.follows.part) && !partIds.has(p.id)) out.push(`the joint of ${p.name}`);
  for (const p of doc.parts) if (p.pin && partIds.has(p.pin.on.part) && !partIds.has(p.id)) out.push(`the pin of ${p.name}`);
  return out;
}

/**
 * A linked import brought to another version of its file: what is in it is replaced by that
 * version's parts. What is still there keeps its id. Refused when something outside the import
 * uses a part that the version no longer has.
 * @returns {{ doc: object, kept: number, added: number, removed: number }}
 */
export function updateImport(doc, id, other, version, name) {
  const g = partById(doc, id);
  if (!g?.source) throw Error('That is not a linked import.');
  const old = new Set(descendantsOf(doc, id)),
    oldFeatures = new Set(doc.features.filter((f) => old.has(f.part)).map((f) => f.id));
  const stays = new Set(other.parts.map((p) => g.source.parts[p.id]).filter(Boolean)),
    lost = new Set([...old].filter((x) => !stays.has(x)));
  const users = usersOf(doc, lost);
  if (users.length)
    throw Error(
      `Version ${version} of "${name}" no longer has ${[...lost].map((x) => partById(doc, x).name).join(', ')}, which ${users.join(', ')} ${users.length > 1 ? 'use' : 'uses'}: take ${users.length > 1 ? 'them' : 'it'} off first.`
    );
  const bodies = { ...doc.bodies };
  for (const f of oldFeatures) delete bodies[f];
  const without = { ...doc, parts: doc.parts.filter((p) => !old.has(p.id)), features: doc.features.filter((f) => !oldFeatures.has(f.id)), bodies };
  const p = placed(without, other, id, g.source);
  const at = without.parts.findIndex((x) => x.id === id);
  const parts = [...without.parts];
  // what was moved on its joint stays where it was moved to, as far as the new version lets it
  const posed = new Map(doc.parts.filter((x) => old.has(x.id) && x.joint).map((x) => [x.id, x.joint]));
  parts.splice(at, 1, { ...g, source: { ...g.source, name, version, ...p.map } }, ...keepValues(posed, p.parts));
  return {
    // joints that follow others stand where those now put them
    doc: settleFollowers({ ...without, seq: p.seq, pseq: p.pseq, parts, features: [...without.features, ...p.features], bodies: { ...without.bodies, ...p.bodies } }),
    kept: other.parts.filter((x) => old.has(g.source.parts[x.id])).length,
    added: other.parts.filter((x) => !old.has(g.source.parts[x.id])).length,
    removed: lost.size,
  };
}

/** A copy of a part (copyPart). Of a part in a linked import, the copy stands beside the import, where
 *  the part stands, for nothing is put into an import: ten bolts from one bolt of a library. */
export function copyBeside(doc, id, options) {
  const c = copyPart(doc, id, options),
    g = importOf(doc, id);
  if (!g || g.id === id) return c;
  return { doc: setParent(c.doc, c.id, g.parent ?? null, true), id: c.id };
}

/** A linked import made the project's own: the group stays, with what is in it, and no longer follows its file. */
export function unlinkImport(doc, id) {
  return {
    ...doc,
    parts: doc.parts.map((p) => {
      if (p.id !== id) return p;
      const { source: _, ...rest } = p;
      return rest;
    }),
  };
}

const ADDRESS = /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}(\/[A-Za-z0-9_-]{22})?$/;
const IDMAP = (m, re) => m && typeof m === 'object' && !Array.isArray(m) && Object.entries(m).every(([k, v]) => re.test(k) && re.test(v));
/** What is wrong with a part's source, as messages. */
export function validateSource(p, name) {
  if (p.source === undefined) return [];
  const s = p.source;
  if (!p.group) return [`${name}: only a group is a linked import.`];
  if (!s || typeof s !== 'object' || !ADDRESS.test(s.link ?? '') || typeof s.name !== 'string' || !Number.isSafeInteger(s.version) || s.version < 1)
    return [`${name}: a linked import names the link to its file, the file's name and a version.`];
  if (!IDMAP(s.parts, /^o[1-9][0-9]*$/) || !IDMAP(s.features, /^f[1-9][0-9]*$/)) return [`${name}: a linked import says which of its file's ids are which here.`];
  return [];
}
