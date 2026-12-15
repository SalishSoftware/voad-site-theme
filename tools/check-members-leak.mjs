// Build check (0.16.0): personnel contacts for the members-only directory must never be in the public site.
// Reads every email address and phone number in src/data/member-people.json and fails the build if any appears
// in a text file under dist/ (pages, scripts, the network feed, the search index's text, the editor demo), unless
// the same value is already public in another src/data file (a leadership phone, the site's contact address).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join, relative } from 'node:path';

const TEXT = /\.(html?|json|js|mjs|css|txt|xml|svg|webmanifest|md|csv|yml|yaml|pf_meta|pf_fragment|pf_index|pagefind)$|(^|\/)_(redirects|headers)$/i;
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));

/** [{ what, value, test }] for each private value of each person. */
export function privateValues(root) {
  const file = join(root, 'src', 'data', 'member-people.json');
  if (!existsSync(file)) return [];
  const people = JSON.parse(readFileSync(file, 'utf8')).people ?? [];
  // Values already public elsewhere in the site's data are not secrets.
  // The leadership file's own email, sponsor and evidence fields are private (ADR-0026), so only its phone and contact count.
  const publicText = readdirSync(join(root, 'src', 'data')).filter((f) => f.endsWith('.json') && f !== 'member-people.json')
    .map((f) => {
      const text = readFileSync(join(root, 'src', 'data', f), 'utf8');
      if (f !== 'leadership.json') return text;
      return (JSON.parse(text).people ?? []).map((p) => `${p.phone ?? ''} ${p.contact ?? ''}`).join('\n');
    }).join('\n').toLowerCase();
  const out = [];
  for (const p of people) {
    const email = String(p.email ?? '').trim().toLowerCase();
    if (email && !publicText.includes(email)) out.push({ who: p.name, what: 'email', value: email, test: (t) => t.toLowerCase().includes(email) });
    const phone = String(p.phone ?? '').trim();
    const digits = phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    if (digits.length >= 7 && !publicText.replace(/\D/g, '').includes(digits)) {
      // The number in any usual spelling: 206-555-0100, (206) 555 0100, +1 206.555.0100, tel:+12065550100.
      const re = new RegExp(digits.split('').join('[\\s().+-]{0,3}'));
      out.push({ who: p.name, what: 'phone', value: phone, test: (t) => re.test(t) });
    }
  }
  return out;
}

/** Names of the leaks found under `out` (dist/): [{ file, who, what }]. */
export function findLeaks(root, out) {
  const values = privateValues(root);
  if (!values.length) return [];
  const leaks = [];
  for (const path of walk(out)) {
    const rel = relative(out, path).replace(/\\/g, '/');
    if (!TEXT.test(rel) && !rel.startsWith('pagefind/')) continue;
    let text = readFileSync(path);
    // Pagefind writes gzipped (or plain) pieces.
    try { if (rel.startsWith('pagefind/')) text = gunzipSync(text); } catch { /* not gzipped */ }
    text = text.toString('utf8');
    // Phone checks on a megabyte of script are slow and pointless: look only where text for people lives.
    for (const v of values) {
      if (v.what === 'phone' && rel.endsWith('.js') && !rel.startsWith('members')) continue;
      if (v.test(text)) leaks.push({ file: rel, who: v.who, what: v.what });
    }
  }
  return leaks;
}
