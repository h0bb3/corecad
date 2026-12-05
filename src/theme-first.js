// A plain script in the head, after the styles, so that it runs before the page is first drawn.
// It says which colour of each pair the page shows: the theme the person chose (src/theme.js keeps it),
// or else the device's. A browser that does not know light-dark() would drop every colour: it gets the
// styles again with the light colour of each pair, and stays light.
(function () {
  var root = document.documentElement;
  if (window.CSS && CSS.supports && CSS.supports('color', 'light-dark(#000, #fff)')) {
    var t = null;
    try {
      t = localStorage.getItem('corecad.theme');
    } catch (e) {
      /* then it follows the device */
    }
    root.style.colorScheme = t === 'dark' || t === 'light' ? t : 'light dark';
    return;
  }
  var light = function (css) {
    return css.replace(/light-dark\(\s*([^,()]+?)\s*,[^()]*\)/g, '$1');
  };
  root.style.colorScheme = 'light';
  document.querySelectorAll('style').forEach(function (s) {
    s.textContent = light(s.textContent);
  });
  document.querySelectorAll('link[rel="stylesheet"]').forEach(function (l) {
    if (new URL(l.href).origin !== location.origin) return;
    fetch(l.href)
      .then(function (r) {
        return r.text();
      })
      .then(function (css) {
        var s = document.createElement('style');
        s.textContent = light(css);
        l.after(s);
      });
  });
})();
