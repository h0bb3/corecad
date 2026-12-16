// Commands for shared folders and files (src/share/client.js), and for linked imports from them
// (src/doc/library.js). They are in the list only when the page has a store to talk to.
//
// A link is what a person gives: an address that ends in #shared=... (or only what follows it).
// What a link may do (view, edit, owner) is kept by the store with it; the commands say which a
// link is, and what it cannot do is refused there.
import { serialize, validateDocument, upgrade } from '../doc/schema.js';
import { isTicket, parseAddress } from '../share/client.js';
import { importOf, addImport, updateImport } from '../doc/library.js';
import { partById } from '../doc/parts.js';

const str = (description, more = {}) => ({ type: 'string', description, ...more });
const tool = (name, description, properties = {}, required = []) => ({
  name,
  description,
  input: { type: 'object', properties, required, additionalProperties: false },
});
const LINK = str('A link to a shared folder or file: an address that ends in #shared=..., as list_shared, share_link and add_shared_folder give them and as people pass them on.');

export const SHARE_TOOLS = [
  tool(
    'add_shared_folder',
    'Makes a shared folder. In a folder: "in" is the folder\'s link, and it needs an edit or owner link. A top folder: leave "in" out when the person is signed in on this page (list_shared without a link says so); else "in" is a ticket that a person signed in at vibedit gets at https://vibedit.app/CoreCAD/folders (an agent cannot sign in: ask the person to sign in under Folders, or for a ticket). The answer for a top folder is its owner link, which can do everything; the page keeps it (for the person, when signed in), and it is the one link not to give out (share_link makes links to give out). The store receives sealed data. The cloud host can read the model and links passed to the agent.',
    { in: str('The link of the folder it goes in, or a ticket for a top folder; left out: a top folder of the person signed in.'), name: str('Its name.') },
    ['name']
  ),
  tool(
    'list_shared',
    'The relay sees the complete link, including its secret. While away, supply a link to list its contents. Without one, the cloud reports the open shared file and version if available. What a link opens: a folder with what is in it (each with its own link), or a file with its versions; its name, the folders above it up to the link\'s own, what the link may do ("view", "edit", "owner"), whether it is in the bin; and the links on it that this link may see (an owner link sees all, with their ids for remove_link). A link never reaches above the folder or file it was made for. With the tab connected, omitting the link lists the places this page knows (the person\'s own folders and what was shared with them, kept for them when they are signed in, else in this browser), and whether they are signed in.',
    { link: LINK },
    []
  ),
  tool(
    'open_shared',
    'Opens a shared file as the open project, replacing it (as load_document does; get_document first keeps the open one). The newest version unless one is named. The page then knows where the project came from, and save_shared saves it back there as a new version.',
    { link: LINK, version: { type: 'integer', description: 'Which version: 1 is the first. Left out: the newest.' } },
    ['link']
  ),
  tool(
    'save_shared',
    'Saves the open project in the store. The relay sees the complete link. While away, the server can read the model and encrypts the shared version before storing it. The separate cloud copy and private cloud exports are unencrypted. "to" a folder, with a name: a new file, whose first version it is. "to" the file the open project was opened from (open_shared) or last saved to: a new version of it; refused when someone saved a newer version in the meantime, so that nothing of theirs is lost. Every version is kept.',
    { to: LINK, name: str('The new file\'s name, when "to" is a folder.') },
    ['to']
  ),
  tool(
    'edit_shared',
    'Renames a shared folder or file, or puts it in the bin (deleted: true) or takes it out (false). What is in the bin is still listed and read, takes no new versions, and is gone for good after 30 days. Needs an edit or owner link.',
    { link: LINK, name: str('A new name.'), deleted: { type: 'boolean', description: 'true: into the bin; false: out of it.' } },
    ['link']
  ),
  tool(
    'share_link',
    'Makes a new link to a shared folder or file, to give to someone: "view" reads, "edit" also changes, "owner" also makes and takes off links. Only an owner link makes edit and owner links; any link makes view links, and those go when the link that made them is taken off. A new link instead of one that was given out: make it, then take the old one off (remove_link).',
    { link: LINK, access: str('What the new link may do.', { enum: ['view', 'edit', 'owner'] }), note: str('A note for who it is, seen with the links (list_shared).') },
    ['link', 'access']
  ),
  tool(
    'remove_link',
    'Takes a link off a shared folder or file: it then opens nothing, and the view links made with it go too. "link" is yours (an owner link, or the one that made it); "id" is the one to take off, as list_shared lists it. A top folder keeps one owner link at least.',
    { link: LINK, id: str('The id of the link to take off (list_shared).') },
    ['link', 'id']
  ),
  tool(
    'update_import',
    'Brings a linked import (import with a link) to the newest version of its file, or to the version named. What is in it is replaced; what is still in the file keeps its id, so linked copies, cuts and drawings of it go on as before. get_state says which version an import shows and whether a newer one is known.',
    { part: str('The linked import (the group import made), by id or name; or a part in it.'), version: { type: 'integer', description: 'Which version. Left out: the newest.' } },
    ['part']
  ),
];
export const SHARE_READS = ['list_shared', 'add_shared_folder', 'save_shared', 'edit_shared', 'share_link', 'remove_link'];

/**
 * @param {object} c  from createCommands: doc, store, settled, free, commit, partOf, partOutcome, stateInfo, share
 *   share: { client, page, opened(), setOpened(x), remember(place), newestOf(link) }
 */
export function createSharedCommands(c) {
  const { share } = c;
  const url = (address) => `${share.page}#shared=${address}`;
  const ticketOrLink = (text) => (isTicket(text) ? 'ticket' : (parseAddress(text), 'link'));
  async function look(link) {
    const at = await share.client.look(link);
    if (at.path.length === 1) share.remember?.(at);
    return at;
  }
  const row = (at) => ({
    link: url(at.address),
    kind: at.kind,
    name: at.name,
    access: at.access,
    path: at.path.map((p) => ({ name: p.name, link: url(p.address) })),
    ...(at.deleted ? { deleted: true } : {}),
    ...(at.binned && !at.deleted ? { in_bin: 'a folder above it is in the bin' } : {}),
    ...(at.versions ? { versions: at.versions } : {}),
    ...(at.children ? { contains: at.children.map((x) => ({ kind: x.kind, name: x.name, link: url(x.address), ...(x.version !== undefined ? { version: x.version } : {}), modified: x.modified, ...(x.deleted ? { deleted: true } : {}) })) } : {}),
    ...(at.links ? { links: at.links } : {}),
  });
  const conflict = (e, name, base) => {
    if (e.status !== 409 || !e.data?.version) return e;
    return Error(
      `Someone saved version ${e.data.version} of "${name}" since this project was opened from version ${base}. Nothing was saved. To keep this project: save it as a new file (save_shared to a folder with a name). To see theirs: open_shared (this project is then replaced: get_document first keeps it).`
    );
  };
  async function readProject(link, version) {
    const got = await share.client.read(link, version);
    let other;
    try {
      other = JSON.parse(got.text);
    } catch {
      throw Error(`"${got.name}" is not a CoreCAD project.`);
    }
    const errors = validateDocument(other);
    if (errors.length) throw Error(`"${got.name}" is not a valid CoreCAD project: ${errors.join(' ')}`);
    return { ...got, doc: upgrade(other) };
  }

  const impl = {
    async add_shared_folder(a) {
      if (a.in === undefined) {
        const acc = share.account?.();
        if (!acc) throw Error('Nobody is signed in on this page: a top folder needs the person to sign in (Folders, Sign in), or a ticket from https://vibedit.app/CoreCAD/folders as "in".');
        let t;
        try {
          t = await acc.ticket();
        } catch (e) {
          share.lost?.(e);
          throw e;
        }
        return impl.add_shared_folder({ ...a, in: t.ticket });
      }
      if (ticketOrLink(a.in) === 'ticket') {
        const owner = await share.client.addRoot(a.in, a.name);
        await look(owner);
        return {
          link: url(owner),
          name: String(a.name).trim(),
          access: 'owner',
          note: 'The owner link of a new top folder: the page keeps it. Do not give it out: share_link makes links to give out.',
        };
      }
      const made = await share.client.addFolder(a.in, a.name);
      return row(await look(made));
    },
    async list_shared(a) {
      if (a.link === undefined) {
        if (share.account?.() && !share.synced?.()) await share.sync().catch(() => {});
        const who = share.signedIn?.() ?? null;
        return {
          signed_in: who
            ? { name: who.name, ...(who.quota ? { used_mb: +(who.used / 1048576).toFixed(1), quota_mb: Math.round(who.quota / 1048576), top_folders: who.topFolders, max_top_folders: who.maxTopFolders } : {}) }
            : null,
          places: share.places().map((p) => ({ name: p.name, kind: p.kind, access: p.access, link: url(p.address), kept: p.kept === 'browser' ? 'in this browser' : 'for the person' })),
        };
      }
      const at = await look(a.link),
        out = row(at),
        o = share.opened();
      if (o && o.id === at.id) out.open_project = { from_version: o.version, saves_after: o.base };
      return out;
    },
    async open_shared(a) {
      c.free();
      await c.settled();
      const got = await readProject(a.link, a.version);
      c.store.open(got.doc);
      share.setOpened({ address: got.place.address, id: got.place.id, name: got.name, version: got.version, base: got.newest, docId: got.doc.meta.id });
      await c.settled();
      c.app.shown?.(null);
      return { opened: { name: got.name, version: got.version, newest: got.newest, link: url(got.place.address) }, ...c.stateInfo() };
    },
    async save_shared(a) {
      await c.settled();
      const at = await look(a.to),
        text = serialize(c.doc());
      if (at.kind === 'folder') {
        if (a.name === undefined) throw Error('Saving in a folder makes a new file: give its "name".');
        const made = await share.client.addFile(a.to, a.name, text),
          place = await share.client.look(made.address);
        share.setOpened({ address: made.address, id: place.id, name: place.name, version: made.version, base: made.version, docId: c.doc().meta.id });
        return { saved: { name: place.name, version: made.version, link: url(made.address) } };
      }
      if (a.name !== undefined) throw Error('"name" is for a new file in a folder. A file is renamed with edit_shared.');
      const o = share.opened();
      if (!o || o.id !== at.id)
        throw Error(`The open project did not come from "${at.name}": open it first (open_shared), or save this project as a new file in a folder.`);
      let version;
      try {
        version = await share.client.save(a.to, o.base, text);
      } catch (e) {
        throw conflict(e, at.name, o.version);
      }
      share.setOpened({ ...o, address: at.address, version, base: version });
      return { saved: { name: at.name, version, link: url(at.address) } };
    },
    async edit_shared(a) {
      if (a.name === undefined && a.deleted === undefined) throw Error('Give a new "name", or "deleted".');
      if (a.name !== undefined) await share.client.rename(a.link, a.name);
      if (a.deleted !== undefined) await share.client.setDeleted(a.link, a.deleted);
      return row(await look(a.link));
    },
    async share_link(a) {
      const made = await share.client.makeLink(a.link, a.access, a.note);
      return { link: url(made), access: a.access, ...(a.note ? { note: String(a.note).slice(0, 200) } : {}) };
    },
    async remove_link(a) {
      await share.client.removeLink(a.link, a.id);
      return { removed: String(a.id) };
    },
    async update_import(a) {
      c.free();
      await c.settled();
      const p = c.partOf(a.part),
        g = importOf(c.doc(), p.id);
      if (!g) throw Error(`${p.name} is not a linked import, nor in one: those come from import with a link.`);
      const got = await readProject(g.source.link, a.version);
      if (got.version === g.source.version) return c.partOutcome(g.id, { version: got.version, newest: got.newest, note: `${g.name} shows version ${got.version} already.` });
      const u = updateImport(c.doc(), g.id, got.doc, got.version, got.name);
      await c.commit(u.doc, `Update ${g.name} to version ${got.version}`, null, g.id);
      share.heard?.(g.source.link, got.newest);
      return c.partOutcome(g.id, { version: got.version, newest: got.newest, kept: u.kept, added: u.added, removed: u.removed });
    },
  };
  /** import { format: "corecad", link }: a linked import of the newest version. */
  async function importLink(link) {
    const got = await readProject(link);
    if (!got.doc.parts.length) throw Error(`"${got.name}" has no parts: there is nothing to bring in.`);
    // the project keeps a view link of that one file, made through the one given, so that it holds
    // nothing more than it needs (not an edit link, not the folder)
    const own =
      got.place.access === 'view' && got.place.path.length === 1
        ? got.place.address
        : parseAddress(await share.client.makeLink(got.place.address, 'view', `imported into "${c.doc().meta.name}"`)).text;
    const made = addImport(c.doc(), got.doc, { link: own, name: got.name, version: got.version });
    await c.commit(made.doc, `Import ${got.name} (linked)`, null, made.id);
    share.heard?.(own, got.newest);
    return c.partOutcome(made.id, { linked: { file: got.name, version: got.version } });
  }
  /** What get_state says of a linked import. */
  function sourceRow(p) {
    if (!p.source) return null;
    const newest = share.newestOf?.(p.source.link);
    return { file: p.source.name, version: p.source.version, ...(newest && newest > p.source.version ? { newer: newest } : {}) };
  }
  return { tools: SHARE_TOOLS, impl, importLink, sourceRow, partById };
}
