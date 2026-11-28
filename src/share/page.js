// The page's side of shared folders: what this browser remembers (the places it was given links to,
// and the shared file the open project came from), what it knows of newer versions of linked
// imports, and the Shared dialog in which a person browses, opens, saves, imports and shares.
// Everything the dialog does, it does through the commands (src/api/shared.js), as an agent would.
import { createShareClient, parseAddress, isTicket } from './client.js';
import { escapeHTML as esc } from '../ui.js';

const FOLDERS_PAGE = 'https://vibedit.app/CoreCAD/folders';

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
    KEY_OPENED = 'corecad.shared.opened.v1' + keySuffix;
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
    } catch {
      /* a browser that keeps nothing: it is remembered for this visit only */
    }
  };
  let places = read(KEY_PLACES, []),
    openedNow = read(KEY_OPENED, null);
  const newest = new Map();
  const listeners = new Set();
  const changed = () => listeners.forEach((fn) => fn());

  return {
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
    /** A place this browser was given a link to: a folder or file at a link's own node. */
    remember(at) {
      const entry = { address: at.address, name: at.name, kind: at.kind, access: at.access };
      const i = places.findIndex((p) => p.address === at.address);
      if (i >= 0 && JSON.stringify(places[i]) === JSON.stringify(entry)) return;
      places = i >= 0 ? places.map((p, j) => (j === i ? entry : p)) : [...places, entry];
      write(KEY_PLACES, places);
      changed();
    },
    forget(address) {
      places = places.filter((p) => p.address !== address);
      write(KEY_PLACES, places);
      changed();
    },
    places: () => places,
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
          this.heard(link, at.versions?.at(-1)?.version ?? 0);
        } catch {
          /* the store is not there, or the link was taken off: update_import will say so */
        }
      }
    },
    folders: FOLDERS_PAGE,
  };
}
const checked = new Map();

const when = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
const ACCESS_TEXT = { view: 'look only', edit: 'can change', owner: 'owner' };

/**
 * The Shared dialog. `ui`: { showModal, closeModal, toast, run (a command, as window.corecad.run), setKind }.
 * It shows the places this browser knows, or one folder or file; `go(address)` opens it at one.
 */
export function createShareDialog(share, ui) {
  let at = null, // the place shown (list_shared's answer), or null for the list of places
    showBin = false,
    made = null, // a link just made, shown once to copy
    ticketWait = false;

  async function run(name, args) {
    const r = await ui.run(name, args);
    if (!r.ok) {
      ui.toast(r.error);
      return null;
    }
    return r.result;
  }
  async function go(link) {
    if (!link) {
      at = null;
      made = null;
      return draw();
    }
    const r = await run('list_shared', { link });
    if (!r) return false;
    at = r;
    made = null;
    draw();
    return true;
  }
  const opened = () => share.opened();
  const linkOf = (address) => `${share.page}#shared=${address}`;

  function placesBody() {
    const list = share.places();
    const o = opened();
    return `${
      o
        ? `<p class="share-note">The open project came from <b>${esc(o.name)}</b>, version ${o.base}. <button data-modal="go-opened" title="Show that file">Show it</button></p>`
        : ''
    }<p class="share-note">Folders and files shared through vibedit.app. Each is reached by its link, never by its name; everything is sealed in this browser before it is sent, so the store cannot read names or models. Whoever has a link has what it gives: keep links like keys.</p>
    <div class="share-list">${
      list.length
        ? list
            .map(
              (p, i) =>
                `<div class="share-row"><span class="share-kind">${p.kind === 'folder' ? '▤' : '⬢'}</span><button class="share-name" data-modal="place:${i}" title="Open ${esc(p.name)}">${esc(p.name)}</button><span class="share-meta">${ACCESS_TEXT[p.access] ?? p.access}</span><button data-modal="forget:${i}" title="Forget this link in this browser (it still works where it was given)">Forget</button></div>`
            )
            .join('')
        : '<p class="share-empty">No shared folders yet in this browser. Paste a link someone gave you, or make a top folder.</p>'
    }</div>
    <label class="field"><span>A link</span><input id="share-link" placeholder="…/corecad/#shared=…" title="A link to a shared folder or file"></label>
    ${
      ticketWait
        ? `<p class="share-note">Sign in at vibedit.app in the window that opened and make a ticket there; it comes here by itself, or paste it.</p>
    <label class="field"><span>Ticket</span><input id="share-ticket" title="The ticket from vibedit.app/CoreCAD/folders"></label>
    <label class="field"><span>Name</span><input id="share-name" title="The name of the new top folder" value="Library"></label>`
        : ''
    }`;
  }
  function placesButtons() {
    return `<button data-modal="go-link" title="Open what the link above opens">Open link</button>${
      ticketWait
        ? '<button data-modal="make-root" class="primary" title="Make the top folder with the ticket">Make the top folder</button>'
        : '<button data-modal="new-root" title="A top folder of your own: it needs a ticket from vibedit.app, for which you sign in there">New top folder…</button>'
    }<button data-modal="close" title="Close · Esc">Close</button>`;
  }

  function placeBody() {
    const r = at,
      edit = r.access !== 'view',
      crumbs = r.path
        .map((p, i) => (i === r.path.length - 1 ? `<b>${esc(p.name)}</b>` : `<button class="share-crumb" data-modal="crumb:${i}" title="Go to ${esc(p.name)}">${esc(p.name)}</button>`))
        .join(' / ');
    const o = opened();
    let body = `<p class="share-path"><button class="share-crumb" data-modal="places" title="The places this browser knows">Places</button> / ${crumbs}</p>
      <p class="share-note">${r.kind === 'folder' ? 'A folder' : 'A file'}; this link: ${ACCESS_TEXT[r.access]}.${r.deleted ? ' <b>It is in the bin.</b>' : r.in_bin ? ' <b>A folder above it is in the bin.</b>' : ''}</p>`;
    if (r.kind === 'folder') {
      const items = r.contains.filter((x) => showBin || !x.deleted),
        binned = r.contains.length - r.contains.filter((x) => !x.deleted).length;
      body += `<div class="share-list">${
        items.length
          ? items
              .map((x) => {
                const i = r.contains.indexOf(x);
                return `<div class="share-row ${x.deleted ? 'share-binned' : ''}"><span class="share-kind">${x.kind === 'folder' ? '▤' : '⬢'}</span><button class="share-name" data-modal="child:${i}" title="${x.kind === 'folder' ? 'Go into' : 'Look at'} ${esc(x.name)}">${esc(x.name)}</button><span class="share-meta">${
                  x.kind === 'file' ? `v${x.version} · ` : ''
                }${when(x.modified)}${x.deleted ? ' · in the bin' : ''}</span>${
                  x.kind === 'file' && x.version
                    ? `<button data-modal="open:${i}" title="Open it as the project (the open one is replaced)">Open</button><button data-modal="import:${i}" title="Bring its parts into the open project as a linked import: kept as the file has them, updated when you say">Import</button>`
                    : ''
                }</div>`;
              })
              .join('')
          : '<p class="share-empty">Nothing in it yet.</p>'
      }</div>${binned ? `<label class="check"><input type="checkbox" id="share-bin" ${showBin ? 'checked' : ''} data-modal="bin-toggle"> Show the ${binned} in the bin</label>` : ''}`;
      if (edit && !r.deleted)
        body += `<label class="field"><span>Name</span><input id="share-name" title="The name of a new folder, or of the open project as a new file here" value="${esc(share.doc?.()?.meta.name ?? '')}"></label>`;
    } else {
      const last = r.versions.at(-1)?.version ?? 0;
      body += `<div class="share-list">${r.versions
        .slice()
        .reverse()
        .map((v) => `<div class="share-row"><span class="share-kind">v${v.version}</span><span class="share-name">${when(v.saved)}</span><span class="share-meta">${(v.size / 1024).toFixed(0)} kB</span><button data-modal="open-version:${v.version}" title="Open version ${v.version} as the project">Open</button></div>`)
        .join('')}</div>`;
      if (o && r.open_project) body += `<p class="share-note">The open project came from version ${o.version}${o.base !== o.version ? ` (version ${o.base} was the newest then)` : ''}: Save makes version ${o.base + 1}${last > o.base ? `, <b>but version ${last} is newer: saving is refused</b>` : ''}.</p>`;
    }
    if (r.links) {
      body += `<p class="share-sub">Links${r.access === 'owner' ? '' : ' made with yours'}</p><div class="share-list">${r.links
        .map(
          (l) =>
            `<div class="share-row"><span class="share-kind">${ACCESS_TEXT[l.access]}</span><span class="share-name">${esc(l.note ?? (l.yours ? 'yours' : 'no note'))}</span><span class="share-meta">${when(l.made)}${l.yours ? ' · this one' : ''}</span>${
              l.yours && r.access !== 'owner' ? '' : `<button data-modal="unlink:${l.id}" title="Take this link off: it opens nothing any more">Take off</button>`
            }</div>`
        )
        .join('')}</div><label class="field"><span>Note</span><input id="share-note" placeholder="for whom" title="A note for a new link: who it is for"></label>`;
    }
    if (made) body += `<label class="field"><span>New link</span><input id="share-made" readonly value="${esc(made)}" title="The new link: copy it and give it on"></label>`;
    return body;
  }
  function placeButtons() {
    const r = at,
      edit = r.access !== 'view',
      owner = r.access === 'owner',
      o = opened();
    const b = [];
    if (r.kind === 'folder' && edit && !r.deleted) {
      b.push('<button data-modal="new-folder" title="A new folder in this one, with the name above">New folder</button>');
      b.push('<button data-modal="save-here" title="Save the open project as a new file in this folder, with the name above">Save project here</button>');
    }
    if (r.kind === 'file') {
      b.push('<button data-modal="open-newest" title="Open the newest version as the project (the open one is replaced)">Open</button>');
      b.push('<button data-modal="import-this" title="Bring its parts into the open project as a linked import">Import</button>');
      if (edit && o && r.open_project) b.push('<button data-modal="save-version" class="primary" title="Save the open project as a new version of this file">Save version</button>');
    }
    b.push('<button data-modal="link-view" title="A link that can only look, to give on (with the note above)">View link</button>');
    if (owner) {
      b.push('<button data-modal="link-edit" title="A link that can change things, to give on">Edit link</button>');
      b.push('<button data-modal="link-owner" title="A second owner link (for yourself, or to hand it over)">Owner link</button>');
    }
    if (edit) {
      b.push('<button data-modal="rename" title="Rename it to the name above">Rename</button>');
      b.push(`<button data-modal="${r.deleted ? 'unbin' : 'bin'}" title="${r.deleted ? 'Take it out of the bin' : 'Put it in the bin: it is gone for good after 30 days'}">${r.deleted ? 'Out of the bin' : 'Into the bin'}</button>`);
    }
    if (made) b.push('<button data-modal="copy-made" title="Copy the new link">Copy link</button>');
    b.push('<button data-modal="close" title="Close · Esc">Close</button>');
    return b.join('');
  }

  function draw() {
    ui.showModal('Shared', at ? placeBody() : placesBody(), at ? placeButtons() : placesButtons(), handle, true);
    ui.setKind('shared');
  }
  const value = (key) => document.getElementById(key)?.value?.trim() ?? '';
  const childAt = (i) => at.contains[Number(i)];

  async function handle(action) {
    const [verb, arg] = action.split(/:(.*)/s);
    switch (verb) {
      case 'cancel':
      case 'close':
        ticketWait = false;
        return ui.closeModal();
      case 'places':
        return go(null);
      case 'place':
        return go(share.places()[Number(arg)]?.address);
      case 'forget':
        share.forget(share.places()[Number(arg)]?.address);
        return draw();
      case 'go-link': {
        const text = value('share-link');
        if (!text) return ui.toast('Paste a link first.');
        try {
          parseAddress(text);
        } catch (e) {
          return ui.toast(e.message);
        }
        return go(text);
      }
      case 'go-opened':
        return go(linkOf(share.opened().address));
      case 'new-root':
        ticketWait = true;
        window.open(share.folders, 'corecad-folders', 'width=520,height=640');
        return draw();
      case 'make-root': {
        const ticket = value('share-ticket'),
          name = value('share-name');
        if (!isTicket(ticket)) return ui.toast('Paste the ticket from vibedit.app/CoreCAD/folders: 22 letters, digits, - and _.');
        const r = await run('add_shared_folder', { in: ticket, name: name || 'Library' });
        if (!r) return;
        ticketWait = false;
        ui.toast('The top folder is made. Its owner link is kept in this browser: copy it somewhere safe as well (View link and the others are to give out).');
        await go(r.link);
        made = r.link;
        return draw();
      }
      case 'crumb':
        return go(at.path[Number(arg)].link);
      case 'child': {
        const x = childAt(arg);
        return go(x.link);
      }
      case 'bin-toggle':
        showBin = !showBin;
        return draw();
      case 'open':
      case 'open-newest':
      case 'open-version': {
        const link = verb === 'open' ? childAt(arg).link : at.link,
          r = await run('open_shared', { link, ...(verb === 'open-version' ? { version: Number(arg) } : {}) });
        if (!r) return;
        ui.toast(`Opened ${r.opened.name}, version ${r.opened.version}${r.opened.version < r.opened.newest ? ` (the newest is ${r.opened.newest})` : ''}.`);
        return ui.closeModal();
      }
      case 'import':
      case 'import-this': {
        const link = verb === 'import' ? childAt(arg).link : at.link,
          r = await run('import', { format: 'corecad', link });
        if (!r) return;
        ui.toast(`${r.part?.name ?? 'The import'} came in as a linked import of version ${r.linked.version}: it is kept as the file has it. Unlink makes it the project's own.`);
        return ui.closeModal();
      }
      case 'new-folder': {
        const r = await run('add_shared_folder', { in: at.link, name: value('share-name') });
        if (r) return go(at.link);
        return;
      }
      case 'save-here': {
        const r = await run('save_shared', { to: at.link, name: value('share-name') });
        if (!r) return;
        ui.toast(`Saved as ${r.saved.name}, version 1.`);
        return go(at.link);
      }
      case 'save-version': {
        const r = await run('save_shared', { to: at.link });
        if (!r) return;
        ui.toast(`Saved as version ${r.saved.version} of ${r.saved.name}.`);
        return go(at.link);
      }
      case 'link-view':
      case 'link-edit':
      case 'link-owner': {
        const note = value('share-note'),
          r = await run('share_link', { link: at.link, access: verb.slice(5), ...(note ? { note } : {}) });
        if (!r) return;
        const keep = at.link;
        await go(keep);
        made = r.link;
        return draw();
      }
      case 'copy-made':
        return navigator.clipboard?.writeText(made).then(
          () => ui.toast('Link copied.'),
          () => ui.toast('Could not copy: select the link and copy it yourself.')
        );
      case 'unlink': {
        const r = await run('remove_link', { link: at.link, id: arg });
        if (!r) return;
        ui.toast('The link is taken off: it opens nothing any more.');
        if (!(await go(at.link))) return go(null);
        return;
      }
      case 'rename': {
        const name = value('share-name');
        if (!name) return ui.toast('Write the new name in the Name field.');
        const r = await run('edit_shared', { link: at.link, name });
        if (r) ((at = r), draw());
        return;
      }
      case 'bin':
      case 'unbin': {
        const r = await run('edit_shared', { link: at.link, deleted: verb === 'bin' });
        if (r) ((at = r), draw());
        return;
      }
    }
  }
  /** A ticket from the vibedit window (it posts it to the page that opened it). */
  window.addEventListener('message', (e) => {
    if (e.origin !== new URL(share.folders).origin || e.data?.type !== 'corecad-ticket' || !isTicket(e.data.ticket)) return;
    const field = document.getElementById('share-ticket');
    if (field) {
      field.value = e.data.ticket;
      ui.toast('The ticket came from vibedit.app. Name the folder and make it.');
    }
  });

  return {
    open: (link) => go(link ?? null),
    redraw: () => draw(),
  };
}
