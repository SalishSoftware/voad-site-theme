// The activation banner (Site tools > Activation banner; worker/activation.js): asks the Worker on each
// page, remembers the answer for a minute in this tab, and shows the bar above the header.
(() => {
  const bar = document.getElementById('activation-banner');
  if (!bar) return;
  const WORD = { monitoring: 'Monitoring', activated: 'Activated' };
  const show = (s) => {
    if (!s || !WORD[s.level]) { bar.hidden = true; return; }
    bar.className = `activation-banner ${s.level}`;
    const box = document.createElement('div');
    box.className = 'container';
    const b = document.createElement('b');
    b.textContent = `${WORD[s.level]}: `;
    box.append(b, document.createTextNode(s.message));
    if (s.link) {
      const a = document.createElement('a');
      a.href = s.link;
      a.textContent = 'Latest updates';
      if (a.host !== location.host) { a.target = '_blank'; a.rel = 'noopener'; } // another website: new tab
      box.append(' ', a);
    }
    bar.replaceChildren(box);
    bar.hidden = false;
  };
  try {
    const kept = JSON.parse(sessionStorage.getItem('activation') || 'null');
    if (kept && Date.now() - kept.at < 60000) return show(kept.s);
  } catch { /* storage off */ }
  fetch('/api/activation', { headers: { Accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : null))
    .then((s) => {
      try { sessionStorage.setItem('activation', JSON.stringify({ at: Date.now(), s })); } catch { /* storage off */ }
      show(s);
    })
    .catch(() => {});
})();
