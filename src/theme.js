// Light or dark. The page follows the device until the person chooses; the choice is kept in this browser,
// for every page of CoreCAD. The style sheets hold both colours of each pair as light-dark(light, dark)
// (tools/pair_colours.py makes the dark one); what is drawn by script asks shade() while it draws.

const KEY = 'corecad.theme';
/** False in a browser that does not know light-dark(): theme-first.js gives it the light colours, and it stays light. */
export const HAS_DARK = !!globalThis.CSS?.supports?.('color', 'light-dark(#000, #fff)');
const device = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
const listeners = new Set();

function kept() {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'dark' || t === 'light' ? t : null;
  } catch {
    return null;
  }
}
const ofDevice = () => (device?.matches ? 'dark' : 'light');
let choice = kept(), // 'light', 'dark', or null: as the device
  dark = false;

function settle() {
  dark = HAS_DARK && (choice ?? ofDevice()) === 'dark';
  const root = globalThis.document?.documentElement;
  if (root) {
    root.style.colorScheme = HAS_DARK ? choice ?? 'light dark' : 'light';
    // the browser's own bar round the page
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1b2121' : '#eef3f2');
  }
  for (const f of listeners) f(dark);
}

export const isDark = () => dark;
/** One of a pair of colours, for what a script draws: ask while drawing, so that it follows a change. */
export const shade = (light, darker) => (dark ? darker : light);
/** Calls `f(dark)` each time the theme changes: what is drawn by script is to be drawn again. */
export function onTheme(f) {
  listeners.add(f);
}
/** To the other theme. A choice that is the device's own is not kept: the page then follows the device again. */
export function toggleTheme() {
  const next = dark ? 'light' : 'dark';
  choice = next === ofDevice() ? null : next;
  try {
    if (choice) localStorage.setItem(KEY, choice);
    else localStorage.removeItem(KEY);
  } catch {
    /* it is only remembered when it can be */
  }
  settle();
  return next;
}

device?.addEventListener('change', settle);
globalThis.addEventListener?.('storage', (e) => {
  if (e.key !== KEY) return; // chosen in another tab
  choice = kept();
  settle();
});
settle();
