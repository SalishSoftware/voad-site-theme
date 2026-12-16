#!/usr/bin/env node
// Roster v1 (ADR-0026): src/data/leadership.json is the one list of who holds which role. The public
// Leadership page, the editor list (EDITORS in wrangler.jsonc) and the Cloudflare Access policy for /admin
// all come from it; nobody edits those separately.
//
// Each person in leadership.json "people" may carry, besides name/role/org/phone/contact/photo/bio:
//   email      private; never shown on the site. Needed for sign-in.
//   access     "none" (default), "editor" (edits the site) or "admin" (edits, and gets the quarterly access report)
//   starts     YYYY-MM-DD the role began
//   term_ends  YYYY-MM-DD the term ends. Rights last grace_days more (default 60), then lapse by themselves.
//   status     "active" (default), "pending" (not confirmed yet: no rights, not shown), "lapsed", "ended" (not shown)
//   sponsor    who confirmed the role (a current admin, National, the board...)
//   evidence   what it rests on (minutes, an election notice, National's list, the org's email domain...)
//   show       false keeps the person off the public page (the webmaster, for example)
// Access needs email, sponsor and evidence (level L2 in ADR-0026); without them the person gets no rights.
//
//   voad-roster [check]           list everyone's rights and anything missing (exit 1 on errors)
//   voad-roster sync              write EDITORS in wrangler.jsonc from the roster
//   voad-roster access <policy>   compare a Cloudflare Access policy with the roster; --apply to update it
//                                 (token: CF_ACCESS_TOKEN, or --token-file <path>; account: CF_ACCOUNT_ID or wrangler.jsonc)
//   voad-roster report            print the access report the Worker emails each quarter
//
// Members (0.16.0): src/data/member-people.json lists the people who may sign in to /members/ and who show in the members-only
// directory (name, role, org, email, phone, listed, status, term_ends). `voad-roster sync` also writes them into the MEMBERS var
// of wrangler.jsonc, which only the Worker reads. Editors are members too, without being listed here.
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reportText } from '../worker/roster-report.js';

export const GRACE_DAYS = 60;
const STATUSES = ['active', 'pending', 'lapsed', 'ended'];
const ACCESS = ['none', 'editor', 'admin'];
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '') && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const blank = (v) => v === undefined || v === null || String(v).trim() === '';

/** leadership.json people, with each one's effective status and rights worked out for `on` (YYYY-MM-DD). */
export function readRoster(root, on = today()) {
  const file = join(root, 'src', 'data', 'leadership.json');
  const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const grace = Number.isInteger(data.grace_days) ? data.grace_days : GRACE_DAYS;
  const errors = [], warnings = [];
  const people = (data.people ?? []).map((p, i) => {
    const who = p.name || `person ${i + 1}`;
    const status = p.status || 'active';
    const access = p.access || 'none';
    if (!STATUSES.includes(status)) errors.push(`${who}: status "${status}" is not one of ${STATUSES.join(', ')}`);
    if (!ACCESS.includes(access)) errors.push(`${who}: access "${access}" is not one of ${ACCESS.join(', ')}`);
    for (const k of ['starts', 'term_ends']) if (!blank(p[k]) && !isDate(p[k])) errors.push(`${who}: ${k} "${p[k]}" is not a date (YYYY-MM-DD)`);
    if (!blank(p.email) && !EMAIL.test(String(p.email).trim())) errors.push(`${who}: email "${p.email}" is not an email address`);
    // Rights run to the end of term plus the grace period.
    const until = isDate(p.term_ends) ? addDays(p.term_ends, grace) : undefined;
    const effective = status === 'active' && until && until < on ? 'lapsed' : status;
    let rights = 'none';
    if (access !== 'none') {
      const missing = ['email', 'sponsor', 'evidence'].filter((k) => blank(p[k]));
      if (effective !== 'active') warnings.push(`${who}: ${access} access is off (${effective}${effective === 'lapsed' && until ? ` since ${until}` : ''})`);
      else if (missing.length) warnings.push(`${who}: ${access} access is off until the roster has their ${missing.join(', ')}`);
      else {
        rights = access;
        if (!until) warnings.push(`${who}: no term end, so ${access} access never lapses by itself`);
      }
    }
    if (effective === 'active' && until && until < addDays(on, 90) && rights !== 'none') warnings.push(`${who}: ${access} access lapses on ${until} unless the term is renewed`);
    return { ...p, email: blank(p.email) ? undefined : String(p.email).trim().toLowerCase(), status, access, effective, until, rights };
  });
  const seen = new Map();
  for (const p of people.filter((p) => p.rights !== 'none')) {
    if (seen.has(p.email)) errors.push(`${p.name}: ${p.email} is also listed for ${seen.get(p.email)}`);
    seen.set(p.email, p.name);
  }
  return { file, grace, people, errors, warnings };
}

/** The Worker's EDITORS list: everyone with rights now, with the date their rights end. */
export function editorList(roster) {
  return roster.people.filter((p) => p.rights !== 'none').map((p) => ({
    email: p.email, name: p.name,
    ...(p.role ? { role: p.role } : {}),
    ...(p.until ? { until: p.until } : {}),
    ...(p.rights === 'admin' ? { admin: true } : {}),
  }));
}

/** wrangler.jsonc text with its EDITORS var replaced; throws if there is no EDITORS line to replace. */
export function withEditors(text, list) {
  const line = /^([ \t]*"EDITORS"\s*:\s*)"(?:[^"\\]|\\.)*"(,?)/m;
  if (!line.test(text)) throw new Error('wrangler.jsonc has no "EDITORS": "..." line in vars');
  return text.replace(line, (_, start, comma) => `${start}${JSON.stringify(JSON.stringify(list))}${comma}`);
}

/** Writes EDITORS into the site's wrangler.jsonc. Returns 'changed', 'same' or 'none' (no wrangler.jsonc or no EDITORS). */
export function syncEditors(root, roster = readRoster(root)) {
  const path = join(root, 'wrangler.jsonc');
  if (!existsSync(path)) return 'none';
  const text = readFileSync(path, 'utf8');
  if (!/"EDITORS"\s*:/.test(text)) return 'none';
  const next = withEditors(text, editorList(roster));
  if (next === text) return 'same';
  writeFileSync(path, next);
  return 'changed';
}

// ---- members (0.16.0) -------------------------------------------------------------------------------
/** member-people.json people, checked, with each one's effective status on `on`. Access ends on term_ends itself (no grace). */
export function readMembers(root, on = today()) {
  const file = join(root, 'src', 'data', 'member-people.json');
  const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const errors = [], warnings = [];
  const people = (data.people ?? []).map((p, i) => {
    const who = p.name || `member ${i + 1}`;
    const status = p.status || 'active';
    if (blank(p.name)) errors.push(`${who}: a name is needed`);
    if (!['active', 'ended'].includes(status)) errors.push(`${who}: status "${status}" is not active or ended`);
    if (!blank(p.term_ends) && !isDate(p.term_ends)) errors.push(`${who}: term_ends "${p.term_ends}" is not a date (YYYY-MM-DD)`);
    if (!blank(p.email) && !EMAIL.test(String(p.email).trim())) errors.push(`${who}: email "${p.email}" is not an email address`);
    const effective = status === 'active' && isDate(p.term_ends) && p.term_ends < on ? 'lapsed' : status;
    if (effective === 'active' && blank(p.email)) warnings.push(`${who}: no email, so they can't sign in (they still show in the directory)`);
    if (effective === 'active' && !isDate(p.term_ends)) warnings.push(`${who}: no term end, so member access never lapses by itself`);
    return { ...p, email: blank(p.email) ? undefined : String(p.email).trim().toLowerCase(), status, effective };
  });
  const seen = new Set();
  for (const p of people.filter((p) => p.effective === 'active' && p.email)) {
    if (seen.has(p.email)) errors.push(`${p.name}: ${p.email} is listed twice`);
    seen.add(p.email);
  }
  return { file, people, errors, warnings, exists: existsSync(file) };
}

/** The Worker's MEMBERS list: current members only. */
export function memberList(members) {
  return members.people.filter((p) => p.effective === 'active').map((p) => ({
    name: String(p.name).trim(),
    ...(p.email ? { email: p.email } : {}),
    ...(blank(p.role) ? {} : { role: String(p.role).trim() }),
    ...(blank(p.org) ? {} : { org: String(p.org).trim() }),
    ...(blank(p.phone) ? {} : { phone: String(p.phone).trim() }),
    ...(isDate(p.term_ends) ? { until: p.term_ends } : {}),
    ...(p.listed === false ? { listed: false } : {}),
    ...(p.needs_coordinator === true ? { needs: true } : {}),
  }));
}

// A Worker var holds at most 5 KB; stay under it.
export const MEMBERS_MAX = 4800;

/** wrangler.jsonc text with its MEMBERS var replaced; throws if there is no MEMBERS line or the list is too long for a var. */
export function withMembers(text, list) {
  const line = /^([ \t]*"MEMBERS"\s*:\s*)"(?:[^"\\]|\\.)*"(,?)/m;
  if (!line.test(text)) throw new Error('wrangler.jsonc has no "MEMBERS": "..." line in vars');
  const json = JSON.stringify(list);
  if (Buffer.byteLength(json) > MEMBERS_MAX) throw new Error(`The members list is ${Buffer.byteLength(json)} bytes; a Worker variable holds ${MEMBERS_MAX} at most. Move the list to the site's D1 database.`);
  return text.replace(line, (_, start, comma) => `${start}${JSON.stringify(json)}${comma}`);
}

/** Writes MEMBERS into wrangler.jsonc. 'changed', 'same', or 'none' (no wrangler.jsonc or no MEMBERS line: members are off). */
export function syncMembers(root, members = readMembers(root)) {
  const path = join(root, 'wrangler.jsonc');
  if (!existsSync(path)) return 'none';
  const text = readFileSync(path, 'utf8');
  if (!/"MEMBERS"\s*:/.test(text)) return 'none';
  const next = withMembers(text, memberList(members));
  if (next === text) return 'same';
  writeFileSync(path, next);
  return 'changed';
}

// ---- command line ---------------------------------------------------------------------------------
function wranglerVar(root, name) {
  const path = join(root, 'wrangler.jsonc');
  if (!existsSync(path)) return undefined;
  return readFileSync(path, 'utf8').match(new RegExp(`"${name}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`))?.[1];
}

async function accessPolicy(root, roster, policyId, { apply, tokenFile }) {
  const token = process.env.CF_ACCESS_TOKEN || (tokenFile && readFileSync(tokenFile, 'utf8').trim());
  const account = process.env.CF_ACCOUNT_ID || wranglerVar(root, 'account_id');
  if (!token || !account) throw new Error('Set CF_ACCESS_TOKEN (or --token-file) and CF_ACCOUNT_ID (or account_id in wrangler.jsonc)');
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/access/policies/${policyId}`;
  const call = async (init) => {
    const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
    const body = await res.json();
    if (!body.success) throw new Error(`Access API: ${JSON.stringify(body.errors)}`);
    return body.result;
  };
  const policy = await call({});
  const want = editorList(roster).map((e) => e.email).sort();
  const others = policy.include.filter((r) => !r.email);
  const have = policy.include.filter((r) => r.email).map((r) => r.email.email.toLowerCase()).sort();
  const add = want.filter((e) => !have.includes(e)), remove = have.filter((e) => !want.includes(e));
  console.log(`Policy "${policy.name}": ${have.length} emails${others.length ? ` and ${others.length} other rules (kept)` : ''}`);
  for (const e of add) console.log(`  + ${e}`);
  for (const e of remove) console.log(`  - ${e}`);
  if (!add.length && !remove.length) return console.log('  Matches the roster.');
  if (!apply) return console.log('Run again with --apply to update the policy.');
  const { id, created_at, updated_at, app_count, reusable, ...rest } = policy;
  await call({ method: 'PUT', body: JSON.stringify({ ...rest, include: [...others, ...want.map((email) => ({ email: { email } }))] }) });
  console.log('Policy updated.');
}

async function main(args) {
  const root = resolve(args.includes('--root') ? args[args.indexOf('--root') + 1] : '.');
  const [command = 'check', arg] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--root' && args[i - 1] !== '--token-file');
  const roster = readRoster(root);
  for (const e of roster.errors) console.error(`ERROR ${e}`);
  for (const w of roster.warnings) console.warn(`note: ${w}`);
  if (command === 'check') {
    const members = readMembers(root);
    for (const e of members.errors) console.error(`ERROR ${e}`);
    for (const w of members.warnings) console.warn(`note: ${w}`);
    if (members.errors.length) process.exitCode = 1;
    for (const p of members.people) console.log(`member  ${p.name}${p.role ? `, ${p.role}` : ''}  [${p.effective}${p.listed === false ? ', not in directory' : ''}]`);
    for (const p of roster.people) console.log(`${p.rights === 'none' ? '      ' : p.rights.padEnd(6)}  ${p.name}${p.role ? `, ${p.role}` : ''}  [${p.effective}${p.until ? `, rights to ${p.until}` : ''}]${p.show === false ? ' (not on the page)' : ''}`);
  } else if (command === 'sync') {
    if (roster.errors.length) process.exit(1);
    console.log(`EDITORS in wrangler.jsonc: ${syncEditors(root, roster)}`);
    const members = readMembers(root);
    for (const e of members.errors) console.error(`ERROR ${e}`);
    if (members.errors.length) process.exit(1);
    console.log(`MEMBERS in wrangler.jsonc: ${syncMembers(root, members)}`);
  } else if (command === 'access') {
    if (!arg) throw new Error('Usage: voad-roster access <policy id> [--apply] [--token-file <path>]');
    if (roster.errors.length) process.exit(1);
    await accessPolicy(root, roster, arg, { apply: args.includes('--apply'), tokenFile: args.includes('--token-file') ? args[args.indexOf('--token-file') + 1] : undefined });
  } else if (command === 'report') {
    console.log(reportText({ siteName: wranglerVar(root, 'SITE_NAME') ?? 'State VOAD', host: wranglerVar(root, 'SITE_HOST'), list: editorList(roster), contact: wranglerVar(root, 'REPORT_TO')?.split(',')[0] }));
  } else throw new Error(`Unknown command "${command}" (check, sync, access, report)`);
  if (roster.errors.length) process.exit(1);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}
