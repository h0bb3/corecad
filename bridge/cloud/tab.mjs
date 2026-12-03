// A cloud tab: CoreCAD's own store, kernel and commands (src/), run in Node for an agent while the
// person's tab is away (closed, asleep, in the background on a phone). What needs the person or a
// screen (what they clicked, a picture, a download, shared folders) is answered as such.
import './env.mjs';
import { readFileSync } from 'node:fs';

const src = (p) => import(new URL(`../../src/${p}`, import.meta.url).href);
const [{ createStore }, { createCommands }, { featureById }, { partById }, { parse, serialize }, { gzipText, gunzipText }, { toContent }, { BUILD }] = await Promise.all(
  ['store.js', 'api/commands.js', 'doc/model.js', 'doc/parts.js', 'doc/schema.js', 'core/pack.js', 'api/bridge.js', 'version.js'].map(src)
);

// The kernel here must be the one the page loads: the versions in src/kernel/occ.js and the packages installed.
const occ = readFileSync(new URL('../../src/kernel/occ.js', import.meta.url), 'utf8');
for (const name of ['replicad', 'replicad-opencascadejs']) {
  const wanted = new RegExp(`/npm/${name}@([\\d.]+)/`).exec(occ)?.[1],
    has = JSON.parse(readFileSync(new URL(`../node_modules/${name}/package.json`, import.meta.url), 'utf8')).version;
  if (wanted !== has) throw Error(`${name} ${has} is installed, the page loads ${wanted}: npm install in bridge/.`);
}

export const AWAY =
  "The CoreCAD tab is away (closed, asleep or in the background), so this ran in the cloud tab, where nobody looks or clicks: there are no screenshots, no selection and no downloads here. The person gets the work when they open the tab again; what needs the tab can be done then.";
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
export async function createCloudTab(packed) {
  const store = createStore();
  await settled(store);
  if (store.state.error) throw Error(store.state.error);
  if (packed) {
    store.open(parse(await gunzipText(packed)));
    await settled(store);
  }
  let selectedPart = null,
    selectedFeature = null,
    section = null,
    xray = false;
  const d = () => store.state.doc;
  function homePart() {
    const p = partById(d(), selectedPart);
    if (p?.group) return null;
    if (p && !p.link) return p.id;
    return [...d().parts].reverse().find((x) => !x.link && !x.group)?.id ?? null;
  }
  const api = createCommands({
    store,
    view: { fit() {}, standard() {}, select() {}, hover() {}, dirty() {}, snapshot: away },
    editing: () => false,
    currentPart: () => (partById(d(), selectedPart) ? selectedPart : homePart()),
    chosen: () => ({ selected: [], pointed: null, part: partById(d(), selectedPart) ? selectedPart : null, feature: selectedFeature }),
    looking: () => ({ camera: { view: 'isometric', towards: [-0.577, -0.577, -0.577], up: [0, 0, 1], projection: 'perspective' }, section, xray }),
    setSection: (s) => (section = s ?? null),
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
    download: away,
    filename: (x) => x.meta.name,
  });
  return {
    build: BUILD,
    doc: d,
    /** Runs a command; answers as the page's bridge does (an MCP result), with `doc` (packed) when the project changed. */
    async run(name, args) {
      const before = d();
      const answer = api.tools.some((t) => t.name === name) ? await api.run(name, args) : { ok: false, error: `"${name}" needs the CoreCAD tab. ${AWAY}` };
      await settled(store);
      const out = toContent(answer);
      if (d() !== before) out.doc = await gzipText(serialize(d()));
      return out;
    },
  };
}
