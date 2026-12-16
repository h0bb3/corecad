// Shared folders and files, as the page and the commands see them: by link. The store
// (bridge/store.js, at vibedit.app/CoreCAD/store) holds only what crypto.js has sealed.
//
// A link is written "<id>.<secret>": the folder or file it opens and its 16-byte secret, 45
// characters. "<id>.<secret>/<id2>" is something under it, reached through that link. In an
// address for a person it stands after "#shared=" (https://h0bb3.github.io/corecad/#shared=...),
// so the browser omits the secret from the page request. The relay sees the entire link
// when it is supplied to an MCP tool. Signed-in users can also keep links on the server.
//
// What a link may do is kept by the store with it: "view" reads, "edit" also writes (new folders
// and files, new versions, names, the bin), "owner" also makes and takes off links. Any link may
// make view links to what it opens; those last as long as the link that made them.
import { b64url, fromB64url, random, newId, newKey, linkKeys, tokenHash, seal, unseal, sealText, unsealText, LABEL, gzip, gunzip, utf8, fromUtf8 } from './crypto.js';

const ID = '[A-Za-z0-9_-]{22}';
const ADDRESS = new RegExp(`^(${ID})\\.(${ID})(?:/(${ID}))?$`);
const TICKET = new RegExp(`^${ID}$`);
export const ACCESS = ['view', 'edit', 'owner'];
/** The largest project that is kept as a file, after gzip: the store takes 16 MB a version. */
export const MAX_FILE = 16 * 1024 * 1024 - 4096;

/** A link or an address as a person or an agent has it: the bare "<id>.<secret>[/<id>]" or a page address with #shared=. */
export function parseAddress(text) {
  let s = String(text ?? '').trim();
  const hash = s.indexOf('#');
  if (hash >= 0) s = new URLSearchParams(s.slice(hash + 1)).get('shared') ?? '';
  const m = ADDRESS.exec(s);
  if (!m)
    throw Error('That is not a link to a shared folder or file. One is an address that ends in #shared= and 45 characters or more (share_link and list_shared give them).');
  return { link: m[1], secret: fromB64url(m[2]), node: m[3] ?? m[1], text: `${m[1]}.${m[2]}` };
}
export const isTicket = (text) => TICKET.test(String(text ?? '').trim());
const addressOf = (addr, id) => (id === addr.link ? addr.text : `${addr.text}/${id}`);

export function createShareClient({ base, fetch: send = (...a) => globalThis.fetch(...a) }) {
  const root = String(base).replace(/\/+$/, '');

  async function answer(r) {
    const json = (r.headers.get('content-type') ?? '').includes('json') ? await r.json().catch(() => null) : null;
    if (!r.ok) {
      const e = Error(json?.error ?? `The store answered ${r.status}.`);
      e.status = r.status;
      e.data = json;
      throw e;
    }
    return json;
  }
  async function post(op, body, headers = {}) {
    let r;
    try {
      r = await send(`${root}/${op}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    } catch {
      throw Error(`The store at ${root} cannot be reached.`);
    }
    return answer(r);
  }
  async function sign(addr) {
    const k = await linkKeys(addr.secret);
    return { k, auth: { link: addr.link, token: k.token } };
  }

  /** Everything about the folder or file an address opens, readable, with the key of each thing on the way. */
  async function look(address) {
    const addr = typeof address === 'string' ? parseAddress(address) : address,
      { k, auth } = await sign(addr),
      got = await post('node', { ...auth, node: addr.node });
    let key = await unseal(k.wrap, fromB64url(got.link.wrap), LABEL.link(addr.link));
    const path = [];
    for (let i = 0; i < got.path.length; i++) {
      const p = got.path[i];
      if (i > 0) key = await unseal(key, fromB64url(p.wrap), LABEL.key(p.id));
      path.push({ id: p.id, kind: p.kind, name: await unsealText(key, p.name, LABEL.name(p.id)), deleted: !!p.deleted, address: addressOf(addr, p.id) });
    }
    const n = got.node,
      here = path.at(-1),
      place = {
        address: addressOf(addr, n.id),
        id: n.id,
        kind: n.kind,
        name: here.name,
        access: got.access,
        linkId: got.link.id,
        path,
        created: n.created,
        modified: n.modified,
        deleted: !!n.deleted,
        binned: !!n.binned,
        key,
      };
    if (n.versions) place.versions = n.versions.map((v) => ({ version: v.n, size: v.size, saved: v.time }));
    if (n.children)
      place.children = await Promise.all(
        n.children.map(async (c) => {
          const ck = await unseal(key, fromB64url(c.wrap), LABEL.key(c.id));
          return {
            id: c.id,
            kind: c.kind,
            name: await unsealText(ck, c.name, LABEL.name(c.id)),
            address: addressOf(addr, c.id),
            modified: c.modified,
            ...(c.kind === 'file' ? { version: c.version } : {}),
            ...(c.deleted ? { deleted: true } : {}),
          };
        })
      );
    if (n.links)
      place.links = await Promise.all(
        n.links.map(async (l) => ({
          id: l.id,
          access: l.kind,
          ...(l.note ? { note: await unsealText(key, l.note, LABEL.note(n.id)) } : {}),
          made: l.created,
          ...(l.mine ? { yours: true } : {}),
        }))
      );
    return place;
  }

  /** A link's first seal: a new secret, and what the store keeps for it. */
  async function newLink(id, key, access, note) {
    const secret = random(16),
      k = await linkKeys(secret);
    return {
      text: `${id}.${b64url(secret)}`,
      entry: { h: await tokenHash(k.token), kind: access, wrap: b64url(await seal(k.wrap, key, LABEL.link(id))), ...(note ? { note: await sealText(key, note, LABEL.note(id)) } : {}) },
    };
  }
  const named = (name) => {
    const s = String(name ?? '').trim();
    if (!s) throw Error('Give it a name.');
    if (s.length > 200) throw Error('A name has 200 characters at most.');
    return s;
  };

  async function add(inAddress, kind, name) {
    const at = await look(inAddress);
    if (at.kind !== 'folder') throw Error(`"${at.name}" is a file: new things go in a folder.`);
    const id = newId(),
      key = newKey(),
      addr = parseAddress(inAddress),
      { auth } = await sign(addr);
    await post('create', {
      ...auth,
      parent: at.id,
      node: { id, kind, name: await sealText(key, named(name), LABEL.name(id)), wrap: b64url(await seal(at.key, key, LABEL.key(id))) },
    });
    return { address: addressOf(addr, id), id, key, auth };
  }

  async function upload(auth, id, key, baseVersion, text) {
    const packed = await gzip(utf8(text));
    if (packed.length > MAX_FILE) throw Error(`This project is ${(packed.length / 1048576).toFixed(1)} MB packed: a shared file takes 16 MB at most.`);
    const sealed = await seal(key, packed, LABEL.file(id, baseVersion + 1)),
      head = utf8(JSON.stringify({ ...auth, node: id, base: baseVersion }) + '\n'),
      body = new Uint8Array(head.length + sealed.length);
    body.set(head);
    body.set(sealed, head.length);
    let r;
    try {
      r = await send(`${root}/save`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body });
    } catch {
      throw Error(`The store at ${root} cannot be reached.`);
    }
    return (await answer(r)).version;
  }

  return {
    base: root,
    parse: parseAddress,
    look,
    /** What the store says of itself: { store, version, quota, maxFile, folders }. */
    async info() {
      let r;
      try {
        r = await send(root, { method: 'GET' });
      } catch {
        throw Error(`The store at ${root} cannot be reached.`);
      }
      return answer(r);
    },
    /** What a signed-in person does, with the token vibedit.app gave this page (it reaches the store and nothing
     *  else of the account): their top folders and space, tickets, and their places, the links they keep. */
    account(token) {
      const call = (op, body = {}) => post(op, body, { Authorization: `Bearer ${token}` });
      return {
        mine: () => call('mine'),
        ticket: () => call('ticket'),
        places: () => call('places'),
        addPlaces: (places) => call('places-add', { places }),
        removePlace: (address) => call('places-remove', { address }),
      };
    },
    /** A top folder, with the ticket a signed-in person got at vibedit.app/CoreCAD/folders. Gives its owner link. */
    async addRoot(ticket, name) {
      const id = newId(),
        key = newKey(),
        link = await newLink(id, key, 'owner', null);
      await post('root', { ticket: String(ticket).trim(), node: { id, name: await sealText(key, named(name), LABEL.name(id)) }, link: link.entry });
      return link.text;
    },
    async addFolder(inAddress, name) {
      return (await add(inAddress, 'folder', name)).address;
    },
    /** A new file in a folder, with the text as its first version. */
    async addFile(inAddress, name, text) {
      const made = await add(inAddress, 'file', name);
      const version = await upload(made.auth, made.id, made.key, 0, text);
      return { address: made.address, version };
    },
    /** A new version of a file. Refused (status 409, data.version) when the newest is not `baseVersion`. */
    async save(address, baseVersion, text) {
      const at = await look(address);
      if (at.kind !== 'file') throw Error(`"${at.name}" is a folder: a project is saved as a file in it.`);
      const { auth } = await sign(parseAddress(address));
      return upload(auth, at.id, at.key, baseVersion, text);
    },
    /** A version of a file (the newest when none is given): { text, version, name }. */
    async read(address, version) {
      const at = await look(address);
      if (at.kind !== 'file') throw Error(`"${at.name}" is a folder, not a file.`);
      const newest = at.versions.at(-1)?.version ?? 0;
      if (!newest) throw Error(`"${at.name}" has nothing saved in it yet.`);
      const v = version ?? newest;
      if (!at.versions.some((x) => x.version === v)) throw Error(`"${at.name}" has versions 1 to ${newest}.`);
      const { auth } = await sign(parseAddress(address));
      let r;
      try {
        r = await send(`${root}/read`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...auth, node: at.id, version: v }) });
      } catch {
        throw Error(`The store at ${root} cannot be reached.`);
      }
      if (!r.ok) await answer(r);
      const bytes = new Uint8Array(await r.arrayBuffer());
      return { text: fromUtf8(await gunzip(await unseal(at.key, bytes, LABEL.file(at.id, v)))), version: v, newest, name: at.name, place: at };
    },
    async rename(address, name) {
      const at = await look(address),
        { auth } = await sign(parseAddress(address));
      await post('rename', { ...auth, node: at.id, name: await sealText(at.key, named(name), LABEL.name(at.id)) });
    },
    async setDeleted(address, deleted) {
      const addr = parseAddress(address),
        { auth } = await sign(addr);
      await post('delete', { ...auth, node: addr.node, deleted: !!deleted });
    },
    /** A new link to what the address opens. Gives the new link. */
    async makeLink(address, access, note) {
      if (!ACCESS.includes(access)) throw Error('"access" is "view", "edit" or "owner".');
      const at = await look(address),
        link = await newLink(at.id, at.key, access, note ? String(note).slice(0, 200) : null),
        { auth } = await sign(parseAddress(address));
      await post('link-add', { ...auth, node: at.id, add: link.entry });
      return link.text;
    },
    async removeLink(address, id) {
      const addr = parseAddress(address),
        { auth } = await sign(addr);
      await post('link-remove', { ...auth, node: addr.node, id: String(id) });
    },
  };
}
