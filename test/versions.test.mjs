// Known good version: marking, restoring, and what a restore must leave alone. GitHub is a small copy in memory.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { adminVersions } from '../worker/versions.js';

const SITE = 'https://wa.example';
const env = { EDITORS: JSON.stringify([{ email: 'boss@example.com', name: 'Boss', admin: true }, { email: 'ed@example.com', name: 'Ed' }]) };
const id = (x) => createHash('sha1').update(JSON.stringify(x)).digest('hex');
let trees, commits, refs, moveHead;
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
  if (method === 'GET' && (m = path.match(/^\/git\/ref\/(.+)$/))) return refs[m[1]] ? ok({ object: { type: 'commit', sha: refs[m[1]] } }) : no(404);
  if (method === 'GET' && (m = path.match(/^\/git\/commits\/(.+)$/))) { const c = commits.get(m[1]); return ok({ sha: m[1], message: c.message, tree: { sha: c.tree }, committer: { date: '2026-12-10T00:00:00Z' } }); }
  if (method === 'GET' && (m = path.match(/^\/git\/trees\/(.+)$/))) return ok({ tree: trees.get(m[1]) });
  if (method === 'GET' && (m = path.match(/^\/compare\/(.+)\.\.\.(.+)$/))) {
    const [a, b] = [m[1], m[2]].map((s) => read(commits.get(s).tree));
    return ok({ ahead_by: 1, files: [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]).map((filename) => ({ filename, status: !a[filename] ? 'added' : !b[filename] ? 'removed' : 'modified' })) });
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
beforeEach(() => { trees = new Map(); commits = new Map(); refs = {}; moveHead = null; });
async function call(body, { as = 'boss@example.com', origin = SITE, token = async () => 't' } = {}) {
  const r = await adminVersions(new Request(`${SITE}/admin/versions.json`, { method: body ? 'POST' : 'GET', headers: { Origin: origin }, body: body && JSON.stringify(body) }), env, as, { repo: 'x/y', fetcher: github, token });
  return { status: r.status, ...(await r.json()) };
}

test('mark, then restore: content comes back, the roster and theme version stay, history is kept', async () => {
  const good = save(GOOD, 'good');
  assert.equal((await call()).good, null);
  assert.equal((await call({ action: 'mark', head: good })).done, 'marked');
  const bad = save(BAD, 'bad');
  const seen = await call();
  assert.equal(seen.good.sha, good);
  assert.ok(!seen.files.some((f) => /leadership|package/.test(f.path)), 'the list leaves out what is not restored');
  const r = await call({ action: 'restore', head: bad, good });
  assert.equal(r.done, 'restored');
  assert.deepEqual(live(), { 'package.json': 'theme 2', 'src/content/pages/home.md': 'hello', 'src/data/site.json': 'phone 1', 'src/data/leadership.json': 'Ana left', 'src/assets/images/a.jpg': 'a', 'public/files/new.pdf': 'pdf' });
  const made = commits.get(refs['heads/main']);
  assert.deepEqual(made.parents, [bad]);
  assert.match(made.message, /Edited by Boss <boss@example.com>/);
});
test('restoring twice does nothing the second time', async () => {
  const good = save(GOOD, 'good');
  await call({ action: 'mark', head: good });
  await call({ action: 'restore', head: save(BAD, 'bad'), good });
  const at = refs['heads/main'];
  assert.equal((await call({ action: 'restore', head: at, good })).done, 'same');
  assert.equal(refs['heads/main'], at);
});
test('a save made meanwhile is never lost', async () => {
  const good = save(GOOD, 'good');
  await call({ action: 'mark', head: good });
  const bad = save(BAD, 'bad'), newer = save({ ...BAD, 'src/data/site.json': 'phone 3' }, 'newer');
  assert.equal((await call({ action: 'restore', head: bad, good })).status, 409);
  moveHead = () => save({ ...BAD, 'src/data/site.json': 'phone 4' }, 'last second');
  assert.equal((await call({ action: 'restore', head: newer, good })).status, 409);
  assert.equal(live()['src/data/site.json'], 'phone 4');
});
test('only admins, only from this site, only for the marked version', async () => {
  const good = save(GOOD, 'good');
  await call({ action: 'mark', head: good });
  const bad = save(BAD, 'bad');
  for (const as of ['ed@example.com', 'stranger@example.com', '']) for (const action of ['mark', 'restore']) assert.equal((await call({ action, head: bad, good }, { as })).status, 403);
  assert.equal((await call({ action: 'restore', head: bad, good }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call({ action: 'restore', head: bad, good: bad })).status, 409);
  assert.equal((await call({ action: 'restore', head: 'main', good })).status, 400);
  assert.equal((await call(null, { as: 'ed@example.com' })).admin, false);
  assert.equal(refs['heads/main'], bad);
});
test('a site not connected to GitHub says so', async () => {
  const token = async () => { throw new Error('not installed'); };
  assert.equal((await call(null, { token })).connected, false);
  assert.equal((await call({ action: 'mark', head: 'a'.repeat(40) }, { token })).status, 503);
});
