// "Last known good version" (0.28.0, ROADMAP 1.17): Site tools > Known good version (/admin/versions/).
//   GET  /admin/versions.json   the marked version, the newest one, and what changed since
//   POST /admin/versions.json   admins only: { action: 'mark', head } or { action: 'restore', head, good }
// The mark is a Git tag, known-good, in the site's repo. Restoring adds one new save that puts the words, lists, settings, pictures and
// documents back as they were at the mark. Nothing is erased: every save in between stays in the history, so a restore can be undone.
// Left as they are now: the Leadership list and its photos (it decides who may sign in, so an old copy could let someone back in),
// the theme version, and the site's own code.
// `head` is the newest version the person was looking at: if someone has saved since, nothing happens and they are asked to look again.
import { editors, installationToken } from './email-signin.js';

const TAG = 'known-good';
const RESTORED = ['src/content', 'src/data', 'src/assets', 'public/files', 'public/members'];
const KEPT = ['src/data/leadership.json', 'src/assets/leadership'];
const inside = (path, folders) => folders.some((f) => path === f || path.startsWith(`${f}/`));
const SHA = /^[0-9a-f]{40}$/;
const answer = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const refuse = (status, message) => answer({ ok: false, message }, status);

class GitHubError extends Error { constructor(status, path) { super(`GitHub answered ${status} for ${path}`); this.status = status; } }

function client(token, repo, fetcher) {
  return async (path, { method = 'GET', body, optional = false } = {}) => {
    const res = await fetcher(`https://api.github.com/repos/${repo}${path}`, {
      method, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'voad-site-theme', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    });
    if (optional && res.status === 404) return null;
    if (!res.ok) throw new GitHubError(res.status, path.split('?')[0]);
    return res.json();
  };
}

/** The entry for a path in a saved version ({ type, mode, sha }), or null: walks down one folder at a time. */
async function entryAt(gh, rootTree, path, cache) {
  let sha = rootTree, entry = null;
  for (const part of path.split('/')) {
    if (entry && entry.type !== 'tree') return null;
    if (!cache.has(sha)) cache.set(sha, (await gh(`/git/trees/${sha}`)).tree);
    entry = cache.get(sha).find((e) => e.path === part);
    if (!entry) return null;
    sha = entry.sha;
  }
  return entry;
}

const brief = (c) => ({ sha: c.sha, date: c.committer?.date ?? c.commit?.committer?.date ?? null, message: String(c.message ?? c.commit?.message ?? '').split('\n')[0].slice(0, 200) });

async function state(gh) {
  const head = (await gh('/git/ref/heads/main')).object.sha;
  const ref = await gh(`/git/ref/tags/${TAG}`, { optional: true });
  // Someone may have made the tag by hand with a message ("annotated"): follow it to its version.
  const good = !ref ? null : ref.object.type === 'tag' ? (await gh(`/git/tags/${ref.object.sha}`)).object.sha : ref.object.sha;
  return { head, good };
}

async function report(gh) {
  const { head, good } = await state(gh);
  const out = { connected: true, ok: true, head: brief(await gh(`/git/commits/${head}`)), good: null, saves: 0, files: [], more: false };
  if (!good) return out;
  out.good = brief(await gh(`/git/commits/${good}`));
  if (good === head) return out;
  const c = await gh(`/compare/${good}...${head}`);
  out.saves = c.ahead_by ?? 0;
  const files = (c.files ?? []).filter((f) => inside(f.filename, RESTORED) && !inside(f.filename, KEPT));
  out.files = files.slice(0, 100).map((f) => ({ path: f.filename, change: f.status }));
  out.more = files.length > 100 || (c.files ?? []).length >= 300; // GitHub lists at most 300
  return out;
}

async function restore(gh, { head, good }, person) {
  const cache = new Map();
  const [now, then] = [await gh(`/git/commits/${head}`), await gh(`/git/commits/${good}`)];
  const swap = [];
  for (const path of RESTORED) {
    const [a, b] = [await entryAt(gh, now.tree.sha, path, cache), await entryAt(gh, then.tree.sha, path, cache)];
    // A folder the marked version didn't have yet stays: nothing restored links to it.
    if (b && b.type === 'tree' && a?.sha !== b.sha) swap.push({ path, mode: b.mode, type: 'tree', sha: b.sha });
  }
  if (!swap.length) return null;
  let tree = (await gh('/git/trees', { method: 'POST', body: { base_tree: now.tree.sha, tree: swap } })).sha;
  const keep = [];
  for (const path of KEPT) {
    const [a, b] = [await entryAt(gh, now.tree.sha, path, cache), await entryAt(gh, then.tree.sha, path, cache)];
    if (a && a.sha !== b?.sha) keep.push({ path, mode: a.mode, type: a.type, sha: a.sha });
    else if (!a && b) keep.push({ path, mode: b.mode, type: b.type, sha: null }); // removed since: stays removed
  }
  if (keep.length) tree = (await gh('/git/trees', { method: 'POST', body: { base_tree: tree, tree: keep } })).sha;
  if (tree === now.tree.sha) return null;
  const made = await gh('/git/commits', { method: 'POST', body: {
    message: `Restore the known good version of ${then.committer.date.slice(0, 10)} (${good.slice(0, 7)})\n\nThe Leadership list was left as it is.\nEdited by ${person.name} <${person.email}>`, tree, parents: [head],
  } });
  // Not forced: refused if someone saved in the last second.
  await gh('/git/refs/heads/main', { method: 'PATCH', body: { sha: made.sha, force: false } });
  return made.sha;
}

/** who: the signed-in person's email. */
export async function adminVersions(request, env, who, { repo, fetcher = fetch, token = installationToken } = {}) {
  const person = editors(env).find((e) => e.email === String(who ?? '').trim().toLowerCase());
  const admin = Boolean(person?.admin);
  let body = null;
  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== new URL(request.url).origin) return refuse(403, 'Not from this site.');
    if (!admin) return refuse(403, 'Only the site’s admins can do this. The Leadership list says who they are.');
    body = await request.json().catch(() => ({}));
    if (!['mark', 'restore'].includes(body?.action) || !SHA.test(body.head ?? '') || (body.action === 'restore' && !SHA.test(body.good ?? ''))) return refuse(400, 'That request was incomplete. Reload the page.');
  } else if (request.method !== 'GET') return refuse(405, 'Not supported.');

  let pass;
  try { pass = await token(env, repo); } catch (e) {
    console.warn('Known good version:', e.message);
    return body ? refuse(503, 'This site is not connected to GitHub for saving yet.') : answer({ connected: false, ok: true, admin });
  }
  const gh = client(pass, repo, fetcher);
  try {
    let done = '';
    if (body) {
      const s = await state(gh);
      if (s.head !== body.head) return refuse(409, 'Someone saved a change since you opened this page. Reload it and look again.');
      if (body.action === 'mark') {
        if (s.good !== body.head) {
          if (s.good) await gh(`/git/refs/tags/${TAG}`, { method: 'PATCH', body: { sha: body.head, force: true } });
          else await gh('/git/refs', { method: 'POST', body: { ref: `refs/tags/${TAG}`, sha: body.head } });
        }
        done = 'marked';
      } else {
        if (!s.good || s.good !== body.good) return refuse(409, 'The marked version has changed since you opened this page. Reload it and look again.');
        done = (await restore(gh, body, person)) ? 'restored' : 'same';
      }
    }
    return answer({ ...(await report(gh)), admin, done });
  } catch (e) {
    console.error('Known good version', e);
    if (body?.action === 'restore' && (e.status === 409 || e.status === 422)) return refuse(409, 'Someone saved a change at the same moment, so nothing was restored. Reload the page and try again.');
    return refuse(502, 'GitHub did not answer as expected. Reload this page to see where things stand.');
  }
}
