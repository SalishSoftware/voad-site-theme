// Admin navigation bar for the /admin pages (Site tools home and the papers under /admin/docs/).
// Add it with <script src="/admin/nav.js" defer></script>. It sits in a shadow root, so each page's own
// styles don't touch it and it doesn't touch theirs. The editor (/admin/edit/) has its own copy of these
// links in its top bar (public/admin/edit/status-toast.js, which also shows the publishing notices on every admin page).
(() => {
  // Look-only Site tools (Worker var ADMIN_LOOK): visitors see these pages too, without what needs a sign-in. The Worker decides who
  // gets in; this only chooses what to show. voad_editor=1 is the readable note it sets beside a real sign-in.
  const look = '%%ADMIN_LOOK%%' === 'on';
  const visitor = look && !/(?:^|; )voad_editor=1(?:;|$)/.test(document.cookie);
  document.documentElement.classList.toggle('visitor', visitor);
  if (look && /[?&]signed-in\b/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash);
  function signOutHere() {
    for (const key of ['sveltia-cms.user', 'decap-cms-user', 'netlify-cms-user']) {
      try { localStorage.removeItem(key); } catch (e) { console.warn('Sign out: could not remove', key, e); }
    }
  }
  // The state flag beside the logo, on sites with state touches (tools/flair.mjs adds the meta tag).
  function flagItem() {
    const m = document.querySelector('meta[name="voad-flag"]');
    if (!m) return '';
    const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    return `<li class="flag"><a href="/admin/docs/state-map/" title="Map of ${esc(m.dataset.state)}"><img src="${esc(m.content)}" alt="Flag of ${esc(m.dataset.state)}" width="36" height="24"></a></li>`;
  }
  const links = [
    // [address, label, hover text]
    ['/admin/', 'Site tools', 'Home of the admin pages: publishing status, downloads, recent changes, help and papers'],
    ['/admin/edit/', 'Editor', 'Edit pages, lists, files and Site Settings'],
    ['/admin/docs/editing-guide/', 'How to edit', 'Step-by-step editing guide with screenshots'],
    ['/admin/docs/how-it-works/', 'How it goes live', 'Diagram: what happens between pressing Save and the change going live'],
    %%PAPERS_NAV%%
    ['/', 'View site', 'Open the public website'],
  ].filter(([, , , team]) => !(visitor && team));
  // Icons for the pages people check most on GitHub and Cloudflare: [address, hover text, picture].
  const outside = visitor ? [] : [
      [
          "https://github.com/%%REPO%%/commits/main",
          "Recent changes on GitHub: every save, newest first",
          "<svg viewBox=\"0 0 16 16\" width=\"16\" height=\"16\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M2.6 8a5.4 5.4 0 1 0 1.6-3.8M2.4 2.4V5h2.6M8 5.2V8l2 1.4\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>"
      ],
      [
          "https://github.com/%%REPO%%/issues",
          "Problems and requests on GitHub, including notices when a save did not publish",
          "<svg viewBox=\"0 0 16 16\" width=\"16\" height=\"16\" aria-hidden=\"true\" focusable=\"false\"><circle cx=\"8\" cy=\"8\" r=\"6.2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"/><circle cx=\"8\" cy=\"8\" r=\"1.6\" fill=\"currentColor\"/></svg>"
      ],
      [
          "https://github.com/%%REPO%%",
          "The site's files on GitHub",
          "<svg viewBox=\"0 0 16 16\" width=\"16\" height=\"16\" aria-hidden=\"true\" focusable=\"false\"><path fill=\"currentColor\" d=\"M8 0c4.42 0 8 3.58 8 8a8.01 8.01 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A8 8 0 0 1 0 8c0-4.42 3.58-8 8-8Z\"/></svg>"
      ],
      [
          "%%DASH%%/workers/services/view/%%WORKER%%/production/builds",
          "Publishing on Cloudflare: each build of the site and its log",
          "<svg viewBox=\"0 0 16 16\" width=\"16\" height=\"16\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M4.6 12.5h7.2a2.8 2.8 0 0 0 .3-5.58A4.2 4.2 0 0 0 4 6.3a3.1 3.1 0 0 0 .6 6.2Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linejoin=\"round\"/></svg>"
      ]
  ];
  const here = location.pathname.replace(/index\.html$/, '');
  const current = (href) => href === '/admin/' ? here === '/admin/' : href !== '/' && here.startsWith(href);

  const host = document.createElement('div');
  host.className = 'sf-admin-nav';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host { all: initial; display: block; }
    /* Wide screens: the bar stays at the top while scrolling. Phones: it wraps to several rows, so it scrolls away
       (the back-to-top arrow, /js/to-top.js, brings it back). */
    /* Phones: still above the page (and the publishing notice), so the enlarged logo isn't covered. */
    :host { position: relative; z-index: 1001; }
    @media (min-width: 700px) { :host { position: sticky; top: 0; } }
    li.brand a { position: relative; z-index: 1; padding: 6px 8px 6px 0; display: flex; align-items: center; height: 100%; box-sizing: border-box; border-bottom: 0; }
    /* Hover: the site logo turns, grows to 5 times its size (120 px, breathing between 84 and 156 px;
       the logo is an SVG, so it stays sharp), glows softly and follows the mouse for
       3 seconds, then settles and a green sprout grows where it was, for 2 seconds (script below). Calm on purpose: these pages are used during disasters (John, 2026-12-17). Separate translate/rotate/scale properties, so the breathing
       (set every frame, no transition) doesn't fight the smoothed movement. It never leaves the window. */
    li.brand img { display: block; width: 24px; height: 24px; transform-origin: 50% 50%;
      translate: var(--dx, 0px) var(--dy, 0px); rotate: var(--turn, 0deg); scale: var(--grow, 1);
      transition: translate 1s cubic-bezier(.2,.6,.3,1.1), rotate 1s cubic-bezier(.2,.6,.3,1.1),
        scale 1s cubic-bezier(.2,.6,.3,1.1), filter .4s ease, opacity .6s ease; }
    li.brand img.big { pointer-events: none; transition: translate .5s ease-out, rotate .5s ease-out, filter .8s ease;
      /* The glow is drawn at the 24 px size and scaled with it, so these small blurs end up 10-35 px. */
      filter: drop-shadow(0 0 .6px rgba(255, 230, 150, .7)); }
    /* After 3 seconds a sprout grows where it was (a canvas over the window), then the logo fades back in at home. */
    li.brand img.gone { opacity: 0; transition: none; }
    li.flag a { padding: 9px 10px 6px 0; border-bottom: 0; }
    li.flag img { display: block; width: 36px; height: 24px; object-fit: cover; border: 1px solid var(--line); transition: transform .3s ease; transform-origin: 0 0; }
    li.flag a:hover img, li.flag a:focus-visible img { transform: scale(2.2); box-shadow: 0 6px 18px rgb(0 0 0 / .25); }
    @media (prefers-reduced-motion: reduce) { li.flag img { transition: none; } }
    /* Shown as a popover, so it is in the browser's top layer: in front of everything on the page, whatever its z-index. */
    canvas.sprout { position: fixed; inset: 0; width: 100vw; height: 100vh; max-width: none; max-height: none; margin: 0; border: 0; padding: 0; background: none; overflow: visible; pointer-events: none; z-index: 2; }
    @media (prefers-reduced-motion: reduce) { li.brand img, li.brand img.big { transition: none; translate: none; rotate: none; scale: none; } }
    /* Colors and font from /admin/admin.css (the editor's look), which every admin page loads. */
    nav { --bg: var(--a-panel-2, #f2f2f3); --fg: var(--a-strong, #0c0d0d); --muted: var(--a-muted, #6d7278);
      --line: var(--a-line, #cbcdd0); --accent: var(--a-accent-text, #1466b8);
      background: var(--bg); color: var(--fg); border-bottom: 1px solid var(--line);
      font: 15px/1.4 var(--a-font, system-ui, sans-serif); }
    @media print { nav { display: none; } }
    ul { list-style: none; margin: 0 auto; padding: 0 16px; max-width: 1040px; display: flex; flex-wrap: wrap; gap: 0 4px; }
    li.out1 { margin-left: auto; }
    a.icon { padding: 9px 7px; display: flex; align-items: center; height: 100%; box-sizing: border-box; }
    a.icon svg { display: block; }
    form { margin: 0; height: 100%; }
    button { all: unset; box-sizing: border-box; display: block; padding: 9px 10px; color: var(--muted); cursor: pointer; border-bottom: 2px solid transparent; }
    button:hover { color: var(--fg); }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; border-radius: 4px; }
    a { display: block; padding: 9px 10px; color: var(--muted); text-decoration: none; border-bottom: 2px solid transparent; }
    a:hover { color: var(--fg); }
    a[aria-current] { color: var(--fg); font-weight: 600; border-bottom-color: var(--accent); }
    a:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; border-radius: 4px; }
  </style><nav aria-label="Site tools"><ul><li class="brand"><a href="/admin/" tabindex="-1" aria-hidden="true" title="Site tools"><img src="/favicon.svg" alt=""></a></li>${flagItem()}${links.filter(([href]) => href !== '/').map(([href, label, tip]) =>
    `<li><a href="${href}" title="${tip}"${current(href) ? ' aria-current="page"' : ''}>${label}</a></li>`).join('')}
    ${outside.map(([href, tip, svg], i) =>
    `<li${i ? '' : ' class="out1"'}><a class="icon" href="${href}" target="_blank" rel="noopener" title="${tip} (new tab)" aria-label="${tip}">${svg}</a></li>`).join('')}
    ${links.filter(([href]) => href === '/').map(([href, label, tip]) => `<li><a href="${href}" title="${tip}">${label}</a></li>`).join('')}
    ${visitor ? `<li><a href="/admin/sign-in?next=${encodeURIComponent(here)}" title="For people who look after this site">Sign in</a></li></ul></nav>` : `<li><form method="post" action="/admin/logout"><button type="submit" title="Signs you out of these pages and the editor on this browser. Use it on a shared or borrowed computer.">Sign out</button></form></li></ul></nav>`}`;
  /* %%SKIN_ONLY%% */
  // With a skin or level on (voad({ skin, level })): a band above the menu says this is the staff workspace, not the public site.
  {
    const band = document.createElement('div');
    band.className = 'sk-band';
    band.innerHTML = '<b>Site tools</b><span>' + (look ? (visitor ? 'You are looking around as a visitor. Nothing you do here changes the site.' : 'You are signed in. Visitors can look at some of these pages, but not change anything.') : '%%LEVEL_LABEL%% staff only. Visitors do not see these pages.') + '</span>';
    const style = document.createElement('style');
    style.textContent = '.sk-band { display: flex; flex-wrap: wrap; gap: 2px 14px; align-items: baseline; padding: 6px 16px; background: var(--sk-band-bg, #2b3442); color: var(--sk-band-ink, #fff);'
      + ' border-bottom: 3px solid var(--sk-band-edge, #f5a112); font: 600 .78rem/1.3 var(--a-font, system-ui, sans-serif); } .sk-band b { letter-spacing: .08em; text-transform: uppercase; }'
      + ' .sk-band span { font-weight: 400; font-size: .85rem; } @media print { .sk-band { display: none; } }';
    root.prepend(style);
    root.insertBefore(band, root.querySelector('nav'));
  }
  /* %%END_SKIN_ONLY%% */
  // Sign out: forget the editor's saved GitHub sign-in (its preferences and unsaved drafts stay),
  // then the form's POST makes the Worker (worker/index.js, signOut) delete the page cookie.
  root.querySelector('form')?.addEventListener('submit', signOutHere);

  // Logo hover: grow to 10.5x, breathe between half and one and a half times that, glow and follow the
  // mouse for 3 seconds, turning gently as it travels, then a sprout grows where it settled (2 seconds) and it reappears at home.
  const brand = root.querySelector('li.brand a'), rose = brand.querySelector('img');
  const GROW = 5, BREATHE = .3, BREATH_MS = 2800, FOLLOW_MS = 3000, SPROUT_MS = 2000; // 5 s in all
  const sprout = (x, y, radius) => {
    const canvas = document.createElement('canvas'), dpr = devicePixelRatio || 1;
    canvas.className = 'sprout';
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    canvas.popover = 'manual';
    root.append(canvas);
    canvas.showPopover?.();
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    // Sized from the logo, kept between 70 and 160 px tall, and inside the window.
    const h = Math.min(160, Math.max(70, radius * 1.4)), ground = Math.min(innerHeight - 12, y + h * .45);
    const ease = (v) => 1 - (1 - Math.min(1, Math.max(0, v))) ** 3;
    // A few soft specks of light that drift up, like seeds or pollen.
    const motes = Array.from({ length: 14 }, () => ({ dx: (Math.random() - .5) * h * .9, rise: h * (.5 + Math.random() * .7),
      delay: 500 + Math.random() * 700, size: 1.5 + Math.random() * 2, color: Math.random() < .5 ? '#9be37a' : '#ffd86b' }));
    const leaf = (side, grow, lift) => { // one leaf, unfolding from the top of the stem
      if (grow <= 0) return;
      const len = h * .42 * grow, tipX = x + side * len, tipY = lift - len * .35;
      ctx.beginPath();
      ctx.moveTo(x, lift);
      ctx.quadraticCurveTo(x + side * len * .45, lift - len * .55, tipX, tipY);
      ctx.quadraticCurveTo(x + side * len * .55, lift + len * .1, x, lift);
      ctx.fillStyle = '#4caf50';
      ctx.fill();
      ctx.strokeStyle = '#2e7d32';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); // the vein
      ctx.moveTo(x, lift);
      ctx.quadraticCurveTo(x + side * len * .5, lift - len * .3, tipX, tipY);
      ctx.stroke();
    };
    const start = performance.now();
    const frame = (now) => {
      const t = now - start;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      ctx.globalAlpha = Math.max(0, Math.min(1, (SPROUT_MS - t) / 120)); // solid until the end: a slow fade let the words show through, as if it were behind them
      // A small mound of soil.
      ctx.fillStyle = '#7b5a3c';
      ctx.beginPath();
      ctx.ellipse(x, ground, h * .32 * ease(t / 300), h * .08, 0, Math.PI, 0);
      ctx.fill();
      // The stem rises with a gentle lean, then the two leaves open.
      const stem = ease((t - 200) / 700), top = ground - h * .75 * stem;
      if (stem > 0) {
        ctx.strokeStyle = '#388e3c';
        ctx.lineWidth = Math.max(3, h * .045);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, ground);
        ctx.quadraticCurveTo(x + h * .08, ground - h * .4 * stem, x, top);
        ctx.stroke();
      }
      leaf(-1, ease((t - 750) / 600), top);
      leaf(1, ease((t - 900) / 600), top + h * .06);
      for (const m of motes) {
        const p = (t - m.delay) / 1200;
        if (p <= 0 || p >= 1) continue;
        const a = ctx.globalAlpha;
        ctx.globalAlpha = a * Math.sin(p * Math.PI) * .8;
        ctx.fillStyle = m.color;
        ctx.beginPath();
        ctx.arc(x + m.dx * p, top - m.rise * ease(p), m.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = a;
      }
      if (t < SPROUT_MS) requestAnimationFrame(frame); else canvas.remove();
    };
    requestAnimationFrame(frame);
  };
  // The big picture loads on the first hover and is swapped in once it has arrived.
  let bigLoaded = false;
  const loadBig = () => {
    if (bigLoaded) return;
    bigLoaded = true;
    const img = new Image();
    img.onload = () => { rose.src = img.src; };
    img.src = '/favicon.svg';
  };
  let roseTimer = 0, breath = 0, began = 0, pointer = null;
  const grow = () => {
    const t = performance.now() - began, ramp = 1 - (1 - Math.min(1, t / 800)) ** 3; // eases up from 24 px
    return 1 + (GROW * (1 + BREATHE * Math.sin(t / BREATH_MS * Math.PI * 2)) - 1) * ramp;
  };
  const place = () => {
    if (!pointer) return;
    const r = brand.getBoundingClientRect(), scale = grow(), half = 12 * scale; // half the current size
    const cx = r.left + rose.offsetLeft + 12, cy = r.top + rose.offsetTop + 12; // its center at home
    // Keep it inside the window; if it's bigger than the window, center it on that axis.
    const fit = (v, size) => (half * 2 >= size ? size / 2 : Math.min(Math.max(v, half), size - half));
    const x = fit(pointer.clientX, innerWidth), y = fit(pointer.clientY, innerHeight);
    rose.style.setProperty('--grow', scale.toFixed(3));
    rose.style.setProperty('--dx', `${x - cx}px`);
    rose.style.setProperty('--dy', `${y - cy}px`);
    rose.style.setProperty('--turn', `${12 + (x - cx) * 0.25}deg`);
  };
  const follow = (e) => { pointer = { clientX: e.clientX, clientY: e.clientY }; };
  const breathe = () => { place(); breath = requestAnimationFrame(breathe); };
  const rest = (settle) => {
    clearTimeout(roseTimer);
    cancelAnimationFrame(breath);
    roseTimer = 0;
    pointer = null;
    document.removeEventListener('pointermove', follow);
    if (settle === true) {
      const r = rose.getBoundingClientRect();
      sprout(r.left + r.width / 2, r.top + r.height / 2, r.width / 2);
      rose.classList.add('gone');
      setTimeout(() => rose.classList.remove('gone'), SPROUT_MS);
    }
    rose.classList.remove('big');
    for (const p of ['--dx', '--dy', '--turn', '--grow']) rose.style.removeProperty(p);
  };
  brand.addEventListener('pointerenter', (e) => {
    if (roseTimer || e.pointerType === 'touch' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    loadBig();
    rose.classList.add('big');
    began = performance.now();
    follow(e);
    breathe();
    document.addEventListener('pointermove', follow);
    roseTimer = setTimeout(() => rest(true), FOLLOW_MS);
  });
  brand.addEventListener('click', () => rest());

  // Full width and flush with the top, whatever padding the page gives its body, with room below.
  // Links to other websites open in a new tab, so the admin page stays open.
  const outward = () => {
    for (const a of document.querySelectorAll('a[href]')) {
      if (a.target || !/^https?:/.test(a.href) || a.host === location.host) continue;
      a.target = '_blank';
      a.rel = `${a.rel} noopener`.trim();
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', outward); else outward();

  const attach = () => {
    const s = getComputedStyle(document.body);
    host.style.margin = `-${s.paddingTop} -${s.paddingRight} 24px -${s.paddingLeft}`;
    document.body.prepend(host);
  };
  if (document.body) attach(); else document.addEventListener('DOMContentLoaded', attach);

  // --sf-nav-height: how much of the top the pinned bar covers (0 on phones, where it isn't pinned). The
  // publishing notices (edit/status-toast.js) stick just below it, the papers' "On this page" column
  // (admin.css) clears it, and jumps to a heading stop below the bar and any notice.
  const wide = matchMedia('(min-width: 700px)');
  const measure = () => document.documentElement.style.setProperty('--sf-nav-height', `${wide.matches ? host.offsetHeight : 0}px`);
  new ResizeObserver(measure).observe(host);
  wide.addEventListener('change', measure);
  const room = document.createElement('style');
  room.textContent = 'html { scroll-padding-top: calc(var(--sf-nav-height, 0px) + var(--sf-notice-height, 0px) + 12px); }';
  document.head.append(room);

  // "Back to top" arrow on long admin pages (shared with the public site).
  const toTop = document.createElement('script');
  toTop.src = '/js/to-top.js';
  document.head.append(toTop);
})();
