// What a browser keeps at CoreCAD's old address, taken to the new one: the parts that only read and write
// storage, so that they can be tried without either address (test/move.test.html). src/moved.js and
// src/move-in.js are the two pages.
//
// Taken along: the project, the earlier copies kept under Connect, the links to shared folders and files,
// which shared file the project came from, and the settings. NOT taken along: the tab's code (its address for an
// agent) and the sign-in. Any site at the old address may have read them, or put its own in their place.
// For the same reason what arrives is checked as a file from a stranger is.
import { parse, serialize } from './doc/schema.js';
import { gzipText, gunzipText } from './core/pack.js';
import { parseAddress, ACCESS } from './share/client.js';

const AUTOSAVE = 'corecad.autosave.v1',
  COPY = AUTOSAVE + '.conflict.',
  PLACES = 'corecad.shared.places.v1',
  OPENED = 'corecad.shared.opened.v1',
  SETTINGS = ['corecad.theme', 'corecad.measure', 'corecad.notesResolved', 'corecad.xr.help'];
/** Said in storage when work has arrived: an empty CoreCAD that is open in another tab then opens it (src/app.js). */
export const ARRIVED = 'corecad.move.arrived';
const HASH = /^[a-f0-9]{64}$/;
const MAX_PLACES = 500;

const json = (text, fallback) => {
  try {
    return JSON.parse(text) ?? fallback;
  } catch {
    return fallback;
  }
};
const hashOf = async (text) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('');

/** Everything that is to go along. `project`: the project's text when it is not the one in storage. */
export function collect(storage, project = storage.getItem(AUTOSAVE)) {
  const copies = {},
    settings = {};
  for (const k of Object.keys(storage)) if (k.startsWith(COPY) && HASH.test(k.slice(COPY.length))) copies[k.slice(COPY.length)] = storage.getItem(k);
  for (const k of SETTINGS) if (storage.getItem(k) !== null) settings[k] = storage.getItem(k);
  return { project, copies, places: json(storage.getItem(PLACES), []), opened: json(storage.getItem(OPENED), null), settings };
}

/** Those values as they are in storage now: `clear` lets go only of what still is as it was when it was sent. */
export function snapshot(storage) {
  return Object.fromEntries(Object.keys(storage).filter((k) => k === AUTOSAVE || k === PLACES || k === OPENED || k.startsWith(COPY)).map((k) => [k, storage.getItem(k)]));
}

/** What a person is asked to say yes to: names and numbers, no links. Also of what a stranger sends. */
export function summary(work) {
  const w = work && typeof work === 'object' ? work : {},
    name = (x, other) => (typeof x === 'string' && x ? x : other);
  return {
    project: w.project === null ? null : name(json(w.project, {})?.meta?.name, 'Untitled'),
    copies: w.copies && typeof w.copies === 'object' ? Object.keys(w.copies).length : 0,
    places: (Array.isArray(w.places) ? w.places : []).map((p) => name(p?.name, 'A shared folder')),
    opened: w.opened && typeof w.opened === 'object' ? name(w.opened.name, 'A shared file') : null,
  };
}

const place = (p) => {
  try {
    if (typeof p.address !== 'string' || parseAddress(p.address).text === undefined) return null;
  } catch {
    return null;
  }
  if (!['folder', 'file'].includes(p.kind) || !ACCESS.includes(p.access)) return null;
  return { address: p.address, name: typeof p.name === 'string' ? p.name.slice(0, 200) : '', kind: p.kind, access: p.access };
};

/** Keeps a project as an earlier copy, never in the place of another one. */
async function keepBeside(storage, hash, text) {
  for (let name = hash; ; name = await hashOf(name + text)) {
    const there = storage.getItem(COPY + name);
    if (there === null) return storage.setItem(COPY + name, await gzipText(text));
    if ((await gunzipText(there).catch(() => null)) === text) return;
  }
}

/**
 * Keeps what arrived. Each thing is kept whole or not at all, and only what is said to be kept is let go of
 * at the old address. A project that is here already stays the open one. The one that arrives is always kept
 * as an earlier copy too: a tab that is open here with something begun may save over it.
 * @returns {Promise<{ project: boolean, copies: string[], places: boolean, beside: boolean, problems: string[] }>}
 */
export async function receive(storage, work) {
  const took = { project: false, copies: [], places: false, beside: false, problems: [] };
  const attempt = async (what, fn) => {
    try {
      await fn();
    } catch (e) {
      took.problems.push(`${what}: ${String(e?.message ?? e).slice(0, 300)}`);
    }
  };
  const w = work && typeof work === 'object' ? work : {};
  if (w.project === null) took.project = true;
  else
    await attempt('The project', async () => {
      const doc = parse(String(w.project)),
        text = serialize(doc),
        here = storage.getItem(AUTOSAVE);
      if (here !== text) await keepBeside(storage, await hashOf(text), text);
      if (storage.getItem(AUTOSAVE) === null) {
        storage.setItem(AUTOSAVE, text);
        const o = w.opened;
        if (o && typeof o === 'object' && o.docId === doc.meta.id && ['id', 'name', 'address'].every((k) => typeof o[k] === 'string') && place({ ...o, kind: 'file', access: 'view' }))
          storage.setItem(OPENED, JSON.stringify({ address: o.address, id: o.id, name: o.name.slice(0, 200), version: Number(o.version), base: Number(o.base), docId: o.docId }));
      } else took.beside = here !== text;
      took.project = true;
    });
  for (const [hash, packed] of Object.entries(w.copies && typeof w.copies === 'object' ? w.copies : {}))
    await attempt('An earlier copy', async () => {
      if (!HASH.test(hash)) throw Error('it has no name of its own');
      await keepBeside(storage, hash, serialize(parse(await gunzipText(String(packed)))));
      took.copies.push(hash);
    });
  await attempt('The shared folders', () => {
    const had = json(storage.getItem(PLACES), []),
      all = Array.isArray(had) ? had : [];
    for (const p of (Array.isArray(w.places) ? w.places : []).map((x) => place(x ?? {}))) if (p && !all.some((q) => q.address === p.address)) all.push(p);
    if (all.length > MAX_PLACES) throw Error(`more than ${MAX_PLACES}`);
    if (all.length) storage.setItem(PLACES, JSON.stringify(all));
    took.places = true;
  });
  for (const k of SETTINGS) {
    const v = w.settings?.[k];
    if (typeof v === 'string' && v.length <= 20 && storage.getItem(k) === null)
      try {
        storage.setItem(k, v);
      } catch {
        /* a setting is chosen again */
      }
  }
  if (took.project && w.project !== null && !took.beside)
    try {
      storage.setItem(ARRIVED, String(Date.now()));
    } catch {
      /* then an empty tab shows it when it is reloaded */
    }
  return took;
}

/**
 * Lets go of what was kept at the new address, and of every key. What did not arrive stays, and so does what is
 * no longer as it was when it was sent (`sent`, a snapshot): another tab or a late command may have saved since.
 * @returns {boolean} whether something stays because it changed
 */
export function clear(storage, took, sent) {
  let changed = false;
  for (const k of Object.keys(storage)) {
    if (!k.startsWith('corecad.') || /\.(test|dev)$|\.test\./.test(k)) continue;
    const copy = k.startsWith(COPY);
    if (copy || k === AUTOSAVE || k === PLACES || k === OPENED) {
      if (storage.getItem(k) !== sent[k]) {
        changed = true;
        continue;
      }
      if (!(copy ? took.copies.includes(k.slice(COPY.length)) : k === PLACES ? took.places : took.project)) continue;
    }
    storage.removeItem(k);
  }
  return changed;
}
