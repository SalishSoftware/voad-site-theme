// The "Proposed" stamp (voad({ proposed })): the X closes it, and it stays closed on every page until the tab is closed.
// The bar at the top, with the link to the real site, always stays.
(function () {
  var stamp = document.getElementById('proposed-stamp'), KEY = 'proposed-closed';
  if (!stamp) return;
  try { if (sessionStorage.getItem(KEY)) stamp.hidden = true; } catch (e) { /* storage off: the stamp comes back on each page */ }
  document.getElementById('proposed-close').addEventListener('click', function () {
    stamp.hidden = true;
    try { sessionStorage.setItem(KEY, '1'); } catch (e) { /* as above */ }
    var main = document.getElementById('main');
    if (main) { main.tabIndex = -1; main.focus({ preventScroll: true }); main.style.outline = 'none'; }
  });
})();
