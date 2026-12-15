// Notes on the model: a person (or an agent) marks a part, a face, an edge or a point and writes
// something about it, as a speech bubble in the view. An agent reads them (list_notes) and knows
// exactly where: the part, what was marked there, and the point, in space and in the part's own frame.
//
// A note is kept in the project, so it is saved, shared and undone with it:
//   notes: [{ id: 'nN', text, author: { kind: 'person' | 'agent', name }, created, modified?,
//             status: 'open' | 'resolved', resolved?: { by, at },
//             target: { kind: 'part' | 'face' | 'edge' | 'point', part, part_name, body?, face?, edge?, index?,
//                       local: [x, y, z], world: [x, y, z] },
//             camera?: { target, quat, dist, fov, ortho },
//             model: { key, features, shared? },
//             replies: [{ author, text, at }] }],  nseq: the last number given
// Units are millimetres. `local` is the marked point in the part's own frame (as its sketches are),
// `world` where it stood in space when the note was made. `face` and `edge` are references by the
// labels of the features that made them (doc/refs.js), so that the note finds its face or edge again
// when the model is rebuilt; `index` is the face's or edge's number in list_faces / list_edges then.
// The note follows its part by the part's id: moved, the note goes with it; deleted, the note stays
// and says that its part is gone (whereNow).
import { canonicalJson, hash64, geometryKey } from '../core/hash.js';
import { resolveAnyFaceRef, resolveEdgeRef, topoOfBody, anyFaceRefFrom, edgeRefFrom } from './refs.js';
import { validAnyFaceRef, validEdgeRef, MAX_DESCRIPTION } from './features.js';
import { worldOf, partById } from './parts.js';
import * as Mat from '../core/mat.js';

export const NOTE_ID = /^n[1-9][0-9]*$/;
export const KINDS = ['part', 'face', 'edge', 'point'];
export const STATUSES = ['open', 'resolved'];
export const MAX_NOTE = MAX_DESCRIPTION; // characters of a note's text, and of a reply
export const MAX_NOTES = 500;
export const MAX_REPLIES = 200;
export const UNITS = 'mm';

export const notesOf = (doc) => (Array.isArray(doc?.notes) ? doc.notes : []);
export const noteById = (doc, id) => notesOf(doc).find((n) => n.id === id) ?? null;

const vec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const text = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= MAX_NOTE;
const author = (a) => a && typeof a === 'object' && ['person', 'agent'].includes(a.kind) && typeof a.name === 'string' && a.name.length <= 80;
const time = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/** What is wrong with the notes of a project: sentences, none when they are fine. */
export function validateNotes(doc) {
  if (doc.notes === undefined && doc.nseq === undefined) return [];
  if (!Array.isArray(doc.notes) || !Number.isSafeInteger(doc.nseq) || doc.nseq < 0) return ['Invalid notes list or note counter.'];
  if (doc.notes.length > MAX_NOTES) return [`A project keeps at most ${MAX_NOTES} notes.`];
  const errors = [],
    ids = new Set();
  for (const n of doc.notes) {
    if (!n || !NOTE_ID.test(n.id ?? '') || Number(n.id.slice(1)) > doc.nseq || ids.has(n.id)) {
      errors.push('Invalid or duplicate note id.');
      continue;
    }
    ids.add(n.id);
    const t = n.target,
      say = (why) => errors.push(`Note ${n.id}: ${why}`);
    if (!text(n.text)) say(`its text is empty or longer than ${MAX_NOTE} characters.`);
    if (!author(n.author)) say('it needs an author: { kind: "person" or "agent", name }.');
    if (!time(n.created) || (n.modified !== undefined && !time(n.modified))) say('it needs the time it was made.');
    if (!STATUSES.includes(n.status)) say('its status is "open" or "resolved".');
    if (n.resolved !== undefined && !(author(n.resolved?.by) && time(n.resolved?.at))) say('"resolved" says by whom and when.');
    if (!t || typeof t !== 'object' || !KINDS.includes(t.kind) || typeof t.part !== 'string' || !vec3(t.local) || !vec3(t.world))
      say('it marks a part, a face, an edge or a point of a part, with the point in the part\'s frame and in space.');
    else {
      if (t.face !== undefined && !validAnyFaceRef(t.face)) say('its face is not a valid reference.');
      if (t.edge !== undefined && !validEdgeRef(t.edge)) say('its edge is not a valid reference.');
      if (t.kind === 'face' && !t.face) say('a note on a face needs the face.');
      if (t.kind === 'edge' && !t.edge) say('a note on an edge needs the edge.');
    }
    if (n.camera !== undefined && !(n.camera && vec3(n.camera.target) && Array.isArray(n.camera.quat) && n.camera.quat.length === 4 && n.camera.quat.every(Number.isFinite) && Number.isFinite(n.camera.dist) && n.camera.dist > 0))
      say('its camera is not a view.');
    if (!n.model || typeof n.model.key !== 'string') say('it needs the version of the model it was made on.');
    if (!Array.isArray(n.replies) || n.replies.length > MAX_REPLIES || !n.replies.every((r) => r && text(r.text) && author(r.author) && time(r.at)))
      say('its replies each need a text, an author and a time.');
  }
  return errors;
}

/**
 * The version of the model a note is made on: a key of what the geometry and the places of the parts are,
 * the number of features, and the shared file and its version when the project is one (`shared`: { name, version }).
 * Two projects with the same key have the same model; notes, names and descriptions are not part of it.
 */
export function modelVersion(doc, shared = null) {
  const parts = doc.parts.map((p) => [p.id, p.parent ?? null, p.pos, p.rot, p.link ?? null, p.joint?.value ?? null, p.hidden ?? false]);
  return {
    key: hash64(doc.features.map(geometryKey).join('\n') + canonicalJson(parts)),
    features: doc.features.length,
    ...(shared ? { shared: { name: String(shared.name), version: Number(shared.version) } } : {}),
  };
}

/** The project with a new note; `note` without its id. @returns {{ doc, id }} */
export function addNote(doc, note) {
  const list = notesOf(doc);
  if (list.length >= MAX_NOTES) throw Error(`A project keeps at most ${MAX_NOTES} notes: delete some that are done.`);
  const nseq = (Number.isSafeInteger(doc.nseq) ? doc.nseq : 0) + 1,
    id = 'n' + nseq;
  return { doc: { ...doc, nseq, notes: [...list, { id, ...note }] }, id };
}

export function updateNote(doc, id, patch) {
  if (!noteById(doc, id)) throw Error(`There is no note "${id}".`);
  return { ...doc, notes: notesOf(doc).map((n) => (n.id === id ? (typeof patch === 'function' ? patch(n) : { ...n, ...patch, id }) : n)) };
}

export function removeNote(doc, id) {
  if (!noteById(doc, id)) throw Error(`There is no note "${id}".`);
  return { ...doc, notes: notesOf(doc).filter((n) => n.id !== id) };
}

/** A reply in a note's thread. */
export const replyTo = (doc, id, reply) =>
  updateNote(doc, id, (n) => {
    if (n.replies.length >= MAX_REPLIES) throw Error(`A note keeps at most ${MAX_REPLIES} replies.`);
    return { ...n, replies: [...n.replies, reply] };
  });

/** Resolved (done) or open again; `by` and `at` say who did it and when. */
export const setStatus = (doc, id, resolved, by, at) =>
  updateNote(doc, id, (n) => {
    const { resolved: _, ...rest } = n;
    return resolved ? { ...rest, status: 'resolved', resolved: { by, at } } : { ...rest, status: 'open' };
  });

/**
 * What a note marks, from a pick. kind: 'part' | 'face' | 'edge' | 'point'; part: the part's id and name;
 * body: the body picked (as the kernel built it, in its part's frame), with face or edge: its index;
 * local: the point in the part's frame; matrix: where the part stands. A point on a face or an edge keeps
 * the reference to it, so that it stays on it. A face or an edge that cannot be referred to (a seam)
 * is marked as the point.
 */
export function targetOf({ kind, part, partName, body = null, face, edge, local, matrix = Mat.IDENTITY }) {
  if (!KINDS.includes(kind)) throw Error(`A note marks a ${KINDS.join(', a ')}.`);
  if (!vec3(local)) throw Error('A note needs the point it marks: three numbers, in mm.');
  const out = { kind, part, part_name: partName, local: local.map(tidy), world: Mat.point(matrix, local).map(tidy) };
  if (kind === 'part' || !body) return kind === 'part' || kind === 'point' ? out : { ...out, kind: 'point' };
  try {
    if (face !== undefined && face !== null) {
      const ref = anyFaceRefFrom(body, face);
      if (validAnyFaceRef(ref)) return { ...out, body: body.id, face: ref, index: face };
    } else if (edge !== undefined && edge !== null) {
      const ref = edgeRefFrom(body, edge);
      if (validEdgeRef(ref)) return { ...out, body: body.id, edge: ref, index: edge };
    }
  } catch {
    /* a seam, or a face no feature has labelled: the point alone */
  }
  return { ...out, kind: 'point' };
}
const tidy = (v) => +v.toFixed(6);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** The point of a flat face, or of a straight edge, nearest p: so that a marked point stays on what it marks when that moves. */
function onFace(face, p) {
  if (!face?.plane) return p;
  const { n, d } = face.plane,
    k = dot(n, p) - d;
  return [p[0] - n[0] * k, p[1] - n[1] * k, p[2] - n[2] * k];
}
function onEdge(edge, p) {
  if (edge?.kind !== 'line' || !vec3(edge.a) || !vec3(edge.b)) return edge?.mid && vec3(edge.mid) ? edge.mid : p;
  const ab = sub(edge.b, edge.a),
    l = dot(ab, ab);
  if (l < 1e-18) return edge.a;
  const t = Math.min(1, Math.max(0, dot(sub(p, edge.a), ab) / l));
  return [edge.a[0] + ab[0] * t, edge.a[1] + ab[1] * t, edge.a[2] + ab[2] * t];
}

/**
 * Where a note's mark is in the model as it is now. bodies: what the kernel built (each with `part`), in
 * their parts' own frames. Answers { status, part, local, world, moved, body?, face?, edge? }:
 *   status 'ok': the part is there and so is what was marked on it;
 *          'lost': the part is there, the face or edge is not (the point is where it was on the part);
 *          'part_gone': the part was deleted (the point is where it was in space).
 * face / edge: its index now (list_faces / list_edges), with body: the body's id.
 */
export function whereNow(doc, note, bodies, world = worldOf(doc)) {
  const t = note.target,
    part = partById(doc, t.part);
  if (!part) return { status: 'part_gone', part: null, local: t.local, world: t.world, moved: false };
  // a linked copy shows the bodies of its original, in its own place
  const source = part.link ?? part.id,
    own = bodies.filter((b) => b.part === source),
    m = world.get(part.id) ?? Mat.IDENTITY;
  let status = 'ok',
    local = t.local,
    at = {};
  if (t.face) {
    const r = own.length ? resolveAnyFaceRef(t.face, own) : { status: 'lost' };
    if (r.status === 'lost') status = 'lost';
    else {
      at = { body: r.hit.body.id, face: r.hit.face };
      if (t.kind !== 'part') local = onFace(r.hit.info, t.local);
    }
  } else if (t.edge) {
    const r = own.length ? resolveEdgeRef(t.edge, own) : { status: 'lost' };
    if (r.status === 'lost' || !r.hits.length) status = 'lost';
    else {
      const hit = r.hits[0];
      at = { body: hit.body.id, edge: hit.edge };
      if (t.kind !== 'part') local = onEdge(topoOfBody(hit.body).edges[hit.edge], t.local);
    }
  }
  const w = Mat.point(m, local),
    moved = Math.hypot(...sub(w, t.world)) > 1e-6;
  return { status, part: part.id, local, world: w, moved, ...at };
}
