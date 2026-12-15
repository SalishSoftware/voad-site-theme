// Light/dark switch. theme-init.js (in <head>) has already set <html data-theme> from the saved choice or the device.
// The button saves the visitor's choice in localStorage ("theme"); without a saved choice the page follows the device live.
(function () {
  var root = document.documentElement;
  var btn = document.querySelector('.theme-toggle');
  if (!btn) return;
  var mq = matchMedia('(prefers-color-scheme: dark)');
  function saved() { try { var t = localStorage.getItem('theme'); return t === 'light' || t === 'dark' ? t : null; } catch (e) { return null; } }
  function show(t) {
    root.dataset.theme = t;
    btn.setAttribute('aria-pressed', t === 'dark' ? 'true' : 'false');
    btn.title = t === 'dark' ? 'Dark mode is on. Switch to light.' : 'Switch to dark mode';
  }
  show(root.dataset.theme === 'dark' ? 'dark' : 'light');
  btn.addEventListener('click', function () {
    var next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('theme', next); } catch (e) {}
    show(next);
  });
  var follow = function () { if (!saved()) show(mq.matches ? 'dark' : 'light'); };
  if (mq.addEventListener) mq.addEventListener('change', follow); else if (mq.addListener) mq.addListener(follow);
  // Another tab changed the choice.
  addEventListener('storage', function (e) { if (e.key === 'theme') show(saved() || (mq.matches ? 'dark' : 'light')); });
})();
