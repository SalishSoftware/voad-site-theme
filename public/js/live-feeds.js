// Live public feeds for the site's state, on the incidents page (src/components/voad/Lists.astro; ROADMAP 3.11):
// open shelters (FEMA National Shelter System), wildfires not yet contained (National Interagency Fire Center) and
// federal disaster declarations (OpenFEMA). All public, no key, open CORS; the site's CSP allows them in connect-src.
// A feed that can't be read says so: it is never shown as "none". Refreshes every 15 minutes while the page is visible.
// Shelters and fires are also announced to the county map (county-map.js) with a "voad:live" event.
// The weather alerts above them are nws-alerts.js; the Exercise center (exercise.js) reads the same feeds in short form.

const EVERY = 15 * 60 * 1000;
const FIRST = 8; // items shown before the rest are folded
const ARCGIS = 'returnGeometry=false&f=json';

const num = (n) => Number(n).toLocaleString();
const count = (n, one, many, more) => `${num(n)}${more ? '+' : ''} ${n === 1 && !more ? one : many}`;
const clock = (d) => d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
// FEMA's dates are whole days at midnight UTC; show that day, not the evening before.
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
// The feeds mix ALL CAPS and Title Case; only all-caps text is changed.
const tidy = (s) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t && t === t.toUpperCase() ? t.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\b(And|Of|The|In|At|On|For)\b/g, (w, _g, i) => (i ? w.toLowerCase() : w)) : t;
};
const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids.filter(Boolean));
  return e;
};
const link = (href, text) => Object.assign(el('a', '', text), { href, target: '_blank', rel: 'noopener' });

async function json(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  // ArcGIS reports its errors with status 200.
  if (j.error) throw new Error(j.error.message || 'feed error');
  return j;
}
const rows = (j) => {
  if (!Array.isArray(j.features)) throw new Error('no features');
  return j.features.map((f) => f.attributes);
};
const item = (title, ...lines) => el('li', '', el('b', '', title), ...lines.filter(Boolean).map((l) => el('span', 'live-line', l)));

// Each reader returns { summary, items, folded?: { label, items } }.
const FEEDS = {
  async shelters(st) {
    const j = await json(`https://gis.fema.gov/arcgis/rest/services/NSS/OpenShelters/MapServer/0/query?where=${encodeURIComponent(`state='${st}'`)}&outFields=shelter_name,address,city,zip,latitude,longitude,shelter_status,hours_open,hours_close,org_name,wheelchair_accessible&orderByFields=city&${ARCGIS}`);
    const list = rows(j);
    return {
      places: list.map((a) => ({ lon: Number(a.longitude ?? NaN), lat: Number(a.latitude ?? NaN) })),
      more: j.exceededTransferLimit,
      summary: list.length ? `${count(list.length, 'open shelter', 'open shelters', j.exceededTransferLimit)} listed.` : 'No open shelters are listed right now. A shelter that has just opened may not be listed yet.',
      items: list.map((a) => {
        const place = [tidy(a.address), tidy(a.city), [st, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
        return item(tidy(a.shelter_name) || 'Shelter',
          link(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`, place),
          [a.shelter_status && a.shelter_status !== 'OPEN' && `Status: ${tidy(a.shelter_status)}`,
            a.hours_open && `Hours: ${[a.hours_open, a.hours_close].filter(Boolean).join(' to ')}`,
            a.wheelchair_accessible === 'YES' && 'Wheelchair accessible'].filter(Boolean).join(' · '));
      }),
    };
  },

  async wildfires(st) {
    // WF = wildfire (prescribed burns are RX). "Out" and fully contained fires are left out.
    const where = `IncidentTypeCategory='WF' AND POOState='US-${st}' AND FireOutDateTime IS NULL AND (PercentContained IS NULL OR PercentContained<100)`;
    const j = await json(`https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Incident_Locations_Current/FeatureServer/0/query?where=${encodeURIComponent(where)}&outFields=IncidentName,POOCounty,POOFips,IncidentSize,PercentContained,FireDiscoveryDateTime&${ARCGIS}`);
    const list = rows(j).sort((a, b) => (b.IncidentSize || 0) - (a.IncidentSize || 0));
    // Many small fires are never closed out in the feed: one found over 30 days ago with no containment ever reported
    // is folded away, so it doesn't read as burning now.
    const old = (a) => a.PercentContained == null && a.FireDiscoveryDateTime < Date.now() - 30 * 864e5;
    const main = list.filter((a) => !old(a)), stale = list.filter(old);
    const entry = (a) => item(tidy(a.IncidentName) || 'Unnamed fire', [
      a.POOCounty && `${tidy(a.POOCounty)}${/\b(county|parish|borough)$/i.test(a.POOCounty) ? '' : st === 'LA' ? ' Parish' : /^(AK|DC|PR|VI|GU|AS|MP)$/.test(st) ? '' : ' County'}`,
      a.IncidentSize > 0 && a.IncidentSize < 0.1 ? 'under 0.1 acre' : a.IncidentSize ? `${num(Math.round(a.IncidentSize * 10) / 10)} acre${a.IncidentSize === 1 ? '' : 's'}` : 'size not reported',
      a.PercentContained == null ? 'containment not reported' : `${a.PercentContained}% contained`,
      a.FireDiscoveryDateTime && `found ${new Date(a.FireDiscoveryDateTime).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`,
    ].filter(Boolean).join(' · '));
    return {
      places: main.map((a) => ({ fips: a.POOFips ? [String(a.POOFips)] : [] })),
      more: j.exceededTransferLimit,
      summary: main.length ? `${count(main.length, 'wildfire', 'wildfires', j.exceededTransferLimit)} not yet reported as fully contained${main.length > 1 ? ', largest first' : ''}.` : 'No current uncontained wildfires are listed.',
      items: main.map(entry),
      folded: stale.length ? { label: `Older reports with no containment update (${stale.length}): found over 30 days ago, may already be out`, items: stale.map(entry) } : null,
    };
  },

  async declarations(st) {
    const since = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
    const q = { $top: 1000, $orderby: 'declarationDate desc', $filter: `state eq '${st}' and declarationDate gt '${since}'`,
      $select: 'disasterNumber,declarationType,declarationDate,declarationTitle,designatedArea,ihProgramDeclared,iaProgramDeclared,lastIAFilingDate' };
    const j = await json(`https://www.fema.gov/api/open/v2/DisasterDeclarationsSummaries?${Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`);
    const all = j.DisasterDeclarationsSummaries;
    if (!Array.isArray(all)) throw new Error('no declarations list');
    // The feed has one row per county or reservation: make one entry per disaster number.
    const by = new Map();
    for (const d of all) {
      const e = by.get(d.disasterNumber) ?? by.set(d.disasterNumber, { ...d, areas: new Set(), ia: false, until: '' }).get(d.disasterNumber);
      if (d.designatedArea) e.areas.add(d.designatedArea.replace(/\s*\(County-equivalent\)/i, '').replace(/\s*\((County|Parish|Borough|Census Area|Municipio|Island)\)/i, ' $1').trim());
      if (d.ihProgramDeclared || d.iaProgramDeclared) {
        e.ia = true;
        if (d.lastIAFilingDate > e.until) e.until = d.lastIAFilingDate;
      }
    }
    const KIND = { DR: 'Major disaster', EM: 'Emergency', FM: 'Fire management assistance' };
    const today = new Date().toISOString().slice(0, 10);
    const entry = (d) => {
      const areas = [...d.areas].sort();
      return item(link(`https://www.fema.gov/disaster/${d.disasterNumber}`, tidy(d.declarationTitle)),
        `${KIND[d.declarationType] ?? 'Declaration'} · declared ${day(d.declarationDate)} · ${d.declarationType}-${d.disasterNumber}`,
        areas.length ? (areas.length > 6 ? `${areas.slice(0, 5).join(', ')} and ${areas.length - 5} more areas` : areas.join(', ')) : '',
        d.ia && d.until && (d.until.slice(0, 10) >= today
          ? `FEMA Individual Assistance in some or all of these areas: apply by ${day(d.until)}`
          : `FEMA Individual Assistance: the application period ended ${day(d.until)}`));
    };
    const list = [...by.values()], main = list.filter((d) => d.declarationType !== 'FM'), fires = list.filter((d) => d.declarationType === 'FM');
    const more = all.length === q.$top;
    return {
      summary: list.length
        ? `${main.length ? count(main.length, 'major disaster or emergency declaration', 'major disaster and emergency declarations', more) : 'No major disaster or emergency declarations'}${fires.length ? `, ${count(fires.length, 'fire management declaration', 'fire management declarations', more)}` : ''} in the past 12 months.`
        : 'No federal disaster declarations in the past 12 months.',
      items: main.map(entry),
      folded: fires.length ? { label: `Fire management assistance (${fires.length}): federal cost-sharing for fighting a fire`, items: fires.map(entry) } : null,
    };
  },
};

// For the county map; declarations aren't drawn.
const tell = (source, detail) => { if (source !== 'declarations') document.dispatchEvent(new CustomEvent('voad:live', { detail: { source, ...detail } })); };

const fold = (label, items) => el('details', 'live-more', el('summary', '', label), el('ul', '', ...items));

for (const box of document.querySelectorAll('.live-feed')) {
  const status = box.querySelector('.live-status'), list = box.querySelector('.live-list');
  const read = FEEDS[box.dataset.feed];
  let last = 0, good = null;
  const load = async () => {
    last = Date.now();
    try {
      const r = await read(box.dataset.area);
      const rest = r.items.slice(FIRST);
      list.replaceChildren(...[
        r.items.length && el('ul', '', ...r.items.slice(0, FIRST)),
        rest.length && fold(`Show ${rest.length} more`, rest),
        r.folded && fold(r.folded.label, r.folded.items),
      ].filter(Boolean));
      good = new Date();
      status.textContent = `${r.summary} Checked ${clock(good)}.`;
      tell(box.dataset.feed, { ok: true, rows: r.places, more: r.more });
    } catch {
      tell(box.dataset.feed, { ok: false });
      status.textContent = good
        ? `Could not be refreshed just now; this is from ${clock(good)}.`
        : navigator.onLine ? 'This list could not be loaded just now, so we can’t say whether there are any. See the source below.' : 'You’re offline, so this list can’t be loaded, and we can’t say whether there are any.';
    }
  };
  load();
  setInterval(() => { if (!document.hidden) load(); }, EVERY);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > EVERY) load(); });
}
