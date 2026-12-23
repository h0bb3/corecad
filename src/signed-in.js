// vibedit.app sends a sign-in to signed-in.html (#state=…&token=…&expires=…&name=…), in the window CoreCAD
// opened for it. It is kept in this browser for the CoreCAD tab, which hears of it (a storage event), and
// only when the state is the one that tab made: a sign-in nobody here asked for is not taken.
// The token reaches the CoreCAD store and nothing else of the account (vibedit.app, /CoreCAD/signin).
(function () {
  var q = new URLSearchParams(location.hash.slice(1)),
    head = document.getElementById('head'),
    say = document.getElementById('say');
  history.replaceState(null, '', location.pathname);
  var asked = null;
  try {
    asked = JSON.parse(localStorage.getItem('corecad.signin.state'));
  } catch (e) {
    /* then nobody asked */
  }
  var token = q.get('token') || '',
    expires = q.get('expires') || '',
    state = q.get('state') || '';
  var fresh = asked && asked.state && asked.made > Date.now() - 30 * 60000;
  var keyOk = asked && /^corecad\.signin\.v1(\.test|\.dev)*$/.test(asked.key || '');
  if (!fresh || !keyOk || state !== asked.state || !/^[A-Za-z0-9_.-]{20,2048}$/.test(token) || !(Date.parse(expires) > Date.now())) {
    head.textContent = 'Not signed in';
    say.innerHTML = 'This sign-in was not asked for here, or it is too old. Choose <b>Sign in</b> under Folders in CoreCAD again. <a href="./">Open CoreCAD</a>';
    return;
  }
  localStorage.setItem(asked.key, JSON.stringify({ token: token, expires: expires, name: (q.get('name') || '').slice(0, 120) }));
  localStorage.removeItem('corecad.signin.state');
  head.textContent = 'Signed in';
  say.innerHTML = 'CoreCAD has your folders now. This window closes by itself; if it does not, close it. <a href="./">Open CoreCAD</a>';
  setTimeout(function () {
    window.close();
  }, 600);
})();
