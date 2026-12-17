// Look-only Site tools (0.28.0, ROADMAP 1.17): with the var ADMIN_LOOK "on", anyone may look at Site tools, the two guides and the
// editor demo. Everything else under /admin still needs a sign-in: this is a list of what is open, so a new page starts closed.
// For sites whose editor is the demo (saving off); the build stops if ADMIN_LOOK is on with a real editor.
const OPEN_FILES = new Set(['/admin', '/admin/', '/admin/index.html', '/admin/nav.js', '/admin/page-toc.js', '/admin/tour.js', '/admin/tour.json',
  '/admin/admin.css', '/admin/flair.css', '/admin/flair.js', '/admin/sveltia-cms.js', '/admin/edit']);
const OPEN_FOLDERS = ['/admin/edit/', '/admin/chunks/', '/admin/flair/', '/admin/docs/editing-guide/', '/admin/docs/how-it-works/', '/admin/docs/state-map/'];
export const SIGN_IN = '/admin/sign-in';

export const lookOn = (env) => env.ADMIN_LOOK === 'on';
/** May a visitor who isn't signed in open this address? Only plainly spelled ones: no %2F, no backslash, no double slash. */
export function openToLook(env, method, pathname) {
  if (!lookOn(env) || !['GET', 'HEAD'].includes(method)) return false;
  if (!/^(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)+\/?$/.test(pathname)) return false;
  return OPEN_FILES.has(pathname) || OPEN_FOLDERS.some((f) => pathname.startsWith(f));
}
/** What status.json tells a visitor: when the site was published. No changes, requests or names. */
export function visitorStatus(env) {
  const meta = env.CF_VERSION_METADATA;
  return { visitor: true, published: meta?.timestamp ? { time: meta.timestamp } : null, build: null, changes: null, downloads: null, health: null, githubConnected: false };
}
