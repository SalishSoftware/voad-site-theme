// The help requests board's rules: who sees what, and what may be saved. No database and no page here, so the Worker (worker/help-requests.js)
// and the sample page on new.voad.net run the very same rules. The Worker alone decides on a real site.

import { CATEGORIES, categoryLabel } from './network.mjs';
// The board's offline copy (docs/offline-board.md): what a member's device may keep. In public/ so the browser loads it as it is.
export { offlineCopy, fresh as offlineCopyFresh, KEEP_DAYS as OFFLINE_KEEP_DAYS } from '../../public/js/offline-board.mjs';

const KINDS = new Set(CATEGORIES.map((c) => c.id));
const line = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const block = (s, n) => String(s ?? '').replace(/\r\n?/g, '\n').trim().slice(0, n);
const count = (v) => { const n = Math.floor(Number(v)); return n > 0 ? Math.min(n, 99999) : 0; };
export const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const parse = (json) => { try { return json ? JSON.parse(json) : null; } catch { return null; } };

// ---- the privacy level of an incident -----------------------------------------------------------------
/** Who sees a family's contact besides coordinators and the agency that reported the request. No level makes one public. */
export const LEVELS = [
  { id: 'tight', label: 'Tight', text: 'A coordinator approves each claim before the organization sees the family’s contact.' },
  { id: 'standard', label: 'Standard', text: 'An organization sees the family’s contact as soon as it claims the request.' },
  { id: 'open', label: 'Open', text: 'Every signed-in member sees agency contacts, and the contacts of families who agreed to that. Ends by itself after 72 hours.' },
];
export const OPEN_HOURS = 72;
const LEVEL_IDS = new Set(LEVELS.map((l) => l.id));
/** The level in force now. row: the incident's saved setting, or nothing. Open runs out, back to the level before it. */
export function levelNow(row, now = Date.now()) {
  if (!row || !LEVEL_IDS.has(row.level)) return 'standard';
  if (row.level !== 'open') return row.level;
  return Date.parse(row.until) > now ? 'open' : row.before === 'tight' ? 'tight' : 'standard';
}
/** A new setting to save: { level, before, until, why } or { error }. */
export function readLevel(body, row, now = Date.now()) {
  const why = line(body.why, 300);
  if (!LEVEL_IDS.has(body.level)) return { error: 'Choose a level.' };
  if (!why) return { error: 'Write a short reason. It is kept with the change.' };
  const current = levelNow(row, now);
  return body.level === 'open'
    ? { level: 'open', before: current === 'open' ? row.before : current, until: new Date(now + OPEN_HOURS * 3600_000).toISOString(), why }
    : { level: body.level, before: '', until: '', why };
}

// ---- who sees what ------------------------------------------------------------------------------------
/** Few enough homes that a sentence about them could point to one family. Not knowing the size counts as small. */
export const isSmall = (n) => (n.households ? n.households < 5 : n.people < 20);
const countyOf = (n) => n.county || /([^,]+ (?:county|parish|borough))\s*$/i.exec(n.area ?? '')?.[1].trim() || '';
const place = (n) => (n.county && !norm(n.area).includes(norm(n.county)) ? [n.area, n.county].filter(Boolean).join(', ') : n.area || n.county || '');

/** For everyone. A small request shows only the kind of help and the county. */
export function forPublic(n) {
  const small = isSmall(n);
  return {
    incident: n.incident, kind: n.kind, kind_label: categoryLabel(n.kind), summary: small ? '' : n.summary, area: small ? countyOf(n) : place(n),
    households: small ? 0 : n.households, people: small ? 0 : n.people, urgent: Boolean(n.urgent), status: n.status,
  };
}

const sameOrg = (a, b) => Boolean(norm(a)) && norm(a) === norm(b);
/** Does this person's organization hold the claim? */
export const holds = (me, n) => ['claimed', 'handled'].includes(n.status) && Boolean(n.claimed_email) && (n.claimed_email === me.email || sameOrg(me.org, n.claimed_org));
/** Is this person from the agency that reported the request? */
export const reported = (me, n) => me.member === true && sameOrg(me.org, n.agency_org);

/** For a signed-in person. me: { email, org, member (on the members list), coordinator }. level: levelNow() of the request's incident. */
export function forPerson(me, n, level) {
  const mine = holds(me, n), ours = reported(me, n);
  const keeper = me.coordinator === true || ours;
  const wide = level === 'open' && me.member === true && ['open', 'claimed'].includes(n.status);
  const approved = level !== 'tight' || Boolean(n.approved_at);
  const seesAgency = keeper || mine || wide;
  const seesFamily = keeper || (mine && approved) || (wide && Boolean(n.share_wide));
  return {
    // county: for the board's county map. The public sees it on every request, so every member may.
    id: n.id, incident: n.incident, kind: n.kind, kind_label: categoryLabel(n.kind), summary: n.summary, area: place(n), county: countyOf(n),
    households: n.households, people: n.people, urgent: Boolean(n.urgent), details: n.details ?? '', status: n.status,
    created: n.created, updated: n.updated, claimed_org: n.claimed_org ?? '', claimed_at: n.claimed_at ?? '', closed_at: n.closed_at ?? '', mine, ours,
    has_contact: Boolean(n.contact), waiting: n.status === 'claimed' && !approved && (mine || keeper),
    ...(seesAgency ? { agency: { org: n.agency_org ?? '', ...(parse(n.agency) ?? {}) } } : {}),
    ...(seesFamily ? { contact: parse(n.contact) } : {}),
    ...(keeper || mine ? { claimed_name: n.claimed_name ?? '', claimed_email: n.claimed_email ?? '', claim_note: n.claim_note ?? '' } : {}),
    // What the edit form starts from.
    ...(keeper ? { town: n.area, county: n.county ?? '', share_wide: Boolean(n.share_wide), public: forPublic(n) } : {}),
  };
}

// ---- what may be saved --------------------------------------------------------------------------------
const person = (c) => ({ name: line(c?.name, 120), phone: line(c?.phone, 40), email: line(c?.email, 200).toLowerCase() });
function contactError(c, exercise) {
  if (c.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) return 'A contact email needs a whole address.';
  if (!exercise) return '';
  const digits = c.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  if (c.phone && !/^(\d{3})?55501\d\d$/.test(digits)) return 'This board is for exercises only. Use a made-up phone number such as 360-555-0123 (555-0100 to 555-0199).';
  if (c.email && !/@example\.(com|org|net)$/.test(c.email)) return 'This board is for exercises only. Use a made-up email address such as name@example.com.';
  return '';
}

/**
 * What someone typed, checked: { requests } (one per kind of help, so different groups can each take one) or { error }.
 * Contacts come back as the JSON text to store, or null.
 */
export function readHelpRequest(body, exercise) {
  const kinds = [...new Set([].concat(body.kinds ?? []).filter((k) => KINDS.has(k)))];
  if (!kinds.length) return { error: 'Choose at least one kind of help.' };
  const summary = line(body.summary, 200), area = line(body.area, 120), county = line(body.county, 80);
  if (!summary) return { error: 'Write a short summary.' };
  if (!county) return { error: 'Write the county.' };
  const agency_org = line(body.agency?.org, 160), agency = person(body.agency);
  if (!agency_org) return { error: 'Write which agency or organization reported this request.' };
  if (!agency.phone && !agency.email) return { error: 'Add a phone number or email for the agency, so the organization that helps can reach someone.' };
  const contact = { ...person(body.contact), address: line(body.contact?.address, 250) };
  const hasContact = Object.values(contact).some(Boolean);
  if (hasContact && body.consent !== true) return { error: 'Tick the box to say the family agreed to share their contact details, or leave the family’s fields empty.' };
  const error = contactError(agency, exercise) || contactError(contact, exercise);
  if (error) return { error };
  const shared = {
    incident: line(body.incident, 80), summary, area, county, households: count(body.households), people: count(body.people), urgent: body.urgent === true ? 1 : 0,
    details: block(body.details, 2000), agency_org, agency: JSON.stringify(agency), contact: hasContact ? JSON.stringify(contact) : null,
    share_wide: hasContact && body.share_wide === true ? 1 : 0,
  };
  return { requests: kinds.map((kind) => ({ ...shared, kind })) };
}
/** The fields an edit can change, with the names the record of changes uses. */
export const EDITABLE = { summary: 'summary', area: 'town', county: 'county', households: 'households', people: 'people', urgent: 'urgent', details: 'details', agency_org: 'agency', agency: 'agency contact', contact: 'family contact', share_wide: 'family’s agreement' };
