// Loaded as a file, not inline, because the site's Content-Security-Policy blocks inline scripts.

// Turn protected email addresses back into links. The page holds them reversed and base64-encoded
// in <span class="protect" data-k="…" data-kind="email|phone">, so simple scrapers don't find them
// (protectContacts in src/lib/content.ts makes them).
document.querySelectorAll('.protect[data-k]').forEach(function (el) {
  var value = decodeURIComponent(escape(atob(el.dataset.k))).split('').reverse().join('');
  var a = document.createElement('a');
  a.href = (el.dataset.kind === 'phone' ? 'tel:' + value.replace(/[^\d+]/g, '') : 'mailto:' + value);
  a.textContent = value;
  el.replaceWith(a);
});

// The header: it hides on the way down and returns on the way up; its panels close on Escape, on a click outside,
// and when another one opens. Everything in it opens without JavaScript.
(function () {
  var head = document.querySelector('.site-header.mh');
  if (!head) return;
  var tops = function () { return [].slice.call(head.querySelectorAll('.mh-drop, .mh-menu, .mh-acct, .mh-desk .lang-menu')); };
  var last = 0;
  addEventListener('scroll', function () {
    var y = Math.max(0, scrollY);
    if (Math.abs(y - last) < 7) return;
    var busy = head.contains(document.activeElement) || tops().some(function (d) { return d.open; });
    head.classList.toggle('away', y > last && y > 160 && !busy);
    last = y;
  }, { passive: true });
  head.addEventListener('focusin', function () { head.classList.remove('away'); });
  // "toggle" doesn't bubble, so it is caught on the way down.
  head.addEventListener('toggle', function (e) {
    var all = tops();
    if (e.target.open && all.indexOf(e.target) >= 0) all.forEach(function (d) { if (d !== e.target) d.open = false; });
  }, true);
  document.addEventListener('click', function (e) { tops().forEach(function (d) { if (d.open && !d.contains(e.target)) d.open = false; }); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    tops().forEach(function (d) { if (d.open) { d.open = false; d.querySelector('summary').focus(); } });
  });
})();

// The notice across the top can be closed; it stays closed until its words change or the tab is closed.
(function () {
  var bar = document.querySelector('.alert-bar');
  var btn = bar && bar.querySelector('.alert-close');
  if (!btn) return;
  var KEY = 'notice-closed', words = bar.querySelector('.alert-text').textContent.trim();
  try { if (sessionStorage.getItem(KEY) === words) bar.hidden = true; } catch (e) { /* storage off */ }
  btn.hidden = false;
  btn.addEventListener('click', function () {
    bar.hidden = true;
    try { sessionStorage.setItem(KEY, words); } catch (e) { /* storage off: it comes back on the next page */ }
  });
})();

// Guided tours (0.39.0): an address with ?tour=<name> (from Site tools > Help) loads the tour code, which lives with Site tools.
if (/[?&]tour(=|&|$)/.test(location.search)) {
  var tourScript = document.createElement('script');
  tourScript.src = '/admin/tour.js';
  document.head.appendChild(tourScript);
}
