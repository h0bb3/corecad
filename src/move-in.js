// move.html, at CoreCAD's own address: takes in the work a browser kept at the old one (src/moved.js opened
// this window). It listens to that window and that origin only, shows what it is offered by name, and keeps
// nothing before the person says yes here: any site at the old address could open this page and offer something.
import { OLD_ORIGIN } from './origin.js';
import { receive, summary } from './move.js';

const id = (x) => document.getElementById(x),
  from = window.opener;
const say = (head, text) => {
  id('head').textContent = head;
  id('say').textContent = text;
};
const post = (m) => from.postMessage({ corecadMove: 1, ...m }, OLD_ORIGIN);
let agreed = false,
  done = false,
  shown = '', // what the person was shown, and says yes to
  held = null, // work that came but is not what was shown: it waits for a yes of its own
  soon = 0;

const same = ({ project, copies, places, opened }) => JSON.stringify([project, copies, places, opened]);
/** The button works a moment after the offer is shown and the window is the one in use: not under a click that
 *  was meant for something else. */
function arm() {
  clearTimeout(soon);
  id('yes').disabled = true;
  if (document.hasFocus()) soon = setTimeout(() => (id('yes').disabled = agreed), 700);
}
window.addEventListener('focus', arm);
window.addEventListener('blur', arm);

function offer(what, again = false) {
  const { project, copies = 0, places = [], opened } = what;
  shown = same(what);
  const lines = [];
  if (typeof project === 'string') lines.push(`The project “${project.slice(0, 200)}”`);
  if (Number(copies) > 0) lines.push(`${Number(copies)} earlier ${Number(copies) === 1 ? 'copy' : 'copies'} of a project`);
  if (Array.isArray(places)) for (const p of places.slice(0, 500)) lines.push(`Shared: ${String(p).slice(0, 200)}`);
  if (typeof opened === 'string') lines.push(`The project is saved to the shared file “${opened.slice(0, 200)}”`);
  say(again ? 'It changed: bring this here?' : 'Bring your work here?', lines.length ? 'If you say yes, CoreCAD will keep this in this browser, at its new address:' : 'There is no project to bring, only your settings.');
  id('what').replaceChildren(
    ...lines.map((t) => {
      const li = document.createElement('li');
      li.textContent = t;
      return li;
    })
  );
  id('what').hidden = !lines.length;
  id('warn').hidden = id('choice').hidden = false;
  arm();
}
async function keep(work) {
  done = true;
  const took = await receive(localStorage, work);
  post({ step: 'took', took });
  if (took.problems.length) return say('Not everything came along', took.problems.join(' ') + ' It is still kept at the old address: the other window says what to do.');
  say('Your work is here', 'Go on in the other window. This one closes by itself; if it does not, close it.');
  setTimeout(() => window.close(), 800);
}
id('yes').onclick = () => {
  agreed = true;
  id('choice').hidden = id('warn').hidden = true;
  say('Bringing your work…', 'Keep both windows open for a moment.');
  post({ step: 'yes' });
  if (held) keep(held);
};
id('no').onclick = () => {
  post({ step: 'no' });
  window.close();
};
window.addEventListener('message', (e) => {
  if (e.origin !== OLD_ORIGIN || e.source !== from || e.data?.corecadMove !== 1) return;
  if (e.data.step === 'offer' && !agreed && !held) offer(e.data);
  else if (e.data.step === 'question' && agreed && !done) say('One question', 'The other window asks you something. Answer there.');
  else if (e.data.step === 'stopped' && !done) {
    agreed = false;
    held = null;
    id('what').hidden = id('warn').hidden = id('choice').hidden = true;
    say('Nothing was moved', 'The other window says why. You can close this one.');
  } else if (e.data.step === 'work' && agreed && !done && !held) {
    const { work } = e.data,
      is = summary(work);
    if (same(is) === shown) return keep(work);
    // The cloud's work may have changed the name or added a copy on the way. A page that is not CoreCAD may also
    // offer one thing and send another. Either way the person is shown what really came.
    agreed = false;
    held = work;
    post({ step: 'again' });
    offer(is, true);
  }
});
if (from) post({ step: 'ready' });
else {
  say('Nothing to bring', 'This page takes in work from CoreCAD’s old address. Open that address in this browser, and choose Move my work. ');
  const a = document.createElement('a');
  a.href = './';
  a.textContent = 'Open CoreCAD';
  id('say').append(a);
}
