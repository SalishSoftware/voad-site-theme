// Passkeys end to end (ROADMAP 1.34): the real Worker under `wrangler dev` (workerd, a local D1) and real Chrome with its
// virtual authenticator. Adds a passkey on Site tools > Your sign-in, signs out, signs back in with the passkey button on
// the sign-in page, then removes the passkey. The Worker tests (test/passkeys.test.mjs) cover the refusals; this proves the
// browser side (public/js/passkey.js, the sign-in page script) and the library in the Workers runtime.
//
// Run: node tools/passkey-check.mjs. Everything it makes is in one folder under .tmp/, deleted on the way out.
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { join, resolve } from 'node:path';
import { openBrowser } from './smoke.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const TMP = join(ROOT, '.tmp');
const PREFIX = 'passkey-check-';
const SECRET = 'local-check-only';
const EMAIL = 'tester@example.com';
const port = 8790 + Math.floor(Math.random() * 200);
const site = `http://localhost:${port}`;

mkdirSync(TMP, { recursive: true });
for (const n of readdirSync(TMP)) { // a run that was killed hard leaves its folder; remove those over a day old
  const p = join(TMP, n);
  if (n.startsWith(PREFIX) && Date.now() - statSync(p).mtimeMs > 86400_000) remove(p);
}
const dir = join(TMP, `${PREFIX}${process.pid}-${Date.now()}`);
let dev, browser, failed = false;
const temp = join(dir, 'tmp');
async function cleanUp() {
  await browser?.close().catch((e) => console.warn(`Closing Chrome: ${e.message}`));
  if (dev?.pid && dev.exitCode === null) {
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(dev.pid), '/T', '/F'], { stdio: 'ignore' });
      else process.kill(-dev.pid, 'SIGTERM');
    } catch (e) { console.warn(`Stopping wrangler dev (${dev.pid}): ${e.message}`); }
    await new Promise((r) => (dev.exitCode !== null ? r() : dev.once('exit', r)));
  }
  for (let i = 0; i < 20 && !remove(dir, i === 19); i++) await new Promise((r) => setTimeout(r, 500));
  if (existsSync(dir)) console.warn(`Still there: ${dir}`);
}
process.on('SIGINT', () => cleanUp().finally(() => process.exit(130)));

function session() {
  const t = Math.floor(Date.now() / 1000);
  const body = `${Buffer.from(EMAIL).toString('base64url')}.${t + 3600}.code.${t}`;
  return `v2.${body}.${createHmac('sha256', SECRET).update(`session2|${body}`).digest('base64url')}`;
}
const step = (s) => console.log(`- ${s}`);

try {
  // Setup is inside the try, so a failure here still deletes the folder.
  mkdirSync(temp, { recursive: true });
  const assets = join(dir, 'assets');
  for (const [from, to] of [['public/js/passkey.js', 'js/passkey.js'], ['public/admin/passkeys', 'admin/passkeys'], ['public/admin/admin.css', 'admin/admin.css']]) {
    cpSync(join(ROOT, from), join(assets, to), { recursive: true });
  }
  writeFileSync(join(assets, 'admin/nav.js'), '// stand-in: the real nav.js needs the site build to fill in its placeholders\n');
  writeFileSync(join(assets, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(join(assets, 'admin/index.html'), '<!doctype html><title>Site tools</title><h1>Site tools</h1>');
  writeFileSync(join(dir, 'wrangler.jsonc'), JSON.stringify({
    name: 'passkey-check', main: join(ROOT, 'worker/index.js').replace(/\\/g, '/'), compatibility_date: '2026-11-20',
    vars: { EDITOR_REPO: 'example/site', SITE_NAME: 'Passkey Check VOAD', SIGNIN: 'email', SESSION_SECRET: SECRET,
      EDITORS: JSON.stringify([{ email: EMAIL, name: 'Tess Tester', admin: true }]) },
    d1_databases: [{ binding: 'FORMS_DB', database_name: 'passkey-check', database_id: '00000000-0000-0000-0000-000000000000' }],
    assets: { directory: './assets', binding: 'ASSETS', run_worker_first: ['/api/*', '/admin', '/admin/*'] },
  }, null, 1));
  // One command line (no separate arguments) because Windows needs the shell to find npx; every part is ours, no input.
  dev = spawn(`npx wrangler dev --config "${join(dir, 'wrangler.jsonc')}" --port ${port} --persist-to "${join(dir, 'state')}" --ip 127.0.0.1`, {
    cwd: dir, shell: process.platform === 'win32', detached: process.platform !== 'win32',
    env: { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp, WRANGLER_SEND_METRICS: 'false', WRANGLER_LOG_PATH: join(dir, 'logs') },
  });
  let log = '';
  dev.stdout.on('data', (d) => { log += d; });
  dev.stderr.on('data', (d) => { log += d; });
  await new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error(`wrangler dev did not start:\n${log}`)), 90_000);
    const look = setInterval(() => { if (/Ready on/.test(log)) { clearInterval(look); clearTimeout(t); ok(); } }, 250);
    dev.once('exit', (code) => { clearInterval(look); clearTimeout(t); no(new Error(`wrangler dev stopped (${code}):\n${log}`)); });
  });
  step(`Worker running at ${site}`);

  browser = await openBrowser(TMP);
  const page = await browser.context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) errors.push(`${r.status()} ${r.url()}`); });
  const cdp = await browser.context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
  } });

  await browser.context.addCookies([{ name: 'admin_session', value: session(), url: site }]);
  await page.goto(`${site}/admin/passkeys/`);
  await page.waitForSelector('#mine:not([hidden])');
  page.once('dialog', (d) => d.accept('Check key'));
  await page.click('#add');
  await page.waitForFunction(() => /added/.test(document.getElementById('say').textContent), null, { timeout: 15_000 })
    .catch(async (e) => { throw new Error(`${e.message}\nPage says: ${await page.textContent('#say')}`); });
  const name = await page.textContent('#key-rows td b');
  if (name !== 'Check key') throw new Error(`Expected the new passkey listed, found "${name}"`);
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
  if (credentials.length !== 1 || !credentials[0].isResidentCredential) throw new Error('The device should hold one discoverable passkey');
  step('Added a passkey on Site tools > Your sign-in');

  await browser.context.clearCookies();
  await page.goto(`${site}/api/login?next=/admin/passkeys/`);
  await page.waitForSelector('#pk-go', { state: 'visible' });
  await page.click('#pk-go');
  await page.waitForURL(`${site}/admin/passkeys/`, { timeout: 15_000 })
    .catch(async (e) => { throw new Error(`${e.message}\nPage says: ${await page.textContent('#msg')}`); });
  await page.waitForFunction(() => /Signed in as Tess Tester/.test(document.getElementById('state').textContent));
  const cookie = (await browser.context.cookies(site)).find((c) => c.name === 'admin_session');
  if (!/^v2\.[^.]+\.\d+\.passkey\./.test(cookie?.value ?? '')) throw new Error('Expected a passkey session cookie');
  step('Signed out, then signed in with the passkey button');

  const record = await page.textContent('#log');
  if (!/Signed in with a passkey/.test(record) || !/Passkey added/.test(record)) throw new Error(`Sign-in record is missing lines: ${record}`);
  step('Sign-in record shows the passkey sign-in and the new passkey');

  page.once('dialog', (d) => d.accept());
  await page.click('[data-remove]');
  await page.waitForSelector('#none:not([hidden])');
  step('Removed the passkey');

  if (errors.length) throw new Error(`Browser errors:\n${errors.join('\n')}`);
  console.log('Passkey check passed.');
} catch (e) {
  failed = true;
  console.error(`Passkey check FAILED: ${e.message}`);
} finally {
  await cleanUp();
}
process.exit(failed ? 1 : 0);

function remove(p, warn = true) {
  try { rmSync(p, { recursive: true, force: true }); return true; } catch (e) {
    if (warn) console.warn(`Could not delete ${p}: ${e.message}`);
    return false;
  }
}
