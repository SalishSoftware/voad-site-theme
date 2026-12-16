// The welcome tour on Site tools (/admin/). The words are in /admin/tour.json. It starts by itself the first time
// someone opens Site tools in a browser, and from Help > Take the tour (or /admin/?tour) at any time.
// "Seen" is kept in this browser only (localStorage), so a new computer shows it once more.
// Each step is one <dialog> opened with showModal(): the browser keeps the keyboard inside it, Esc closes it, and
// screen readers read its title and text. The ring around the thing being described is only decoration.
(() => {
  const KEY = 'voad-tour-seen';
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const seen = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return Infinity; } }; // can't remember it: don't nag
  const remember = (v) => { try { localStorage.setItem(KEY, String(v)); } catch { /* private window */ } };

  document.head.append(el('style', { textContent: `
    .tour { position: fixed; inset: auto; margin: 0; width: min(400px, calc(100vw - 24px)); max-height: calc(100vh - 24px); overflow: auto; padding: 18px 20px;
      color: var(--a-strong); background: var(--a-panel); border: 2px solid var(--a-accent-text); border-radius: 8px; box-shadow: 0 10px 40px rgb(0 0 0 / .35); font: 16px/1.5 var(--a-font); }
    .tour::backdrop { background: transparent; }
    .tour.middle::backdrop { background: rgb(0 0 0 / .5); }
    .tour .count { margin: 0; color: var(--a-muted); font-size: .85rem; }
    .tour h2 { margin: 2px 0 8px; font-size: 1.2rem; line-height: 1.3; }
    .tour h2:focus { outline: none; }
    .tour p { margin: 0 0 10px; }
    .tour a { color: var(--a-accent-text); }
    .tour .go { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
    .tour button { font: inherit; font-weight: 600; min-height: 40px; padding: 6px 14px; border-radius: 4px; cursor: pointer; color: var(--a-strong); background: var(--a-panel); border: 1px solid var(--a-line-strong); }
    .tour button.next { color: var(--a-accent-fg); background: var(--a-accent); border-color: var(--a-accent); }
    .tour button.leave { margin-left: auto; border-color: transparent; color: var(--a-muted); }
    .tour button:focus-visible, .tour a:focus-visible { outline: 3px solid var(--a-accent-text); outline-offset: 2px; }
    .tour-ring { position: fixed; z-index: 1002; pointer-events: none; border-radius: 8px; outline: 3px solid var(--a-accent-text); box-shadow: 0 0 0 200vmax rgb(0 0 0 / .5); }
    @media print { .tour, .tour-ring { display: none; } }` }));

  let running = false;
  function run(tour) {
    const steps = tour.steps.filter((s) => !s.target || document.querySelector(s.target));
    if (running || !steps.length) return;
    running = true;
    const back = document.activeElement; // the keyboard returns here afterwards
    let at = 0;
    const ring = el('div', { className: 'tour-ring', hidden: true });
    const count = el('p', { className: 'count' }), title = el('h2', { id: 'tour-title', tabIndex: -1 }), body = el('div', { id: 'tour-text' });
    const prev = el('button', { type: 'button', textContent: 'Back', onclick: () => show(at - 1) });
    const next = el('button', { type: 'button', className: 'next', onclick: () => (at === steps.length - 1 ? box.close() : show(at + 1)) });
    const leave = el('button', { type: 'button', className: 'leave', textContent: 'Skip the tour', onclick: () => box.close() });
    const box = el('dialog', { className: 'tour' }, count, title, body, el('div', { className: 'go' }, prev, next, leave));
    box.setAttribute('aria-labelledby', 'tour-title');
    box.setAttribute('aria-describedby', 'tour-text');
    document.body.append(ring, box);

    // Beside the target: below it, else above it, else at the bottom of the window.
    function place() {
      const target = steps[at].target && document.querySelector(steps[at].target);
      const w = box.offsetWidth, h = box.offsetHeight, gap = 16;
      ring.hidden = !target;
      box.classList.toggle('middle', !target);
      let left = (innerWidth - w) / 2, top = (innerHeight - h) / 2;
      if (target) {
        const r = target.getBoundingClientRect();
        Object.assign(ring.style, { left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px` });
        left = r.left;
        top = r.bottom + gap + h < innerHeight ? r.bottom + gap : r.top - gap - h > 0 ? r.top - gap - h : innerHeight - h - 12;
      }
      box.style.left = `${Math.max(12, Math.min(left, innerWidth - w - 12))}px`;
      box.style.top = `${Math.max(12, top)}px`;
    }
    function show(i) {
      at = i;
      const s = steps[i], last = i === steps.length - 1;
      count.textContent = `Step ${i + 1} of ${steps.length}`;
      title.textContent = s.title;
      body.replaceChildren(...[].concat(s.text).map((t) => el('p', { textContent: t })),
        ...(s.link ? [el('p', {}, el('a', { href: s.link.href, target: '_blank', rel: 'noopener', textContent: `${s.link.label} (new tab)` }))] : []));
      prev.hidden = i === 0;
      leave.hidden = last;
      next.textContent = last ? 'Finish' : i === 0 ? 'Start' : 'Next';
      const target = s.target && document.querySelector(s.target);
      // In the middle when the box fits below it there; otherwise at the top, to leave the box as much room as there is.
      if (target) target.scrollIntoView({ block: innerHeight / 2 > target.offsetHeight / 2 + box.offsetHeight + 28 ? 'center' : 'start' });
      place();
      title.focus({ preventScroll: true });
    }
    // The page keeps filling in (build status, recent changes) while the tour is open.
    const moved = new ResizeObserver(place);
    moved.observe(document.body);
    addEventListener('resize', place);
    addEventListener('scroll', place, { passive: true });
    box.addEventListener('close', () => {
      moved.disconnect();
      removeEventListener('resize', place);
      removeEventListener('scroll', place);
      box.remove(); ring.remove();
      remember(tour.version);
      running = false;
      if (back?.isConnected && back !== document.body) back.focus();
    });
    box.showModal();
    show(0);
  }

  const link = document.getElementById('tour-start');
  const load = fetch('/admin/tour.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));
  link?.addEventListener('click', (e) => { e.preventDefault(); load.then(run).catch(() => { location.href = link.dataset.guide; }); });
  load.then((tour) => {
    const asked = new URLSearchParams(location.search).has('tour');
    if (asked) history.replaceState(null, '', location.pathname); // so a reload doesn't start it again
    if (asked || seen() < tour.version) run(tour);
  }).catch((e) => console.warn('Welcome tour: could not load', e));
})();
