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
    /* Hover: the site logo turns, grows to 10.5 times its size (252 px, breathing between 126 and 378 px;
       the logo is an SVG, so it stays sharp), glows gold and follows the mouse for
       1.5 seconds, then bursts for 1 second (script below). Separate translate/rotate/scale properties, so the breathing
       (set every frame, no transition) doesn't fight the smoothed movement. It never leaves the window. */
    li.brand img { display: block; width: 24px; height: 24px; transform-origin: 50% 50%;
      translate: var(--dx, 0px) var(--dy, 0px); rotate: var(--turn, 0deg); scale: var(--grow, 1);
      transition: translate .5s cubic-bezier(.2,.6,.3,1.2), rotate .5s cubic-bezier(.2,.6,.3,1.2),
        scale .5s cubic-bezier(.2,.6,.3,1.2), filter .4s ease, opacity .6s ease; }
    li.brand img.big { pointer-events: none; transition: translate .25s ease-out, rotate .25s ease-out, filter .4s ease;
      /* The glow is drawn at the 24 px size and scaled with it, so these small blurs end up 10-35 px. */
      filter: drop-shadow(0 0 .7px rgba(255, 220, 90, 1)) drop-shadow(0 0 2.2px rgba(255, 170, 40, .85)); }
    /* After 1.5 seconds it bursts into fireworks (a canvas over the window), then fades back in at home. */
    li.brand img.gone { opacity: 0; transition: none; }
    li.flag a { padding: 9px 10px 6px 0; border-bottom: 0; }
    li.flag img { display: block; width: 36px; height: 24px; object-fit: cover; border: 1px solid var(--line); transition: transform .3s ease; transform-origin: 0 0; }
    li.flag a:hover img, li.flag a:focus-visible img { transform: scale(2.2); box-shadow: 0 6px 18px rgb(0 0 0 / .25); }
    @media (prefers-reduced-motion: reduce) { li.flag img { transition: none; } }
    canvas.fireworks { position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 2; }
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
  // then the form's POST makes the Worker (worker/index.js, signOut) delete the 14-day page cookie.
  root.querySelector('form')?.addEventListener('submit', signOutHere);

  // Logo hover: grow to 10.5x, breathe between half and one and a half times that, glow and follow the
  // mouse for 1.5 seconds, turning as it travels, then explode into fireworks for 1 second and reappear at home.
  const brand = root.querySelector('li.brand a'), rose = brand.querySelector('img');
  const GROW = 10.5, BREATHE = .5, BREATH_MS = 1400, FOLLOW_MS = 1500, BLAST_MS = 1000; // 2.5 s in all
  const fireworks = (x, y, radius) => {
    const canvas = document.createElement('canvas'), dpr = devicePixelRatio || 1;
    canvas.className = 'fireworks';
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    root.append(canvas);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    // Saturated, bright colors; drawn with 'lighter', so overlapping sparks add up to white-hot.
    const colors = ['#fff35c', '#ffb300', '#ff3d2e', '#ff2bd6', '#b84dff', '#3dff7a', '#00e5ff', '#ffffff'];
    const sparks = [];
    const burst = (bx, by, count, minSpeed, maxSpeed, opts = {}) => {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2, speed = minSpeed + Math.random() * (maxSpeed - minSpeed);
        // Sparks start on the rose's rim, so the whole logo seems to fly apart.
        const from = opts.rim ? Math.random() * radius * .8 : 0;
        sparks.push({ x: bx + Math.cos(angle) * from, y: by + Math.sin(angle) * from,
          vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, size: (opts.size ?? 1.6) + Math.random() * 2.6,
          color: opts.color ?? colors[(Math.random() * colors.length) | 0], life: 1,
          fade: (opts.fade ?? .006) + Math.random() * .01, twinkle: Math.random() * 6, shell: opts.shell,
          crackle: opts.crackle });
      }
    };
    // A ring of sparks all at one speed, so it opens as a clean circle (a peony) instead of a cloud.
    const ring = (bx, by, count, speed, color, size = 2) => {
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        sparks.push({ x: bx, y: by, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, size: size + Math.random(),
          color, life: 1, fade: .009 + Math.random() * .004, twinkle: Math.random() * 6 });
      }
    };
    burst(x, y, 650, 4, 25, { rim: true });                         // the main blast
    burst(x, y, 30, 8, 14, { shell: true, size: 2.6, fade: .018 });  // shells that pop again a moment later
    burst(x, y, 120, 1, 9, { crackle: true, size: .8, fade: .004 }); // glitter that keeps crackling white
    ring(x, y, 90, 13, '#fff35c', 2.4);                              // a gold circle racing out
    setTimeout(() => ring(x, y, 70, 9, colors[(Math.random() * 6) | 0], 2.2), 260); // and a colored one behind it
    // Shake the page for a moment, as if the blast hit it.
    document.documentElement.animate([0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({
      translate: i === 7 ? '0 0' : `${(Math.random() - .5) * 18 * (1 - i / 7)}px ${(Math.random() - .5) * 18 * (1 - i / 7)}px` })),
      { duration: 420, easing: 'ease-out' });
    const start = performance.now();
    const frame = (now) => {
      const t = now - start;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      ctx.globalCompositeOperation = 'lighter';
      if (t < 140) { // the whole window lights up for an instant
        ctx.globalAlpha = .35 * (1 - t / 140);
        ctx.fillStyle = '#fff4d0';
        ctx.fillRect(0, 0, innerWidth, innerHeight);
      }
      if (t < 450) { // a white-gold fireball, well past the rose's size
        const r = Math.max(radius, 90) * 2.6 * (1 + t / 450), g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(255,255,240,${1 - t / 450})`);
        g.addColorStop(.3, `rgba(255,215,90,${.9 * (1 - t / 450)})`);
        g.addColorStop(.7, `rgba(255,90,30,${.4 * (1 - t / 450)})`);
        g.addColorStop(1, 'rgba(255,60,20,0)');
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      for (const [delay, color, width] of [[0, '#fff6c8', 9], [120, '#ffb300', 6], [260, '#ff3d2e', 4]]) {
        const d = t - delay; // three shock rings racing outward, one after another
        if (d < 0 || d > 800) continue;
        ctx.globalAlpha = 1 - d / 800;
        ctx.strokeStyle = color;
        ctx.lineWidth = width * (1 - d / 800) + 1;
        ctx.beginPath();
        ctx.arc(x, y, radius * .6 + d * 1.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      let alive = 0;
      for (const s of sparks) {
        if (s.life <= 0) continue;
        alive++;
        s.x += s.vx; s.y += s.vy;
        s.vx *= .965; s.vy = s.vy * .965 + .08; // drag and gravity
        s.life -= s.fade;
        if (s.shell && s.life < .55) { // pop: a smaller burst of one color
          s.life = 0;
          burst(s.x, s.y, 60, 2, 8, { color: colors[(Math.random() * colors.length) | 0], size: 1.2 });
          continue;
        }
        if (s.crackle && Math.random() < .04) { // glitter: a brief white snap
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(s.x, s.y, 2.5 + Math.random() * 2, 0, Math.PI * 2);
          ctx.fill();
        }
        const flicker = .65 + .35 * Math.sin(now / 50 + s.twinkle);
        ctx.globalAlpha = Math.max(0, s.life) * flicker;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * (.5 + s.life / 2), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha *= .4; // a streak behind it
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.size * .8;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - s.vx * 3, s.y - s.vy * 3);
        ctx.stroke();
      }
      // The whole show ends at BLAST_MS: the last 300 ms fade the canvas out, whatever is still flying.
      canvas.style.opacity = String(Math.min(1, Math.max(0, (BLAST_MS - t) / 300)));
      if (alive && t < BLAST_MS) requestAnimationFrame(frame); else canvas.remove();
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
    const t = performance.now() - began, ramp = 1 - (1 - Math.min(1, t / 400)) ** 3; // eases up from 24 px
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
    rose.style.setProperty('--turn', `${22.5 + (x - cx) * 0.6}deg`);
  };
  const follow = (e) => { pointer = { clientX: e.clientX, clientY: e.clientY }; };
  const breathe = () => { place(); breath = requestAnimationFrame(breathe); };
  const rest = (burst) => {
    clearTimeout(roseTimer);
    cancelAnimationFrame(breath);
    roseTimer = 0;
    pointer = null;
    document.removeEventListener('pointermove', follow);
    if (burst === true) {
      const r = rose.getBoundingClientRect();
      fireworks(r.left + r.width / 2, r.top + r.height / 2, r.width / 2);
      rose.classList.add('gone');
      setTimeout(() => rose.classList.remove('gone'), BLAST_MS);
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
