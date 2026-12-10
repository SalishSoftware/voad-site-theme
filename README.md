# @voad/site-theme

The shared website for State VOADs (Voluntary Organizations Active in Disaster): one
[Astro](https://astro.build) theme, with each state's content in that state's own repository. A state
repo holds pages, lists, logos and settings; everything else (layout, styles, the editor, Site tools,
guides, redirects, the sign-in Worker) comes from here, so a fix made once reaches every state.

Code only: no state's content lives in this repository.

## What a state repo holds

| Path | What |
|---|---|
| `astro.config.mjs` | `site` (the address) and `voad({ repo, worker, name, account, formHosts, redirects, preview })` |
| `src/content.config.ts` | One line: `export { collections } from '@voad/site-theme/collections';` |
| `src/content/pages/*.md`, `own/*.md`, `src/content/updates/*.md` | Pages (Fixed and Your own) and FYSA updates |
| `src/data/*.json` | Site Settings (`site`, `menus`, `mailchimp`) and lists (`members`, `leadership`, `minutes`, `downloads`); any can be left out |
| `src/assets/logo.*`, `logo-footer.*` | Header and footer logos (optional; the site name shows instead) |
| `src/assets/**` | Pictures used in pages (found by file name) |
| `src/custom.css` | Optional: the state's colors (`--navy`, `--blue`, `--orange` ...) and small fixes |
| `public/` | The state's files (documents, favicons). A file here replaces the theme's file at the same path, e.g. `public/admin/config.yml` |
| `wrangler.jsonc` | Worker name, route, `"main": "./node_modules/@voad/site-theme/worker/index.js"`, `vars` `EDITOR_REPO` and `SITE_NAME` |

## What the theme does

- **Routes:** `/` (home page parts from `home.md`), every page, `/404`, `/robots.txt`; sitemap.
- **Public files** (`public/`): Site tools and the editor under `/admin/`, the guides, `_headers`
  (CSP), page scripts, the web manifest. `%%REPO%%`, `%%WORKER%%`, `%%DASH%%`, `%%SITE_NAME%%`,
  `%%BASE_URL%%`, `%%HOST%%`, `%%FORM_HOSTS%%` and the `%%ROBOTS_HEADER%%` line are filled in from
  `voad({...})`. Served by a dev-server middleware in `astro dev`, written into `dist/` after a build.
- **Editor:** Sveltia from `@sveltia/cms` (script and chunks copied into `dist/admin/`); its settings
  are checked against `src/collections.ts` before every build and dev start.
- **Preview:** `noindex` (meta tag and `X-Robots-Tag`) until `voad({ preview: false })` or `PREVIEW=0`.
- **Redirects:** Site Settings > Redirects, then the old site's addresses from `voad({ redirects })`,
  into `dist/_redirects`.
- **Worker** (`worker/index.js`): GitHub sign-in for the editor (`/api/auth`, `/api/callback`), the
  `/admin` gate (repo editors only), `/admin/status.json`. Secrets per site: `GITHUB_CLIENT_ID`,
  `GITHUB_CLIENT_SECRET`, `GITHUB_STATUS_TOKEN`.
- **Tools:** `npx voad-check-links`, `npx voad-make-icons`.

## Developing

A state repo installs this as `"@voad/site-theme": "file:../voad-site-theme"` with `install-links=true`
in its `.npmrc` (a copy, not a link, so the theme's imports resolve from the site's `node_modules`).
After changing the theme, run `npm install` in the site again (or copy the changed folders into its
`node_modules/@voad/site-theme`). Once the theme is on GitHub, sites switch to a tagged git dependency.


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

Pagefind search, the language menu, state flair (flag, bird, maps), the webmaster guides, the editor
demo bar, admin tools (link check, missing files, sources), emailed-code sign-in, forms, events, member
sign-in.

## License

MIT. Questions and changes: voad@VashonSoftware.com.
