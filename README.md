# @voad/site-theme

The shared website for State VOADs (Voluntary Organizations Active in Disaster): one
[Astro](https://astro.build) theme, with each state's content in that state's own repository. A state
repo holds pages, lists, logos and settings; everything else (layout, styles, the editor, Site tools,
guides, redirects, the sign-in Worker) comes from here, so a fix made once reaches every state.

Code only: no state's content lives in this repository.

## What a state repo holds

| Path | What |
|---|---|
| `astro.config.mjs` | `site` (the address) and `voad({ repo, worker, name, ... })` (options below) |
| `src/content.config.ts` | One line: `export { collections } from '@voad/site-theme/collections';` |
| `src/content/pages/*.md`, `own/*.md` | Pages: Fixed (the file name is the address, or `path`) and Your own. The editor lists the Fixed ones from these files, in menu order |
| `src/content/updates/*.md` | FYSA updates (optional) |
| `src/content/posts/*.md` | News posts (optional): each is a page at `/<file name>/`; a page with `show: news` lists them, and `home.md` can show the newest (`news_count`) |
| `src/data/*.json` | Site Settings (`site`, `menus`, `mailchimp`) and lists (`members`, `leadership`, `minutes`, `downloads`); any can be left out. `site.languages` (optional) picks the language menu's languages |
| `src/data/flair.json` | Optional state touches for Site tools (motto, facts, bird, flower, map data); pictures in `public/admin/flair/` |
| `src/assets/logo.*`, `logo-dark.*`, `logo-footer.*` | Header logo, the one for dark mode, and the footer logo (all optional; without a header logo the site name shows) |
| `src/assets/**` | Pictures used in pages (found by file name) |
| `src/custom.css` | Optional: the state's colors (`--navy`, `--blue`, `--orange` ...) and small fixes |
| `public/` | The state's files (documents, favicons). A file here replaces the theme's file at the same path, e.g. `public/admin/config.yml` |
| `wrangler.jsonc` | Worker name, route, `"main": "./node_modules/@voad/site-theme/worker/index.js"`, `vars` `EDITOR_REPO` and `SITE_NAME` |

## What the theme does

- **Routes:** `/` (home page parts from `home.md`), every page and news post, `/404`, `/search/`, `/robots.txt`; sitemap.
- **Public files** (`public/`): Site tools and the editor under `/admin/`, the guides, `_headers`
  (CSP), page scripts, the web manifest. `%%REPO%%`, `%%WORKER%%`, `%%DASH%%`, `%%SITE_NAME%%`,
  `%%BASE_URL%%`, `%%HOST%%`, `%%FORM_HOSTS%%` and the `%%ROBOTS_HEADER%%` line are filled in from
  `voad({...})`; `%%FIXED_PAGES%%` and `%%RESERVED%%` (the editor's page list and the addresses a new
  page may not take) come from the site's page files. Served by a dev-server middleware in `astro dev`, written into `dist/` after a build.
- **Editor:** Sveltia from `@sveltia/cms` (script and chunks copied into `dist/admin/`); its settings
  are checked against `src/collections.ts` before every build and dev start.
- **Preview:** `noindex` (meta tag and `X-Robots-Tag`) until `voad({ preview: false })` or `PREVIEW=0`.
- **Redirects:** Site Settings > Redirects, then the old site's addresses from `voad({ redirects })`,
  into `dist/_redirects`.
- **Worker** (`worker/index.js`): GitHub sign-in for the editor (`/api/auth`, `/api/callback`), the
  `/admin` gate (repo editors only), `/admin/status.json`. Secrets per site: `GITHUB_CLIENT_ID`,
  `GITHUB_CLIENT_SECRET`, `GITHUB_STATUS_TOKEN`. With vars `ACCESS_TEAM` and `ACCESS_AUD` the `/admin` gate
  trusts Cloudflare Access instead (it checks the Access token's signature).
  With emailed-code sign-in (`SIGNIN=email`, GitHub App secrets), `status.json` reads GitHub with a
  read-only App token, so `GITHUB_STATUS_TOKEN` isn't needed; give the App Issues and Actions read for
  the Requests and Outside links boxes. The site's Worker must be connected to Workers Builds, or saves
  reach GitHub but never go live.
- **Search:** `/search/`, a Pagefind index of every page and the text of every PDF, built after each build
  (PDF text cached in the site's `.cache/`; git-ignore it). AND, OR, NOT, "exact words" and parentheses work (`public/js/search-query.js`, 0.45.0). Search button and language menu in the header.
- **After each build:** state touches on Site tools (from `flair.json`), the editor demo (`editor: 'demo'`),
  and a check that every local link lands on a page, file or redirect.
- **Leadership:** optional photo (round, above the name), a short bio behind "About …", and phone and
  contact buttons that show the number or address on hover or focus.
- **Wide pages:** `wide: true` on a page (editor: "Full width") lets big tables use the whole width.
- **Tools:** `npx voad-check-links`, `npx voad-make-icons`.

## Layout (0.32.0)

- **Header:** slim, with a menu that folds on small screens and an account button for editors and members.
- **Menu:** `src/data/menus.json`. The sites use five groups: Get help, Help out, Incidents, Our members, About.
- **Footer:** short. Social icons show for each address set in `src/data/site.json`: `facebook`, `x`, `instagram`, `linkedin`, `youtube`, `bluesky`.
- **Find help** (`/get-help/`): built in; a site's own `src/content/pages/get-help.md` replaces it.
- **Incidents:** each incident also has its own page.

## Testing and releasing

| Command | What it does |
|---|---|
| `npm test` | The Worker: members, help requests, forms and their spam guard, what visitors may open in Site tools, known good version |
| `npm run test:builds` | Packs the theme as a real site installs it, builds the made-up site in `test/sample-site` in every skin and level, and tries each in Chrome with the site's own security headers. About 3 minutes |
| `npm run test:builds -- --compare v0.26.0` | The same, plus 96 pictures of the main pages (wide and phone, light and dark) compared with that version. Changes are listed and left in `.tmp/pictures`; they are for a person to judge, not a failure |
| `npm run test:builds -- --site ../wavoad.org` | Builds and tries a real site with the theme as it is now, without touching that site |
| `node tools/passkey-check.mjs` | Passkeys end to end: the real Worker under `wrangler dev` and Chrome with a virtual authenticator add a passkey, sign in with it and remove it. About 30 seconds; run it after changing sign-in |
| `node tools/smoke.mjs https://wa.voad.net` | The browser test alone, on live sites. It never sends a form or signs in |
| `node tools/a11y.mjs https://wavoad.org` | Accessibility of live sites: axe (WCAG 2.2 AA) in light and dark mode on every page the menu and footer link to, and a run through each page with the Tab key. Each quarter, and after a change of look |

GitHub runs the tests on every push (`.github/workflows/test.yml`). To release: wait for green, look at the pictures
that changed, then raise the version, tag and push the tag. After the sites are published, run the live test of every site
(in `voad-states`: `node tools/smoke-all.mjs`, or its "Live test" workflow).

## Undoing a bad release

Cloudflare keeps each site's earlier versions, so the live site can go back in seconds, before anyone finds the cause.

1. `npx wrangler deployments list --name <worker>` shows what was live and when.
2. `npx wrangler rollback <version id> --name <worker> --message "why"` makes that one live.
3. Then fix the cause: put the last good theme version back in the site's lockfile (`git revert` the bump) and push. On sites
   connected to Workers Builds (WA, NC), **the next push or editor save publishes again**, so do this straight away.

A rollback changes the site's files and Worker code, not its database (form answers, members, help requests).

## Developing

A state repo installs this as `"@voad/site-theme": "file:../voad-site-theme"` with `install-links=true`
in its `.npmrc` (a copy, not a link, so the theme's imports resolve from the site's `node_modules`).
After changing the theme, run `npm install` in the site again (or copy the changed folders into its
`node_modules/@voad/site-theme`). Once the theme is on GitHub, sites switch to a tagged git dependency.


## `voad({...})` options

| Option | What |
|---|---|
| `repo`, `worker`, `name` | Required: GitHub repo the editor saves to, Cloudflare Worker name, short site name |
| `account` | Cloudflare account ID, for dashboard links on Site tools |
| `editor` | `'github'` (default): sign in with GitHub. `'email'`: a 6-digit code by email, saves through a GitHub App (below). `'demo'`: a test backend seeded with the site's content; saving is off |
| `preview` | Keep search engines out (default `true`; `PREVIEW=0` turns it off) |
| `live` | `true` for a VOAD's real site whose own address stays noindex (wavoad.org, served through wa.voad.net): no "draft" note on the privacy and accessibility pages |
| `formHosts` | Extra form-action hosts for the CSP (e.g. a Mailchimp list host) |
| `turnstile` | Turnstile sitekey for the site's own forms; the Worker then needs the secret `TURNSTILE_SECRET` |
| `redirects` | Old addresses: `[from, to, status]` |
| `papers` | The site's own papers in `public/admin/docs/`, listed on Site tools: `{ path, title, blurb, nav }` |
| `credit` | "Site by Vashon Software" in the footer: on by default; `false` leaves it out. It is the standard credit from the new-site kit (`src/components/SiteCredit.astro`): change it there first, never only here |
| `platform` | "Runs on the VOAD.net platform" badge (voad.net mark, links to https://voad.net/platform/) in the footer's last line: on by default; `false` leaves it out (`src/components/PlatformCredit.astro`) |
| `proposed` | `{ url, name }`: this site is only a proposal for another organization's website. Adds a bar linking to the real site, and a see-through "Proposed" stamp with an X to close it |
| `analytics` | Cloudflare Web Analytics token (cookieless) |
| `national` | National VOAD's shared pages: `true` (SalishSoftware/nvoad-shared), or `{ repo, ref, dir }` (below) |
| `state` | Two-letter state or territory code for the live weather alerts on the incidents page; default: the `<st>` of an `<st>.voad.net` address. None means no alerts (National) |
| `offline` | Offline copies (below): `true`, or `{ pages: ['/plan/'] }` to keep more pages from the start. Off by default; turning it off again removes it from visitors' devices |
| `skin`, `level` | The look and whose site it is: `skin` `classic` (default), `civic`, `beacon`, `neighbor`; `level` `state` (default), `national`, `regional`. See `docs/skins.md` and the gallery `docs/skins/index.html` |

## Emailed-code sign-in (`editor: 'email'`)

Editors type their email address, get a 6-digit code, and are signed in to Site tools and the editor
for 14 days (`EDITOR_SESSION_DAYS` in `vars` changes it, 1 to 30); they need no GitHub account. Only addresses in the `EDITORS` list get a code (anyone else
sees the same "check your email" message). Codes and sessions are signed, not stored; wrong codes are
rate-limited. The editor's GitHub calls go to `/api/github/*` on the site's Worker, which forwards them
with a GitHub App token limited to the site's repo; each commit message ends "Edited by <name> <email>".

In the site's `wrangler.jsonc`:

```jsonc
"vars": { "SIGNIN": "email", "SIGNIN_FROM": "sign-in@example.org",
          "EDITORS": "[{\"email\":\"pat@example.org\",\"name\":\"Pat\"}]" },
"send_email": [{ "name": "EMAIL" }],
"ratelimits": [{ "name": "SIGNIN_LIMIT", "namespace_id": "1001", "simple": { "limit": 5, "period": 60 } }]
```

Secrets: `SESSION_SECRET` (any long random string), `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY` (the .pem
GitHub gives you, as is), optional `GITHUB_APP_INSTALLATION_ID`. The App needs Contents read and write on
the site's repo. `SIGNIN_FROM` must be on a domain onboarded to Cloudflare Email Service (Workers Paid).
Leave out `ACCESS_AUD`, which would hand `/admin` to Cloudflare Access instead.

## Passkeys (0.37.0)

Editors and admins may add a passkey (Windows Hello, Face ID, a fingerprint, a phone or a security key) and sign in with
one tap instead of an emailed code; the code keeps working. After a code sign-in the page offers to add one; Site tools >
Your sign-in lists, renames and removes them, and admins there see everyone's passkeys, can remove all of a person's (a
lost device), and see the sign-in record (editors' sign-ins and passkey changes, 90 days). On wherever `SIGNIN` is `email`
and the site has `FORMS_DB`; the var `PASSKEYS = "off"` turns it off. Nothing to set up: the tables are made on first use.
How it works and what to do when something goes wrong: `docs/security.md`.

## Looking around Site tools (0.28.0)

With the var `"ADMIN_LOOK": "on"` in `wrangler.jsonc`, anyone may open Site tools, the two guides and the editor demo. They can look but
change nothing. Everything else under `/admin` still needs a sign-in: form answers, members, activation, state sites, the known good
version, the site's own papers, and what `status.json` says about changes and requests. `worker/look.js` lists what is **open**, so a
new page or file starts closed. Only for `editor: 'demo'` so far (the build stops otherwise). The demo's copy of the content leaves out
emails, people who aren't shown on the site, who may edit, and members-only lists; editors should still treat what they type as public.

On a site behind Cloudflare Access, the Access app must cover `<host>/admin/sign-in` and, as a second lock, the private folders, not all of
`/admin`. The Worker then reads Access's signed cookie on the other addresses. **Deploy the Worker first, then narrow the Access app.** To
close Site tools again: put `<host>/admin` back in the Access app, then take the var out.

## Known good versions (0.28.0; five, with comments, since 0.29.0)

Site tools > Known good versions (`/admin/versions/`, `worker/versions.js`): an admin marks the site when it looks right, with a comment,
and can put it back to that version later. Five marks at most; a sixth drops the oldest. "What's changed since" lists the saves and the
words added and removed. A mark is an annotated Git tag, `known-good-<date>-<time>`, in the site's repo. A restore is one new commit that puts back
`src/content`, `src/data`, `src/assets`, `public/files` and `public/members`; the Leadership list and its photos, the theme version and
the site's code stay as they are. Nothing is erased, and it is refused if someone has saved since the page was opened. It needs the GitHub
App on the repo and a site that publishes by itself (Workers Builds). It doesn't touch the database. For a bad theme release, see
"Undoing a bad release".

## Roster: who may change the site (ADR-0026)

`src/data/leadership.json` is the one list of who holds which role. Besides the public fields (name,
role, org, phone, contact, photo, bio), each person may carry private roster fields, edited under
Lists > Leadership and never shown on the site or in the editor demo:

| Field | Meaning |
|---|---|
| `show` | `false` keeps them off the Leadership page (e.g. the webmaster) |
| `status` | `active` (default), `pending` (not shown, no access), `lapsed` (shown "Term ended", no access), `ended` (not shown) |
| `starts`, `term_ends` | YYYY-MM-DD. Access ends by itself `grace_days` (top-level, default 60) after `term_ends` |
| `access` | `none` (default), `editor`, or `admin` (editor plus the quarterly access report) |
| `email`, `sponsor`, `evidence` | Needed for any access: the sign-in address, who confirmed the role, what it rests on |

Every build checks the roster (bad data stops the build, so rights never change on a mistake) and
writes the Worker's `EDITORS` var in `wrangler.jsonc` from it, each entry with its `until` date; the
Worker refuses sign-in after that date even if nobody publishes. On the Leadership page a term past its
grace period shows "Term ended" (as of the last build).

```sh
npx voad-roster                 # everyone's access and what's missing
npx voad-roster report          # the quarterly report text
npx voad-roster access <policy-id> [--apply] [--token-file <path>]   # sites on Cloudflare Access: match the policy's emails to the roster
```

Quarterly report: add `"triggers": { "crons": ["0 15 1 1,4,7,10 *"] }` and vars `SITE_HOST` and
`REPORT_TO` (copy, comma-separated) to `wrangler.jsonc`; the Worker emails every admin through the
`EMAIL` binding. Roster v1 trusts the site's editors to keep the list honest; sponsors and two-person
approval for admins come with the D1 roster (ADR-0026, ROADMAP 2.8).

## Using it

```js
// astro.config.mjs in a state repo
import { defineConfig } from 'astro/config';
import voad from '@voad/site-theme';

export default defineConfig({
  site: 'https://xx.voad.net',
  integrations: [voad({ repo: 'your-org/xx-voad', worker: 'xx-voad', name: 'Example VOAD' })],
});
```

Install from GitHub with a version tag: `npm install github:SalishSoftware/voad-site-theme#semver:^0.2.0`.

## Developing

To work on the theme and a state site together, install it in the site as
`"@voad/site-theme": "file:../voad-site-theme"` with `install-links=true` in the site's `.npmrc` (a
copy, not a link, so the theme's imports resolve from the site's `node_modules`). After changing the
theme, delete the site's `node_modules/@voad/site-theme` and run `npm install` again.

## Not in yet

Member sign-in, rebuild records (missing files, sources).

## License

MIT. Questions and changes: webmaster@voad.net.

## Forms (0.7.0)

A state's own forms live in `src/data/forms.json` (editor: Lists > Forms): name, short name, Send to
(private), subject, text above, button, thank-you text, and questions (short/long text, email, phone,
web address, date, number, drop-down, buttons, tick boxes). A page shows one through "Form after the text"
(`form: <short name>`). The Worker (`worker/forms.js`) takes `POST /api/forms/<id>`: hidden-field, time,
link and Turnstile checks, keeps every answer in D1 (`FORMS_DB`; doubtful ones marked spam, not emailed),
and emails the rest from `FORMS_FROM` through `EMAIL` with Reply-To set to the sender. `FORMS_PREVIEW_TO`
sends all of a preview's form mail to one address instead. Site tools > Form answers (`/admin/forms/`)
lists them, with a CSV download. A mistake in forms.json stops the build.

## Events (0.8.0)

Events come from the state's calendar feed, Site Settings `calendar_ics` (a Google Calendar's public iCal
address, its calendar id, or any `.ics`/`webcal:` address; the older `calendar_embed` address works too),
plus `src/data/events.json` (editor: Lists > Events) for states without a calendar. `timezone` (Site
Settings) sets the zone; empty means the calendar's own. `src/lib/events.mjs` reads both (repeating events
written out, cancelled and "Busy" free/busy blocks left out); `src/lib/events-html.mjs` writes the list.
A page with `show: calendar` lists up to 60 coming events by month, with "Add to my calendar" (.ics) and
subscribe links; the home page shows the next `events_count`. The build writes the list into the page and
leaves `admin/events-source.json`; `/js/events.js` then asks the Worker's `GET /api/events` (cached 10
minutes) for a fresh list, so calendar changes show without a publish. A feed that can't be read leaves a
build warning and the typed events; a bad typed event stops the build.

## Activation banner (0.9.0)

Site tools > Activation banner (`/admin/activation/`): No banner, Monitoring (yellow) or Activated (red),
one line of text, an optional link and an optional end time. It is kept in the site's D1 (`FORMS_DB`, the
same database as form answers; tables `activation` and `activation_log`, made on first use), not in the
site's files, so it changes without a publish. Every page has an empty `#activation-banner`;
`/js/activation.js` asks `GET /api/activation` (edge-cached 30 seconds, and remembered 1 minute per tab)
and shows the bar above the header. Saves (`POST /admin/activation.json`, signed-in editors only, same
origin only) record who and when; the page lists the last 20 changes.

## Welcome tour (0.20.0)

Site tools opens with a short guided tour the first time someone visits it in a browser; Help > Take the tour
(or `/admin/?tour`) replays it. The words are in `public/admin/tour.json` (title, text, the element to point at, an
optional link), so the tour changes without code. A site adds its own steps in `src/data/tour.json`
(`{ "steps": [{ "title": "...", "text": "...", "target": "css selector" }] }`); they come before the last step. A step whose
target isn't on the page is left out. Raise `version` to show everyone the tour again. "Seen" is kept per browser, not per person.

## Named guided tours (0.39.0)

Short tours reuse the welcome tour's mechanism instead of long help pages. `/admin/?tour` is still the welcome tour; `?tour=<name>` runs a named one:

| Tour | Open | Steps |
|---|---|---|
| `editor` | `/admin/?tour=editor` | open the editor, pick what to change, change and Save, news posts (Hidden, Unlisted), how a save goes live, getting a change undone |
| `help-requests` | `/members/help-requests/?tour=help-requests` | the board, finding requests, adding one, following it to done, coordinator view, exercise mode (555-0100 to 555-0199 phones, example.com/.org/.net emails) |
| `members` | `/members/?tour=members` | signing in with a code, signed-in bar, account menu (passkeys for editors), documents, member pages, contacts |
| `incidents` | `/incidents/?tour=incidents` | an incident, help needed, incident maps, the Exercise tick, the exercise center, the activation banner |

Each tour lives in `public/admin/tour.json` under `tours`: `title`, `summary`, `page`, optional `needs` (`members` or `help_requests`: left out of
sites without it) and `wait` (a selector to wait for, up to 5 seconds), and `steps` like the welcome tour's. From Site tools, `/admin/?tour=<name>` moves to the
tour's `page` first. Public pages load the tour code (`/admin/tour.js`, open to visitors) when `site.js` sees `?tour=` in the address. A step whose
target is missing or hidden on the page is left out quietly; `optional: true` records that this is expected. An unknown name shows a one-step note listing the tours.
Site tools > Help lists every tour under Take the tour. Named tours don't touch "seen", so the welcome tour is unaffected.
A tour link sent to someone not yet signed in keeps its `?tour=` through sign-in (0.39.1): the way back after signing in may carry a plain query (letters, digits, `= & . _ -`), on an `/admin` or `/members` path only.

A site changes them in `src/data/tour.json` (the old `{ "steps": [...] }` still adds to the welcome tour):

```json
{ "tours": { "editor": { "steps": [{ "title": "Our rule", "text": "Ask the webmaster first." }] },
             "members": { "replace": true, "page": "/our-members/", "steps": [ ... ] },
             "our-fund": { "title": "Our fund", "summary": "...", "page": "/admin/", "steps": [ ... ] } } }
```

Added steps come before a tour's last step; `replace: true` makes them the whole tour; `title`, `summary` and `page` override (a site whose incidents page
isn't `/incidents/` sets `page`). `src/lib/tour.mjs` does the merge; `test/tour.test.mjs` checks names, fallback, merging and that every selector is in the theme's markup.

## Edit this page (0.21.0)

People signed in to Site tools see an **Edit this page** button at the bottom left of every public page; it opens that page in
the editor. A page that shows a list or a form gets a second button for that (not events when they come from a calendar feed).
Visitors see nothing, and National's shared pages have no button. `src/lib/edit-links.ts` works out the editor address from
the page's file; `public/js/edit-page.js` draws the button when the cookie `voad_editor=1` is there. The Worker sets that
cookie on any signed-in `/admin` page and clears it on sign-out or when the sign-in has lapsed. It is readable by scripts, says nothing about who the
person is and grants nothing: `/admin` checks the real sign-in as before. Static-only sites (no Worker) never show the button.
The cookie belongs to the address people sign in at: if a site also answers at a second address whose `/admin` redirects to the first
(wavoad.org and wa.voad.net), the button shows only at the first.

## National shared pages (0.10.0)

With `national: true`, every build pulls National VOAD's own repo (SalishSoftware/nvoad-shared: `national.json`,
`pages/*.md`, `files/`) into `.cache/national` and shows its pages at `/national-voad/` and `/national-voad/<name>/`
(ADR-0005, ADR-0016), with a note under each that National VOAD keeps it and when it last changed. The state's
editors can't change them; Site Settings > National pages to hide lists them, and a hidden page is left out with
every link card to it. A state page at a National address stops the build (delete it or hide National's page);
the editor won't make a new page at one. If GitHub can't be reached, the last copy is used with a warning.
While the National repo is private, the site's Workers Builds settings need a build variable `NATIONAL_TOKEN`
(read-only on that repo). National's repo rebuilds every subscribing site through their Deploy Hooks (its
README). To work on National's pages, build a site with `NATIONAL_DIR=<folder>`. Git-ignore `.cache/`.

## Capabilities, incidents and the network feed (0.11.0)

State-to-state sharing, first steps (ROADMAP H.1-H.3, ADR-0020):

- **Lists > Capabilities** (`src/data/capabilities.json`): what member organizations can do, in shared categories
  (`src/lib/network.mjs`: feeding, sheltering, cleanup, rebuild...), how far each goes (local, statewide, neighboring
  states, anywhere), and whether the organization has confirmed it. A page with *Show after the text: Capabilities*
  lists them by category; unconfirmed entries are marked.
- **Lists > Incidents** (`src/data/incidents.json`): disasters the VOAD is responding to or recovering from, with
  status, an Exercise switch, and *Help needed* in the same categories. A page with *Show: Incidents* lists the
  current ones, then the archive.
- **`/voad-feed/v1.json`**: the site's public members, capabilities and incidents plus links to live activation status
  and events, open to any site (CORS). Format: [docs/voad-feed-v1.md](docs/voad-feed-v1.md). `/api/activation` is
  open to other sites too, so a network view shows each state's banner level live.

## Member pages (0.35.0)

A small public page for a member organization that has no website of its own (ROADMAP 2.15): what it does, the area it serves,
how to help it, how to reach it, and its logo. One Markdown file each, `src/content/member-pages/<name>.md`, edited in
Site tools > Member pages (`member_pages` in `src/collections.ts` and `public/admin/config.yml`). Each page is at
`/<member list page>/<name>/` (`/organizations/<name>/` on a site without a member list page). A member in Lists > Members
whose name matches links to its page; a page not in the list is added at the end. `example: true` marks a made-up sample:
"Example:" in its title, a notice at the top, and a group of its own on the member list. `hidden: true` takes a page off; `unlisted: true` (0.36.0) keeps the page at its address but off the member list, the site search, the sitemap and search engines. News posts have the same two ticks: Hidden takes a post off the site, Unlisted publishes it at its address without listing it (to show someone first).
Public information only: never contacts from the members area. Later (ROADMAP 2.3, 2.4) the page will be built from the
organization's own record, so it keeps the page current itself.

## Crisis Cleanup on an incident (0.30.0)

In Lists > Incidents, *Crisis Cleanup is working this incident* adds a card under that incident (`src/components/voad/CrisisCleanup.astro`):
the hotline, where volunteers go (this site's member list), and sign-in, registration and training for organizations. Links only.
Crisis Cleanup has no web form for asking for help: it opens a phone hotline per disaster and closes it some weeks later. So an editor
copies the number and its closing day from https://crisiscleanup.org/survivor, and every build drops a number whose day has passed.
The site is only rebuilt when something is published, which is why the card also prints the day. An exercise says it is practice and shows only made-up numbers (555-01xx).

## Red Cross chapter on an incident (0.31.0)

In Lists > Incidents, an editor picks the **Counties**; the incident then shows which American Red Cross chapter covers each one, with its city
and phone number (`src/components/voad/RedCross.astro`, `src/lib/red-cross.mjs`). An exercise shows the chapter but no number. The list offers the
site's own state only, and a site without a state (National) has no such field. The table, `src/data/red-cross.json`, covers every state and
territory. It comes from the Red Cross's [public map layer](https://www.arcgis.com/home/item.html?id=8c6753c3c5814d05be65723cd4615d7c)
("No constraints, public"), read at release time, so the site makes no calls to the Red Cross. **Refresh it each July**, when the Red Cross's
year starts: `node tools/red-cross.mjs`, then read the diff. Seven counties, such as Los Angeles, are split and show every chapter.
The Red Cross emblem is protected by law: don't add it.

## Weather alerts (0.13.0)

The incidents page (*Show: Incidents*) opens with the state's live **National Weather Service alerts**: warnings and
watches first, advisories and statements folded under *Other alerts*, each with the NWS text and *What to do*. The
visitor's browser reads `https://api.weather.gov/alerts/active?area=<ST>` (public, no key; allowed in the CSP's
`connect-src`) and refreshes every 5 minutes while the page is open. The state comes from `state` or the site's
`<st>.voad.net` address (`src/lib/nws.mjs`); all 50 states, DC and the five territories work. Without a state code
(National) the section is left out. Script: `public/js/nws-alerts.js`.

## Shelters, wildfires and declarations (0.19.0)

Below the VOAD's own incidents, the same page lists, for the same state: **open shelters** (FEMA National Shelter
System), **wildfires not yet contained** (National Interagency Fire Center; prescribed burns left out) and **federal
disaster declarations** of the past 12 months (OpenFEMA, one entry per disaster, with the Individual Assistance
deadline when there is one). Read by the visitor's browser, no key, refreshed every 15 minutes; each section shows its
source and when it was checked, and a feed that fails says so rather than showing "none". Hosts in the CSP's
`connect-src`: `gis.fema.gov`, `services3.arcgis.com`, `www.fema.gov`. Script: `public/js/live-feeds.js`; titles and
source links: `src/lib/nws.mjs` (`LIVE_FEEDS`).

## Incident maps (0.33.0)

A small map drawn by the theme from the Census boundaries in `us-atlas` (`src/lib/county-map.mjs`): no tiles, keys or
new hosts. It is drawn from Lists > Incidents, so nobody edits the map, and the same facts are always in text beside it.

- **A state's site:** the incidents page shades every open (active or recovery) incident's counties on one map; each open
  incident's own page shades its own. Closed incidents are never shaded. Exercises are striped and called exercises.
- **Live marks** (incidents page only, `public/js/county-map.js`): open shelters, uncontained wildfires and NWS weather
  warnings by county, using what `live-feeds.js` and `nws-alerts.js` already read. A source that can't be read says so
  and is never shown as "none". Only counties are marked: no addresses or exact points.
- **National** (*Show: Network view*): a states map filled from the same feeds as the rest of the page. It shows only
  states on the platform, and says that a blank state may still be responding.
- **County names** are matched to Census codes. A name the map doesn't know stops the build. Alaska's Chugach and Copper
  River areas are newer than the boundaries: they are named beside the map, not drawn. Another state's counties can't be
  named on an incident yet. Territories are not on National's states map (their incidents are in its list).

## Offline copies (0.34.0)

`voad({ offline: true })` lets the public site keep working when the network drops in a disaster (ROADMAP 1.29). A
service worker (`public/sw.js`) keeps copies on the visitor's device; it is only in production builds.

- **Kept:** the home page and the pages people need in a disaster, saved on the first visit (incidents, current
  situation, get help, COADs, local groups, contact: those the site has; add more with `offline: { pages: [...] }`),
  every other public page the visitor opens, the files those pages use, and the last answer of the activation banner,
  the help requests board and the events list. At most 80 pages and 300 files; the oldest go first, the core pages never.
- **Never kept:** Site tools (`/admin/`), the members area (`/members/`, `/internal/`), sign-in and every other `/api/`
  address, search, other websites, forms, and pages marked `<meta name="voad-offline" content="no">` (Base adds it to
  internal pages).
- **Online,** pages and live answers always come from the network first; a saved copy is used only when the network
  fails or takes over 6 seconds (5 for live answers).
- **Offline,** a grey bar says the page is a saved copy and when it was saved (`public/js/offline.js`). The activation
  banner and the help requests board show how old their answer is, or say they can't be checked, so a missing bar never reads
  as "not activated". A page never opened on the device gets a short offline page listing the pages that are saved.
- **Installing:** with the option on, the site's manifest asks to open as an app (`display: standalone`).
- **Off switch:** publish with the option off (or removed). On each device's next visit the worker deletes every copy,
  removes itself and reloads the page. A device whose visitor never comes back keeps its copies, so turn it on for one
  site first.
- **Check before a release:** build a site with the option on, then `node tools/offline-check.mjs <site>/dist [pictures]`.
  It goes offline in Chrome and checks the bar, the banner's age, a saved page, the offline page, that Site tools and
  the members area are never kept, axe on the bar in light and dark mode, and the off switch.

### Help requests board offline (0.42.0)

`voad({ offline: { board: true } })` keeps a **read-only copy of the help requests board** on a member's own device, for
someone in the field with no signal (design: `docs/offline-board.md`). Off by default, even with `offline` on; it needs
the board (`MEMBERS` and `HELP_REQUESTS` in `wrangler.jsonc`), or the build warns and leaves it off.

- **What stays on the device** (IndexedDB, not the service worker's caches), saved each time the board loads online: each
  open or claimed request with its kind, summary, place, size, urgency, status, who claimed it and when, and its
  **details**; for requests the member's organization claimed or reported, the agency's organization, phone and email.
  **Never** a family's contact, any other request's agency, claim notes, who claimed by name or email, or handled and
  withdrawn requests. One function decides this, `offlineCopy()` in `public/js/offline-board.mjs`, from what the Worker
  already sent that person, field by field. The copy is filed under a hashed key from the Worker, not the email.
- **Offline,** a members page gets the offline page, which links "Help requests: your last copy" at
  `/offline/help-requests/`. That page holds no data itself (it is kept like the core pages) and draws the copy from the
  device: the same tabs and county map, a grey bar saying how old it is, and no button that changes anything. There is
  no queue of claims made offline. Back online, it links the live board and does not reload by itself.
- **Deleted** after **7 days** (checked whenever it is opened), when the member signs out, when someone else's board loads
  on the device, when the board refuses the person (signed out, or no longer allowed), and when the site turns the
  option off (the service worker deletes it; the off switch does too). The incident's privacy level changes nothing:
  families' contacts are left out at every level.
- **Site tools > Help** says the same in plain words on a site with it on.
- **Checks:** `test/help-requests.test.mjs` (the copy at every level, for every kind of person), `test/offline.test.mjs`
  (the service worker's part) and `tools/offline-check.mjs`, which on a build with the option on also saves, opens and
  deletes a copy of a fake board in Chrome, with axe on the copy page in light and dark mode.

## Light and dark mode, search everywhere (0.14.0)

Every page follows the visitor's device setting (`prefers-color-scheme`); a sun/moon switch in the header overrides
it and is remembered (`localStorage` key `theme`, shared with Site tools). `public/js/theme-init.js` runs first in
`<head>` so there is no flash of the wrong colors. Dark colors per skin are in `src/styles/dark.css` and
`src/styles/skins/*.dark.css`; `tools/check-skins.mjs` checks contrast in both modes. Search (Pagefind, with PDF text)
was already on every theme site; 0.14.0 checks it on WA, NC and a preview. See `docs/skins.md`.

## Network view and state map (0.15.0)

Two more lists a page can show (*Show after the text*), for National and any regional or state site:

- **`show: states`**: a tile map of every state and territory VOAD (one square each, linked to its site, orange where it is
  on the VOAD.net platform) with the full list under it. Reads `src/data/states.json`:
  `{ "states": [{ "abbr", "state", "name", "url", "preview", "row", "col" }] }` (`row` 0-8 and `col` 0-11 place the tile;
  `preview` is the address of a rebuilt site on the VOAD.net platform).
- **`show: network`**: the live network view. The visitor's browser reads each listed site's
  [`/voad-feed/v1.json`](docs/voad-feed-v1.md) and live activation status (`public/js/network.js`; feed text is set
  with `textContent` only) and shows a status board, incidents beside the offers from other states (exercises are
  labelled "not a real commitment"), capabilities by state, organizations that belong to more than one state VOAD, and
  the states not on the platform yet. Reads `src/data/network.json`:
  `{ "feeds": ["https://wa.voad.net/voad-feed/v1.json", ...], "example": { "state", "incident" } }`; `example` is optional
  (the "Show an exercise" switch); the not-on-the-platform list comes from `network.json`'s `states` or, if that is
  missing, `states.json`. The CSP's `connect-src` allows `https://*.voad.net`; a feed on another host needs a copy of
  `public/_headers` in the site. A site on the platform is added by one line in `feeds`.

## Member and local group cards (0.25.0)

- `show: members` (`src/data/members.json`) and `show: local_groups` (`src/data/local-groups.json`, then the member list) draw
  cards with a logo, one line and what each organization does: one column on a phone, four on a wide screen (`MemberList.astro`).
- **Shared directory:** `src/data/orgs.json` and `src/assets/orgs/` hold National VOAD's 81 member organizations. A member listed by
  name alone gets its logo, line, website and services from there (`src/lib/orgs.mjs`). A chapter ("American Red Cross of Illinois")
  gets only the logo and line. Whatever a site types in its own list wins. Correct a shared entry here, not in each state.
- Lists of 12 or more get a search box; when at least half the members say what they do, also a filter and "Grouped by what they
  do" (`public/js/member-list.js`; choices stay in the address, e.g. `?cat=feeding`). Without JavaScript the whole list shows.
- The logos belong to the organizations and are not covered by this repo's MIT license.

## Members area and member directory (0.16.0)

A lower role than editor: a **member** signs in with an emailed code (the same flow, limits and expiry as editors), can open the pages and documents under `/members/` and the member directory, and cannot edit the site or see Site tools. Editors and admins are members too. It is **off unless the site's `wrangler.jsonc` has `"MEMBERS": "on"`** (the build and the Worker both read that one switch), so sites that don't turn it on are unchanged.

- **Who is a member:** the site's D1 database (`FORMS_DB`, tables `members` and `members_log`, made on first use; since 0.26.0), kept on **Site tools > Members** (`/admin/members/`, `worker/members.js`): name, organization, role, email, phone, shown in directory, active/ended, access ends (stops by itself after that date; no grace period), help requests coordinator, help requests only. Anyone who can edit the site can change it. A change counts at the member's next click, with no publish: the Worker looks the person up on every request. The list holds thousands.
- **Spreadsheets:** the same page downloads the list as CSV and loads one (up to 5,000 rows), showing what would change first. Loading matches by email, then by name + organization; an empty cell changes nothing, nobody is removed, and nobody is made a help requests coordinator that way. The log records who changed whom and which fields, never the contact details themselves.
- **To turn it on:** `"MEMBERS": "on"` in `vars`, a `FORMS_DB` D1 binding, `"/members"` and `"/members/*"` in `assets.run_worker_first`, and the email sign-in settings (`SESSION_SECRET`, `EMAIL`, `SIGNIN_FROM`, `SIGNIN_LIMIT`). On Cloudflare's free plan codes reach only addresses verified in the account (200 at most); real members need Workers Paid.
- **From before 0.26.0** (a `MEMBERS` list in `wrangler.jsonc`, written from `src/data/member-people.json`): put the people into the database, delete the file, set `MEMBERS` to `on`. The build stops until that is done.
- **Backup:** D1 Time Travel (7 days on the free plan, 30 on paid), and the CSV download.
- **Where the personnel contacts live:** only in that database (ADR-0026): never in the repo, the deploy, `dist/` or the network feed. The directory page is a static page of organizations (Lists > Members and Lists > Capabilities, already public); its People section is filled in by `/js/members.js` from `/api/members/people`, which answers only a valid member session.
- **Gating is in the Worker:** `/members` and `/members/*` run the Worker first; it decodes and tidies the path (`%6Dembers`, `//members`) before checking the cookie `member_session` (or an editor's `admin_session`). A signed-out visitor is redirected to `/api/members/login?next=...`, a sign-in page for members. Pages and documents (PDFs in `public/members/files/`) are served only after that, with `Cache-Control: private, no-store` and `noindex`. They are also left out of the sitemap, robots.txt and the site search. If the database can't be read, nobody gets in (503). A member stays signed in for 30 days, an editor for 14; ending or deleting someone signs them out at once.
- **Pages:** a page whose file is `members.md` (or has `path: members/...`) is a members-only page and gets the "Members only" band. Who is signed in, and Sign out, are in the account button. Page settings `show: member_documents` (list from `src/data/member-documents.json`, Lists > Members area - documents) and `show: member_directory`. A News page is `show: news` plus posts, as before.
- **Emergency contacts (0.44.0):** a directory of state agencies, county emergency management offices, disaster organizations and others, kept on **Site tools > Emergency contacts** (`/admin/contacts/`, `worker/contacts.js`; tables `contacts` and `contacts_log`, made on first use) or loaded from a CSV. It comes with the members area; nothing else to turn on. A page under `/members/` with `show: contact_directory` lists every entry to signed-in members, then the organizations from Lists > Members and Lists > Local groups. An entry reaches the public only when someone ticks **Show to the public** (a spreadsheet can't): then `/api/contacts`, and a page with `show: public_contacts`, give its name, area, what it does, phone, email, website and date checked, never the after-hours line, contact person, cell phone or notes. Put a named person's own email in Contact person, not Email.
- **Sessions and codes** use their own signing prefixes: a member code or cookie never opens `/admin` or the editor's GitHub calls, and an editor code does not sign in a member.
- The public demo editor (`editor: 'demo'`) is seeded with member names and roles only, never emails or phones.

## Help requests (0.24.0; renamed 0.38.0)

Called the "needs board" until 0.38.0 ("needs" sounded needy). A members page (`path: members/help-requests`, `show: help_requests`) where a coordinator enters what families need after a disaster, member organizations claim a help request, and mark it handled or release it. The public incidents page lists the open help requests under each incident (`/js/help-requests-public.js`). Code: `worker/help-requests.js`; tests: `npm test`.

- **Layouts** (0.43.0): Cards (each one opens and closes; Open all / Close all), List (one line per request, opens in place) or Table (sortable columns; a row opens below). Search covers the summary, details, place, kind, agency and who claimed it; Sort orders cards and list. The layout and sort are kept on the member's device (localStorage `voad-help-requests-view`).
- **Off unless** `wrangler.jsonc` has the var `HELP_REQUESTS`, plus `"MEMBERS": "on"` and the `FORMS_DB` D1 binding (tables `help_requests`, `help_requests_log`, `help_requests_privacy`, made on first use).
- **`"HELP_REQUESTS": "exercise"`**: practice only. The Worker takes help requests only for incidents marked Exercise, and refuses phone numbers other than 555-0100 to 555-0199 and emails other than example.com/.org/.net. `src/data/help-requests-exercise.json` (`requests`: `incident`, `kinds`, `summary`, `area`, `households`, `people`, `urgent`, `details`, `county`, `agency`, `contact`, `share_wide`) loads when the board is empty, and a coordinator can start over. **`"HELP_REQUESTS": "live"`**: real help requests, only for incidents that are not exercises; exercise requests don't show.
- **Who sees what** (rules in `src/lib/help-requests.mjs`, run by the Worker; changed in 0.32.0):

  | | Sees |
  |---|---|
  | Everyone | Kind of help, summary, place, counts, status. Under 5 households (or under 20 people when households are not given, or no counts at all): only the kind of help and the county |
  | Signed-in members | Also the summary, town, details and who claimed it |
  | The organization holding the claim | Also the agency's contact, and the family's contact if there is one |
  | The agency that reported it, and coordinators | Everything. They can also edit it and withdraw it. Contacts stay folded until opened, because their screens are often shared |

  An organization or agency is matched by its name in the members list, so colleagues share a claim or a reported help request; someone with no organization holds a claim alone. So that an agency can keep its help requests current, add its people under Site tools > Members with exactly the agency name the help requests use, and tick **Help requests only**: they can sign in and use the board (with the same rules as any member), but every other page and document under `/members/` sends them back to it, and the member directory neither lists them nor opens to them. A spreadsheet never sets or clears that tick, and it never narrows an editor. An agency can't change which agency a help request belongs to.
- **Agency contact** (organization, and a phone or email) is required on every help request. **Family contact** is optional.
- **Privacy level,** one for each incident, set by a coordinator with a reason (tables `help_requests_privacy`, `help_requests_log`): *tight* (a coordinator approves each claim before the family's contact shows), *standard* (the default: claiming shows it), *open* (every signed-in member on the members list sees agency contacts, and the contacts of families who agreed to that; after 72 hours it goes back to the level before). No level makes a contact public.
- An edit is refused if someone changed the help request after the form was opened. `help_requests_log` names the fields changed, never their contents.
- A database from before 0.32.0 gets the new columns the first time the board is used; "Reported by" becomes the agency. `help-requests-exercise.json` needs the new fields (`county`, `agency`, optional `share_wide`): samples without them are skipped.
- **After changing the board:** run `npm run sync:board` in `new-voad-net`, whose sample page https://new.voad.net/help-requests/ uses copies of these scripts and rules.
- **County map** (0.41.0): when the site's state can be drawn, the board shows its counties (`src/components/voad/HelpRequestsMap.astro`, the same build-time SVG as the incident map) shaded by how many requests the tab and kind being viewed have in each, with a county list beside it as text. Clicking a county or its button shows only that county's requests. Zoom: buttons and dragging, at most 4 times the whole state; nothing finer than a county is ever drawn. Every signed-in member gets each request's `county` (the public already sees it). A county the map doesn't recognize is named under the list.
- **Coordinators** are ticked in Site tools > Members (the `coordinator` column of `members`). Being a site editor or admin is not enough.
- Each kind of help becomes its own help request, so different organizations can each take one. A contact can be saved only with the family's agreement ticked, and is erased 30 days after the help request is handled or withdrawn (at the next visit to the board).
- Claim, release, handled, edit and withdraw email the coordinators; an edit, approval or withdrawal also emails the person who claimed the help request (never with a contact). `HELP_REQUESTS_NOTIFY_TO` sends those to another address instead, while trying it out. `help_requests_log` keeps who did what.
- **Moving a site from 0.37 to 0.38.0 (the rename).** In the site: rename `"NEEDS"` to `"HELP_REQUESTS"` in `wrangler.jsonc` (and `NEEDS_NOTIFY_TO` to `HELP_REQUESTS_NOTIFY_TO`), the page's `show: needs_board` to `show: help_requests`, its `path: members/needs` to `members/help-requests` (and any menu link), and `src/data/needs-exercise.json` to `help-requests-exercise.json` with the list key `needs` renamed `requests`. **For one release (remove after 0.39) the old names still work**: the `NEEDS` and `NEEDS_NOTIFY_TO` vars, `show: needs_board`, `/members/needs/` (301 to the new page) and `/api/needs`, `/api/members/needs` (308). The database follows by itself: the first time the board is used, the tables `needs`, `needs_log` and `needs_privacy` are renamed (rows kept), the log column `need` becomes `request`, and the members column `needs` becomes `coordinator`. Nothing to run by hand. The incident's own "Help needed" list in the network feed (`needs[]`, `needs_note`) is a different thing and keeps its name.

## Search engines and security contact (0.24.0)

The home page carries structured data: `NGO` on a live site, only `WebSite` on a preview or a proposed design. Every site serves `/.well-known/security.txt` (contact webmaster@voad.net; the expiry date moves with each publish).

## Exercise center (0.18.0)

Page setting `show: exercise` gives a practice page for one or more made-up incidents at once (`src/data/exercises.json`: `feeds`, the state feeds that supply organizations, and `scenarios`, each with `states`, `requests`, timed `injects` that can add requests, and discussion `questions`; `need` uses the capability ids). Trainees offer organizations against requests, release developments and download a log. `?load=all` or `?load=id,id` opens with incidents loaded. Everything is kept in the visitor's own browser; nothing is sent or shared between computers. Beside it, marked as real, are NWS alerts, FEMA open shelters and declarations, and NIFC wildfires for the same states (`/js/exercise.js`; hosts in the CSP's `connect-src`).

## National's quick wins: directory, combined calendar, state sites (0.17.0)

- **Officers in the feed:** `/voad-feed/v1.json` has `officers` (`{ name, role, org }` from Lists > Leadership, the same people the leadership page shows; never email, phone or photo) and `links.leadership`.
- **Events as data:** `/api/events.json` gives the coming events (`{ tz, events: [{ title, start, end, all_day, location, link }] }`, CORS `*`, cached 10 minutes); the feed links it as `links.events_json`. The build also writes a static snapshot at the same address (0.17.3), so static-only sites (the state previews, no Worker) have it too; where the Worker runs it answers first with a fresh copy.
- **Page settings** `show: state_directory` (every state and territory from `src/data/states.json`, with officers from each live feed in `network.json` or, for a rebuilt preview, its preview's feed, marked "not yet confirmed") and `show: network_events` (the next 90 days of every state calendar, by month). Both read the feeds in the visitor's browser (`/js/network-lists.js`).
- **Site tools > State sites** (`/admin/site-status/`), only on a site with `src/data/states.json`: a cron in the Worker checks each state VOAD's own website and records Up, Down, Spam (gambling pages) or Parked, with since-when, in the site's D1 (`FORMS_DB`, table `site_checks`). Behind the admin sign-in only: it is a tool for helping states, not a public scoreboard. Needs a D1 `FORMS_DB` binding and the cron `"*/15 * * * *"` as the site's **only** cron (Workers Free allows 5 cron schedules per account; this one also sends the quarterly access report on 1 Jan/Apr/Jul/Oct at 15:00 UTC). 20 sites per run (inside the free plan's 50 subrequests), so each is checked about every 45 minutes; one retry after a dropped connection.

