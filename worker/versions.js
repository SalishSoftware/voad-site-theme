// "Known good versions" (0.28.0, ROADMAP 1.17; five with comments since 0.29.0): Site tools > Known good versions (/admin/versions/).
//   GET  /admin/versions.json             the marked versions, newest first, and the newest version of the site
//   GET  /admin/versions.json?since=<id>  what changed since one of them: the saves, and the words added and taken away
//   POST /admin/versions.json             admins only: { action: 'mark', head, comment }, { action: 'restore', head, id } or { action: 'remove', head, id }
// A mark is a Git tag, known-good-<date>-<time>, in the site's repo; its message is the comment, its tagger the person. Five at most: a
// sixth drops the oldest. (A plain tag "known-good", from 0.28.0, still counts.) Restoring adds one new save that puts the words,
// lists, settings, pictures and documents back as they were at the mark. Nothing is erased: every save in between stays in the history.
// Left as they are now: the Leadership list and its photos (it decides who may sign in, so an old copy could let someone back in),
// the theme version, the site's own code, and the database (form answers, members, needs, activation).
// `head` is the newest version the person was looking at: if someone has saved since, nothing happens and they are asked to look again.
import { editors, installationToken } from './email-signin.js';

const TAG = 'known-good';
const ID = /^known-good(-\d{8}-\d{6})?$/;
const MOST = 5;
const NONE = '(no comment)'; // a Git tag wants some message
const FILES = 100, SAVES = 100, LINES = 60; // the most shown under "What's changed since"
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
    return res.status === 204 ? null : res.json();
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

const first = (text) => String(text ?? '').split('\n')[0].slice(0, 200);
const brief = (c) => ({ sha: c.sha, date: c.committer?.date ?? c.commit?.committer?.date ?? null, message: first(c.message ?? c.commit?.message) });
const headOf = async (gh) => (await gh('/git/ref/heads/main')).object.sha;

/** The marks, newest first: [{ id, sha, comment, by, marked }]. */
async function marks(gh) {
  const refs = (await gh(`/git/matching-refs/tags/${TAG}`)).map((r) => ({ id: r.ref.replace('refs/tags/', ''), object: r.object })).filter((r) => ID.test(r.id));
  const list = await Promise.all(refs.map(async ({ id, object }) => {
    if (object.type !== 'tag') return { id, sha: object.sha, comment: '', by: '', marked: null };
    const t = await gh(`/git/tags/${object.sha}`);
    const comment = String(t.message ?? '').trim();
    return { id, sha: t.object.sha, comment: comment === NONE ? '' : comment, by: t.tagger?.name ?? '', marked: t.tagger?.date ?? null };
  }));
  return list.sort((x, y) => (x.id < y.id ? 1 : -1)); // the names hold the time; the plain one from 0.28.0 comes last
}

const putBack = (path) => Boolean(path) && inside(path, RESTORED) && !inside(path, KEPT);
const changed = (c) => (c.files ?? []).filter((f) => putBack(f.filename) || putBack(f.previous_filename));
const capped = (c) => (c.files ?? []).length >= 300; // GitHub lists at most 300

async function report(gh) {
  const head = await headOf(gh);
  const versions = await Promise.all((await marks(gh)).map(async (m) => {
    const c = await gh(`/compare/${m.sha}...${head}`);
    return { ...m, version: brief(c.base_commit), saves: c.ahead_by ?? 0, files: changed(c).length, more: capped(c) };
  }));
  return { connected: true, ok: true, most: MOST, head: brief(await gh(`/git/commits/${head}`)), versions };
}

/** What changed since a mark: the saves, newest first, and each file with its changed lines. */
async function changes(gh, id) {
  const m = (await marks(gh)).find((x) => x.id === id);
  if (!m) return null;
  const c = await gh(`/compare/${m.sha}...${await headOf(gh)}`);
  const saves = (c.commits ?? []).map((x) => ({
    message: first(x.commit.message), date: x.commit.committer?.date ?? null,
    who: x.commit.message.match(/^Edited by (.+?) </m)?.[1] ?? x.commit.author?.name ?? '',
  })).reverse();
  const all = changed(c);
  const files = all.slice(0, FILES).map((f) => {
    const lines = /\.(md|json)$/.test(f.filename) ? (f.patch ?? '').split('\n').filter((l) => /^[+-]/.test(l) && l.slice(1).trim()) : [];
    return { path: f.filename, was: f.previous_filename ?? '', change: f.status, lines: lines.slice(0, LINES).map((l) => l.slice(0, 400)), cut: Math.max(0, lines.length - LINES) };
  });
  return { ok: true, id, count: c.ahead_by ?? saves.length, saves: saves.slice(0, SAVES), files, more: all.length > FILES || capped(c) };
}

const unmark = (gh, id) => gh(`/git/refs/tags/${id}`, { method: 'DELETE' });

async function mark(gh, head, comment, person, now) {
  const before = await marks(gh);
  const id = `${TAG}-${now.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}`;
  const tag = await gh('/git/tags', { method: 'POST', body: { tag: id, message: comment || NONE, object: head, type: 'commit', tagger: { name: person.name, email: person.email, date: now.toISOString() } } });
  await gh('/git/refs', { method: 'POST', body: { ref: `refs/tags/${id}`, sha: tag.sha } });
  // Only now that the new mark is safe: drop an earlier mark on this same version (its comment is replaced), and any past the limit.
  const others = before.filter((m) => m.sha !== head);
  for (const m of [...before.filter((x) => x.sha === head), ...others.slice(MOST - 1)]) await unmark(gh, m.id);
}

async function restore(gh, head, { sha: good, comment }, person) {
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
    message: `Restore the known good version of ${then.committer.date.slice(0, 10)} (${good.slice(0, 7)})\n\n${comment ? `Marked: ${comment}\n` : ''}The Leadership list was left as it is.\nEdited by ${person.name} <${person.email}>`, tree, parents: [head],
  } });
  // Not forced: refused if someone saved in the last second.
  await gh('/git/refs/heads/main', { method: 'PATCH', body: { sha: made.sha, force: false } });
  return made.sha;
}

/** who: the signed-in person's email. */
export async function adminVersions(request, env, who, { repo, fetcher = fetch, token = installationToken, now = new Date() } = {}) {
  const person = editors(env).find((e) => e.email === String(who ?? '').trim().toLowerCase());
  const admin = Boolean(person?.admin);
  let body = null;
  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== new URL(request.url).origin) return refuse(403, 'Not from this site.');
    if (!admin) return refuse(403, 'Only the site’s admins can do this. The Leadership list says who they are.');
    body = await request.json().catch(() => ({}));
    if (!['mark', 'restore', 'remove'].includes(body?.action) || !SHA.test(body.head ?? '') || (body.action !== 'mark' && !ID.test(body.id ?? ''))) return refuse(400, 'That request was incomplete. Reload the page.');
  } else if (request.method !== 'GET') return refuse(405, 'Not supported.');

  let pass;
  try { pass = await token(env, repo); } catch (e) {
    console.warn('Known good versions:', e.message);
    return body ? refuse(503, 'This site is not connected to GitHub for saving yet.') : answer({ connected: false, ok: true, admin });
  }
  const gh = client(pass, repo, fetcher);
  try {
    const since = new URL(request.url).searchParams.get('since');
    if (!body && since !== null) {
      const found = ID.test(since) ? await changes(gh, since) : null;
      return found ? answer(found) : refuse(404, 'That mark is no longer there. Reload the page.');
    }
    let done = '';
    if (body) {
      if ((await headOf(gh)) !== body.head) return refuse(409, 'Someone saved a change since you opened this page. Reload it and look again.');
      if (body.action === 'mark') {
        await mark(gh, body.head, String(body.comment ?? '').replace(/\s+/g, ' ').trim().slice(0, 200), person, now);
        done = 'marked';
      } else {
        const chosen = (await marks(gh)).find((m) => m.id === body.id);
        if (!chosen) return refuse(409, 'That mark is no longer there. Reload the page and look again.');
        if (body.action === 'remove') { await unmark(gh, chosen.id); done = 'removed'; }
        else done = (await restore(gh, body.head, chosen, person)) ? 'restored' : 'same';
      }
    }
    return answer({ ...(await report(gh)), admin, done });
  } catch (e) {
    console.error('Known good versions', e);
    if (body?.action === 'restore' && (e.status === 409 || e.status === 422)) return refuse(409, 'Someone saved a change at the same moment, so nothing was restored. Reload the page and try again.');
    return refuse(502, 'GitHub did not answer as expected. Reload this page to see where things stand.');
  }
}
