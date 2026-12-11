// The site's own forms (theme SiteForm.astro): send without leaving the page, then show the thank-you text.
// Without this script the form still posts, and the Worker brings the visitor back with ?sent=<id>.
// One state at a time, all in one place: the button says "Sending…" while it goes (nothing else
// changes), then the form is replaced by a single green "Sent" box; only a failure shows red text.
(() => {
  const showThanks = (wrap) => {
    const form = wrap.querySelector('form');
    const thanks = wrap.querySelector('.form-thanks');
    if (!form || !thanks) return;
    form.hidden = true;
    thanks.hidden = false;
    thanks.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    thanks.focus({ preventScroll: true });
  };
  const sent = new URLSearchParams(location.search).get('sent');
  if (sent) {
    const wrap = document.getElementById(`form-${sent}`);
    if (wrap) showThanks(wrap);
  }
  for (const again of document.querySelectorAll('.form-thanks .form-again')) {
    again.hidden = false;
    again.addEventListener('click', () => {
      const wrap = again.closest('.site-form-wrap');
      const form = wrap.querySelector('form');
      form.reset();
      const started = form.querySelector('input[name="_started"]');
      if (started) started.value = String(Date.now());
      if (window.turnstile) window.turnstile.reset();
      wrap.querySelector('.form-thanks').hidden = true;
      form.hidden = false;
      form.querySelector('input:not([type=hidden]):not([tabindex="-1"]), select, textarea')?.focus();
    });
  }
  for (const form of document.querySelectorAll('form.site-form')) {
    const started = form.querySelector('input[name="_started"]');
    if (started) started.value = String(Date.now());
    const status = form.querySelector('.form-status');
    const button = form.querySelector('button[type="submit"]');
    const label = button.textContent;
    const busy = (on) => {
      button.disabled = on;
      button.classList.toggle('is-busy', on);
      button.textContent = on ? 'Sending…' : label;
      form.setAttribute('aria-busy', on ? 'true' : 'false');
    };
    form.addEventListener('submit', async (e) => {
      // At least one box ticked where a checkbox group is required is checked by the server.
      e.preventDefault();
      status.textContent = '';
      busy(true);
      try {
        const res = await fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } });
        const out = await res.json().catch(() => ({}));
        if (res.ok && out.ok) {
          busy(false);
          showThanks(form.closest('.site-form-wrap'));
          return;
        }
        status.textContent = `Not sent. ${out.message || 'Please try again.'}`;
        if (window.turnstile) window.turnstile.reset();
      } catch {
        status.textContent = 'Not sent: no connection? Please try again.';
      }
      busy(false);
    });
  }
})();
