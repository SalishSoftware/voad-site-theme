// Publishing notices for every /admin page, in a slim bar across the top.
// In the editor (/admin/edit/) it is loaded before Sveltia, so it can notice saves, and the bar also holds
// links to the other admin pages. On the other admin pages (Site tools, the papers) it shows only the notices,
// just under the admin nav bar (public/admin/nav.js), and stays in view while scrolling; there a change
// saved in another tab shows as "publishing", then "live".
// After a save, it shows "Saved, publishing", then "Your change is live", or a red notice if the
// Cloudflare build failed. It also shows warnings from the site check (/build-checks.json).
// Status comes from /admin/status.json (worker/index.js, siteStatus), which needs the Worker secret
// GITHUB_STATUS_TOKEN to tell publishing from failed; without it, a save gets a plain "Saved" note.
(() => {
  const FAST = 15_000; // while a change is publishing
  const SLOW = 120_000; // otherwise, while the tab is visible
  const LONG = 10 * 60_000; // a build that takes longer than this is unusual
  const realFetch = window.fetch.bind(window);
  const inEditor = location.pathname.startsWith('/admin/edit');

  let savedAt = 0; // when the change being watched was saved (0: not watching)
  let shaBeforeSave = null; // newest change on GitHub just before that save
  let newestSha = null;
  let timer = 0;
  let lastWarningsCheck = 0;

  // --- Notice the editor's saves (a commit to GitHub). ---
  const isSave = (url, method, body) =>
    (url.endsWith('/graphql') && typeof body === 'string' && body.includes('createCommitOnBranch')) ||
    (method === 'PATCH' && url.includes('/git/refs/')) ||
    ((method === 'PUT' || method === 'DELETE') && url.includes('/contents/'));

  if (inEditor) window.fetch = async (input, init) => {
    const response = await realFetch(input, init);
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
      // GitHub directly, or through the site's Worker (emailed-code sign-in: /api/github/...).
      const github = url.startsWith('https://api.github.com/') || new URL(url, location.href).pathname.startsWith('/api/github/');
      if (response.ok && github && isSave(url, method, init?.body)) saved();
    } catch {
      // Never let a notice get in the way of a save.
    }
    return response;
  };

  function saved() {
    if (!savedAt) shaBeforeSave = newestSha;
    savedAt = Date.now();
    show('progress', 'Saved. Publishing to the website, usually about a minute…', { busy: true });
    schedule(5_000);
  }

  // --- Ask the site how publishing is going. ---
  async function poll() {
    clearTimeout(timer);
    if (document.hidden) return; // picked up again when the tab is shown
    let status = null;
    try {
      const reply = await realFetch('/admin/status.json', { cache: 'no-store', redirect: 'manual', credentials: 'same-origin' });
      if (reply.ok) status = await reply.json();
    } catch {
      // Offline or signed out of the tools page; try again later.
    }
    if (status) update(status);
    await warnings();
    schedule(savedAt ? FAST : SLOW);
  }

  function update(status) {
    const build = status.build;
    const newest = status.changes?.[0];
    if (newest) newestSha = newest.sha;

    if (build?.result === 'failure') {
      savedAt = 0;
      hide('progress');
      show('failure', 'Your last change didn’t reach the website. The live site still shows the version before it. Vashon Software has been emailed about it.',
        { link: build.issue && { href: build.issue, text: 'What went wrong' }, key: `failure:${build.sha}`, alert: true });
      return;
    }
    hide('failure');

    // A change saved before this page opened (or from elsewhere) that is still publishing.
    if (!savedAt && build?.state === 'in_progress') {
      savedAt = Date.parse(build.time) || Date.now();
      show('progress', 'A change is publishing to the website, usually about a minute…', { busy: true });
    }
    if (!savedAt) return;

    if (!status.githubConnected) {
      savedAt = 0;
      show('progress', 'Saved. The website usually updates in about a minute.', { hideAfter: 10_000 });
      return;
    }
    const isNew = newest && newest.sha !== shaBeforeSave && Date.parse(newest.date) >= savedAt - 120_000;
    if (build?.result === 'success' && isNew) {
      savedAt = 0;
      shaBeforeSave = null;
      lastWarningsCheck = 0;
      show('progress', 'Your change is live on the website.', { link: { href: '/', text: 'View the site', newTab: true }, hideAfter: 10_000, tone: 'good' });
    } else if (Date.now() - savedAt > LONG) {
      show('progress', 'Publishing is taking longer than usual. If something went wrong, a red notice will appear here and Vashon Software will be emailed.', { key: `long:${savedAt}`, busy: true });
    }
  }

  // --- Site check warnings for the version that is live. ---
  async function warnings() {
    if (savedAt || Date.now() - lastWarningsCheck < SLOW - 1_000) return;
    lastWarningsCheck = Date.now();
    try {
      const reply = await realFetch('/build-checks.json', { cache: 'no-store' });
      if (!reply.ok) return;
      const { commit = '', warnings: list = [] } = await reply.json();
      if (!list.length) return hide('warnings');
      const shown = list.slice(0, 5);
      const more = list.length > shown.length ? ` (and ${list.length - shown.length} more)` : '';
      show('warnings', `The site check found ${list.length === 1 ? 'one thing' : `${list.length} things`} to fix on the live site${more}. The site still works; Vashon Software gets the list by email.`,
        { items: shown, key: `warnings:${commit}:${list.length}`, tone: 'warn' });
    } catch {
      // No check file yet; nothing to say.
    }
  }

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(poll, ms);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(500); });

  // --- The notices: a slim bar across the top, in a shadow root so the editor's styles don't touch
  // it. While it shows, the editor's frame (Sveltia's fixed .app-shell) starts below it instead of
  // being covered. ---
  const host = document.createElement('div');
  host.className = 'sf-status';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    /* Same look as Sveltia's own banners (its .infobar), using its theme colors, so light and
       dark follow the editor. The fallbacks are for a Sveltia version that renames them. */
    :host { all: initial; }
    /* Other admin pages: in the page, under the nav bar, sticking to the top while scrolling. */
    :host(.page) { display: block; position: sticky; top: var(--sf-nav-height, 0px); z-index: 1000; }
    :host(.page) .bar { position: static; }
    :host(.page) .links { display: none; }
    :host(.page) .bar { font: 14px/1.4 var(--a-font, system-ui, sans-serif); }
    /* Outside the editor there are no Sveltia theme colors, so supply them (light, then dark). */
    :host(.page) {
      --sui-info-background-color: hsl(210 70% 95%); --sui-info-foreground-color: hsl(210 80% 22%); --sui-info-border-color: hsl(210 50% 75%);
      --sui-success-background-color: hsl(100 50% 92%); --sui-success-foreground-color: hsl(100 70% 20%); --sui-success-border-color: hsl(100 35% 65%);
      --sui-warning-background-color: hsl(40 70% 92%); --sui-warning-foreground-color: hsl(40 100% 18%); --sui-warning-border-color: hsl(40 50% 65%);
      --sui-error-background-color: hsl(0 60% 93%); --sui-error-foreground-color: hsl(0 75% 25%); --sui-error-border-color: hsl(0 50% 72%);
    }
    @media (prefers-color-scheme: dark) { :host(.page) {
      --sui-info-background-color: hsl(210 40% 18%); --sui-info-foreground-color: hsl(210 80% 88%); --sui-info-border-color: hsl(210 35% 32%);
      --sui-success-background-color: hsl(100 30% 16%); --sui-success-foreground-color: hsl(100 50% 82%); --sui-success-border-color: hsl(100 25% 30%);
      --sui-warning-background-color: hsl(40 40% 16%); --sui-warning-foreground-color: hsl(40 80% 80%); --sui-warning-border-color: hsl(40 30% 32%);
      --sui-error-background-color: hsl(0 35% 18%); --sui-error-foreground-color: hsl(0 80% 85%); --sui-error-border-color: hsl(0 30% 34%);
    } }
    .bar { position: fixed; top: 0; left: 0; right: 0; z-index: 2147483000; display: flex; flex-direction: column;
      font-family: var(--sui-font-family-default, system-ui, sans-serif); font-size: var(--sui-font-size-small, 13px); line-height: 1.4; }
    .note { --bg: var(--sui-info-background-color, #dfeaf7); --fg: var(--sui-info-foreground-color, #0a3a6b); --line: var(--sui-info-border-color, #93b4d9);
      display: flex; align-items: center; min-height: 32px; box-sizing: border-box;
      background: var(--bg); color: var(--fg); border: solid var(--line); border-width: 0 0 1px; }
    .note.good { --bg: var(--sui-success-background-color, #e2f5da); --fg: var(--sui-success-foreground-color, #23520f); --line: var(--sui-success-border-color, #9fcf8a); }
    .note.warn { --bg: var(--sui-warning-background-color, #f8eedb); --fg: var(--sui-warning-foreground-color, #5c3d00); --line: var(--sui-warning-border-color, #d9b878); }
    .note.bad { --bg: var(--sui-error-background-color, #f8dede); --fg: var(--sui-error-foreground-color, #6b0f0f); --line: var(--sui-error-border-color, #d99393); }
    .note[data-slot="failure"] { order: 1; } .note[data-slot="progress"] { order: 2; } .note[data-slot="warnings"] { order: 3; }
    .message { flex: auto; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 6px; }
    .icon { flex: none; font-size: 15px; line-height: 1; }
    .text { max-width: 900px; }
    a { color: inherit; text-decoration: underline; }
    details { display: inline; } summary { display: inline; cursor: pointer; text-decoration: underline; }
    ul { margin: 4px 0 2px; padding-left: 18px; text-align: left; word-break: break-word; }
    /* "Publishing…": a plain spinning ring. */
    .spin { flex: none; width: 14px; height: 14px; border-radius: 50%; border: 2px solid currentColor;
      border-right-color: transparent; opacity: .85; animation: spin 1s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
    button { all: unset; flex: none; cursor: pointer; margin: 0 6px; padding: 2px 6px; font-size: 18px; line-height: 1; opacity: .7; }
    button:hover, button:focus-visible { opacity: 1; outline: 2px solid currentColor; border-radius: 4px; }
    /* Links back to the other /admin pages (same set as public/admin/nav.js), always shown above the notices. */
    .links { order: 0; display: flex; flex-wrap: wrap; gap: 0 2px; padding: 0 8px; min-height: 26px; align-items: center;
      background: var(--sui-secondary-background-color, #f2f2f2); color: var(--sui-secondary-foreground-color, #555);
      border-bottom: 1px solid var(--sui-primary-border-color, #ddd); }
    .links a { padding: 3px 8px; text-decoration: none; color: inherit; border-radius: 4px; }
    .links a:hover, .links a:focus-visible { color: var(--sui-primary-foreground-color, #111); outline: none;
      background: var(--sui-hover-background-color, rgba(0,0,0,.06)); }
    .links b { padding: 3px 8px; font-weight: 600; color: var(--sui-primary-foreground-color, #111); }
    .links a.icon.first { margin-left: auto; }
    .links a.brand { display: flex; align-items: center; padding: 2px 4px 2px 0; }
    .links a.brand img { display: block; }
    .links a.icon { display: flex; align-items: center; padding: 3px 6px; }
    .links a.icon svg { display: block; width: 14px; height: 14px; }
    .links form { margin: 0; }
    .links button.out { all: unset; cursor: pointer; padding: 3px 8px; border-radius: 4px; font-size: inherit; opacity: 1; margin: 0; }
    .links button.out:hover, .links button.out:focus-visible { color: var(--sui-primary-foreground-color, #111);
      background: var(--sui-hover-background-color, rgba(0,0,0,.06)); outline: none; }
    .notes { order: 1; display: flex; flex-direction: column; }
  </style><div class="bar"><nav class="links" aria-label="Site tools">
    <a href="/admin/" class="brand" tabindex="-1" aria-hidden="true" title="Site tools"><img src="/favicon.svg" alt="" width="18" height="18"></a>
    <a href="/admin/" title="Home of the admin pages: publishing status, downloads, recent changes, help and papers">← Site tools</a><b aria-current="page">Editor</b>
    <a href="/admin/docs/editing-guide/" target="_blank" title="Step-by-step editing guide with screenshots (new tab)">How to edit</a>
    <a href="/admin/docs/how-it-works/" target="_blank" title="Diagram: what happens between pressing Save and the change going live (new tab)">How it goes live</a>
    <a class="icon first" href="https://github.com/%%REPO%%/commits/main" target="_blank" rel="noopener" title="Recent changes on GitHub: every save, newest first (new tab)" aria-label="Recent changes on GitHub: every save, newest first"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M2.6 8a5.4 5.4 0 1 0 1.6-3.8M2.4 2.4V5h2.6M8 5.2V8l2 1.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></a>
    <a class="icon" href="https://github.com/%%REPO%%/issues" target="_blank" rel="noopener" title="Problems and requests on GitHub, including notices when a save did not publish (new tab)" aria-label="Problems and requests on GitHub, including notices when a save did not publish"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="8" cy="8" r="1.6" fill="currentColor"/></svg></a>
    <a class="icon" href="https://github.com/%%REPO%%" target="_blank" rel="noopener" title="The site's files on GitHub (new tab)" aria-label="The site's files on GitHub"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 0c4.42 0 8 3.58 8 8a8.01 8.01 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A8 8 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg></a>
    <a class="icon" href="%%DASH%%/workers/services/view/%%WORKER%%/production/builds" target="_blank" rel="noopener" title="Publishing on Cloudflare: each build of the site and its log (new tab)" aria-label="Publishing on Cloudflare: each build of the site and its log"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M4.6 12.5h7.2a2.8 2.8 0 0 0 .3-5.58A4.2 4.2 0 0 0 4 6.3a3.1 3.1 0 0 0 .6 6.2Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg></a>
    <a class="home" href="/" target="_blank" title="Open the public website (new tab)">View site ↗</a>
    <form method="post" action="/admin/logout"><button class="out" type="submit" title="Signs you out of these pages and the editor on this browser. Use it on a shared or borrowed computer.">Sign out</button></form>
  </nav><div class="notes" role="region" aria-label="Publishing notices"></div></div>`;
  const bar = root.querySelector('.bar');
  const notesBox = root.querySelector('.notes');
  // Sign out (same as public/admin/nav.js): forget the editor's saved GitHub sign-in, then the POST
  // makes the Worker delete the page cookie.
  root.querySelector('.links form').addEventListener('submit', () => {
    for (const key of ['sveltia-cms.user', 'decap-cms-user', 'netlify-cms-user']) {
      try { localStorage.removeItem(key); } catch (e) { console.warn('Sign out: could not remove', key, e); }
    }
  });
  const room = document.createElement('style');
  // Sveltia's shell is inset:0 with height:100%; moving only its top would push its foot below the
  // window and let the page scroll, sliding the editor's header under the bar. Pin the foot too.
  // The entry editor and the picture details are their own full-screen layers (position: fixed; inset: 0)
  // that ignore the shell's offset, so their header ("← Pages › About page") sat under the bar.
  // Sveltia's class names change between versions, so any full-screen fixed layer gets marked and moved down.
  room.textContent = '.app-shell { top: var(--sf-notice-height, 0px) !important; bottom: 0 !important; height: auto !important; }'
    + ' [data-sf-below-bar] { top: var(--sf-notice-height, 0px) !important; }'
    // The box at the top of each list ticks every item, but it sits in line with the rows' own boxes and
    // reads as one more blank row. Label it until something is ticked, when Sveltia shows "2 of 9 selected".
    // Matched by its "Select All" label, since Sveltia's class names change between versions.
    // The full path (wrapper > checkbox > inner > box) matters: Sveltia nests other role="none" boxes around it,
    // and a looser match labeled those too, scattering "Select all" across the editor.
    + ' [role="none"]:has(> [role="none"] > [role="none"] > [role="checkbox"][aria-label="Select All"]):not(:has(> span))::after {'
    + ' content: "Select all"; margin-inline-start: 6px; font-size: var(--sui-font-size-small);'
    + ' color: var(--sui-secondary-foreground-color); pointer-events: none; }';
  const fullScreen = (el) => {
    if (el === host || el.hasAttribute('data-sf-below-bar') || el.matches('.app-shell, dialog, [popover]')) return;
    const s = getComputedStyle(el);
    if (s.position === 'fixed' && s.top === '0px' && s.bottom === '0px' && s.left === '0px' && s.right === '0px') el.setAttribute('data-sf-below-bar', '');
  };
  const pending = new Set();
  let queued = false;
  const check = () => {
    queued = false;
    for (const node of pending) {
      if (!node.isConnected) continue;
      fullScreen(node);
      for (const el of node.querySelectorAll('.wrapper, [class*="editor"], [class*="details"]')) fullScreen(el);
    }
    pending.clear();
  };
  const watchLayers = () => new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1) pending.add(n);
    if (pending.size && !queued) { queued = true; requestAnimationFrame(check); }
  }).observe(document.body, { childList: true, subtree: true });
  const attach = () => {
    if (inEditor) { document.head.append(room); document.body.append(host); watchLayers(); return; }
    host.classList.add('page');
    // Full width whatever padding the page gives its body (as nav.js does), right after the nav bar.
    const st = getComputedStyle(document.body);
    host.style.margin = `0 -${st.paddingRight} 0 -${st.paddingLeft}`;
    const nav = document.querySelector('.sf-admin-nav');
    if (nav) {
      // Flush under the nav bar: take over the space nav.js leaves below itself (none when no notice shows).
      const gap = getComputedStyle(nav).marginBottom;
      host.style.marginTop = `-${gap}`;
      host.style.marginBottom = gap;
      nav.after(host);
    } else { host.style.marginTop = `-${st.paddingTop}`; document.body.prepend(host); }
  };
  if (inEditor && document.body) attach(); else if (document.readyState !== 'loading') attach(); else document.addEventListener('DOMContentLoaded', attach);
  new ResizeObserver(() => document.documentElement.style.setProperty('--sf-notice-height', `${bar.offsetHeight}px`)).observe(bar);

  const DISMISSED = 'sf-dismissed-notices';
  const dismissed = new Set((() => { try { return JSON.parse(localStorage.getItem(DISMISSED)) || []; } catch { return []; } })());
  const remember = (key) => {
    dismissed.add(key);
    try { localStorage.setItem(DISMISSED, JSON.stringify([...dismissed].slice(-50))); } catch {}
  };

  const notes = new Map(); // slot -> { el, key, timer }
  function hide(slot) {
    const note = notes.get(slot);
    if (!note) return;
    clearTimeout(note.timer);
    note.el.remove();
    notes.delete(slot);
  }
  function show(slot, message, { link, items, key, alert, tone, hideAfter, busy } = {}) {
    if (key && dismissed.has(key)) return;
    if (key && notes.get(slot)?.key === key) return; // already showing
    hide(slot);
    const el = document.createElement('div');
    el.className = `note ${tone || (alert ? 'bad' : '')}`;
    el.dataset.slot = slot;
    el.setAttribute('role', alert ? 'alert' : 'status');
    const icon = { good: '✓', warn: '⚠', bad: '⚠' }[tone || (alert ? 'bad' : '')];
    const row = Object.assign(document.createElement('div'), { className: 'message' });
    if (busy) row.append(Object.assign(document.createElement('span'), { className: 'spin' }));
    else if (icon) row.append(Object.assign(document.createElement('span'), { className: 'icon', textContent: icon }));
    row.lastChild?.setAttribute?.('aria-hidden', 'true');
    const text = document.createElement('div');
    text.className = 'text';
    text.append(message);
    if (link) {
      const a = Object.assign(document.createElement('a'), { href: link.href, textContent: link.text });
      if (link.newTab || /^https?:/.test(link.href)) Object.assign(a, { target: '_blank', rel: 'noopener' });
      text.append(' ', a);
    }
    if (items?.length) {
      const details = document.createElement('details');
      details.append(Object.assign(document.createElement('summary'), { textContent: 'Show' }));
      const ul = document.createElement('ul');
      for (const item of items) ul.append(Object.assign(document.createElement('li'), { textContent: item }));
      details.append(ul);
      text.append(' ', details);
    }
    const close = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', title: 'Close' });
    close.setAttribute('aria-label', 'Close this notice');
    close.addEventListener('click', () => { if (key) remember(key); hide(slot); });
    row.append(text);
    el.append(row, close);
    notesBox.append(el);
    const note = { el, key };
    if (hideAfter) note.timer = setTimeout(() => hide(slot), hideAfter);
    notes.set(slot, note);
  }

  schedule(1_500);
})();
