// CoreCAD's old address, in a browser that still keeps work there (src/moved-first.js sends every other one on).
// The page loads as it did, so that the tab connects a last time and brings in what the cloud did while it was
// away; but it is covered by one question: move the work to the new address.
//
// The move: a window at the new address (move.html) opens and shows what it is offered; the person says yes
// there; this tab gives up its old MCP address and has the relay delete the copy under it; the work goes over;
// and what the new address says it has kept is removed here, with the code and the sign-in, which do not go along.
import { HOME_URL, HOME_ORIGIN } from './origin.js';
import { collect, summary, snapshot, clear } from './move.js';

const READY_MS = 20000;

/**
 * @param {object} o
 * @param {() => string | null} o.projectText   the open project's text when storage does not have it (autosave failed), else null
 * @param {() => object} o.bridge                the bridge (src/api/bridge.js)
 * @param {(text: string) => string} o.esc
 * @param {(blob: Blob, name: string) => void} o.download
 */
export function moveAway({ projectText, bridge, esc, download }) {
  const work = () => {
    const unsaved = projectText();
    return unsaved === null ? collect(localStorage) : collect(localStorage, unsaved);
  };
  const cover = document.createElement('div');
  cover.id = 'moved';
  cover.innerHTML = '<section role="dialog" aria-modal="true" aria-labelledby="moved-head"><h1 id="moved-head"></h1><div id="moved-body" aria-live="polite"></div><div id="moved-actions"></div></section>';
  document.body.append(cover);
  for (const el of document.body.children) if (el !== cover) el.inert = true;
  const show = (head, body, actions = '') => {
    cover.querySelector('#moved-head').textContent = head;
    cover.querySelector('#moved-body').innerHTML = body;
    cover.querySelector('#moved-actions').innerHTML = actions;
    cover.querySelector('#moved-actions .primary')?.focus();
  };
  const HERE = esc(new URL(HOME_URL).host);
  const MOVE = '<button class="primary" data-moved="go" title="Opens a window at the new address, which asks you to say yes">Move my work</button>',
    KEEP = '<button data-moved="download" title="Download what this browser keeps here, as .corecad files">Download it instead</button>',
    BACK = '<button data-moved="back" title="Stop, and keep everything here as it is">Cancel</button>',
    OPEN = () => `<a class="primary" href="${esc(HOME_URL + location.search + location.hash)}" title="Open CoreCAD at its new address">Open CoreCAD</a>`;
  const agent = () => bridge.state.wanted;
  const signedIn = () => localStorage.getItem('corecad.signin.v1') !== null;

  let other = null, // the window at the new address
    hadAgent = false,
    copyLeft = '', // why the relay may still have a copy under the old address
    sent = null, // what storage held when it was sent, or downloaded: only that is removed
    downloaded = null,
    ready = 0,
    watch = 0,
    phase = ''; // '' | 'open' the other window asks | 'leaving' the cloud | 'choice' asked here | 'sent' | 'again' asked there once more
  const COPY_LEFT = 'The server may still keep a copy of your project under the old MCP address, with work your agent did there. When you have signed in under <b>Folders</b>, look under <b>Connect</b>, then <b>Your cloud copies</b>: download it if you need it, then delete it. Until then the old MCP address still works on that copy.';

  function ask(note = '') {
    hadAgent ||= agent();
    const s = summary(work()),
      n = s.places.length,
      has = [s.project !== null && `the project <b>${esc(s.project)}</b>`, s.copies && `${s.copies} earlier ${s.copies === 1 ? 'copy' : 'copies'}`, n && (n === 1 ? 'the link to a shared folder or file' : `the links to ${n} shared folders and files`)].filter(Boolean);
    show(
      'CoreCAD has a new address',
      `${note ? `<p class="moved-note" role="alert">${esc(note)}</p>` : ''}
      <p>CoreCAD now lives at <b>${HERE}</b>. Other sites share this old address, and could read what CoreCAD keeps here.</p>
      ${has.length ? `<p>This browser still keeps ${has.length > 1 ? has.slice(0, -1).join(', ') + ' and ' : ''}${has.at(-1)}. Move it, and go on where you were.</p>` : ''}
      ${hadAgent || signedIn() ? `<p>${[hadAgent && 'Your agent needs the new MCP address afterwards.', signedIn() && 'You sign in again under Folders.'].filter(Boolean).join(' ')}</p>` : ''}`,
      MOVE + (s.project !== null || s.copies ? KEEP : '')
    );
  }
  function stop(note) {
    clearTimeout(ready);
    clearInterval(watch);
    try {
      other?.postMessage({ corecadMove: 1, step: 'stopped' }, HOME_ORIGIN);
    } catch {
      /* it is closed */
    }
    other = null;
    phase = '';
    ask(note);
  }
  function go() {
    clearTimeout(ready);
    clearInterval(watch);
    other = window.open(HOME_URL + 'move.html', 'corecad-move', 'width=520,height=640');
    if (!other) return ask('The browser did not open the window. Allow pop-ups for this page, and try again.');
    other.focus(); // one that is open already is behind this one
    phase = 'open';
    sayYes();
    ready = setTimeout(() => stop('The new address does not answer. Your work is still here. Try again in a while.'), READY_MS);
    watch = setInterval(() => other?.closed && ['open', 'choice', 'again'].includes(phase) && stop('The window was closed. Your work is still here.'), 500);
  }
  function sayYes(why = '') {
    show('Say yes in the other window', `<p>${why}A window at <b>${HERE}</b> shows what it is about to keep. Choose <b>Bring it here</b> there. Nothing is removed here before it has arrived.</p>`, BACK);
  }
  async function handOver() {
    phase = 'leaving';
    show('Moving your work…', '<p>Keep both windows open for a moment.</p>');
    const to = other;
    // First the cloud: what it did while this tab was away comes in, and then no agent changes the project any more.
    copyLeft = await bridge.leave();
    if (to !== other || phase !== 'leaving') return;
    if (copyLeft) return choose();
    send();
  }
  /** The cloud's copy could not be brought in or deleted, or a command still runs. There may be newer work, so the
   *  person decides. `removing`: after a download, else on the way to the new address. */
  function choose(removing = false) {
    phase = removing ? '' : 'choice';
    if (!removing) other.postMessage({ corecadMove: 1, step: 'question' }, HOME_ORIGIN);
    const busy = copyLeft === 'busy',
      hopeless = ['signin', 'refused'].includes(copyLeft),
      why = { signin: 'the sign-in kept here is not valid any more', refused: 'the server refused', unsynced: 'its work could not be brought into this tab', later: 'its cloud is off just now' }[copyLeft] ?? 'it did not answer',
      go = removing ? ['removenow', 'Remove it anyway', 'Remove what is kept here'] : ['anyway', 'Move what is here', 'Move the project as it is here'];
    show(
      busy ? 'Your agent is still working' : 'The server may have newer work',
      busy
        ? '<p>The last command is not finished. Wait a moment and try again, or its result is not in what you have.</p>'
        : `<p>The server may keep a copy of your project, for your agent to work on while this tab is away. That copy could not be fetched: ${why}. If your agent worked on it, that work is not in ${removing ? 'the files you downloaded' : 'the project here'}.</p>
      <p>You can ${removing ? 'remove' : 'move'} what is here now and get the copy afterwards, at the new address. The copy stays on the server until you delete it.</p>`,
      `<button data-moved="${removing ? 'remove' : 'again'}" class="${hopeless ? '' : 'primary'}" title="Ask the server for its copy once more">Try again</button><button data-moved="${go[0]}" class="${hopeless ? 'primary' : ''}" title="${go[2]}. The server's copy stays where it is">${go[1]}</button>${BACK}`
    );
  }
  function send() {
    phase = 'sent';
    show('Moving your work…', '<p>Keep both windows open for a moment.</p>');
    copyLeft = bridge.state.forgetting ? copyLeft || 'offline' : '';
    sent = snapshot(localStorage);
    other.postMessage({ corecadMove: 1, step: 'work', work: work() }, HOME_ORIGIN);
    ready = setTimeout(() => stop('The new address did not say that it has your work, so it is still here. Try again.'), READY_MS);
  }
  function arrived(took) {
    clearTimeout(ready);
    clearInterval(watch);
    const was = { agent: hadAgent, signedIn: signedIn() },
      changed = clear(localStorage, took, sent);
    other = null;
    phase = '';
    const left = took.problems.length > 0,
      next = [
        was.agent && `Choose <b>Connect</b>, then <b>Copy address</b>, and give your agent the new address in place of the old one${copyLeft ? '' : ', which no longer works'}.`,
        was.signedIn && 'Choose <b>Folders</b>, then <b>Sign in</b>.',
        copyLeft && COPY_LEFT,
        took.beside && 'Another project was open there already, and still is. The one from here is kept under <b>Connect</b>, to download.',
      ].filter(Boolean);
    show(
      left || changed ? 'Not everything came along' : 'Your work is at the new address',
      `${left ? `<p class="moved-note" role="alert">${took.problems.map(esc).join('<br>')}</p><p>It is still kept here. Download it.</p>` : ''}${changed ? '<p class="moved-note" role="alert">Something was saved here while your work moved, so that is still kept here. Move it too.</p>' : ''}${next.length ? `<p>What is left to do at the new address:</p><ol>${next.map((t) => `<li>${t}</li>`).join('')}</ol>` : ''}`,
      `${changed ? MOVE : OPEN()}${left ? KEEP : ''}`
    );
  }
  window.addEventListener('message', (e) => {
    if (!other || e.origin !== HOME_ORIGIN || e.source !== other || e.data?.corecadMove !== 1) return;
    const { step } = e.data;
    if (step === 'ready' && ['open', 'choice', 'again'].includes(phase)) {
      clearTimeout(ready);
      phase = 'open';
      sayYes();
      other.postMessage({ corecadMove: 1, step: 'offer', ...summary(work()) }, HOME_ORIGIN);
    } else if (step === 'yes' && phase === 'open') handOver();
    else if (step === 'yes' && phase === 'again') {
      phase = 'sent';
      show('Moving your work…', '<p>Keep both windows open for a moment.</p>');
      ready = setTimeout(() => stop('The new address did not say that it has your work, so it is still here. Try again.'), READY_MS);
    } else if (step === 'again' && phase === 'sent') {
      clearTimeout(ready);
      phase = 'again';
      sayYes('Your work changed since you said yes. ');
    } else if (step === 'no') stop('');
    else if (step === 'took' && phase === 'sent' && e.data.took) arrived(e.data.took);
  });
  async function save() {
    const w = work(),
      before = snapshot(localStorage);
    let n = 0;
    if (w.project !== null) download(new Blob([w.project], { type: 'application/json' }), 'CoreCAD project.corecad');
    const { gunzipText } = await import('./core/pack.js');
    for (const packed of Object.values(w.copies)) download(new Blob([await gunzipText(packed).catch(() => packed)], { type: 'application/json' }), `CoreCAD earlier copy ${++n}.corecad`);
    sent = before;
    downloaded = w.project;
    const files = n + (w.project !== null);
    show(
      'Look in your downloads',
      `<p>${files === 1 ? 'One file was' : `${files} files were`} downloaded. Open ${files === 1 ? 'it' : 'them'} at <b>${HERE}</b> with <b>Open</b>.</p>
      <p>Your work is also still kept here, where other sites could read it. When you have the ${files === 1 ? 'file' : 'files'}, remove it from here. That also removes the sign-in and the address your agent used.${w.places.length ? ' The links to shared folders are not in the files, and are removed too. Your account has those you added while signed in.' : ''}</p>`,
      `<button class="primary" data-moved="remove" title="Remove from this browser what CoreCAD keeps at this old address. The downloaded files stay">Remove it from here</button>${BACK}`
    );
  }
  async function remove(now = false) {
    show('Removing…', '<p>Keep this page open for a moment.</p>');
    if (!now) {
      copyLeft = await bridge.leave();
      if (copyLeft && work().project === downloaded) return choose(true);
    }
    copyLeft = bridge.state.forgetting ? copyLeft || 'offline' : '';
    const took = { project: true, places: true, copies: Object.keys(collect(localStorage).copies) };
    if (work().project !== downloaded || clear(localStorage, took, sent)) return ask('Something was saved here since you downloaded it, so that is still kept here. Move it, or download it again.');
    show('Nothing is kept here any more', `<p>Your work is in the files you downloaded.</p>${copyLeft ? `<p>${COPY_LEFT}</p>` : ''}`, OPEN());
  }
  cover.addEventListener('click', (e) => {
    const what = e.target.closest('[data-moved]')?.dataset.moved;
    if (what === 'go') go();
    else if (what === 'again') handOver();
    else if (what === 'anyway') send();
    else if (what === 'remove') remove();
    else if (what === 'removenow') remove(true);
    else if (what === 'back') {
      other?.close();
      stop('');
    } else if (what === 'download') save();
  });
  ask();
}
