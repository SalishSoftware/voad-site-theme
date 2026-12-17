// The activation banner (Site tools > Activation banner; worker/activation.js): asks the Worker on each
// page, remembers the answer for a minute in this tab, and shows the bar above the header. An answer the offline copies
// kept (public/sw.js, header X-Voad-Saved) says how old it is; offline with no answer at all, the bar says the status is unknown,
// so a visitor never takes a missing bar to mean "not activated".
(() => {
  const bar = document.getElementById('activation-banner');
  if (!bar) return;
  const WORD = { monitoring: 'Monitoring', activated: 'Activated' };
  const when = (iso) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const show = (s, saved) => {
    if (!s || !(WORD[s.level] || s.level === 'unknown')) {
      if (!saved) { bar.hidden = true; return; }
      s = { level: 'none', message: 'Not activated.' }; // a saved "all clear" still shows its age
    }
    bar.className = `activation-banner ${WORD[s.level] ? s.level : 'unknown'}`;
    const box = document.createElement('div');
    box.className = 'container';
    const b = document.createElement('b');
    b.textContent = WORD[s.level] ? `${WORD[s.level]}: ` : 'Status: ';
    box.append(b, document.createTextNode(s.message));
    if (saved) {
      const age = document.createElement('span');
      age.className = 'as-of';
      age.textContent = ` (as of ${when(saved)}; may be out of date)`;
      box.append(age);
    }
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
    .then(async (r) => ({ s: r.ok ? await r.json() : null, saved: r.headers.get('X-Voad-Saved') }))
    .then(({ s, saved }) => {
      if (!saved) try { sessionStorage.setItem('activation', JSON.stringify({ at: Date.now(), s })); } catch { /* storage off */ }
      show(s, saved);
    })
    .catch(() => {
      if (navigator.onLine) return;
      show({ level: 'unknown', message: 'You’re offline, so we can’t check whether there is an activation right now.' });
    });
})();
