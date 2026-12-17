# Skins

A skin is the look of a site: type, colors, spacing, header, menu, footer, cards, buttons and hero. The content, the
site's own logos (`src/assets/logo.*`, `logo-footer.*`) and its state touches (flag, bird, county map) stay the same in
every skin.

**Choosing one:** an editor picks it under Site Settings > Design (saved as `skin` in `src/data/site.json`), and can change it
back the same way. `astro.config.mjs` sets the design a site starts with, and the level, which only code can change:

```js
voad({ repo, worker, name, skin: 'neighbor', level: 'regional' })
```

Pictures for people choosing: https://new.voad.net/designs/. The full gallery (`docs/skins/index.html`) shows every skin at every level, on Washington's content.

## Options

| Option | Values | What |
|---|---|---|
| `skin` | `'classic'` (default), `'civic'`, `'beacon'`, `'neighbor'` | The look. `classic` is the original look and changes nothing: a site that does not set `skin` and `level` builds exactly as before. |
| `level` | `'state'` (default), `'national'`, `'regional'` (`'local'` also works) | Whose site this is. National gets National VOAD orange and a bolder frame; regional (county VOADs, COADs, long-term recovery groups) is lighter and simpler: shorter header and hero, less decoration. |

Environment variables `VOAD_SKIN` and `VOAD_LEVEL` override both options for one build, to try a skin without editing the
site: `VOAD_SKIN=beacon VOAD_LEVEL=national npm run build`.

The look is chosen at build time and costs a visitor nothing extra: a site loads only its own skin's CSS (the Atkinson
Hyperlegible font files are in the build only for `beacon`).

## The skins

| Skin | For | What it changes |
|---|---|---|
| `classic` | Every live state site today | Nothing. Navy and orange, Manrope and Montserrat. With a level other than `state` it changes only a few colors and spaces. |
| `civic` | A state VOAD that wants a calm, institutional look | Serif headings from the system, square 4 px corners, thin rules, light hero, slate-blue and gold. |
| `beacon` | National VOAD, or a state that wants to stand out in an emergency | Self-hosted Atkinson Hyperlegible (made for low vision), larger type, thick rules, deep blue hero with a bright band, capital-letter buttons and menu. |
| `neighbor` | County VOADs, COADs, long-term recovery groups | System rounded type, warm paper background, teal and amber, big radius, pill buttons and menu, soft shadows. |

Every skin includes everything else: light and dark mode, search, the language menu, forms, calendar, activation banner,
incidents with live alerts, members-only pages and Site tools. A VOAD loses nothing by choosing one over another.

## Levels

| Level | Look |
|---|---|
| `national` | National VOAD orange (`#f58220`) as the accent, a dark or warm hero, a heavier top band, the largest hero. Text on orange is dark, and orange is never used for small text (a darker `#9a4a00` is). |
| `state` | The skin's own colors. |
| `regional` | Header, hero and page header are shorter, sections are tighter, decoration (hero texture, side bars, thick bands) is left out, the footer is compact. |

## Public and internal

Public pages and internal surfaces look clearly different, so people know where they are.

* **Site tools** (`/admin/`, Activation banner, Form answers, the papers) show a band at the top: "Site tools" and
  "State VOAD staff only. Visitors do not see these pages." (the level names the audience: National VOAD, State VOAD,
  Local VOAD). The band and accent color follow the skin and level; the rest of the workspace look is the same everywhere.
  The editor (`/admin/edit/`) is Sveltia CMS and cannot be restyled; it keeps its own look and the publishing notices bar.
* **Members-only pages** on the public site: any page whose address starts `/members/` or `/internal/` (or a page
  layout that passes `area="internal"` to `Base.astro`) gets a "Members only" band, a neutral grey background, plainer
  squared cards and denser text.
* `classic` at the `state` level is left exactly as it was: no band, no change.

Internal pages carry `<html data-area="internal">`; public pages `data-area="public"`.

## What every skin styles

Forms (ready, Sending, Not sent, Sent; the Turnstile box; Mailchimp sign-up and contact forms), events calendar,
activation banner (Monitoring and Activated; No banner shows nothing), capabilities and incidents lists, the Exercise
label ("Exercise, not a real commitment" on the tag, plus the striped card), news posts, leadership cards, Pagefind
search, the language menu, National shared pages' "Maintained by National VOAD" note, network feed embeds, and
partner cards.

### Partner and integration blocks

A generic "provided by" card for future embeds (Crisis Cleanup links, 211 listings, EOC status). Put this markup in a
page's text or a component; every skin styles it:

```html
<aside class="partner-card" data-partner="crisis-cleanup">
  <p class="partner-by">Provided by <a href="https://www.crisiscleanup.org">Crisis Cleanup</a></p>
  <h3>Request or offer cleanup help</h3>
  <div class="partner-body"><p>...</p></div>
  <p class="partner-note">Updated every hour. Run by Crisis Cleanup, not by this site.</p>
</aside>
```

Add `feed-embed` to the class for something read from another VOAD's network feed. An `<iframe>` inside is
sized to the card; remember the site's Content-Security-Policy (`frame-src` in `public/_headers`) must allow its host.

## How it works

* `src/styles/site.css` is unchanged apart from the new `.partner-card` and `.members-band` parts; it is the classic look.
* `tools/skins.mjs` holds the skin list, checks the options and serves `virtual:voad-skin`, which `Base.astro` imports
  after `site.css`. For classic at the state level it is empty.
* `src/styles/skins/base.css` turns design tokens into the look of every part. Each skin file
  (`civic.css`, `beacon.css`, `neighbor.css`) sets the tokens (`--sk-*`: fonts, sizes, colors, radius, header, hero,
  footer, banners) once for the skin, then again for `[data-level="national"]` and `[data-level="regional"]`, and adds a
  few rules of its own. A new skin is mostly a token list.
* Skin rules start with `:where([data-skin])`, so they weigh the same as `site.css`: **a state's own
  `src/custom.css` is loaded last and still wins**, including for the legacy variables `--navy`, `--blue`, `--orange`
  (each skin maps them to its own colors).
* `<html>` carries `data-skin`, `data-level` and `data-area` only when a skin or level is on.
* No per-state components: one set of components, many looks.

## Accessibility

`node tools/check-skins.mjs` checks the color pairs every skin uses at every level, **in light and in dark mode**: text 4.5:1,
controls and focus rings 3:1 (`--verbose` lists each pair; dark pairs are marked DARK). All skins pass in both modes. Focus is a thick outline in every skin (a lighter one on dark
bands), and `prefers-reduced-motion` stops animations and transitions in every skin. The check works on the token
colors (flat backgrounds); the hero texture in `beacon` is faint and was checked by eye.

`classic` had two gaps until 0.27.0 (form field borders and the orange focus ring on white). Its ring is now navy on light
backgrounds and orange on the dark bands, and the checker holds it to the same rules as the others.

## Dark mode

Every site has a dark mode. It follows the visitor's device (`prefers-color-scheme`) until they use the sun/moon switch in
the header, which overrides it and is remembered in `localStorage` (key `theme`, the same key Site tools uses).

* `public/js/theme-init.js` runs in `<head>` before the page paints and sets `<html data-theme="light|dark">` (a file, not
  an inline script, because the Content-Security-Policy is `script-src 'self'`; it is tiny and blocks rendering for a
  fraction of a millisecond, so there is no flash of the wrong theme). `public/js/theme-toggle.js` is the switch: a
  `<button aria-pressed>` with a fixed hidden label "Dark mode", keyboard usable, with the skin's focus ring. With
  scripts blocked the device's choice still applies through CSS.
* Colors: `src/styles/dark.css` (shared) and `src/styles/skins/<skin>.dark.css` (a dark token list per skin, with the
  national and regional differences) are written once with selectors that start `:root[data-theme="dark"]`;
  `darkCss()` in `tools/skins.mjs` serves them as `virtual:voad-dark.css` and adds the copy for
  `@media (prefers-color-scheme: dark)`. `Base.astro` imports it after the skin, so the dark tokens win over every level.
* The `classic` look has no tokens, so `dark.css` re-points its legacy variables (`--ink`, `--tint`, `--navy` becomes the light
  heading color and so on) on `<body>`, while the bands (hero, page header, footer, alert bar) keep the site's own `--navy`
  through `--d-band`. A state's `custom.css` brand colors therefore still show in the bands.
* Rules for anything `site.css` or a skin paints with a fixed light color (white cards, form fields, pale chips) are in
  `dark.css` and read the tokens. **New CSS should use the variables (`--ink`, `--line`, `--tint`, `--muted`, `--paper`, or
  the `--sk-*` tokens), not fixed light colors**; if it needs one, add a dark rule to `dark.css`.
* Logos with a transparent background get a white plate in the header in dark mode, unless the site has a logo for dark
  backgrounds: Site Settings > Logo for dark mode (`logo_on_dark`), or a file `src/assets/logo-dark.*`.
* Printing from dark mode prints the dark page; use the browser's "background graphics off" option or switch to light first.
* Sites outside the theme reuse this: copy `theme-init.js`, `theme-toggle.js` and the output of `darkCss(theme, 'classic')`
  (see `nvoad-preview/tools/make-dark.mjs`).

## Making the gallery

```
VOAD_SKIN=civic VOAD_LEVEL=regional npm run build     # in a site, once per skin and level; copy dist to <root>/civic-regional
node tools/skin-gallery.mjs <root> docs/skins          # screenshots (webp) beside docs/skins/index.html
node tools/skin-gallery.mjs <root> docs/skins --dark   # the dark-mode shots (*-dark.webp)
node tools/make-gallery-page.mjs                       # rewrite docs/skins/index.html
```

`tools/skin-specimen.mjs` writes extra pages (forms, events, network and partners, people, members only) into each
build so the parts the content does not show can be photographed; the gallery tool starts and removes its own Chrome
profile under `.tmp/`.
