// @voad/site-theme: the shared State VOAD site, as an Astro integration (ADR-0023, ADR-0024).
// A state's repo holds only content (src/content, src/data, src/assets, public/ for its own files),
// astro.config.mjs with voad({...}) and, optionally, src/custom.css. Everything else comes from here.
//
//   import voad from '@voad/site-theme';
//   export default defineConfig({ site: 'https://xx.voad.net', integrations: [voad({ repo: 'your-org/xx-voad', worker: 'xx-voad', name: 'Example VOAD' })] });
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import { editorRules } from './src/lib/markdown-rules.mjs';
import { newTabPages } from './tools/new-tab.mjs';
import { linkNamesPages } from './tools/link-names.mjs';
import { redirectRules } from './tools/redirects.mjs';
import { checkEditor } from './tools/check-editor.mjs';
import { buildSearch } from './tools/search.mjs';
import { applyFlair } from './tools/flair.mjs';
import { checkLocalLinks } from './tools/local-links.mjs';
import { writeEditorDemo } from './tools/editor-demo.mjs';
import { fixedPages, legalPages } from './tools/fixed-pages.mjs';
import { readRoster, syncEditors } from './tools/roster.mjs';
import { readForms, writeFormSettings } from './tools/forms.mjs';
import { stateCode } from './src/lib/nws.mjs';
import { KEEP_DAYS as BOARD_DAYS } from './public/js/offline-board.mjs';
import { withSiteTours } from './src/lib/tour.mjs';
import { CATEGORIES, REACH, INCIDENT_STATUS, INCIDENT_TYPES, editorOptions } from './src/lib/network.mjs';
import { countiesOf } from './src/lib/red-cross.mjs';
import { unknownCounties } from './src/lib/county-map.mjs';
import { adminCss, darkCss, resolveSkin, skinBlocks, skinOptions, skinModule, LEVELS } from './tools/skins.mjs';
import { copyNationalFiles, fetchNational, nationalFile, nationalOptions, readNational } from './tools/national.mjs';

const THEME = dirname(fileURLToPath(import.meta.url));
const THEME_PUBLIC = join(THEME, 'public');
const require = createRequire(import.meta.url);
// Sveltia's package exports only its script, so find dist/ from that.
const SVELTIA = join(dirname(require.resolve('@sveltia/cms')), '..', 'dist');
const TEXT = new Set(['.html', '.js', '.css', '.yml', '.json', '.webmanifest', '.txt', '']);

const readJson = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {});
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The page where a site posts disaster updates, best first: the example link on Site tools > Activation banner.
const UPDATE_PAGES = ['situational-awareness', 'current-situation', 'current-responses', 'incidents'];
function updatesPage(root) {
  const slug = UPDATE_PAGES.find((s) => existsSync(join(root, `src/content/pages/${s}.md`)));
  if (!slug) return undefined;
  const title = readFileSync(join(root, `src/content/pages/${slug}.md`), 'utf8').match(/^title:[ \t]*(.+?)[ \t]*\r?$/m)?.[1].replace(/^(["'])(.*)\1$/, '$2');
  return { path: `/${slug}/`, title: title || slug };
}

/** Every file under dir, as paths relative to it. */
function listFiles(dir, base = dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? listFiles(path, base) : [relative(base, path).replaceAll('\\', '/')];
  });
}

/**
 * @param {object} o
 * @param {string} o.repo     GitHub repo the editor saves to, e.g. 'your-org/xx-voad'
 * @param {string} o.worker   Cloudflare Worker name (links on Site tools and the editor bar)
 * @param {string} o.name     Short site name, e.g. 'Example VOAD'
 * @param {string} [o.account]  Cloudflare account ID (for dashboard links; without it they open an account chooser)
 * @param {boolean} [o.preview] Keep search engines out (noindex). Default true until a state goes live.
 * @param {boolean} [o.live] The VOAD's real site, though this address stays noindex (wavoad.org is served through wa.voad.net):
 *   no "draft" note on the privacy and accessibility pages, and the VOAD's own domains count as this site.
 * @param {string[]} [o.formHosts] Extra form-action hosts for the CSP (e.g. the Mailchimp list host)
 * @param {[string,string,number][]} [o.redirects] Old addresses: [from, to, status]
 * @param {{path: string, title: string, blurb?: string, nav?: string}[]} [o.papers] The site's own papers in public/admin/docs/
 *   (check-ins, agreement, vision...), listed on Site tools; those with nav also go in its menu bar
 * @param {'github'|'email'|'demo'} [o.editor] 'github' (default): editors sign in with GitHub. 'email': a code sent by email
 *   (Worker var SIGNIN "email"; saves through a GitHub App). 'demo': a test backend seeded with the site's content, saving off
 * @param {{url: string, name: string}} [o.proposed] This site only shows what another organization's website could be: its real
 *   address and name. Adds a bar with a link to the real site and a "Proposed" stamp that visitors can close.
 * @param {string} [o.analytics] Cloudflare Web Analytics token (cookieless); none means no analytics script
 * @param {string} [o.turnstile] Turnstile sitekey for the site's own forms (src/data/forms.json); the Worker then needs the
 *   secret TURNSTILE_SECRET. Without it the forms rely on the hidden field, time and link checks.
 * @param {boolean|string|{repo?: string, ref?: string, dir?: string}} [o.national] National VOAD's shared pages (ADR-0005):
 *   true for National's repo (SalishSoftware/nvoad-shared), or another repo / branch / local folder. Env NATIONAL_DIR
 *   (a local folder) overrides it, for working on National's pages. Off when left out.
 * @param {'classic'|'civic'|'beacon'|'neighbor'} [o.skin] The look (docs/skins.md) until someone picks one in the editor (Site Settings > Design), which wins. Default 'classic', the original. Env VOAD_SKIN overrides both, to try a skin.
 * @param {string} [o.state] Two-letter state or territory code (e.g. 'WA'), for the live National Weather Service alerts on the
 *   incidents page and the counties an incident can name. Default: the <st> of an <st>.voad.net address. None (National, most regional sites): no alerts.
 * @param {boolean|{pages?: string[]}} [o.offline] Offline copies (ROADMAP 1.29): a service worker keeps the public pages a visitor opened,
 *   plus the home page, incidents, local groups and contact page, for when the network is down. Members area and Site tools are never kept.
 *   { pages } adds more pages to keep from the start. Off by default; turning it off again ships /sw.js that removes itself and its copies.
 *   { board: true } also keeps a read-only copy of the help requests board on a member's device for 7 days, without any family's
 *   contact (docs/offline-board.md, README "Help requests board offline"). Off by default even with offline on; needs the board.
 * @param {'national'|'state'|'regional'} [o.level] Whose site this is: 'national' (National VOAD), 'state' (default), 'regional' (county VOADs, COADs,
 *   long-term recovery groups: lighter and simpler; 'local' also works). Env VOAD_LEVEL overrides it.
 */
/** The page that shows the help requests board's offline copy (from the device's own storage; the page itself holds no data). */
export const BOARD_PAGE = '/offline/help-requests/';

/** Pages kept for offline use from the start, when they exist: home, incidents, local groups, contact (ROADMAP 1.29). */
export const OFFLINE_CORE = ['/', '/incidents/', '/situational-awareness/', '/current-situation/', '/get-help/', '/coads/', '/local-groups/', '/local-voads/', '/contact-us/', '/contact/'];

/** The core pages this build has (out: the built site's folder), plus the site's own extra ones. */
export function offlineCore(out, offline, board = false) {
  const extra = [...(typeof offline === 'object' && Array.isArray(offline.pages) ? offline.pages : []), ...(board ? [BOARD_PAGE] : [])];
  const paths = [...new Set([...OFFLINE_CORE, ...extra].map((p) => `/${String(p).replace(/^\/+|\/+$/g, '')}/`.replace('//', '/')))];
  return paths.filter((p) => !/^\/(admin|members|internal|api)(\/|$)/.test(p) && existsSync(join(out, p, 'index.html')));
}

/** Is the members area on? "MEMBERS": "on" in wrangler.jsonc. Also stops a build that would lose or expose a list kept the old way (before 0.26.0). */
export function membersSwitch(root) {
  const path = join(root, 'wrangler.jsonc');
  const value = existsSync(path) ? readFileSync(path, 'utf8').match(/^[ \t]*"MEMBERS"\s*:\s*"((?:[^"\\]|\\.)*)"/m)?.[1] : undefined;
  if (existsSync(join(root, 'src/data/member-people.json'))) throw new Error('src/data/member-people.json: member people now live in the site\'s database (theme 0.26.0, README "Members area"). Load them there, then delete this file.');
  if (value === undefined) return false;
  if (value !== 'on') throw new Error('wrangler.jsonc: set "MEMBERS" to "on"; the people are in the site\'s database (theme 0.26.0, README "Members area").');
  return true;
}

/** Does the site run the theme's Worker ("main" in wrangler.jsonc)? Without it nothing answers /api/*, so pages don't ask. */
export function runsWorker(root) {
  const path = join(root, 'wrangler.jsonc');
  return !existsSync(path) || /^[ \t]*"main"\s*:/m.test(readFileSync(path, 'utf8'));
}

/** Look-only Site tools (worker/look.js): on when wrangler.jsonc has "ADMIN_LOOK": "on", the same switch the Worker reads. */
export function lookSwitch(root, editor) {
  const path = join(root, 'wrangler.jsonc');
  const value = existsSync(path) ? readFileSync(path, 'utf8').match(/^[ \t]*"ADMIN_LOOK"\s*:\s*"([^"]*)"/m)?.[1] : undefined;
  if (value === undefined) return false;
  if (value !== 'on') throw new Error('wrangler.jsonc: set "ADMIN_LOOK" to "on", or leave it out.');
  if (editor !== 'demo') throw new Error('wrangler.jsonc: "ADMIN_LOOK" works only with editor: "demo" so far (README, "Looking around Site tools").');
  return true;
}

/** Where the header's "Sign in" goes; '' on a site with no sign-in set up (a preview without the Worker, or an editor demo). */
export function signInAddress(root, members, editor) {
  if (members) return '/api/members/login';
  if (!runsWorker(root)) return '';
  if (lookSwitch(root, editor)) return '/admin/sign-in';
  return editor === 'demo' ? '' : '/admin/';
}

/** Does the site have the help requests board? A HELP_REQUESTS var in wrangler.jsonc (NEEDS before 0.38.0; remove after 0.39). */
export function helpRequestsSwitch(root) {
  const path = join(root, 'wrangler.jsonc');
  return existsSync(path) && /^[ \t]*"(?:HELP_REQUESTS|NEEDS)"\s*:/m.test(readFileSync(path, 'utf8'));
}

export default function voad(o) {
  for (const k of ['repo', 'worker', 'name']) if (!o?.[k]) throw new Error(`voad(): "${k}" is required`);
  const preview = o.preview ?? process.env.PREVIEW !== '0';
  let look = resolveSkin(o); // again once the site's folder is known: the design can be chosen in the editor
  if (o.proposed && !(URL.canParse(o.proposed.url) && o.proposed.name)) throw new Error('voad(): proposed needs url and name');
  let legal = {};
  let offlinePages = ['/'];
  let boardOffline = false; // voad({ offline: { board: true } }) on a site with the board; set once the site's folder is known
  let root, site, pages = {}, national = { pages: [] }, membersOn = false, openAdmin = false;

  const counties = () => countiesOf(stateCode(o.state, site));
  const values = () => ({
    REPO: o.repo,
    WORKER: o.worker,
    DASH: o.account ? `https://dash.cloudflare.com/${o.account}` : 'https://dash.cloudflare.com/?to=/:account',
    SITE_NAME: o.name,
    // public/sw.js: on or off (off removes itself from visitors' devices), and the pages kept from the start.
    OFFLINE_CONFIG: JSON.stringify({ on: Boolean(o.offline), name: o.name, core: offlinePages, board: boardOffline, boardDays: BOARD_DAYS, build: new Date().toISOString() }),
    PWA_DISPLAY: o.offline ? 'standalone' : 'browser',
    BASE_URL: site,
    HOST: new URL(site).host,
    FORM_HOSTS: (o.formHosts ?? []).map((h) => ` https://${h}`).join(''),
    TURNSTILE_CSP: o.turnstile ? ' https://challenges.cloudflare.com' : '',
    // Emailed-code sign-in: the editor's GitHub calls go to the site's Worker, which saves through a GitHub App.
    BACKEND_EXTRA: o.editor === 'email' ? `  api_root: ${site}/api/github\n  graphql_api_root: ${site}/api/github/graphql` : '',
    // Site tools > State sites (D5): only on a site that lists the state VOADs (src/data/states.json, i.e. National's).
    SITE_STATUS_ITEM: existsSync(join(root, 'src/data/states.json'))
      ? '<li><a href="/admin/site-status/"><b>State sites</b><span class="lock">sign-in</span><span>Is each state VOAD\'s own website up? Checked about every 45 minutes; only people who look after this site see it.</span></a></li>'
      : '',
    // Site tools > Members (0.26.0): only with the members area on.
    MEMBERS_ITEM: membersOn
      ? '<li><a href="/admin/members/"><b>Members</b><span class="lock">sign-in</span><span>Who can sign in to the members area and who its directory lists. Add, change or end people, or load a spreadsheet.</span></a></li>'
        + '<li><a href="/admin/contacts/"><b>Emergency contacts</b><span class="lock">sign-in</span><span>State agencies, county emergency management offices and disaster organizations. Members see them all; you choose which the public sees.</span></a></li>'
      : '',
    // Site tools > Help requests offline (0.42.0, docs/offline-board.md): only with offline: { board: true }. Says what stays on a member's device.
    BOARD_OFFLINE_ITEM: boardOffline
      ? `<li><a href="${BOARD_PAGE}"><b>Help requests offline</b><span>A member who opens the help requests board keeps a read-only copy on their own device for ${BOARD_DAYS} days, for the field with no signal: each open or claimed request with its details, and the agency's contact for requests their organization claimed or reported. Never a family's contact. Deleted when they sign out.</span></a></li>`
      : '',
    // Site tools > Your sign-in (1.34, passkeys): only with the emailed-code sign-in.
    SIGNIN_ITEM: o.editor === 'email'
      ? '<li><a href="/admin/passkeys/"><b>Your sign-in</b><span class="lock">sign-in</span><span>Add a passkey, so you sign in with your fingerprint, face or device PIN instead of an emailed code. Admins also see who has signed in.</span></a></li>'
      : '',
    // Site tools > Activation banner: an example link that exists on this site.
    UPDATES_LINK: updatesPage(root) ? `${updatesPage(root).path} or https://...` : 'https://...',
    UPDATES_HELP: updatesPage(root) ? `such as the ${esc(updatesPage(root).title)} page or a situation report` : 'such as a situation report',
    PAPERS_SECTION: o.papers?.length
      ? `  <section data-team>\n  <h3>Project papers</h3>\n  <ul>\n${o.papers.map((p) => `    <li><a href="${esc(p.path)}"><b>${esc(p.title)}</b><span>${esc(p.blurb ?? '')}</span></a></li>`).join('\n')}\n  </ul>\n  </section>`
      : '',
    // The editor's page list, from the site's own page files (tools/fixed-pages.mjs).
    ...pages,
    // Site Settings > National pages to hide: a line in config.yml only when the site shows National's pages.
    NATIONAL_FIELD: national.pages.length
      ? `          - { name: national_hide, label: National pages to hide, widget: select, multiple: true, required: false, options: ${JSON.stringify(national.pages.map((p) => ({ label: `${p.title} (/${p.path}/)`, value: p.id })))}, hint: "${esc(national.meta.name)} keeps these pages up to date on every state site; you can't change them, but you can hide any you don't want. Takes effect at the next publish." }`
      : '',
    // Lists > Capabilities and Incidents: the shared choices (src/lib/network.mjs), the same in every state.
    CATEGORY_OPTIONS: editorOptions(CATEGORIES),
    REACH_OPTIONS: editorOptions(REACH),
    INCIDENT_STATUS_OPTIONS: editorOptions(INCIDENT_STATUS),
    INCIDENT_TYPE_OPTIONS: editorOptions(INCIDENT_TYPES),
    // Lists > Incidents > Counties: the state's own; no such field on a site without a state (National).
    COUNTIES_FIELD: counties().length
      ? `              - { name: counties, label: Counties, widget: select, multiple: true, required: false, options: ${JSON.stringify(counties())}, hint: "Shows which American Red Cross chapter covers the area, with its phone number. An exercise shows the chapter without the number." }`
      : '',
    // /.well-known/security.txt: good for a little under a year from each publish (the standard's advice).
    SECURITY_EXPIRES: `${new Date(Date.now() + 360 * 86400_000).toISOString().slice(0, 10)}T00:00:00.000Z`,
    SKIN: look.skin,
    ADMIN_LOOK: openAdmin ? 'on' : '',
    SKIN_OPTIONS: skinOptions(),
    LEVEL: look.level,
    LEVEL_LABEL: LEVELS[look.level],
    PAPERS_NAV: (o.papers ?? []).filter((p) => p.nav).map((p) => JSON.stringify([p.path, p.nav, p.blurb ?? p.title, 'team']) + ',').join('\n    '),
  });
  // %%NAME%% in a theme file becomes the site's value.
  const fill = (text) => skinBlocks(text, look.active)
    // Site tools: the skin's workspace colors, only when a skin or level other than the default is on.
    .replace(/^[ \t]*%%ADMIN_SKIN%%\r?\n/m, look.active ? adminCss(look.skin, look.level) : '')
    // The noindex header line, only while the site is a preview.
    .replace(/^[ \t]*%%ROBOTS_HEADER%%\r?\n/m, preview ? '  X-Robots-Tag: noindex, nofollow\n' : '')
    .replace(/%%([A-Z0-9_]+)%%/g, (m, k) => values()[k] ?? m);

  // Guided tours (0.20.0 welcome tour, 0.39.0 named tours): the site's own steps (src/data/tour.json) are merged in (src/lib/tour.mjs).
  const withSiteSteps = (text) => {
    const own = join(root, 'src/data/tour.json');
    return JSON.stringify(withSiteTours(JSON.parse(text), existsSync(own) ? JSON.parse(readFileSync(own, 'utf8')) : undefined, { members: membersOn, help_requests: helpRequestsSwitch(root) }), null, 2);
  };

  /** Theme file contents as served for this site, or undefined when the site has its own copy. */
  const themeFile = (rel) => {
    if (existsSync(join(root, 'public', rel))) return undefined;
    const path = join(THEME_PUBLIC, rel);
    if (rel === 'admin/tour.json') return withSiteSteps(fill(readFileSync(path, 'utf8')));
    if (existsSync(path)) return TEXT.has(extname(rel)) ? fill(readFileSync(path, 'utf8')) : readFileSync(path);
    if (rel.startsWith('admin/') && !rel.includes('..')) {
      const sveltia = join(SVELTIA, rel.slice('admin/'.length));
      if (/^admin\/(sveltia-cms\.js|chunks\/.+\.js)$/.test(rel) && existsSync(sveltia)) return readFileSync(sveltia);
    }
    return undefined;
  };

  return {
    name: '@voad/site-theme',
    hooks: {
      'astro:config:setup': ({ config, updateConfig, injectRoute, logger }) => {
        root = fileURLToPath(config.root);
        site = config.site?.replace(/\/$/, '');
        if (!site) throw new Error('astro.config.mjs needs site (the preview or live address)');
        look = resolveSkin(o, readJson(join(root, 'src/data/site.json')).skin);
        // National's shared pages first: they reserve their addresses, and Site Settings lists them.
        national = readNational(root, fetchNational(root, nationalOptions(o.national), logger));
        for (const w of national.warnings) logger.warn(`National pages: ${w}`);
        if (national.errors.length) throw new Error(`National pages check failed:\n${national.errors.join('\n')}`);
        if (national.source) logger.info(`National pages: ${national.pages.filter((p) => !p.hidden).length} shown, ${national.pages.filter((p) => p.hidden).length} hidden, from ${national.source.repo} ${String(national.source.commit).slice(0, 7)} (${national.source.date})`);
        pages = fixedPages(root, o.redirects ?? [], national.pages.map((p) => p.path));
        // The members area (0.16.0) is on only for a site whose wrangler.jsonc has "MEMBERS": "on", the same switch the Worker reads;
        // elsewhere /members/ is an ordinary public page.
        membersOn = membersSwitch(root);
        openAdmin = lookSwitch(root, o.editor);
        const page = (p) => join(THEME, 'src/pages', p);
        injectRoute({ pattern: '/', entrypoint: page('index.astro') });
        injectRoute({ pattern: '/[...path]', entrypoint: page('[...path].astro') });
        injectRoute({ pattern: '/404', entrypoint: page('404.astro') });
        // Privacy and accessibility: the site's own page when it has one, else the theme's.
        legal = legalPages(root, national.pages.filter((p) => !p.hidden).map((p) => p.path));
        for (const k of ['privacy', 'accessibility']) if (legal[k] === `/${k}/` && !legal.own.includes(k)) injectRoute({ pattern: `/${k}`, entrypoint: page(`${k}.astro`) });
        injectRoute({ pattern: '/search', entrypoint: page('search.astro') });
        // The help requests board offline (docs/offline-board.md): only where the site asks for it and has the board.
        if (o.offline?.board === true) {
          boardOffline = membersOn && helpRequestsSwitch(root);
          if (boardOffline) injectRoute({ pattern: BOARD_PAGE.replace(/\/$/, ''), entrypoint: page('offline-help-requests.astro') });
          else logger.warn('offline.board is on, but this site has no help requests board (MEMBERS and HELP_REQUESTS in wrangler.jsonc): left off.');
        }
        if (!existsSync(join(root, 'src/content/pages/get-help.md'))) injectRoute({ pattern: '/get-help', entrypoint: page('get-help.astro') });
        injectRoute({ pattern: '/robots.txt', entrypoint: page('robots.txt.ts') });
        // The state's network feed (ADR-0020): members, capabilities, incidents, for National and other states.
        injectRoute({ pattern: '/voad-feed/v1.json', entrypoint: page('voad-feed.ts') });
        // Coming events as data (N7): a build-time snapshot for static-only sites; the Worker serves a fresh one where it runs.
        injectRoute({ pattern: '/api/events.json', entrypoint: page('events-json.ts') });
        updateConfig({
          output: 'static',
          // /about-us/ keeps its trailing slash, matching the WordPress addresses people bookmarked.
          trailingSlash: 'always',
          build: { format: 'directory' },
          // The members area (/members/, when on) and /internal/ are for signed-in members: not in the sitemap, not in search.
          integrations: [sitemap({ filter: (page) => !page.includes(BOARD_PAGE) && !(membersOn ? /^https?:\/\/[^/]+\/(members|internal)(\/|$)/ : /^https?:\/\/[^/]+\/internal(\/|$)/).test(page) && !unlistedPages(root).some((id) => page.endsWith(`/${id}/`)) })],
          // Line breaks (Shift+Enter) and extra space (&nbsp;) as written in the editor.
          markdown: { processor: satteri({ mdastPlugins: [editorRules] }) },
          vite: {
            // "virtual:voad-skin": the chosen skin's CSS (nothing for classic at the state level), imported by the page layout.
            plugins: [{ name: 'voad-skin', resolveId: (id) => (id === 'virtual:voad-skin' ? '\0virtual:voad-skin' : id === 'virtual:voad-dark.css' ? id : undefined), load: (id) => (id === '\0virtual:voad-skin' ? skinModule(THEME, look) : id === 'virtual:voad-dark.css' ? darkCss(THEME, look.skin) : undefined) }],
            // Keep scripts in files so the Content-Security-Policy can stay script-src 'self'.
            build: { assetsInlineLimit: 0 },
            ssr: { noExternal: ['@voad/site-theme'] },
            define: { __VOAD_SKIN__: JSON.stringify(look.active ? look.skin : ''), __VOAD_LEVEL__: JSON.stringify(look.level), __VOAD_PREVIEW__: JSON.stringify(preview), __VOAD_LIVE__: JSON.stringify(Boolean(o.live) || !preview), __VOAD_CREDIT__: JSON.stringify(o.credit !== false), __VOAD_PLATFORM__: JSON.stringify(o.platform !== false), __VOAD_PROPOSED__: JSON.stringify(o.proposed ?? null), __VOAD_LEGAL__: JSON.stringify({ privacy: legal.privacy, accessibility: legal.accessibility }), __VOAD_ANALYTICS__: JSON.stringify(o.analytics ?? ''), __VOAD_TURNSTILE__: JSON.stringify(o.turnstile ?? ''), __VOAD_NAME__: JSON.stringify(o.name), __VOAD_STATE__: JSON.stringify(stateCode(o.state, site)), __VOAD_MEMBERS__: JSON.stringify(membersOn), __VOAD_WORKER__: JSON.stringify(runsWorker(root)), __VOAD_SIGNIN__: JSON.stringify(signInAddress(root, membersOn, o.editor)), __VOAD_HELP_REQUESTS__: JSON.stringify(helpRequestsSwitch(root)), __VOAD_OFFLINE__: JSON.stringify(Boolean(o.offline)), __VOAD_OFFLINE_BOARD__: JSON.stringify(boardOffline),
              __VOAD_NATIONAL__: JSON.stringify(national.source ? { ...national.meta, date: national.source.date, pages: national.pages } : null) },
          },
        });
        const problems = checkEditor(root, (rel) => themeFile(rel)?.toString() ?? readFileSync(join(root, 'public', rel), 'utf8'));
        if (problems.length) throw new Error(`Editor settings check failed:\n${problems.join('\n')}`);
        logger.info(`Editor settings check passed (${o.repo}${preview ? ', preview: noindex' : ''})`);
        // Roster v1 (ADR-0026): leadership.json says who may edit; a mistake in it stops the build, so rights never change on bad data.
        const roster = readRoster(root);
        for (const w of roster.warnings) logger.warn(`Roster: ${w}`);
        if (roster.errors.length) throw new Error(`Roster check failed (src/data/leadership.json):\n${roster.errors.join('\n')}`);
        // The county map matches incident counties to the Census map: a name it doesn't know stops the build, never a blank county.
        const unknown = unknownCounties(stateCode(o.state, site), readJson(join(root, 'src/data/incidents.json')).incidents);
        if (unknown.length) throw new Error(`Incidents check failed (src/data/incidents.json):\n${unknown.join('\n')}`);
        // The site's own forms: a mistake stops the build, so a form never quietly loses answers.
        const forms = readForms(root);
        for (const w of forms.warnings) logger.warn(`Forms: ${w}`);
        if (forms.errors.length) throw new Error(`Forms check failed (src/data/forms.json):\n${forms.errors.join('\n')}`);
      },

      // Development: serve theme files the site doesn't have.
      'astro:server:setup': ({ server }) => {
        server.middlewares.use((req, res, next) => {
          const rel = decodeURIComponent((req.url ?? '').split(/[?#]/)[0]).replace(/^\/+/, '').replace(/\/$/, '/index.html');
          const body = rel && (themeFile(rel) ?? nationalFile(root, national, rel));
          if (!body) return next();
          const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.yml': 'text/yaml', '.json': 'application/json', '.svg': 'image/svg+xml' };
          res.setHeader('Content-Type', `${types[extname(rel)] ?? 'application/octet-stream'}; charset=utf-8`);
          res.end(body);
        });
      },

      'astro:build:done': async ({ dir, logger }) => {
        const out = fileURLToPath(dir);
        pages = fixedPages(root, o.redirects ?? [], national.pages.map((p) => p.path));
        const nationalFiles = copyNationalFiles(root, out, national);
        if (nationalFiles) logger.info(`National pages: ${nationalFiles} files under /${national.meta.base}/files/`);
        // Theme public files, unless the site has its own copy (Astro already copied the site's).
        if (o.offline) offlinePages = offlineCore(out, o.offline, boardOffline);
        let copied = 0;
        for (const rel of listFiles(THEME_PUBLIC)) {
          const body = themeFile(rel);
          if (body === undefined) continue;
          mkdirSync(dirname(join(out, rel)), { recursive: true });
          writeFileSync(join(out, rel), body);
          copied++;
        }
        // The editor (Sveltia) and the chunks it loads beside itself, so it never needs UNPKG.
        copyFileSync(join(SVELTIA, 'sveltia-cms.js'), join(out, 'admin/sveltia-cms.js'));
        cpSync(join(SVELTIA, 'chunks'), join(out, 'admin/chunks'), { recursive: true, filter: (f) => !f.endsWith('.map') });
        // Cloudflare rejects the whole deploy if two rules share a "from", so the first one wins.
        const rules = redirectRules(join(root, 'src/data/site.json'), o.redirects ?? [], (m) => logger.warn(m));
        writeFileSync(join(out, '_redirects'), rules.map((r) => r.join(' ')).join('\n') + '\n');
        logger.info(`${copied} theme files, the editor and ${rules.length} redirects written`);
        if (o.editor === 'email') {
          const tools = join(out, 'admin', 'index.html');
          writeFileSync(tools, readFileSync(tools, 'utf8').replace('Sign in with GitHub.', 'Sign in with a code sent to your email.'));
        }
        const formCount = writeFormSettings(root, out);
        if (formCount) logger.info(`Forms: ${formCount} written for the Worker (admin/forms-settings.json)${o.turnstile ? ', Turnstile on' : ''}`);
        // Events: what the Worker needs to refresh the list between publishes (worker/events.js).
        const siteJson = readJson(join(root, 'src/data/site.json'));
        const typed = readJson(join(root, 'src/data/events.json')).events ?? [];
        const ics = siteJson.calendar_ics || siteJson.calendar_embed || '';
        if (ics || typed.length) {
          writeFileSync(join(out, 'admin/events-source.json'), JSON.stringify({ ics, tz: siteJson.timezone || '', typed }));
          logger.info(`Events: ${ics ? 'calendar feed' : 'no calendar feed'}, ${typed.length} typed (admin/events-source.json)`);
        }
        // Help requests (0.24.0, renamed 0.38.0): the sample requests for an exercise board, read by the Worker (worker/help-requests.js); made-up families only.
        const samples = join(root, 'src/data/help-requests-exercise.json');
        if (existsSync(samples)) writeFileSync(join(out, 'admin/help-requests-exercise.json'), JSON.stringify(readJson(samples)));
        // State sites status (D5): the list the Worker's cron checks, from src/data/states.json. Elsewhere the page is removed.
        const stateFile = readJson(join(root, 'src/data/states.json'));
        if (stateFile.states?.length) {
          const sites = stateFile.states.map((s) => ({ abbr: s.abbr, name: s.name, url: s.url ?? '', preview: s.preview ?? '' }));
          writeFileSync(join(out, 'admin/site-status-list.json'), JSON.stringify({ sites }));
          logger.info(`State sites: ${sites.filter((s) => s.url).length} addresses for the status check (admin/site-status-list.json)`);
        } else rmSync(join(out, 'admin/site-status'), { recursive: true, force: true });
        // Site tools > Members and Emergency contacts: only with the members area on.
        if (!membersOn) for (const p of ['admin/members', 'admin/contacts']) rmSync(join(out, p), { recursive: true, force: true });
        // Site tools > Your sign-in: only with the emailed-code sign-in.
        if (o.editor !== 'email') rmSync(join(out, 'admin/passkeys'), { recursive: true, force: true });
        if (o.editor === 'demo') logger.info(`Editor demo (saving off), seeded with ${writeEditorDemo({ root, out, name: o.name, open: openAdmin })} content files`);
        // The Worker's EDITORS list comes from the roster; Workers Builds deploys right after this build.
        const editorsSync = syncEditors(root);
        if (editorsSync !== 'none') logger.info(`Roster: EDITORS in wrangler.jsonc ${editorsSync === 'changed' ? 'updated from' : 'matches'} the Leadership list`);
        const flair = applyFlair({ root, out, siteName: o.name });
        if (flair) logger.info(`State touches (${flair.state}) on ${flair.pages} Site tools pages and the map page`);
        // On a preview, the VOAD's present website (site.json hosts) is another website too.
        const tabbed = newTabPages(out, [new URL(site).host, ...(preview && !o.live ? [] : siteJson.hosts ?? [])]);
        if (tabbed) logger.info(`New tabs: links to other websites completed on ${tabbed} pages`);
        const links = linkNamesPages(out);
        if (links.named || links.removed) logger.info(`Links without words: ${links.named} linked pictures named after their address (better: describe the picture in the editor), ${links.removed} empty links removed`);
        const found = await buildSearch({ root, out, membersOn });
        const broken = checkLocalLinks(out);
        for (const b of broken) logger.warn(`Broken link to ${b.href} on ${b.pages.slice(0, 3).join(', ')}${b.pages.length > 3 ? ` and ${b.pages.length - 3} more` : ''}`);
        if (!broken.length) logger.info('Local links: all land on a page, file or redirect');
        logger.info(`Search: ${found.pages} pages and ${found.pdfs} PDFs indexed${found.noText ? `; ${found.noText} scanned PDFs have no text to search` : ''}`);
      },
    },
  };
}

/** File names of news posts and member pages marked unlisted: built, but left out of the sitemap (as of the search and lists). */
function unlistedPages(root) {
  const out = [];
  for (const dir of ['src/content/posts', 'src/content/member-pages']) {
    const at = join(root, dir);
    if (!existsSync(at)) continue;
    for (const f of readdirSync(at).filter((n) => n.endsWith('.md'))) {
      const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(join(at, f), 'utf8'))?.[1] ?? '';
      if (/^unlisted:\s*true\s*$/m.test(head)) out.push(f.slice(0, -3));
    }
  }
  return out;
}
