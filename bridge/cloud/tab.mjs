// A cloud tab: CoreCAD's own store, kernel and commands (src/), run in Node for an agent while the
// person's tab is away (closed, asleep, in the background on a phone).
import './env.mjs';
import { createShareClient } from '../../src/share/client.js';
import { SHARE_TOOLS } from '../../src/api/shared.js';
import { readFileSync } from 'node:fs';

const src = (p) => import(new URL(`../../src/${p}`, import.meta.url).href);
const [{ createStore }, { createCommands }, { featureById }, { partById, sceneOf }, { resolveSection }, { parse, serialize }, { gzipText, gunzipText }, { toContent }, { BUILD }] = await Promise.all(
  ['store.js', 'api/commands.js', 'doc/model.js', 'doc/parts.js', 'view/section.js', 'doc/schema.js', 'core/pack.js', 'api/bridge.js', 'version.js'].map(src)
);

// The kernel here must be the one the page loads: the versions in src/kernel/occ.js and the packages installed.
const occ = readFileSync(new URL('../../src/kernel/occ.js', import.meta.url), 'utf8');
for (const name of ['replicad', 'replicad-opencascadejs']) {
  const wanted = new RegExp(`/npm/${name}@([\\d.]+)/`).exec(occ)?.[1],
    has = JSON.parse(readFileSync(new URL(`../node_modules/${name}/package.json`, import.meta.url), 'utf8')).version;
  if (wanted !== has) throw Error(`${name} ${has} is installed, the page loads ${wanted}: npm install in bridge/.`);
}

export const AWAY =
  "The CoreCAD tab is away (closed, asleep or in the background), so this ran in the cloud tab, where there is no live selection. The person gets the work when they open the tab again; what needs the tab can be done then.";
const away = () => {
  throw Error(AWAY);
};

function settled(store) {
  return new Promise((resolve) => {
    const check = () => (!store.state.busy && (store.state.kernelReady || store.state.error) ? resolve() : setTimeout(check, 20));
    check();
  });
}

/** A cloud tab with the project `packed` (gzipped, base64, as the page sends it) open in it. */
export async function createCloudTab(packed, context = {}, send) {
  const store = createStore();
  await settled(store);
  if (store.state.error) throw Error(store.state.error);
  if (packed) {
    store.open(parse(await gunzipText(packed)));
    await settled(store);
  }
  let selectedPart = null,
    selectedFeature = null,
    section = context.scene?.section ?? null,
    xray = context.scene?.xray ?? false,
    opened = context.opened,
    file;
  const scene = context.scene ?? {};
  const share = {
    page: 'https://corecad.vibedit.app/',
    client: createShareClient({ base: '', fetch: send }),
    opened: () => opened?.docId === d().meta.id ? opened : null,
    setOpened: ({ id, version, base, docId }) => { opened = { id, version, base, docId }; },
    places: () => [],
  };
  const d = () => store.state.doc;
  const sectionSolids = () => sceneOf(d(), store.state.build?.bodies ?? [], new Map(Object.entries(store.state.build?.used ?? {})));
  function homePart() {
    const p = partById(d(), selectedPart);
    if (p?.group) return null;
    if (p && !p.link) return p.id;
    return [...d().parts].reverse().find((x) => !x.link && !x.group)?.id ?? null;
  }
  const api = createCommands({
    store,
    share,
    view: { fit() {}, standard(name) { scene.view = name; }, select() {}, hover() {}, dirty() {}, snapshot: away },
    editing: () => false,
    currentPart: () => (partById(d(), selectedPart) ? selectedPart : homePart()),
    chosen: () => ({ selected: [], pointed: null, part: partById(d(), selectedPart) ? selectedPart : null, feature: selectedFeature }),
    looking: () => ({ camera: { view: 'isometric', towards: [-0.577, -0.577, -0.577], up: [0, 0, 1], projection: 'perspective' }, section, xray }),
    sectionSolids,
    setSection: (s) => (section = s ? resolveSection(s, sectionSolids()) : null),
    setXray: (on) => (xray = !!on),
    showDimensions: () => false,
    homePart,
    build: BUILD,
    newest: () => null,
    checkUpdate: async () => null,
    reload: away,
    cancelEdit: () => {},
    ready: () => {},
    shown: (fid, pid = null) => {
      selectedFeature = fid;
      selectedPart = featureById(d(), fid)?.part ?? pid ?? (partById(d(), selectedPart) ? selectedPart : null);
    },
    download: (blob) => { file = blob; },
    filename: (x) => x.meta.name,
  });
  return {
    build: BUILD,
    doc: d,
    /** Runs a command; answers as the page's bridge does (an MCP result), with `doc` (packed) when the project changed. */
    async run(name, args) {
      const before = d(), lastOpened = opened;
      if (name === 'get_selection') return toContent({ ok: true, result: { tab: 'away', selection: null, message: 'No browser tab is connected. There is no live selection.' } });
      if (name === 'list_shared' && args.link === undefined)
        return toContent({ ok: true, result: { open_project: share.opened(), message: 'Supply a shared link to list its contents. Browser and account links stay in the tab.' } });
      if ((SHARE_TOOLS.some((t) => t.name === name) && !['list_shared', 'save_shared'].includes(name)) || (name === 'import' && args.link))
        return toContent({ ok: false, error: 'This sharing command needs the CoreCAD tab.' });
      file = null;
      const answer = api.tools.some((t) => t.name === name) ? await api.run(name, args) : { ok: false, error: 'This tool needs the CoreCAD tab.' };
      await settled(store);
      const out = toContent(answer);
      if (answer.ok && file) {
        const blob = file;
        file = null;
        if (blob.size > 32 * 1048576) throw Error('A cloud export can be at most 32 MiB.');
        return { file: Buffer.from(await blob.arrayBuffer()).toString('base64'), metadata: answer.result };
      }
      if (answer.ok && ['set_view', 'set_section', 'set_xray'].includes(name)) out.scene = { ...scene, section, xray };
      if (opened !== lastOpened) out.opened = opened;
      if (d() !== before) {
        out.doc = await gzipText(serialize(d()));
        out.name = String(d().meta?.name ?? ''); // for the owner's list (relay 0.6.1)
      }
      return out;
    },
  };
}
