// State-to-state sharing (ROADMAP H.1-H.3, ADR-0020): what a state VOAD's members can do (capabilities),
// what it is responding to (incidents), and the small feed that lets National and other states read both.
// The category ids are shared by every state, so National's network view can line states up side by side.
// Keep the ids stable: feeds and other states' pages use them. Labels can change.

/** Capability categories, after National VOAD's committees and the services member organizations list most. */
export const CATEGORIES = [
  { id: 'feeding', label: 'Feeding' },
  { id: 'sheltering', label: 'Sheltering' },
  { id: 'distribution', label: 'Distribution of food and supplies' },
  { id: 'cleanup', label: 'Cleanup: debris, muck-out, chainsaw, tarping' },
  { id: 'rebuild', label: 'Repair and rebuild' },
  { id: 'case-management', label: 'Disaster case management' },
  { id: 'emotional-spiritual-care', label: 'Emotional and spiritual care' },
  { id: 'health', label: 'Disaster health and medical' },
  { id: 'child-care', label: 'Child care' },
  { id: 'animal-care', label: 'Animal care' },
  { id: 'donations', label: 'Donations management and warehousing' },
  { id: 'volunteers', label: 'Volunteer management' },
  { id: 'communications', label: 'Communications and connectivity' },
  { id: 'legal', label: 'Legal aid' },
  { id: 'housing', label: 'Housing' },
  { id: 'financial', label: 'Financial assistance' },
  { id: 'long-term-recovery', label: 'Long-term recovery groups' },
];

/** How far an organization's teams go. "region" means neighboring states; "national" means anywhere. */
export const REACH = [
  { id: 'local', label: 'Local: part of the state' },
  { id: 'state', label: 'Statewide' },
  { id: 'region', label: 'Neighboring states' },
  { id: 'national', label: 'Anywhere in the country' },
];

export const INCIDENT_STATUS = [
  { id: 'active', label: 'Active response' },
  { id: 'recovery', label: 'Recovery' },
  { id: 'closed', label: 'Closed' },
];

export const INCIDENT_TYPES = ['Flood', 'Hurricane', 'Tornado', 'Wildfire', 'Winter storm', 'Earthquake', 'Severe storm', 'Heat', 'Landslide', 'Tsunami', 'Drought', 'Hazardous materials', 'Other'];

const label = (list, id) => list.find((x) => x.id === id)?.label ?? id;
export const categoryLabel = (id) => label(CATEGORIES, id);
export const reachLabel = (id) => label(REACH, id);
export const statusLabel = (id) => label(INCIDENT_STATUS, id);

/** Editor dropdown options, as YAML flow text for admin/config.yml. */
export const editorOptions = (list) => JSON.stringify(list.map((x) => (typeof x === 'string' ? { label: x, value: x } : { label: x.label, value: x.id })));

const ids = new Set(CATEGORIES.map((c) => c.id));
const day = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : '');

/** Capabilities a visitor (or another state) may see: public ones only until member sign-in exists (ADR-0020). */
export function publicCapabilities(file) {
  return (file?.organizations ?? [])
    .filter((c) => c?.org && (c.visibility ?? 'public') === 'public')
    .map((c) => ({
      org: c.org,
      categories: (c.categories ?? []).filter((x) => ids.has(x)),
      reach: c.reach || 'state',
      area: c.area || '',
      note: c.note || '',
      confirmed: c.confirmed === true,
      contact: c.contact || '',
    }))
    .filter((c) => c.categories.length);
}

/** A made-up US phone number: 555-0100 to 555-0199, with or without an area code. */
const fictional = (phone) => /^1?(\d{3})?55501\d\d$/.test(phone.replace(/\D/g, ''));
const PHONE = /(?:\+?1[-. ]?)?\(?\d{3}\)?[-. ]?\d{3}[-. ]?\d{4}|\b\d{3}[-. ]\d{4}\b/g;

/**
 * Crisis Cleanup on an incident (0.30.0): null when it is not working this incident, else its hotline and the
 * day that closes. Crisis Cleanup opens a phone line per disaster and closes it after some weeks, so a number whose
 * day has passed is dropped, and an exercise never shows a number that could be real.
 */
export function cleanup(i, today = new Date().toISOString().slice(0, 10)) {
  if (i?.cleanup !== true) return null;
  const closes = day(i.cleanup_closes);
  const typed = String(i.cleanup_phone ?? '').trim();
  const real = (typed.match(PHONE) ?? []).some((p) => !fictional(p));
  const hotline = (closes && closes < today) || (i.exercise === true && real) ? '' : typed;
  return { hotline, closes: hotline ? closes : '' };
}

/** A hotline line cut into text and numbers, so each number can be a phone link: [{ text, tel }]. */
export function phoneParts(line) {
  const out = [];
  let at = 0;
  for (const m of String(line).matchAll(PHONE)) {
    if (m.index > at) out.push({ text: line.slice(at, m.index), tel: '' });
    const digits = m[0].replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    out.push({ text: m[0], tel: digits.length === 10 && !fictional(digits) ? `tel:+1${digits}` : '' });
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ text: line.slice(at), tel: '' });
  return out;
}

/**
 * Incidents as published: newest first; closed ones only when asked for (the archive). `redCross(counties, exercise)` looks up
 * the Red Cross chapters (src/lib/red-cross.mjs); passed in so the Worker, which also uses this file, doesn't carry that table.
 */
export function incidents(file, { closed = false, redCross } = {}) {
  return (file?.incidents ?? [])
    .filter((i) => i?.name && (closed || (i.status ?? 'active') !== 'closed') && i.visibility !== 'network')
    .map((i) => ({
      id: i.id || slug(i.name),
      name: i.name,
      type: i.type || '',
      status: i.status || 'active',
      exercise: i.exercise === true,
      started: day(i.started),
      ended: day(i.ended),
      area: i.area || '',
      counties: i.counties ?? [],
      summary: i.summary || '',
      link: i.link || '',
      needs: (i.needs ?? []).filter((x) => ids.has(x)),
      needs_note: i.needs_note || '',
      updated: day(i.updated),
      crisis_cleanup: cleanup(i),
      red_cross: redCross?.(i.counties ?? [], i.exercise === true) ?? [],
    }))
    .sort((a, b) => b.started.localeCompare(a.started));
}

export const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').slice(0, 60);

/**
 * The site's network feed, /voad-feed/v1.json (ADR-0020's small index). Public data only; National's network
 * view and other states read it. Live status (the activation banner) is a separate address so it can change
 * without a publish.
 */
/**
 * Officers as the feed shows them (N6, ADR-0026): name, role and organization only, the same as the site's
 * public leadership page. Never email, phone, photo or notes: personnel contacts stay in the members area.
 */
export function publicOfficers(file) {
  return (file?.people ?? [])
    // The same people the leadership page shows (Lists.astro): not pending, not replaced, not hidden.
    .filter((p) => p?.name && p.role && p.show !== false && !['pending', 'ended'].includes(p.status ?? ''))
    .map((p) => ({ name: String(p.name).trim(), role: String(p.role).trim(), org: String(p.org ?? '').trim() }));
}

export function buildFeed({ site, name, flair, members, capabilities, incidents: incidentFile, leadership, national, siteSettings, hasTyped = false, pages = {}, redCross }) {
  const abs = (p) => (p ? new URL(p, site).href : '');
  const hasEvents = Boolean(siteSettings?.calendar_ics || siteSettings?.calendar_embed || hasTyped);
  return {
    $schema: 'https://github.com/SalishSoftware/voad-site-theme/blob/main/docs/voad-feed-v1.md',
    format: 'voad-feed',
    version: 1,
    generated: new Date().toISOString(),
    name,
    state: flair?.abbr || '',
    state_name: flair?.state || '',
    site,
    links: {
      activation: abs('/api/activation'),
      events: hasEvents ? abs('/api/events') : '',
      // The same events as data (title, start, end, all_day, location, link), for National's combined calendar (N7).
      events_json: hasEvents ? abs('/api/events.json') : '',
      leadership: abs(pages.leadership),
      // The site's own pages that show each list (a page's "Show after the text"), when it has one.
      capabilities: abs(pages.capabilities),
      incidents: abs(pages.incidents),
      members: abs(pages.members),
    },
    national_pages: Boolean(national),
    categories: CATEGORIES,
    officers: publicOfficers(leadership),
    members: (members?.groups ?? []).flatMap((g) => (g.members ?? []).map((m) => ({ name: m.name, link: m.link || '', group: g.heading || '' }))),
    capabilities: publicCapabilities(capabilities).map((c) => ({ ...c, contact: c.contact.startsWith('/') ? abs(c.contact) : c.contact })),
    // Links in the feed are full addresses: National and other states show them on their own sites.
    incidents: incidents(incidentFile, { closed: true, redCross }).slice(0, 25).map((i) => ({ ...i, link: abs(i.link) })),
  };
}
