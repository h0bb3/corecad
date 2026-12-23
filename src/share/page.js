// The page's side of shared folders: what this browser remembers (the places it was given links to,
// and the shared file the open project came from), the person signed in through vibedit.app and
// the places kept for them there, and what it knows of newer versions of linked imports. The file
// explorer that shows all this is src/share/explorer.js.
import { createShareClient, parseAddress } from './client.js';

const FOLDERS_PAGE = 'https://vibedit.app/CoreCAD/folders';
/** Where vibedit.app sends a sign-in back to: a page of this site (signed-in.html) that keeps it for the tab. */
export const SIGNIN_STATE = 'corecad.signin.state';

/** The link part of an address or of a page address with #shared= ("<id>.<secret>[/<id>]"), or null. */
export function addressOf(text) {
  try {
    const a = parseAddress(text),
      s = String(text).trim(),
      hash = s.indexOf('#'),
      bare = hash >= 0 ? new URLSearchParams(s.slice(hash + 1)).get('shared') : s;
    return a.node === a.link ? a.text : bare;
  } catch {
    return null;
  }
}

/**
 * @param {object} o
 * @param {string} o.base       the store's address
 * @param {string} o.page       this page's address, for links (…/corecad/)
 * @param {string} o.keySuffix  for this browser's storage (tests keep theirs apart)
 * @param {() => object} o.doc  the open project
 */
export function createSharePage({ base, page, keySuffix = '', doc }) {
  const client = createShareClient({ base });
  const KEY_PLACES = 'corecad.shared.places.v1' + keySuffix,
    KEY_OPENED = 'corecad.shared.opened.v1' + keySuffix,
    KEY_SIGNIN = 'corecad.signin.v1' + keySuffix;
  const read = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const write = (key, value) => {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false; // a browser that keeps nothing: it is remembered for this visit only
    }
  };
  let places = read(KEY_PLACES, []),
    openedNow = read(KEY_OPENED, null),
    signin = read(KEY_SIGNIN, null), // { token, expires, name }: the person signed in, through vibedit.app
    kept = null, // what the store keeps for them: { places, used, quota, topFolders, maxTopFolders }
    note = '',
    storeVersion = null;
  // Another tab of this browser may have kept or forgotten places since, and so does the move from the old address
  // (src/move.js): each change starts from what is kept now. `unkept`: what this tab has that the browser refused.
  let unkept = false;
  const stored = () => {
    const now = read(KEY_PLACES, []);
    return unkept ? [...now, ...places.filter((p) => !now.some((q) => q.address === p.address))] : now;
  };
  const keepPlaces = (all) => {
    places = all;
    unkept = !write(KEY_PLACES, all);
  };
  const newest = new Map();
  const listeners = new Set();
  const changed = () => listeners.forEach((fn) => fn());
  const live = () => (signin?.token && Date.parse(signin.expires) > Date.now() ? signin : null);
  const entry = (p) => ({ address: p.address, name: p.name ?? '', kind: p.kind, access: p.access });

  const self = {
    client,
    page,
    base,
    doc,
    on: (fn) => listeners.add(fn),
    /** The shared file the open project came from, or null (another project is open now). */
    opened: () => (openedNow && openedNow.docId === doc()?.meta.id ? openedNow : null),
    setOpened(x) {
      openedNow = x;
      write(KEY_OPENED, x);
      changed();
    },
    /** A place this browser was given a link to (a folder or file at a link's own node); kept for the person too, when signed in. */
    remember(at) {
      const e = entry(at);
      places = stored();
      const i = places.findIndex((p) => p.address === at.address);
      const same = i >= 0 && JSON.stringify(places[i]) === JSON.stringify(e);
      if (!same) {
        keepPlaces(i >= 0 ? places.map((p, j) => (j === i ? e : p)) : [...places, e]);
      }
      const theirs = kept?.places.find((p) => p.address === e.address);
      if (live() && !(theirs && theirs.name === e.name && theirs.access === e.access && theirs.kind === e.kind))
        self.account().addPlaces([e]).then((r) => ((kept = { ...kept, ...r }), changed()), self.lost);
      else if (!same) changed();
    },
    /** A place forgotten, here and among the person's, with every link of theirs to the same folder or file:
     *  the links still work wherever else they are kept. */
    async forget(address) {
      const node = nodeOf(address);
      keepPlaces(stored().filter((p) => nodeOf(p.address) !== node));
      for (const p of live() ? kept?.places.filter((x) => nodeOf(x.address) === node) ?? [] : []) {
        try {
          kept = { ...kept, ...(await self.account().removePlace(p.address)) };
        } catch (e) {
          self.lost(e);
        }
      }
      changed();
    },
    /** Every place known: the person's (when signed in) and this browser's, each saying where it is kept. Several
     *  links to one folder or file (an owner link, and a view link someone gave too) are one place, with the
     *  link that may do the most. */
    places() {
      const all = (live() && kept ? kept.places : []).map((p) => ({ ...p, kept: places.some((q) => q.address === p.address) ? 'both' : 'account' }));
      for (const p of places) if (!all.some((q) => q.address === p.address)) all.push({ ...p, kept: 'browser' });
      const out = [];
      for (const p of all) {
        const i = out.findIndex((q) => nodeOf(q.address) === nodeOf(p.address));
        if (i < 0) out.push(p);
        else if (RANK[p.access] > RANK[out[i].access]) out[i] = p;
      }
      return out;
    },
    /** The person signed in: { name, expires, used, quota, topFolders, maxTopFolders } (the space once known), or null. */
    signedIn() {
      const s = live();
      if (!s) return null;
      const { places: _, ...space } = kept ?? {};
      return { name: s.name || 'signed in', expires: s.expires, ...space };
    },
    /** The person's sign-in, for the bridge's cloud (src/api/bridge.js): null when nobody is signed in. */
    cloudToken: () => live()?.token ?? null,
    /** Why the person is no longer signed in, once. */
    note: () => note,
    /** Whether the store keeps places for a signed-in person (0.2.0 and later): null until known. */
    signInReady() {
      if (storeVersion === null && !self.signInReady.asked) {
        self.signInReady.asked = true;
        client.info().then(
          (i) => ((storeVersion = String(i.version ?? '0')), changed()),
          () => (self.signInReady.asked = false)
        );
      }
      if (storeVersion === null) return null;
      const [a, b] = storeVersion.split('.').map(Number);
      return a > 0 || b >= 2;
    },
    account: () => (live() ? client.account(live().token) : null),
    /** Whether what the store keeps for the person has been read since they signed in. */
    synced: () => !!kept,
    /** Reads what the store keeps for the person, and gives it this browser's places it lacks. */
    async sync() {
      const acc = self.account();
      if (!acc) return null;
      try {
        let got = await acc.places();
        const missing = places.filter((p) => !got.places.some((x) => x.address === p.address)).map(entry);
        for (let i = 0; i < missing.length; i += 100) got = { ...got, ...(await acc.addPlaces(missing.slice(i, i + 100))) };
        kept = got;
        changed();
        return got;
      } catch (e) {
        self.lost(e);
        throw e;
      }
    },
    /** A sign-in that the store no longer takes (it ran out, or was made on another server) is let go. */
    lost(e) {
      if (e?.status !== 401) return;
      self.signOut('Your sign-in has run out: sign in again.');
    },
    /** Opens vibedit.app to sign in; signed-in.html brings the answer back to this tab (see watch()). */
    signIn() {
      const state = crypto.getRandomValues(new Uint8Array(16)).reduce((s, b) => s + b.toString(16).padStart(2, '0'), '');
      write(SIGNIN_STATE, { state, key: KEY_SIGNIN, made: Date.now() });
      return window.open(`${FOLDERS_PAGE}?signin=${state}`, 'corecad-signin', 'width=520,height=700');
    },
    signOut(why = '') {
      signin = null;
      kept = null;
      note = why;
      write(KEY_SIGNIN, null);
      changed();
    },
    /** A sign-in that arrived in this browser (from signed-in.html, in another window). */
    arrived() {
      const s = read(KEY_SIGNIN, null);
      if (JSON.stringify(s) === JSON.stringify(signin)) return;
      signin = s;
      kept = null;
      note = '';
      changed();
      if (live()) self.sync().catch(() => {});
    },
    storageKey: KEY_SIGNIN,
    /** The newest version of a file a linked import shows, when it is known. */
    newestOf: (link) => newest.get(link),
    heard(link, n) {
      if (newest.get(link) === n) return;
      newest.set(link, n);
      changed();
    },
    /** Asks the store which version is newest for each link given (linked imports), at most every minute each. */
    async check(links) {
      const now = Date.now();
      for (const link of links) {
        const seen = checked.get(link);
        if (seen && now - seen < 60_000) continue;
        checked.set(link, now);
        try {
          const at = await client.look(link);
          self.heard(link, at.versions?.at(-1)?.version ?? 0);
        } catch {
          /* the store is not there, or the link was taken off: update_import will say so */
        }
      }
    },
    folders: FOLDERS_PAGE,
  };
  // a sign-in made in another window of this browser, or a sign-out there
  window.addEventListener('storage', (e) => {
    if (e.key === KEY_SIGNIN) self.arrived();
    else if (e.key === KEY_PLACES) {
      places = stored();
      changed();
    }
  });
  if (live()) self.sync().catch(() => {});
  return self;
}
const checked = new Map();
const RANK = { view: 0, edit: 1, owner: 2 };
/** The folder or file an address opens: its id ("<id>.<secret>" opens <id>, "<id>.<secret>/<id2>" opens <id2>). */
const nodeOf = (address) => String(address).split('/')[1] ?? String(address).split('.')[0];
