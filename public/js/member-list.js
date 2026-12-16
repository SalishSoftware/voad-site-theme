// Search, filter and grouping for a long list of organizations (MemberList.astro). The page already holds the whole list;
// this only hides, shows and groups it. The choice is kept in the address (?q=&cat=&view=) so it can be shared.
(() => {
  for (const root of document.querySelectorAll('[data-org-list]')) {
    const form = root.querySelector('.org-tools');
    if (!form) continue;
    const groups = [...root.querySelectorAll('.org-group')];
    const cards = [...root.querySelectorAll('.org-card')].map((el) => ({ el, can: (el.dataset.can || '').split(' ').filter(Boolean), text: fold(el.textContent) }));
    const { q, cat, view } = form.elements;
    const labels = cat ? [...cat.options].filter((o) => o.value).map((o) => ({ id: o.value, label: o.textContent })) : [];
    const count = form.querySelector('.org-count');
    const grouped = document.createElement('div');
    root.append(grouped);

    const start = new URLSearchParams(location.search);
    if (start.get('q')) q.value = start.get('q');
    if (cat && labels.some((l) => l.id === start.get('cat'))) cat.value = start.get('cat');
    if (view && start.get('view') === 'cat') view.value = 'cat';

    function fold(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").toLowerCase(); }

    function update(save) {
      const words = fold(q.value).split(/\s+/).filter(Boolean);
      const want = cat ? cat.value : '';
      let shown = 0;
      for (const c of cards) {
        c.ok = words.every((w) => c.text.includes(w)) && (!want || c.can.includes(want));
        c.el.hidden = !c.ok;
        if (c.ok) shown++;
      }
      const byCat = view && view.value === 'cat';
      for (const g of groups) g.hidden = byCat || !g.querySelector('.org-card:not([hidden])');
      grouped.replaceChildren();
      if (byCat) {
        const section = (title, list) => {
          if (!list.length) return;
          const s = document.createElement('section');
          s.className = 'org-group';
          const h = document.createElement('h2');
          h.textContent = `${title} (${list.length})`;
          const ul = document.createElement('ul');
          ul.className = 'org-grid';
          ul.append(...list.map((c) => c.el.cloneNode(true)));
          s.append(h, ul);
          grouped.append(s);
        };
        for (const l of labels) if (!want || l.id === want) section(l.label, cards.filter((c) => c.ok && c.can.includes(l.id)));
        if (!want) section('Not listed by type of help', cards.filter((c) => c.ok && !c.can.length));
      }
      count.textContent = shown === cards.length ? `${cards.length} organizations` : shown ? `Showing ${shown} of ${cards.length}` : 'No organizations match. Try fewer words, or choose Everything.';
      if (save) {
        const p = new URLSearchParams(location.search);
        for (const [k, v] of [['q', q.value.trim()], ['cat', want], ['view', byCat ? 'cat' : '']]) v ? p.set(k, v) : p.delete(k);
        history.replaceState(null, '', location.pathname + (p.size ? `?${p}` : '') + location.hash);
      }
    }
    form.addEventListener('submit', (e) => e.preventDefault());
    form.addEventListener('input', () => update(true));
    form.hidden = false;
    update(false);
  }
})();
