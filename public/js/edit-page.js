// "Edit this page": a button at the bottom left of every public page, only for people signed in to Site tools.
// The page is the same static file for everyone, so it can't know who is looking. The Worker sets a readable cookie,
// voad_editor=1, beside the real (HttpOnly) sign-in; it says only "offer the button" and opens nothing: /admin still
// checks the real sign-in. Without the cookie this script adds nothing. The addresses come from src/lib/edit-links.ts.
(() => {
  const data = document.currentScript?.dataset.edit;
  if (!data || !/(?:^|; )voad_editor=1(?:;|$)/.test(document.cookie)) return;
  const links = JSON.parse(data);

  const host = document.createElement('div');
  host.className = 'site-edit-page';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host { all: initial; }
    nav { position: fixed; left: max(16px, env(safe-area-inset-left)); bottom: max(16px, env(safe-area-inset-bottom)); z-index: 50;
      max-width: calc(100vw - 92px); display: flex; flex-wrap: wrap; gap: 8px; font: 600 15px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif; }
    a { display: inline-flex; align-items: center; gap: 8px; box-sizing: border-box; min-height: 44px; padding: 10px 16px; border-radius: 22px;
      border: 1px solid var(--muted, #777); background: var(--paper, #fff); color: var(--ink, #111); text-decoration: none; box-shadow: 0 2px 10px rgba(0, 0, 0, .18); }
    a:hover { text-decoration: underline; }
    a:focus-visible { outline: 3px solid var(--ink, #111); outline-offset: 2px; }
    svg { flex: none; }
    @media print { nav { display: none; } }
  </style><nav aria-label="Edit"></nav>`;
  const nav = root.querySelector('nav');
  links.forEach(({ label, to, href }, i) => {
    const a = document.createElement('a');
    a.href = href ?? `/admin/edit/#${encodeURI(to)}`; // href: a Site tools page (the members list)
    if (!i) a.innerHTML = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false"><path d="m3.5 16.5.8-3.6 9-9a1.6 1.6 0 0 1 2.3 0l.5.5a1.6 1.6 0 0 1 0 2.3l-9 9z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
    a.append(label);
    // If the sign-in has run out, signing in again drops the part after #. Leave a note for the editor page (edit/index.html).
    if (!href) a.addEventListener('click', () => {
      try { sessionStorage.setItem('voad-edit-to', JSON.stringify({ hash: new URL(a.href).hash, at: Date.now() })); } catch { /* private window: the editor opens at its start page */ }
    });
    nav.append(a);
  });
  document.body.append(host);
})();
