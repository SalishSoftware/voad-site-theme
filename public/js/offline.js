// Offline copies (ROADMAP 1.29; public/sw.js). Only on a site built with voad({ offline: true }).
// Starts the service worker, and shows a bar when the page is a saved copy or the connection drops:
// "You're offline. This is a saved copy from Dec 17, 2:05 PM; it may be out of date."
(() => {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch(() => {});

  // Ask the browser not to clear the copies, only where it doesn't ask the visitor (an installed app).
  if (matchMedia('(display-mode: standalone)').matches) navigator.storage?.persist?.().catch(() => {});

  // A page with its own offline notice (the help requests board's copy, /offline/help-requests/).
  if (document.querySelector('[data-own-offline-bar]')) return;

  const saved = document.querySelector('meta[name="voad-saved"]')?.content;
  const when = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };

  const bar = document.createElement('div');
  bar.className = 'offline-bar';
  bar.setAttribute('role', 'status');
  bar.hidden = true;
  const box = document.createElement('div');
  box.className = 'container';
  bar.append(box);
  const anchor = document.getElementById('activation-banner');
  if (anchor) anchor.before(bar); else document.body.prepend(bar);

  const show = () => {
    const offline = !navigator.onLine;
    const parts = [];
    if (offline) parts.push('You’re offline.');
    if (saved) parts.push(`This is a saved copy from ${when(saved)}; it may be out of date.`);
    else if (offline) parts.push('Pages you opened before still work here; they may be out of date.');
    if (!saved && !offline) { bar.hidden = true; return; }
    if (saved && !offline) parts.unshift('The connection is slow or down.');
    box.textContent = parts.join(' ');
    if (saved && !offline) {
      const a = document.createElement('a');
      a.href = location.href;
      a.textContent = 'Load the latest';
      box.append(' ', a);
    }
    bar.hidden = false;
  };
  show();
  addEventListener('online', show);
  addEventListener('offline', show);
})();
