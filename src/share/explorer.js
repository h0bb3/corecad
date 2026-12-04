// Folders: a file explorer for shared folders and files. On the left the person's account and their
// places (their own folders, and what was shared with them); in the middle the folder that is open,
// with a path, back and forward, a filter and the bin; on the right what is chosen: its versions,
// its links, and what can be done with it. Everything it does to the store it does through the
// commands (src/api/shared.js), as an agent would; signing in and out is the person's alone.
import { escapeHTML as esc } from '../ui.js';
import { addressOf } from './page.js';

const ACCESS_TEXT = { view: 'look only', edit: 'can change', owner: 'owner' };
const ACCESS_LONG = { view: 'You can look at it.', edit: 'You can change it.', owner: 'You own it: you can change it and give links of every kind.' };
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = {
  folder: svg('M3 6.5h6.5l2 2H21V19H3z'),
  file: svg('m4 8 8-4 8 4-8 4zm0 0v9l8 4 8-4V8m-8 4v9'),
  version: svg('M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16m0 4v4l3 2'),
  home: svg('M3 11 12 4l9 7M6 9.5V20h12V9.5'),
  back: svg('M15 5 8 12l7 7'),
  forward: svg('m9 5 7 7-7 7'),
  up: svg('M12 19V6m-6 6 6-6 6 6'),
  bin: svg('M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13'),
};
const day = (iso) => {
  if (!iso) return '';
  const d = new Date(iso),
    today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
};
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
const kB = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} kB`);

/**
 * @param share  createSharePage's answer
 * @param ui     { showModal, closeModal, toast, run (a command, as window.corecad.run), setKind, projectEmpty () }
 */
export function createExplorer(share, ui) {
  let at = null, // the folder or file shown (list_shared's answer), or null: home, the places
    home = null, // list_shared without a link: { signed_in, places }
    sel = -1, // the chosen row
    back = [],
    fwd = [],
    filter = '',
    showBin = false,
    form = null, // an inline form: { kind: 'new-folder' | 'save-here' | 'new-top' | 'rename', row }
    made = null, // a link just made, shown once to copy
    menu = null, // a context menu: { x, y }
    armed = null, // an action that asks to be done twice: { key, until }
    waiting = false; // for the sign-in window
  const details = new Map(); // link -> list_shared's answer, for chosen rows

  const root = () => document.getElementById('fx');
  const open = () => !!root();

  async function run(name, args) {
    const r = await ui.run(name, args);
    if (!r.ok) {
      ui.toast(r.error);
      return null;
    }
    return r.result;
  }

  // ------------------------------------------------------------------ where
  async function loadHome() {
    home = (await run('list_shared', {})) ?? home ?? { signed_in: null, places: [] };
  }
  /** Shows a folder or file (by link), or home (null). `how`: 'go' keeps the way back, 'back'/'forward' walk it, 'stay' refreshes. */
  async function go(link, how = 'go') {
    const was = at?.link ?? null;
    let next = null;
    if (link) {
      next = await run('list_shared', { link });
      if (!next) return false;
    }
    if (how === 'go' && was !== (next?.link ?? null)) {
      back.push(was);
      fwd = [];
    }
    if (how !== 'stay') {
      sel = -1;
      filter = '';
      form = null;
      made = null;
    }
    at = next;
    if (!at || !home) await loadHome();
    draw();
    return true;
  }
  const refresh = async (keepName) => {
    if (at) {
      const again = await run('list_shared', { link: at.link });
      if (!again) return go(null, 'stay');
      at = again;
    }
    await loadHome();
    details.clear();
    if (keepName !== undefined) sel = rows().findIndex((r) => r.name === keepName);
    draw();
  };

  // ------------------------------------------------------------------ what is listed
  /** The rows of the middle: places at home, what a folder holds, the versions of a file. */
  function rows() {
    const f = filter.toLowerCase(),
      match = (r) => !f || r.name.toLowerCase().includes(f);
    if (!at) return (home?.places ?? []).map((p) => ({ type: 'place', ...p, kind: p.kind })).filter(match);
    if (at.kind === 'folder')
      return at.contains
        .filter((x) => showBin || !x.deleted)
        .map((x) => ({ type: x.kind, ...x, access: at.access }))
        .filter(match);
    return at.versions
      .slice()
      .reverse()
      .map((v) => ({ type: 'version', name: `Version ${v.version}`, version: v.version, modified: v.saved, size: v.size, link: at.link, access: at.access }));
  }
  const chosen = () => rows()[sel] ?? null;
  const openedHere = (r) => {
    const o = share.opened();
    return o && r?.link && addressOf(r.link) === o.address;
  };

  // ------------------------------------------------------------------ drawing
  function sideRow(p, i) {
    const here = at && addressOf(at.path[0]?.link) === addressOf(p.link);
    return `<button class="fx-place${here ? ' here' : ''}" data-fx="place:${i}" title="${esc(p.name)} · ${ACCESS_TEXT[p.access]}${p.kept === 'in this browser' ? ' · kept in this browser only' : ''}">${ICON[p.kind]}<span>${esc(p.name || 'Unnamed')}</span>${
      p.access === 'owner' ? '' : `<small>${ACCESS_TEXT[p.access]}</small>`
    }</button>`;
  }
  function side() {
    const who = home?.signed_in,
      places = home?.places ?? [],
      mine = places.map((p, i) => [p, i]).filter(([p]) => p.access === 'owner'),
      others = places.map((p, i) => [p, i]).filter(([p]) => p.access !== 'owner');
    const account = who
      ? `<div class="fx-account on"><p><i></i><b>${esc(who.name)}</b></p>${
          who.quota_mb
            ? `<div class="fx-meter" title="${who.used_mb} MB of ${who.quota_mb} MB used, with old versions and the bin"><span style="width:${Math.min(100, (100 * who.used_mb) / who.quota_mb).toFixed(1)}%"></span></div><p class="fx-small">${who.used_mb} of ${who.quota_mb} MB · ${who.top_folders} of ${who.max_top_folders} top folders</p>`
            : ''
        }<button data-fx="sign-out" title="Sign this browser out. Your folders stay kept for you; links that were only kept for you are not in this browser any more until you sign in again.">Sign out</button></div>`
      : share.signInReady() === false
      ? `<div class="fx-account"><p>Signing in comes with the next update of vibedit.app. Until then the folders you open are kept in this browser, and an agent makes top folders with a ticket from vibedit.app/CoreCAD/folders.</p></div>`
      : `<div class="fx-account"><p>${
          waiting ? 'Finish signing in in the window that opened.' : esc(share.note?.() || 'Sign in to have your folders on every device, and to make top folders.')
        }</p><button class="primary" data-fx="sign-in" title="Sign in at vibedit.app. CoreCAD gets a key that reaches your CoreCAD folders and nothing else of the account, for 30 days.">${waiting ? 'Open the window again' : 'Sign in'}</button></div>`;
    return `<aside class="fx-side">
      ${account}
      <button class="fx-place fx-home${at ? '' : ' here'}" data-fx="home" title="All your places">${ICON.home}<span>Home</span></button>
      <h3>${who ? 'My folders' : 'My folders in this browser'}</h3>${mine.length ? mine.map(([p, i]) => sideRow(p, i)).join('') : '<p class="fx-small fx-none">None yet.</p>'}
      ${others.length ? `<h3>Shared with me</h3>${others.map(([p, i]) => sideRow(p, i)).join('')}` : ''}
      <div class="fx-open"><input id="fx-link" placeholder="Paste a link…" title="A link someone gave you: an address that ends in #shared=…" autocomplete="off" spellcheck="false" /><button data-fx="go-link" title="Open what the link opens">Open</button></div>
    </aside>`;
  }
  function crumbs() {
    const parts = [`<button data-fx="home" title="All your places">Home</button>`];
    if (at)
      at.path.forEach((p, i) =>
        parts.push(i === at.path.length - 1 ? `<b>${esc(p.name)}</b>` : `<button data-fx="crumb:${i}" title="Go to ${esc(p.name)}">${esc(p.name)}</button>`)
      );
    return parts.join('<span>/</span>');
  }
  /** The buttons over the list: what can be done here, and with the chosen row. */
  function actions() {
    const r = chosen(),
      edit = at ? at.access !== 'view' && !at.deleted && !at.in_bin : false,
      b = [];
    if (!at) {
      if (home?.signed_in) b.push(`<button data-fx="form:new-top" title="A top folder of your own: everything in it counts against your space">New top folder</button>`);
    } else if (at.kind === 'folder' && edit) {
      b.push(`<button data-fx="form:new-folder" title="A new folder in this one">New folder</button>`);
      b.push(`<button data-fx="form:save-here" title="Save the open project as a new file in this folder">Save project here</button>`);
    }
    if (r) {
      if (r.kind === 'folder' && r.type !== 'version') b.push(`<button data-fx="open" title="Go into it · Enter">Open</button>`);
      if (r.kind === 'file' || r.type === 'version') b.push(openButton(r));
      if (r.kind === 'file' && r.type !== 'version') b.push(`<button data-fx="import" title="Bring its parts into the open project as a linked import: kept as the file has them, updated when you say">Import</button>`);
      if (r.type !== 'version' && r.type !== 'place' && edit) {
        b.push(`<button data-fx="form:rename" title="Rename it · F2">Rename</button>`);
        b.push(`<button data-fx="${r.deleted ? 'restore' : 'bin'}" title="${r.deleted ? 'Take it out of the bin' : 'Put it in the bin: it is gone for good after 30 days · Delete'}">${r.deleted ? 'Restore' : 'Into the bin'}</button>`);
      }
      if (r.type === 'place') b.push(armedButton('forget', 'Forget', 'Forget it here and for you: the link still opens it wherever else it was kept'));
    }
    if (at?.kind === 'file' && at.access !== 'view' && at.open_project) b.push(`<button class="primary" data-fx="save-version" title="Save the open project as a new version of this file">Save version</button>`);
    const binned = at?.kind === 'folder' ? at.contains.filter((x) => x.deleted).length : 0;
    if (binned) b.push(`<button class="fx-toggle${showBin ? ' on' : ''}" data-fx="bin-toggle" title="Show what is in the bin here: it is kept 30 days">${ICON.bin}${showBin ? 'Hide' : 'Show'} the bin (${binned})</button>`);
    return b.join('');
  }
  const isArmed = (key) => armed && armed.key === key && armed.until > Date.now();
  function armedButton(key, label, tip) {
    return isArmed(key)
      ? `<button class="fx-armed" data-fx="${key}" title="${esc(tip)}">${label}: click again</button>`
      : `<button data-fx="${key}" title="${esc(tip)}">${label}</button>`;
  }
  function openButton(r) {
    const key = `open-file:${r.link}:${r.type === 'version' ? r.version : ''}`;
    if (ui.projectEmpty() || openedHere(r)) return `<button class="primary" data-fx="open" title="Open it as the project in this tab · Enter">Open</button>`;
    return isArmed(key)
      ? `<button class="fx-armed" data-fx="open" title="The project in this tab is replaced (Save downloads it first)">Replace the open project</button>`
      : `<button class="primary" data-fx="open" title="Open it as the project in this tab; the open one is replaced · Enter">Open</button>`;
  }
  function formRow(kind) {
    const label = { 'new-folder': 'New folder', 'save-here': 'Save the open project here as', 'new-top': 'New top folder', rename: 'Rename to' }[kind],
      value = { 'new-folder': 'New folder', 'save-here': share.doc?.()?.meta.name ?? 'Project', 'new-top': 'Projects', rename: chosen()?.name ?? '' }[kind];
    return `<div class="fx-form"><span>${label}</span><input id="fx-form-name" value="${esc(value)}" title="The name" autocomplete="off" spellcheck="false" /><button class="primary" data-fx="form-ok" title="Enter">${
      kind === 'save-here' ? 'Save' : kind === 'rename' ? 'Rename' : 'Make'
    }</button><button data-fx="form-cancel" title="Esc">Cancel</button></div>`;
  }
  function list() {
    const rs = rows(),
      head = !at
        ? '<div class="fx-row fx-head"><span>Name</span><span>Access</span><span>Kept</span><span></span></div>'
        : at.kind === 'folder'
        ? '<div class="fx-row fx-head"><span>Name</span><span>Version</span><span>Changed</span><span></span></div>'
        : '<div class="fx-row fx-head"><span>Version</span><span>Size</span><span>Saved</span><span></span></div>';
    const body = rs
      .map((r, i) => {
        const name =
          form?.kind === 'rename' && i === sel
            ? `<input id="fx-form-name" class="fx-rename" value="${esc(r.name)}" title="The new name · Enter" autocomplete="off" spellcheck="false" />`
            : `<span class="fx-name">${esc(r.name || 'Unnamed')}</span>`;
        const cols =
          r.type === 'place'
            ? [ACCESS_TEXT[r.access], r.kept === 'in this browser' ? 'this browser' : 'for you']
            : r.type === 'version'
            ? [kB(r.size), when(r.modified)]
            : [r.kind === 'file' ? `v${r.version}` : '', day(r.modified)];
        const tags = [r.deleted ? '<em class="fx-tag">in the bin</em>' : '', openedHere(r) && r.type !== 'version' ? '<em class="fx-tag on">open here</em>' : ''].join('');
        return `<div class="fx-row${i === sel ? ' sel' : ''}${r.deleted ? ' binned' : ''}" data-fx="row:${i}" role="row" title="${esc(r.name)}">
          <span class="fx-cell">${ICON[r.type === 'version' ? 'version' : r.kind]}${name}${tags}</span><span>${cols[0]}</span><span>${cols[1]}</span><span></span></div>`;
      })
      .join('');
    const empty = !rs.length
      ? `<p class="fx-empty">${
          filter ? 'Nothing here has that in its name.' : !at ? 'No folders yet. ' + (home?.signed_in ? 'Make a top folder, or open a link someone gave you.' : 'Sign in to make one, or open a link someone gave you.') : at.kind === 'folder' ? 'This folder is empty.' : 'Nothing is saved in this file yet.'
        }</p>`
      : '';
    return `<div class="fx-list" id="fx-list" role="grid" tabindex="0">${head}${form && form.kind !== 'rename' ? formRow(form.kind) : ''}${body}${empty}</div>`;
  }
  function linksPart(info) {
    if (!info.links) return '';
    const owner = info.access === 'owner';
    const rows = info.links
      .map(
        (l) =>
          `<li><span class="fx-chip ${l.access}">${ACCESS_TEXT[l.access]}</span><span class="fx-grow">${esc(l.note ?? (l.yours ? 'yours' : 'no note'))}${l.yours ? ' <small>(this one)</small>' : ''}</span>${
            l.yours && !owner ? '' : armedButton(`unlink:${l.id}`, 'Take off', 'Take this link off: it opens nothing any more, and the view links made with it go too')
          }</li>`
      )
      .join('');
    return `<h4>Links${owner ? '' : ' made with yours'}</h4><ul class="fx-links">${rows}</ul>
      <div class="fx-share"><select id="fx-access" title="What the new link may do">${['view', ...(owner ? ['edit', 'owner'] : [])]
        .map((k) => `<option value="${k}">${ACCESS_TEXT[k]}</option>`)
        .join('')}</select><input id="fx-note" placeholder="for whom" title="A note for the new link: who it is for" autocomplete="off" /><button data-fx="make-link" title="Make a new link to give on">Make a link</button></div>
      ${made ? `<div class="fx-made"><input id="fx-made" readonly value="${esc(made)}" title="The new link: copy it and give it on" /><button class="primary" data-fx="copy-made" title="Copy the new link">Copy</button></div>` : ''}`;
  }
  /** The right: the chosen row, or where one is. */
  function detail() {
    const r = chosen();
    if (r?.type === 'version')
      return `<aside class="fx-detail"><div class="fx-big">${ICON.version}</div><h3>${esc(at.name)}, version ${r.version}</h3><p class="fx-small">Saved ${esc(when(r.modified))} · ${kB(r.size)}</p>${
        openedHere(r) && share.opened()?.version === r.version ? '<p class="fx-small">This version is open here.</p>' : ''
      }<div class="fx-do">${openButton(r)}</div></aside>`;
    const link = r ? r.link : at?.link;
    if (!link) {
      const n = home?.places?.length ?? 0;
      return `<aside class="fx-detail"><div class="fx-big">${ICON.home}</div><h3>Home</h3><p class="fx-small">${n} ${n === 1 ? 'place' : 'places'}. Everything here is sealed in this browser before it is sent: the store cannot read names or models from it.${
        home?.signed_in ? ' The links you keep are kept for you on the store, so your folders are on every device you sign in on.' : ''
      }</p><p class="fx-small">Whoever has a link has what it gives: keep links like keys.</p></aside>`;
    }
    const info = r ? details.get(link) : at;
    if (r && !info) {
      lookUp(link);
      return `<aside class="fx-detail"><div class="fx-big">${ICON[r.kind]}</div><h3>${esc(r.name)}</h3><p class="fx-small">Loading…</p></aside>`;
    }
    const o = share.opened(),
      last = info.versions?.at(-1)?.version ?? 0;
    let more = '';
    if (info.kind === 'file') {
      more += `<h4>Versions</h4><ul class="fx-versions">${info.versions
        .slice()
        .reverse()
        .slice(0, 6)
        .map((v) => `<li><b>v${v.version}</b><span class="fx-grow">${esc(day(v.saved))}</span><small>${kB(v.size)}</small></li>`)
        .join('')}${info.versions.length > 6 ? `<li class="fx-small">and ${info.versions.length - 6} older</li>` : ''}</ul>`;
      if (o && info.open_project)
        more += `<p class="fx-small">The open project came from version ${o.version}: Save version makes version ${o.base + 1}${last > o.base ? `, <b>but version ${last} is newer: saving is refused</b>` : ''}.</p>`;
    }
    const kept = !r && !at ? null : (home?.places ?? []).find((p) => addressOf(p.link) === addressOf(link));
    return `<aside class="fx-detail"><div class="fx-big">${ICON[info.kind]}</div><h3>${esc(info.name)}</h3>
      <p class="fx-small">${info.kind === 'folder' ? 'Folder' : 'File'}${info.kind === 'folder' && info.contains ? ` · ${info.contains.filter((x) => !x.deleted).length} inside` : ''} · ${ACCESS_LONG[info.access]}${
      info.deleted ? ' <b>It is in the bin.</b>' : info.in_bin ? ' <b>A folder above it is in the bin.</b>' : ''
    }</p>${info.error ? `<p class="fx-small fx-err">${esc(info.error)}</p>` : ''}${kept ? `<p class="fx-small">${kept.kept === 'in this browser' ? 'This link is kept in this browser only.' : 'This link is kept for you on every device.'}</p>` : ''}
      ${more}${linksPart(info)}</aside>`;
  }
  async function lookUp(link) {
    if (details.has(link) || lookUp.busy?.has(link)) return;
    (lookUp.busy ??= new Set()).add(link);
    const r = await ui.run('list_shared', { link });
    lookUp.busy.delete(link);
    if (r.ok) details.set(link, r.result);
    else details.set(link, { kind: 'folder', name: 'Not reachable', access: 'view', error: r.error });
    if (open()) draw();
  }

  function draw() {
    if (!open()) {
      ui.showModal('Folders', '<div id="fx" class="fx" tabindex="-1"></div>', '', handler, 'files');
      ui.setKind('shared');
      wire();
      // the dialog puts the keys on its first field; the list is where they belong here
      setTimeout(() => document.getElementById('fx-list')?.focus(), 0);
    }
    const el = root(),
      focus = document.activeElement?.id,
      caret = document.activeElement?.selectionStart,
      scroll = document.getElementById('fx-list')?.scrollTop ?? 0;
    const count = at?.kind === 'folder' ? `${at.contains.filter((x) => !x.deleted).length} items` : !at ? `${home?.places?.length ?? 0} places` : `${at.versions.length} versions`;
    el.classList.toggle('fx-at-home', !at); // narrow, Home shows the sign-in and Paste a link over the list
    el.innerHTML = `${side()}<section class="fx-main">
        <div class="fx-bar"><button data-fx="back" title="Back" ${back.length ? '' : 'disabled'}>${ICON.back}</button><button data-fx="forward" title="Forward" ${fwd.length ? '' : 'disabled'}>${ICON.forward}</button><button data-fx="up" title="Up to the folder above · Backspace" ${
      at ? '' : 'disabled'
    }>${ICON.up}</button><nav class="fx-crumbs">${crumbs()}</nav><input id="fx-filter" placeholder="Filter" value="${esc(filter)}" title="Show only what has this in its name" autocomplete="off" /></div>
        <div class="fx-actions">${actions()}</div>
        ${list()}
        <div class="fx-foot"><span>${count}</span><button data-fx="close" title="Close · Esc">Close</button></div>
      </section>${detail()}${menu ? contextMenu() : ''}`;
    const list_ = document.getElementById('fx-list');
    if (list_) list_.scrollTop = scroll;
    const f = (form && document.getElementById('fx-form-name')) || (focus && document.getElementById(focus));
    if (f) {
      f.focus();
      if (form && f.id === 'fx-form-name' && !draw.formShown) {
        f.select();
        draw.formShown = true;
      } else if (caret != null && f.setSelectionRange) f.setSelectionRange(caret, caret);
    } else if (!el.contains(document.activeElement)) list_?.focus();
    if (!form) draw.formShown = false;
  }
  function contextMenu() {
    // the same buttons as over the list, for the row that was right-clicked
    return `<div class="fx-menu" style="left:${menu.x}px;top:${menu.y}px">${actions()}</div>`;
  }

  // ------------------------------------------------------------------ doing
  const value = (key) => document.getElementById(key)?.value?.trim() ?? '';
  function arm(key) {
    if (isArmed(key)) {
      armed = null;
      return true;
    }
    armed = { key, until: Date.now() + 5000 };
    setTimeout(() => open() && armed?.key === key && armed.until <= Date.now() && ((armed = null), draw()), 5100);
    draw();
    return false;
  }
  async function act(verb, arg) {
    const r = chosen();
    menu = verb === 'menu' ? menu : null;
    switch (verb) {
      case 'close':
        return close();
      case 'home':
        return go(null);
      case 'place':
        return go(home.places[Number(arg)]?.link);
      case 'crumb':
        return go(at.path[Number(arg)].link);
      case 'back':
        if (!back.length) return;
        fwd.push(at?.link ?? null);
        return go(back.pop(), 'back');
      case 'forward':
        if (!fwd.length) return;
        back.push(at?.link ?? null);
        return go(fwd.pop(), 'forward');
      case 'up':
        if (!at) return;
        return go(at.path.length > 1 ? at.path.at(-2).link : null);
      case 'go-link': {
        const text = value('fx-link');
        if (!text) return ui.toast('Paste a link first.');
        if (!addressOf(text)) return ui.toast('That is not a link to a shared folder or file: one ends in #shared= and 45 characters or more.');
        return go(text);
      }
      case 'row':
        if (sel !== Number(arg)) {
          sel = Number(arg);
          made = null;
          if (form?.kind === 'rename') form = null;
        }
        return draw();
      case 'open': {
        if (!r) return;
        if (r.type === 'place' || r.kind === 'folder') return go(r.link);
        if (!ui.projectEmpty() && !openedHere(r) && !arm(`open-file:${r.link}:${r.type === 'version' ? r.version : ''}`)) return;
        const got = await run('open_shared', { link: r.link, ...(r.type === 'version' ? { version: r.version } : {}) });
        if (!got) return;
        ui.toast(`Opened ${got.opened.name}, version ${got.opened.version}${got.opened.version < got.opened.newest ? ` (the newest is ${got.opened.newest})` : ''}.`);
        return close();
      }
      case 'import': {
        const got = await run('import', { format: 'corecad', link: r.link });
        if (!got) return;
        ui.toast(`${got.part?.name ?? 'The import'} came in as a linked import of version ${got.linked.version}: kept as the file has it. Unlink makes it the project's own.`);
        return close();
      }
      case 'form':
        form = { kind: arg };
        return draw();
      case 'form-cancel':
        form = null;
        return draw();
      case 'form-ok': {
        const name = value('fx-form-name'),
          kind = form?.kind;
        if (!name) return ui.toast('Give it a name.');
        let done;
        if (kind === 'new-folder') done = await run('add_shared_folder', { in: at.link, name });
        else if (kind === 'new-top') done = await run('add_shared_folder', { name });
        else if (kind === 'save-here') {
          done = await run('save_shared', { to: at.link, name });
          if (done) ui.toast(`Saved as ${done.saved.name}, version 1.`);
        } else if (kind === 'rename') done = await run('edit_shared', { link: r.link, name });
        if (!done) return;
        form = null;
        if (kind === 'new-top') ui.toast('The top folder is made. Its owner link is kept for you: links to give out are made from it.');
        return refresh(name);
      }
      case 'save-version': {
        const done = await run('save_shared', { to: at.link });
        if (!done) return;
        ui.toast(`Saved as version ${done.saved.version} of ${done.saved.name}.`);
        return refresh();
      }
      case 'bin':
      case 'restore': {
        if (!r || r.type === 'version' || r.type === 'place') return;
        const done = await run('edit_shared', { link: r.link, deleted: verb === 'bin' });
        if (!done) return;
        ui.toast(verb === 'bin' ? `${r.name} is in the bin: it is gone for good after 30 days, unless it is restored.` : `${r.name} is out of the bin.`);
        return refresh(r.name);
      }
      case 'bin-toggle':
        showBin = !showBin;
        return draw();
      case 'forget':
        if (!r || r.type !== 'place' || !arm('forget')) return;
        await share.forget(addressOf(r.link));
        sel = -1;
        return refresh();
      case 'make-link': {
        const target = r && r.type !== 'version' ? r.link : at.link,
          note = value('fx-note'),
          done = await run('share_link', { link: target, access: value('fx-access') || 'view', ...(note ? { note } : {}) });
        if (!done) return;
        made = done.link;
        details.delete(target);
        if (!r) await refresh();
        else draw();
        return;
      }
      case 'copy-made':
        return navigator.clipboard?.writeText(made).then(
          () => ui.toast('Link copied.'),
          () => ui.toast('Could not copy: select the link and copy it yourself.')
        );
      case 'unlink': {
        if (!arm(`unlink:${arg}`)) return;
        const target = r && r.type !== 'version' ? r.link : at.link,
          done = await run('remove_link', { link: target, id: arg });
        if (!done) return;
        ui.toast('The link is taken off: it opens nothing any more.');
        details.delete(target);
        return refresh().catch(() => go(null, 'stay'));
      }
      case 'sign-in':
        waiting = true;
        if (!share.signIn()) ui.toast('The browser did not open the window: allow pop-ups for this page, and try again.');
        return draw();
      case 'sign-out':
        share.signOut();
        return go(null, 'stay');
    }
  }

  // ------------------------------------------------------------------ the mouse and the keys
  function wire() {
    const el = root();
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-fx]');
      if (!b || b.disabled) {
        if (menu && !e.target.closest('.fx-menu')) ((menu = null), draw());
        return;
      }
      const [verb, arg] = b.dataset.fx.split(/:(.*)/s);
      // a double click opens: counted by the browser, since the row is drawn again after the first
      if (verb === 'row' && e.detail >= 2 && Number(arg) === sel && !e.target.closest('input')) return act('open');
      // on a touch screen: a tap chooses, a second tap on what is chosen opens it
      if (verb === 'row' && Number(arg) === sel && !menu) return matchMedia('(pointer: coarse)').matches && !e.target.closest('input') ? act('open') : undefined;
      act(verb, arg);
    });
    el.addEventListener('contextmenu', (e) => {
      const b = e.target.closest('[data-fx^="row:"]');
      if (!b) return;
      e.preventDefault();
      sel = Number(b.dataset.fx.slice(4));
      const box = el.getBoundingClientRect();
      menu = { x: e.clientX - box.left, y: e.clientY - box.top };
      draw();
    });
    el.addEventListener('input', (e) => {
      if (e.target.id !== 'fx-filter') return;
      filter = e.target.value;
      sel = -1;
      draw();
    });
    el.addEventListener('keydown', (e) => {
      const input = e.target.matches('input,select');
      const stop = () => (e.preventDefault(), e.stopPropagation());
      if (e.key === 'Escape') {
        if (menu || form || filter) {
          stop();
          menu = null;
          if (form) form = null;
          else if (filter && e.target.id === 'fx-filter') filter = '';
          draw();
        }
        return; // else the dialog closes
      }
      if (e.key === 'Enter') {
        stop();
        if (e.target.id === 'fx-form-name') return act('form-ok');
        if (e.target.id === 'fx-link') return act('go-link');
        if (e.target.id === 'fx-note') return act('make-link');
        if (!input && !e.target.matches('button')) return act('open');
        if (e.target.matches('button')) e.target.click();
        return;
      }
      if (input) return;
      const n = rows().length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        stop();
        if (n) sel = Math.max(0, Math.min(n - 1, sel + (e.key === 'ArrowDown' ? 1 : -1)));
        made = null;
        return draw();
      }
      if (e.key === 'Backspace') return stop(), act('up');
      if (e.key === 'Delete') return stop(), act('bin');
      if (e.key === 'F2' && chosen() && at?.access !== 'view') return stop(), act('form', 'rename');
    });
  }
  function handler(action) {
    if (action === 'cancel' || action === 'close') close();
  }
  function close() {
    menu = form = null;
    waiting = false;
    ui.closeModal();
  }
  // the sign-in came back, or the places changed: shown at once when open
  let loading = false;
  share.on(async () => {
    if (!open() || loading) return;
    if (share.signedIn()) waiting = false;
    loading = true;
    try {
      await loadHome();
    } finally {
      loading = false;
    }
    if (open()) draw();
  });

  return {
    /** Opens the explorer: at home, or at what a link opens. What is kept for the person is read afresh. */
    open: async (link) => {
      if (share.account()) await share.sync().catch(() => {});
      if (link) {
        if (!(await go(link))) await go(null, 'stay');
      } else await go(at?.link ?? null, 'stay');
    },
    redraw: () => open() && draw(),
  };
}
