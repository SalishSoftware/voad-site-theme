declare const __VOAD_PREVIEW__: boolean;
/** The VOAD's real site, not a preview of it (voad({ live }), or preview: false). */
declare const __VOAD_LIVE__: boolean;
declare const __VOAD_CREDIT__: boolean;
/** voad({ platform }): the "Runs on the VOAD.net platform" badge in the footer (on unless false). */
declare const __VOAD_PLATFORM__: boolean;
/** voad({ proposed }): the real site this one is only a proposal for, or null. */
declare const __VOAD_PROPOSED__: null | { url: string; name: string };
/** Where the footer's Privacy and Accessibility links go: the site's own page, or the theme's. */
declare const __VOAD_LEGAL__: { privacy: string; accessibility: string };
declare const __VOAD_ANALYTICS__: string;
declare const __VOAD_TURNSTILE__: string;
/** voad({ name }): the short site name. */
declare const __VOAD_NAME__: string;
declare const __VOAD_SKIN__: string;
/** Two-letter state code for NWS alerts (src/lib/nws.mjs), or null. */
declare const __VOAD_STATE__: string | null;
declare const __VOAD_LEVEL__: string;
/** True when the site has a members area ("MEMBERS": "on" in wrangler.jsonc, theme 0.26.0). */
declare const __VOAD_MEMBERS__: boolean;
/** The site runs the Worker, so /api/* answers (false: static files only, as on the state previews). */
declare const __VOAD_WORKER__: boolean;
/** Offline copies (voad({ offline }), ROADMAP 1.29): public/js/offline.js starts the service worker. */
declare const __VOAD_OFFLINE__: boolean;
/** The help requests board's read-only offline copy (voad({ offline: { board: true } }), docs/offline-board.md). */
declare const __VOAD_OFFLINE_BOARD__: boolean;
declare module 'virtual:voad-skin';
/** National VOAD's shared pages for this site (tools/national.mjs), or null when the site doesn't show them. */
declare const __VOAD_NATIONAL__: null | {
  name: string; owner: string; site: string; base: string; date: string;
  pages: { id: string; path: string; title: string; order: number; hidden: boolean }[];
};
