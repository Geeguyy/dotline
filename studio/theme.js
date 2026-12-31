// Sets light or dark before the page is drawn, so it never flashes the wrong one. The choice is kept with the preview's state.
(function () {
  var theme = null;
  // the newest stored version of the preview's state holds the choice
  try {
    var keys = Object.keys(localStorage).filter(function (k) { return k.indexOf('touchstone.studio-preview.v') === 0; });
    keys.sort(function (a, b) { return Number(b.split('.v')[1]) - Number(a.split('.v')[1]); });
    if (keys[0]) theme = JSON.parse(localStorage.getItem(keys[0])).ui.theme;
  } catch (e) { /* first visit */ }
  if (!theme) theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', theme);
})();
