// The site's own forms (theme SiteForm.astro): send without leaving the page, then show the thank-you text.
// Without this script the form still posts, and the Worker brings the visitor back with ?sent=<id>.
(() => {
  const showThanks = (wrap) => {
    const form = wrap.querySelector('form');
    const thanks = wrap.querySelector('.form-thanks');
    if (!form || !thanks) return;
    form.hidden = true;
    thanks.hidden = false;
    thanks.focus();
  };
  const sent = new URLSearchParams(location.search).get('sent');
  if (sent) {
    const wrap = document.getElementById(`form-${sent}`);
    if (wrap) showThanks(wrap);
  }
  for (const form of document.querySelectorAll('form.site-form')) {
    const started = form.querySelector('input[name="_started"]');
    if (started) started.value = String(Date.now());
    const status = form.querySelector('.form-status');
    form.addEventListener('submit', async (e) => {
      // At least one box ticked where a checkbox group is required is checked by the server.
      e.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      status.textContent = 'Sending…';
      try {
        const res = await fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } });
        const out = await res.json().catch(() => ({}));
        if (res.ok && out.ok) {
          showThanks(form.closest('.site-form-wrap'));
          return;
        }
        status.textContent = out.message || 'Sorry, the form could not be sent. Please try again.';
        if (window.turnstile) window.turnstile.reset();
      } catch {
        status.textContent = 'Sorry, the form could not be sent (no connection?). Please try again.';
      }
      button.disabled = false;
    });
  }
})();
