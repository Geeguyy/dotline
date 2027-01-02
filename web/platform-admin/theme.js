// Sets light or dark before the page is drawn, so it never flashes the wrong one.
(function () {
  var t = null; try { t = localStorage.getItem('dotline.platform-admin.theme') || localStorage.getItem('touchstone.platform-admin.theme'); } catch (e) { /* storage is off */ }
  if (t !== 'light' && t !== 'dark') t = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
})();
