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

// Phone menu: the Menu button opens and closes the nav; Escape closes it and returns focus.
// The site works without JavaScript except for this button.
(function () {
  var btn = document.querySelector('.nav-toggle');
  var nav = document.getElementById('site-nav');
  if (!btn || !nav) return;
  btn.addEventListener('click', function () {
    var open = nav.classList.toggle('open');
    btn.setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && nav.classList.contains('open')) {
      nav.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
      btn.focus();
    }
  });
})();
