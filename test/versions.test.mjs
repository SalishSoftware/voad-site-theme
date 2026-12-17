// Known good versions: marking, what changed since, restoring, and what a restore must leave alone. GitHub is a small copy in memory.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { adminVersions } from '../worker/versions.js';

const SITE = 'https://wa.example';
const env = { EDITORS: JSON.stringify([{ email: 'boss@example.com', name: 'Boss', admin: true }, { email: 'ed@example.com', name: 'Ed' }]) };
const id = (x) => createHash('sha1').update(JSON.stringify(x)).digest('hex');
let trees, commits, refs, tags, moveHead, clock;
// Files as { path: text } <-> Git trees.
function write(files) {
  const top = {};
  for (const [p, v] of Object.entries(files)) { const [head, ...rest] = p.split('/'); if (rest.length) (top[head] ??= {})[rest.join('/')] = v; else top[head] = v; }
  const tree = Object.entries(top).sort().map(([path, v]) => (typeof v === 'string' ? { path, mode: '100644', type: 'blob', sha: `b:${v}` } : { path, mode: '040000', type: 'tree', sha: write(v) }));
  const sha = id(tree); trees.set(sha, tree); return sha;
}
const read = (sha, at = '') => Object.assign({}, ...trees.get(sha).map((e) => (e.type === 'tree' ? read(e.sha, `${at}${e.path}/`) : { [at + e.path]: e.sha.slice(2) })));
function commit(tree, message, parents = []) { const c = { tree, message, parents, n: commits.size }; const sha = id(c); commits.set(sha, c); return sha; }
const save = (files, message) => (refs['heads/main'] = commit(write(files), message, refs['heads/main'] ? [refs['heads/main']] : []));
const live = () => read(commits.get(refs['heads/main']).tree);
async function github(url, { method, body }) {
  const path = new URL(url).pathname.replace('/repos/x/y', ''), data = body && JSON.parse(body);
  const ok = (o) => Response.json(o), no = (s) => Response.json({}, { status: s });
  let m;
  if (path === '/git/matching-refs/tags/known-good') return ok(Object.entries(refs).filter(([k]) => k.startsWith('tags/known-good')).map(([k, sha]) => ({ ref: `refs/${k}`, object: { type: tags.has(sha) ? 'tag' : 'commit', sha } })));
  if (method === 'GET' && (m = path.match(/^\/git\/tags\/(.+)$/))) return ok(tags.get(m[1]));
  if (path === '/git/tags') { const t = { ...data, object: { sha: data.object } }, sha = id(t); tags.set(sha, t); return ok({ sha }); }
  if (method === 'DELETE') { delete refs[path.replace('/git/refs/', '')]; return new Response(null, { status: 204 }); }
  if (method === 'GET' && (m = path.match(/^\/git\/ref\/(.+)$/))) return refs[m[1]] ? ok({ object: { type: 'commit', sha: refs[m[1]] } }) : no(404);
  if (method === 'GET' && (m = path.match(/^\/git\/commits\/(.+)$/))) { const c = commits.get(m[1]); return ok({ sha: m[1], message: c.message, tree: { sha: c.tree }, committer: { date: '2026-12-10T00:00:00Z' } }); }
  if (method === 'GET' && (m = path.match(/^\/git\/trees\/(.+)$/))) return ok({ tree: trees.get(m[1]) });
  if (method === 'GET' && (m = path.match(/^\/compare\/(.+)\.\.\.(.+)$/))) {
    const [a, b] = [m[1], m[2]].map((s) => read(commits.get(s).tree));
    return ok({ ahead_by: 1, base_commit: { sha: m[1], commit: { message: commits.get(m[1]).message, committer: { date: '2026-12-10T00:00:00Z' } } },
      commits: [{ commit: { message: `${commits.get(m[2]).message}\n\nEdited by Ed <ed@example.com>`, author: { name: 'bot' }, committer: { date: '2026-12-11T00:00:00Z' } } }], files: [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]).map((filename) => ({ filename, status: !a[filename] ? 'added' : !b[filename] ? 'removed' : 'modified', patch: `@@ -1 +1 @@\n-${a[filename] ?? ''}\n+${b[filename] ?? ''}` })) });
  }
  if (path === '/git/trees') {
    const files = read(data.base_tree);
    for (const e of data.tree) {
      for (const f of Object.keys(files)) if (f === e.path || f.startsWith(`${e.path}/`)) delete files[f];
      if (e.sha && e.type === 'tree') Object.assign(files, read(e.sha, `${e.path}/`)); else if (e.sha) files[e.path] = e.sha.slice(2);
    }
    return ok({ sha: write(files) });
  }
  if (path === '/git/commits') return ok({ sha: commit(data.tree, data.message, data.parents) });
  if (path === '/git/refs') { refs[data.ref.replace('refs/', '')] = data.sha; return ok({}); }
  if (method === 'PATCH' && (m = path.match(/^\/git\/refs\/(.+)$/))) {
    if (moveHead) { moveHead(); moveHead = null; }
    if (!data.force && !commits.get(data.sha).parents.includes(refs[m[1]])) return no(422);
    refs[m[1]] = data.sha; return ok({});
  }
  throw new Error(`${method} ${path}`);
}
const GOOD = { 'package.json': 'theme 1', 'src/content/pages/home.md': 'hello', 'src/data/site.json': 'phone 1', 'src/data/leadership.json': 'Ana may edit', 'src/assets/leadership/ana.jpg': 'ana', 'src/assets/images/a.jpg': 'a' };
const BAD = { 'package.json': 'theme 2', 'src/content/pages/home.md': 'broken', 'src/content/pages/own/spam.md': 'spam', 'src/data/site.json': 'phone 2', 'src/data/leadership.json': 'Ana left', 'src/assets/images/b.jpg': 'b', 'public/files/new.pdf': 'pdf' };
beforeEach(() => { trees = new Map(); commits = new Map(); tags = new Map(); refs = {}; clock = Date.parse('2026-12-16T12:00:00Z'); moveHead = null; });
async function call(body, { as = 'boss@example.com', origin = SITE, token = async () => 't', query = '' } = {}) {
  clock += 60_000;
  const r = await adminVersions(new Request(`${SITE}/admin/versions.json${query}`, { method: body ? 'POST' : 'GET', headers: { Origin: origin }, body: body && JSON.stringify(body) }), env, as, { repo: 'x/y', fetcher: github, token, now: new Date(clock) });
  return { status: r.status, ...(await r.json()) };
}

const mark = async (head, comment = '') => (await call({ action: 'mark', head, comment })).versions[0].id;

test('mark, then restore: content comes back, the roster and theme version stay, history is kept', async () => {
  const good = save(GOOD, 'good');
  assert.deepEqual((await call()).versions, []);
  const id = await mark(good, '  Ready for\nJanuary ');
  const bad = save(BAD, 'bad');
  const [v] = (await call()).versions;
  assert.deepEqual([v.sha, v.comment, v.by], [good, 'Ready for January', 'Boss']);
  assert.equal((await call({ action: 'restore', head: bad, id })).done, 'restored');
  assert.deepEqual(live(), { 'package.json': 'theme 2', 'src/content/pages/home.md': 'hello', 'src/data/site.json': 'phone 1', 'src/data/leadership.json': 'Ana left', 'src/assets/images/a.jpg': 'a', 'public/files/new.pdf': 'pdf' });
  const made = commits.get(refs['heads/main']);
  assert.deepEqual(made.parents, [bad]);
  assert.match(made.message, /Marked: Ready for January/);
  assert.match(made.message, /Edited by Boss <boss@example.com>/);
});
test('what changed since: the saves, who, and the words, without what a restore leaves alone', async () => {
  const id = await mark(save(GOOD, 'good'));
  save(BAD, 'bad');
  const c = await call(null, { query: `?since=${id}`, as: 'ed@example.com' });
  assert.deepEqual([c.saves[0].message, c.saves[0].who], ['bad', 'Ed']);
  assert.deepEqual(c.files.find((f) => f.path.endsWith('home.md')).lines, ['-hello', '+broken']);
  assert.deepEqual(c.files.find((f) => f.path.endsWith('new.pdf')).lines, []);
  assert.ok(!c.files.some((f) => /leadership|package/.test(f.path)));
  for (const q of ['known-good-20200101-000000', 'heads/main', '']) assert.equal((await call(null, { query: `?since=${q}` })).status, 404, q);
});
test('five marks at most, the oldest goes; any of them can be restored or removed', async () => {
  const ids = [];
  for (let n = 1; n <= 6; n++) ids.push(await mark(save({ ...GOOD, 'src/data/site.json': `phone ${n}` }, `v${n}`), `mark ${n}`));
  const { versions, head } = await call();
  assert.deepEqual(versions.map((v) => v.comment), ['mark 6', 'mark 5', 'mark 4', 'mark 3', 'mark 2']);
  assert.equal((await call({ action: 'restore', head: head.sha, id: ids[0] })).status, 409);
  assert.equal((await call({ action: 'remove', head: head.sha, id: ids[3] })).versions.length, 4);
  assert.equal(refs['heads/main'], head.sha, 'removing a mark leaves the site alone');
  assert.equal((await call({ action: 'restore', head: head.sha, id: ids[1] })).done, 'restored');
  assert.equal(live()['src/data/site.json'], 'phone 2');
});
test('marking the same version again only changes its comment, and drops no other mark', async () => {
  for (let n = 1; n <= 5; n++) await mark(save({ ...GOOD, 'src/data/site.json': `phone ${n}` }, `v${n}`), `mark ${n}`);
  await mark(refs['heads/main'], 'better words');
  assert.deepEqual((await call()).versions.map((v) => v.comment), ['better words', 'mark 4', 'mark 3', 'mark 2', 'mark 1']);
});
test('a mark made by 0.28.0 still works', async () => {
  refs['tags/known-good'] = save(GOOD, 'good');
  refs['tags/known-good-notes'] = refs['tags/known-good']; // someone's own tag: not ours
  const bad = save(BAD, 'bad');
  assert.deepEqual((await call()).versions.map((v) => v.id), ['known-good']);
  assert.equal((await call({ action: 'restore', head: bad, id: 'known-good' })).done, 'restored');
});
test('restoring twice does nothing the second time', async () => {
  const id = await mark(save(GOOD, 'good'));
  await call({ action: 'restore', head: save(BAD, 'bad'), id });
  const at = refs['heads/main'];
  assert.equal((await call({ action: 'restore', head: at, id })).done, 'same');
  assert.equal(refs['heads/main'], at);
});
test('a save made meanwhile is never lost', async () => {
  const id = await mark(save(GOOD, 'good'));
  const bad = save(BAD, 'bad'), newer = save({ ...BAD, 'src/data/site.json': 'phone 3' }, 'newer');
  assert.equal((await call({ action: 'restore', head: bad, id })).status, 409);
  moveHead = () => save({ ...BAD, 'src/data/site.json': 'phone 4' }, 'last second');
  assert.equal((await call({ action: 'restore', head: newer, id })).status, 409);
  assert.equal(live()['src/data/site.json'], 'phone 4');
});
test('only admins, only from this site, only marks', async () => {
  const id = await mark(save(GOOD, 'good'));
  const bad = save(BAD, 'bad');
  for (const as of ['ed@example.com', 'stranger@example.com', '']) for (const action of ['mark', 'restore', 'remove']) assert.equal((await call({ action, head: bad, id }, { as })).status, 403);
  assert.equal((await call({ action: 'restore', head: bad, id }, { origin: 'https://evil.example' })).status, 403);
  for (const wrong of ['../heads/main', 'v1.0', undefined]) for (const action of ['restore', 'remove']) assert.equal((await call({ action, head: bad, id: wrong })).status, 400);
  assert.equal((await call({ action: 'mark', head: 'main' })).status, 400);
  assert.equal((await call(null, { as: 'ed@example.com' })).admin, false);
  assert.equal(refs['heads/main'], bad);
  assert.equal((await call()).versions.length, 1);
});
test('a site not connected to GitHub says so', async () => {
  const token = async () => { throw new Error('not installed'); };
  assert.equal((await call(null, { token })).connected, false);
  assert.equal((await call({ action: 'mark', head: 'a'.repeat(40) }, { token })).status, 503);
});
