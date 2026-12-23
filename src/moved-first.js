// A plain script in the head, before anything else runs. It does something only at CoreCAD's old address
// (src/origin.js): a browser with no work there goes straight on to the new address, with the rest of the
// address it came by (a link to a shared folder stands after the #). One that still has work stays, and
// src/moved.js offers to move it. The page that watches a tab (view.html) has nothing to move.
(function () {
  if (location.origin !== 'https://h0bb3.github.io') return;
  var view = /\/view\.html$/.test(location.pathname),
    test = /[?&]test\b/.test(location.search), // the tests' own storage: nothing of the person's is touched
    work = false;
  try {
    var something = function (key) {
      var v = localStorage.getItem(key);
      return v !== null && v !== '[]' && v !== 'null';
    };
    work =
      !view &&
      !test &&
      (['autosave.v1', 'shared.places.v1', 'shared.opened.v1', 'signin.v1', 'bridge.on', 'bridge.kept', 'bridge.forget'].some(function (k) {
        return something('corecad.' + k);
      }) ||
        Object.keys(localStorage).some(function (k) {
          return /^corecad\.autosave\.v1\.conflict\.[a-f0-9]{64}$/.test(k);
        }));
    // The code of the tab that was watched, and one of a tab that never did anything: keys, and of no more use here.
    localStorage.removeItem('corecad.view.code');
    if (!work && !view && !test) {
      localStorage.removeItem('corecad.bridge.code');
      localStorage.removeItem('corecad.signin.state');
    }
  } catch (e) {
    /* a browser that keeps nothing has nothing to move */
  }
  if (work) return;
  location.replace('https://corecad.vibedit.app/' + (view ? 'view.html' : '') + location.search + location.hash);
  // Until the browser has gone there, the rest of this page neither shows nor runs (it would make a new code).
  document.documentElement.style.display = 'none';
  var none = document.createElement('meta');
  none.httpEquiv = 'Content-Security-Policy';
  none.content = "script-src 'none'";
  document.head.appendChild(none);
})();
