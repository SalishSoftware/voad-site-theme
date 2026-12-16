// Exercise center (show: exercise): load any of the site's made-up incidents (src/data/exercises.json) at once, work
// their resource requests with the organizations in the state feeds, release developments, and keep a log.
// Everything a trainee does stays in this browser (localStorage); nothing is sent. Beside it, clearly apart, real
// public data for the same states: NWS alerts, FEMA open shelters and declarations, NIFC wildfires (no keys, open CORS;
// the hosts are in the CSP's connect-src). All outside text goes in as text nodes, never as HTML.
// Address: ?load=id,id or ?load=all opens with those incidents loaded (for a training invitation).
(() => {
  const app = document.getElementById('exercise-app');
  if (!app) return;
  const config = JSON.parse(document.getElementById('exercise-config').textContent);
  const scenarios = config.scenarios || [];
  const KEY = 'voad-exercise-v1';

  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    if (n.href && /^https?:/.test(n.href) && new URL(n.href).host !== location.host) { n.target = '_blank'; n.rel = 'noopener'; } // another website: new tab
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : String(kid));
    return n;
  };
  const num = (n) => Number(n).toLocaleString('en-US');
  const catLabel = (id) => config.categories.find((c) => c.id === id)?.label || id;
  const orgKey = (name) => String(name).toLowerCase().replace(/[‘’']/g, "'").replace(/\(.*?\)/g, '').split(',')[0]
    .replace(/^the\s+/, '').replace(/\s+(disaster relief|disaster response|usa)$/, '').replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

  // ---- State, kept in this browser only
  const fresh = () => ({ loaded: [], step: {}, offers: [], log: [] });
  let state = fresh();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && ['loaded', 'offers', 'log'].every((k) => Array.isArray(saved[k])) && saved.step) state = saved;
  } catch { /* private window or damaged copy: start fresh */ }
  const known = (ids) => scenarios.map((s) => s.id).filter((id) => ids.includes(id));
  const wanted = new URLSearchParams(location.search).get('load');
  if (wanted) state.loaded = wanted === 'all' ? scenarios.map((s) => s.id) : known(wanted.split(','));
  state.loaded = known(state.loaded);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* works without saving */ } };
  const log = (incident, what) => state.log.push({ at: new Date().toISOString(), incident, what });

  const loaded = () => scenarios.filter((s) => state.loaded.includes(s.id));
  const step = (s) => Math.min(state.step[s.id] || 0, (s.injects || []).length);
  const requestsOf = (s) => [...s.requests, ...(s.injects || []).slice(0, step(s)).flatMap((i) => i.requests || [])];
  const offersFor = (r) => state.offers.filter((o) => o.request === r.id);
  const filled = (r) => offersFor(r).reduce((n, o) => n + o.qty, 0);
  const open = (r) => Math.max(0, r.qty - filled(r));

  // ---- Who could help: organizations from the state feeds, one entry each, with where they're listed
  let orgs = [], feedNote = 'Reading the state capability lists…';
  async function loadFeeds() {
    const got = await Promise.all((config.feeds || []).map(async (url) => {
      try { const r = await fetch(url); if (!r.ok) throw new Error(); const f = await r.json(); f.state ||= new URL(url).host.slice(0, 2).toUpperCase(); return f; } catch { return { failed: new URL(url).host }; }
    }));
    const by = new Map();
    for (const f of got) for (const c of f.capabilities || []) {
      const key = orgKey(c.org);
      if (!key || /^exercise\b/i.test(c.org)) continue;
      const e = by.get(key) || { name: c.org, categories: new Set(), home: new Set(), travels: false };
      if (c.org.length < e.name.length) e.name = c.org; // "American Red Cross", not one region's name
      c.categories.forEach((x) => e.categories.add(x));
      e.home.add(f.state);
      if (c.reach === 'region' || c.reach === 'national') e.travels = true;
      by.set(key, e);
    }
    orgs = [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
    const ok = got.filter((f) => !f.failed), bad = got.filter((f) => f.failed);
    feedNote = `Organizations come live from ${ok.length} state VOAD sites (${ok.map((f) => config.states.find((s) => s.abbr === f.state)?.state || f.state_name || f.name).join(', ')})${bad.length ? `; couldn't read ${bad.map((f) => f.failed).join(', ')}` : ''}. Most entries are drafts the organizations haven't confirmed.`;
    render();
  }
  const helpers = (s, need) => orgs.filter((o) => o.categories.has(need) && (o.travels || s.states.some((x) => o.home.has(x))));

  // ---- Screen
  function render() {
    // Re-drawing must not lose the keyboard user's place, or a half-typed offer.
    const focus = document.activeElement?.id;
    const typed = Object.fromEntries([...app.querySelectorAll('select, input[type=number]')].map((i) => [i.id, i.value]));
    const list = loaded();
    app.replaceChildren(picker(), ...(list.length ? [summary(list), map(list), stretched(list), ...list.map(incident), real(list), logView()].filter(Boolean) : [el('p', { class: 'quiet' }, 'Nothing is loaded yet. Tick one or more incidents above.')]));
    for (const [id, v] of Object.entries(typed)) {
      const n = document.getElementById(id);
      if (n && (n.tagName !== 'SELECT' || [...n.options].some((o) => o.value === v))) n.value = v;
    }
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
  }

  function setLoaded(ids) {
    for (const s of scenarios) {
      if (ids.includes(s.id) !== state.loaded.includes(s.id)) log(s.name, ids.includes(s.id) ? 'Incident loaded' : 'Incident unloaded');
    }
    state.loaded = known(ids);
    const q = state.loaded.length ? `?load=${state.loaded.length === scenarios.length ? 'all' : state.loaded.join(',')}` : '';
    history.replaceState(null, '', location.pathname + q);
    save(); render(); loadReal();
  }

  function picker() {
    return el('section', { class: 'ex-picker', 'aria-labelledby': 'ex-pick-h' },
      el('h2', { id: 'ex-pick-h' }, 'Choose the incidents'),
      el('ul', { class: 'ex-choices' }, scenarios.map((s) => el('li', {}, el('label', { class: state.loaded.includes(s.id) ? 'on' : '' },
        el('input', { type: 'checkbox', id: `ex-load-${s.id}`, checked: state.loaded.includes(s.id), onchange: (e) => setLoaded(e.target.checked ? [...state.loaded, s.id] : state.loaded.filter((x) => x !== s.id)) }),
        el('span', {}, el('b', {}, s.name), el('span', { class: 'quiet' }, `${s.scope} · ${s.states.join(', ')}`)))))),
      el('p', { class: 'ex-buttons' },
        el('button', { type: 'button', id: 'ex-all', class: 'ex-btn', onclick: () => setLoaded(scenarios.map((s) => s.id)) }, `Load all ${scenarios.length}`),
        el('button', { type: 'button', id: 'ex-reset', class: 'ex-btn', onclick: () => {
          if (!confirm('Start over? This clears every incident, offer and log entry saved in this browser.')) return;
          state = fresh(); setLoaded([]);
        } }, 'Start over')));
  }

  function summary(list) {
    const reqs = list.flatMap(requestsOf);
    const full = reqs.filter((r) => !open(r)).length;
    const some = reqs.filter((r) => open(r) && filled(r)).length;
    const stat = (n, label) => el('li', {}, el('b', {}, num(n)), el('span', {}, label));
    return el('ul', { class: 'ex-stats', 'aria-label': 'The exercise so far' },
      stat(list.length, list.length === 1 ? 'incident' : 'incidents'), stat(new Set(list.flatMap((s) => s.states)).size, 'states involved'),
      stat(reqs.length - full - some, 'requests with no offer'), stat(some, 'partly filled'), stat(full, 'filled'));
  }

  function map(list) {
    if (!config.states?.length) return null;
    return el('section', { class: 'network-section' }, el('h2', {}, 'Where it is happening'),
      el('ol', { class: 'tile-map ex-map', 'aria-label': 'States with a loaded incident' }, config.states.map((t) => {
        const here = list.filter((s) => s.states.includes(t.abbr));
        return el('li', { class: `tile none r${t.row ?? 0} c${t.col ?? 0}${here.length ? ` hit${here.length > 1 ? ' many' : ''}` : ''}`, title: here.length ? `${t.state}: ${here.map((s) => s.name).join(', ')}` : t.state, 'aria-hidden': !here.length && 'true' },
          el('b', {}, here.length > 1 ? `${t.abbr} ×${here.length}` : t.abbr), here.length ? el('span', { class: 'visually-hidden' }, ` ${t.state}: ${here.map((s) => s.name).join(', ')}`) : null);
      })),
      el('p', { class: 'map-key' }, el('span', { class: 'tile-swatch ex-one' }), ' One incident   ', el('span', { class: 'tile-swatch ex-many' }), ' More than one'));
  }

  // The point of loading several: the same organizations are wanted everywhere.
  function stretched(list) {
    if (list.length < 2 || !orgs.length) return null;
    const rows = orgs.map((o) => ({ o, at: list.filter((s) => requestsOf(s).some((r) => open(r) && helpers(s, r.need).includes(o))) }))
      .filter((x) => x.at.length > 1).sort((a, b) => b.at.length - a.at.length || a.o.name.localeCompare(b.o.name));
    if (!rows.length) return null;
    const row = ({ o, at }) => el('tr', {}, el('th', { scope: 'row' }, o.name), el('td', {}, `${at.length} of ${list.length}`), el('td', {}, at.map((s) => s.name).join(', ')));
    const table = (rs) => el('div', { class: 'table-scroll' }, el('table', { class: 'network-table' }, el('thead', {}, el('tr', {}, ['Organization', 'Incidents', 'Where its help is needed'].map((h) => el('th', { scope: 'col' }, h)))), el('tbody', {}, rs.map(row))));
    return el('section', { class: 'network-section' }, el('h2', {}, 'Organizations wanted in more than one place'),
      el('p', {}, `${rows.length} organizations could fill an open request in two or more of these incidents. Each can send a team to only one place at a time.`),
      table(rows.slice(0, 6)), rows.length > 6 ? el('details', {}, el('summary', {}, `Show the other ${rows.length - 6}`), table(rows.slice(6))) : null);
  }

  function incident(s) {
    const injects = s.injects || [], n = step(s);
    return el('article', { class: 'incident exercise ex-incident', id: `incident-${s.id}` },
      el('p', { class: 'incident-tags' }, el('span', { class: 'tag-exercise' }, 'Exercise'), el('span', {}, s.type), el('span', {}, s.scope), el('span', {}, s.states.join(', '))),
      el('h2', {}, `EXERCISE: ${s.name}`),
      el('p', { class: 'incident-area' }, s.area), el('p', {}, s.summary),
      n ? el('ol', { class: 'ex-injects' }, injects.slice(0, n).map((i) => el('li', {}, el('b', {}, `${i.when}: `), i.text))) : null,
      n < injects.length
        ? el('p', {}, el('button', { type: 'button', class: 'ex-btn', id: `ex-next-${s.id}`, onclick: () => { state.step[s.id] = n + 1; log(s.name, `${injects[n].when}: ${injects[n].text}`); save(); render(); } }, 'Release the next development'), el('span', { class: 'quiet' }, ` ${n} of ${injects.length} released`))
        : el('p', { class: 'quiet' }, 'All developments released.'),
      el('h3', {}, 'Resource requests'),
      el('div', { class: 'table-scroll' }, el('table', { class: 'network-table ex-requests' },
        el('thead', {}, el('tr', {}, ['Request', 'Needed', 'Where and when', 'Offers'].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, requestsOf(s).map((r) => request(s, r))))),
      s.questions?.length ? el('details', {}, el('summary', {}, 'Discussion questions'), el('ul', {}, s.questions.map((q) => el('li', {}, q)))) : null);
  }

  function request(s, r) {
    const left = open(r), can = helpers(s, r.need);
    const status = !left ? 'Filled' : filled(r) ? 'Partly filled' : 'Open';
    const drop = (o) => { state.offers = state.offers.filter((x) => x !== o); log(s.name, `${r.id} ${r.what}: ${o.org} withdrew ${num(o.qty)} ${r.unit}`); save(); render(); };
    const add = (e) => {
      e.preventDefault();
      const org = e.target.elements.org.value, qty = Math.floor(Number(e.target.elements.qty.value));
      if (!org || !(qty > 0)) return;
      state.offers.push({ request: r.id, org, qty });
      log(s.name, `${r.id} ${r.what}: ${org} offered ${num(qty)} ${r.unit}`);
      e.target.remove(); // so the next draw starts this form clean
      save(); render();
    };
    return el('tr', {},
      el('th', { scope: 'row' }, `${r.id} · ${r.what}`, el('span', { class: 'quiet ex-line' }, catLabel(r.need)), el('span', { class: `ex-status ${left ? (filled(r) ? 'part' : 'open') : 'full'}` }, status), r.priority === 'High' && left ? el('span', { class: 'ex-high' }, 'High priority') : null),
      el('td', { 'data-label': 'Needed' }, `${num(r.qty)} ${r.unit}`, filled(r) && left ? el('span', { class: 'quiet ex-line' }, `${num(left)} still needed`) : null),
      el('td', { 'data-label': 'Where and when' }, r.where, el('span', { class: 'quiet ex-line' }, `By: ${r.by}`)),
      el('td', { 'data-label': 'Offers' },
        offersFor(r).length ? el('ul', { class: 'offer-list' }, offersFor(r).map((o, i) => el('li', {}, `${o.org}: ${num(o.qty)} `, el('button', { type: 'button', class: 'ex-undo', id: `ex-undo-${r.id}-${i}`, 'aria-label': `Withdraw ${o.org}'s offer for ${r.what}`, onclick: () => drop(o) }, 'Withdraw')))) : null,
        left ? (can.length
          ? el('form', { class: 'ex-offer', onsubmit: add },
            el('select', { name: 'org', id: `ex-org-${r.id}`, required: true, 'aria-label': `Organization to offer ${r.what}` }, el('option', { value: '' }, `Who could help (${can.length})`), can.map((o) => el('option', { value: o.name }, `${o.name} (${[...o.home].join(', ')})`))),
            el('input', { type: 'number', name: 'qty', id: `ex-qty-${r.id}`, min: 1, max: left, value: left, required: true, 'aria-label': `How many ${r.unit}` }),
            el('button', { type: 'submit', class: 'ex-btn', id: `ex-add-${r.id}` }, 'Offer'))
          : el('span', { class: 'gap' }, orgs.length ? 'No listed organization offers this here: a gap to solve' : 'Reading the state lists…')) : null));
  }

  // ---- Real public data for the same states
  let live = { key: '', rows: null };
  const day = (v) => (v ? new Date(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
  const json = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); const j = await r.json(); if (j.error) throw new Error('refused'); return j; };
  const quoted = (list) => encodeURIComponent(`(${list.map((x) => `'${x}'`).join(',')})`);
  const SOURCES = [
    { name: 'Weather warnings and watches', by: 'National Weather Service', href: 'https://www.weather.gov/alerts', read: async (st) => {
      const j = await json(`https://api.weather.gov/alerts/active?area=${st.join(',')}&status=actual`);
      const a = (j.features || []).map((f) => f.properties).filter((p) => p.messageType !== 'Cancel' && /warning|watch|emergency/i.test(p.event));
      const kinds = new Map(); a.forEach((p) => kinds.set(p.event, (kinds.get(p.event) || 0) + 1));
      return { n: a.length, items: [...kinds].sort((x, y) => y[1] - x[1]).map(([k, c]) => `${k}: ${c}`) };
    } },
    { name: 'Open shelters', by: 'FEMA', href: 'https://gis.fema.gov/arcgis/rest/services/NSS/OpenShelters/MapServer/0', read: async (st) => {
      const j = await json(`https://gis.fema.gov/arcgis/rest/services/NSS/OpenShelters/MapServer/0/query?where=STATE%20IN%20${quoted(st)}&outFields=shelter_name,city,state&returnGeometry=false&f=json`);
      return { n: j.features.length, items: j.features.map(({ attributes: a }) => `${a.shelter_name ?? a.SHELTER_NAME}, ${a.city ?? a.CITY}, ${a.state ?? a.STATE}`) };
    } },
    { name: 'Wildfires not yet contained', by: 'National Interagency Fire Center', href: 'https://data-nifc.opendata.arcgis.com/', read: async (st) => {
      const j = await json(`https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Incident_Locations_Current/FeatureServer/0/query?where=IncidentTypeCategory%3D%27WF%27%20AND%20(PercentContained%20IS%20NULL%20OR%20PercentContained%3C100)%20AND%20FireOutDateTime%20IS%20NULL%20AND%20POOState%20IN%20${quoted(st.map((s) => `US-${s}`))}&outFields=IncidentName,POOState,IncidentSize,PercentContained&orderByFields=IncidentSize%20DESC&returnGeometry=false&f=json`);
      const f = j.features.map((x) => x.attributes).sort((a, b) => (b.IncidentSize || 0) - (a.IncidentSize || 0));
      return { n: f.length, more: j.exceededTransferLimit, items: f.map((a) => `${a.IncidentName} (${String(a.POOState).slice(3)})${a.IncidentSize ? `, ${num(Math.round(a.IncidentSize * 10) / 10)} acres` : ''}${a.PercentContained != null ? `, ${a.PercentContained}% contained` : ''}`) };
    } },
    { name: 'Federal disaster declarations, past 12 months', by: 'OpenFEMA', href: 'https://www.fema.gov/disaster/declarations', read: async (st) => {
      const since = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
      const j = await json(`https://www.fema.gov/api/open/v2/DisasterDeclarationsSummaries?$top=1000&$orderby=declarationDate%20desc&$select=femaDeclarationString,state,declarationDate,declarationTitle&$filter=state%20in%20${quoted(st)}%20and%20declarationDate%20gt%20%27${since}%27`);
      // One row per county: keep one per declaration.
      const by = new Map(); j.DisasterDeclarationsSummaries.forEach((d) => by.has(d.femaDeclarationString) || by.set(d.femaDeclarationString, d));
      return { n: by.size, more: j.DisasterDeclarationsSummaries.length === 1000, items: [...by.values()].map((d) => `${d.femaDeclarationString}, ${d.declarationTitle.toLowerCase()}, ${day(d.declarationDate)}`) };
    } },
  ];
  async function loadReal() {
    const st = [...new Set(loaded().flatMap((s) => s.states))].sort(), key = st.join();
    if (!key || key === live.key) return;
    live = { key, rows: null }; render();
    const rows = await Promise.all(SOURCES.map(async (src) => { try { return { src, ...(await src.read(st)) }; } catch { return { src, failed: true }; } }));
    if (live.key !== key) return; // another incident was loaded meanwhile
    live.rows = rows; live.at = new Date(); render();
  }
  function real() {
    return el('section', { class: 'network-section ex-real' }, el('h2', {}, 'Real conditions in these states now'),
      el('p', {}, 'This part is ', el('b', {}, 'not the exercise'), '. It is current public information for the same states, as an incident page would show it.'),
      live.rows ? el('ul', { class: 'ex-sources' }, live.rows.map(({ src, n, items, more, failed }) => el('li', {}, el('h3', {}, src.name),
        failed ? el('p', {}, 'Not available just now.') : el('p', { class: 'ex-count' }, `${num(n)}${more ? '+' : ''}`),
        items?.length ? el('ul', {}, items.slice(0, 4).map((i) => el('li', {}, i)), items.length > 4 ? el('li', { class: 'quiet' }, `and ${num(items.length - 4)} more`) : null) : null,
        el('p', { class: 'quiet' }, 'Source: ', el('a', { href: src.href }, src.by))))) : el('p', { class: 'quiet' }, 'Reading the public feeds…'),
      live.at ? el('p', { class: 'quiet' }, `Checked ${live.at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. For life-safety decisions, follow official alerts and local emergency managers.`) : null);
  }

  // ---- Log, for the after-action notes
  function download() {
    // A leading = + - @ would run as a formula in a spreadsheet.
    const cell = (v) => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    const rows = [['Time', 'Incident (EXERCISE)', 'What happened'], ...state.log.map((l) => [new Date(l.at).toLocaleString(), l.incident, l.what])];
    const a = el('a', { href: URL.createObjectURL(new Blob(['﻿', rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' })), download: 'exercise-log.csv' });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function logView() {
    return el('section', { class: 'network-section' }, el('h2', {}, 'Exercise log'),
      el('p', {}, el('button', { type: 'button', class: 'ex-btn', id: 'ex-csv', onclick: download }, 'Download the log (CSV)'), el('span', { class: 'quiet' }, ` ${state.log.length} entries, saved only in this browser`)),
      state.log.length ? el('ol', { class: 'ex-log' }, state.log.slice(-8).reverse().map((l) => el('li', {}, el('span', { class: 'quiet' }, new Date(l.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })), ` ${l.incident}: ${l.what}`))) : null,
      el('p', { class: 'quiet' }, 'Organizations appear because they list this kind of help, not because they agreed to respond. ', feedNote));
  }

  render(); loadFeeds(); loadReal();
})();
