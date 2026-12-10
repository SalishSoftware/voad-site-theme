// "On this page" column for the admin papers (/admin/docs/*): on wide screens, a sticky list of the
// page's main headings (h2) on the right, with the one being read highlighted. Styles in /admin/admin.css.
// Pages with fewer than 3 headings get none. Headings inside folded sections (older check-ins) are skipped.
// Loaded as a file because /admin/docs/* allows only the site's own script files (public/_headers).
(() => {
  const run = () => {
    const heads = [...document.querySelectorAll('body h2')]
      .filter((h) => !h.closest('nav, details:not([open]), .sf-toc') && h.textContent.trim());
    if (heads.length < 3) return;

    // Link to the heading's section if it has an id, else to the heading (given an id if needed).
    const used = new Set([...document.querySelectorAll('[id]')].map((e) => e.id));
    const items = heads.map((h) => {
      let target = h.id ? h : h.closest('section[id]') || h;
      if (target !== h && target.querySelector('h2') !== h) target = h;
      if (!target.id) {
        const base = h.textContent.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'section';
        let id = base, n = 2;
        while (used.has(id)) id = `${base}-${n++}`;
        used.add(id);
        target.id = id;
      }
      return { target, label: h.textContent.trim().replace(/\s+/g, ' ') };
    });

    // Put the page's content in a left column and the list in a right one.
    const layout = document.createElement('div');
    layout.className = 'sf-toc-layout';
    const main = document.createElement('div');
    main.className = 'sf-toc-main';
    const keep = (n) => n.nodeType === 1 && (n.classList.contains('sf-admin-nav') || n.classList.contains('sf-status') || n.tagName === 'SCRIPT');
    for (const n of [...document.body.childNodes]) if (!keep(n)) main.append(n);
    const side = document.createElement('nav');
    side.className = 'sf-toc';
    side.setAttribute('aria-label', 'On this page');
    const title = document.createElement('p');
    title.textContent = 'On this page';
    const list = document.createElement('ul');
    const links = items.map(({ target, label }) => {
      const a = document.createElement('a');
      a.href = `#${target.id}`;
      a.textContent = label;
      const li = document.createElement('li');
      li.append(a);
      list.append(li);
      return a;
    });
    side.append(title, list);
    layout.append(main, side);
    // After the nav bar and the publishing notices (edit/status-toast.js), which stay outside the columns.
    const top = document.querySelector('.sf-status') || document.querySelector('.sf-admin-nav');
    if (top) top.after(layout); else document.body.prepend(layout);
    // The content column is as wide as the page's widest set maximum (its .wrap or main, 1000-1040px),
    // so the list sits just to the right of the text rather than at the window's edge.
    const widest = Math.max(0, ...[...main.children].map((el) => parseFloat(getComputedStyle(el).maxWidth) || 0));
    if (widest) layout.style.setProperty('--sf-content', `${Math.min(widest, 1200)}px`);

    // Highlight the section being read: the last heading above a line near the top of the window.
    let shown = null;
    const update = () => {
      let i = -1;
      items.forEach(({ target }, n) => { if (target.getBoundingClientRect().top <= 120) i = n; });
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) i = items.length - 1;
      const a = links[i] || null;
      if (a === shown) return;
      shown?.removeAttribute('aria-current');
      if (a) {
        a.setAttribute('aria-current', 'location');
        const r = a.getBoundingClientRect(), box = side.getBoundingClientRect();
        if (r.top < box.top || r.bottom > box.bottom) side.scrollTop += r.top < box.top ? r.top - box.top - 8 : r.bottom - box.bottom + 8;
      }
      shown = a;
    };
    let queued = false;
    addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } }, { passive: true });
    addEventListener('resize', update);
    update();
  };
  // After nav.js and edit/status-toast.js have added their bars (all deferred; this one is listed last).
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
