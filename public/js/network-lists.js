// State VOAD directory (show: state_directory) and events across the states (show: network_events), D5 / N6-N7.
// Reads each state's network feed (/voad-feed/v1.json) in the visitor's browser: the live feeds listed in
// src/data/network.json, and the feed of every rebuilt preview in src/data/states.json (marked "preview").
// Feed data is shown with textContent only.
(() => {
  const dirBox = document.getElementById('state-directory');
  const evBox = document.getElementById('network-events');
  if (!dirBox && !evBox) return;
  const config = JSON.parse(document.getElementById('network-lists-config')?.textContent || '{}');

  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'href') { if (/^(https?:\/\/|\/|#)/i.test(v)) n.setAttribute('href', v); }
      else n.setAttribute(k, v === true ? '' : v);
    }
    if (n.href && /^https?:/.test(n.href) && new URL(n.href).host !== location.host) { n.target = '_blank'; n.rel = 'noopener'; } // another website: new tab
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : String(kid));
    return n;
  };
  const link = (href, text) => (href ? el('a', { href }, text) : text);
  const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };
  const getJson = (url) => fetch(url, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });

  // One entry per state: its live feed if listed, else its preview's feed.
  const live = new Map((config.feeds || []).map((u) => [hostOf(u), u]));
  const states = (config.states || []).map((s) => {
    const previewHost = hostOf(s.preview);
    const feed = live.get(previewHost) || (s.preview ? new URL('voad-feed/v1.json', s.preview).href : '');
    return { ...s, feedUrl: feed, live: live.has(previewHost) };
  });
  for (const [host, u] of live) if (!states.some((s) => hostOf(s.preview) === host)) states.push({ abbr: '', state: host, name: host, url: '', preview: `https://${host}/`, feedUrl: u, live: true });

  const loading = Promise.all(states.map(async (s) => {
    if (!s.feedUrl) return s;
    try { return { ...s, feed: await getJson(s.feedUrl) }; } catch (e) { return { ...s, error: String(e.message || e) }; }
  }));

  // Directory: every state; officers when its feed has them.
  async function directory() {
    const list = (await loading).filter((s) => s.name).sort((a, b) => String(a.state).localeCompare(String(b.state)));
    const withOfficers = list.filter((s) => s.feed?.officers?.length).length;
    dirBox.replaceChildren(
      el('p', { class: 'quiet' }, `${list.length} state and territory VOADs; officers listed for ${withOfficers}.`),
      el('div', { class: 'state-directory' }, list.map((s) => {
        const f = s.feed;
        const officers = f?.officers || [];
        const leadership = f?.links?.leadership;
        return el('section', { class: 'state-card' },
          el('h2', {}, s.name || f?.name || s.state),
          el('p', { class: 'state-links' },
            s.url ? link(s.url, 'Website') : el('span', { class: 'quiet' }, 'No website listed'),
            s.preview ? [' · ', link(s.preview, s.live ? 'On the VOAD.net platform' : 'Rebuilt preview')] : null),
          officers.length
            ? el('ul', { class: 'officers' }, officers.map((o) => el('li', {}, el('b', {}, o.name), ` · ${o.role}`, o.org ? el('span', { class: 'quiet' }, ` (${o.org})`) : null)))
            : el('p', { class: 'quiet' }, f ? 'No officers listed yet.' : !s.live ? 'Officers not published by this preview yet.' : s.feedUrl ? 'Feed not reachable just now.' : 'Not on the VOAD.net platform yet.'),
          officers.length && !s.live ? el('p', { class: 'quiet small' }, 'From the rebuilt preview; not yet confirmed by the state.') : null,
          leadership ? el('p', { class: 'small' }, link(leadership, 'Leadership page')) : null,
        );
      })),
    );
  }

  // Combined calendar: the next 90 days of every state's events, by month.
  async function events() {
    const list = (await loading).filter((s) => s.feed?.links?.events_json);
    const got = await Promise.all(list.map(async (s) => {
      try {
        const r = await getJson(s.feed.links.events_json);
        return (r.events || []).map((e) => ({ ...e, abbr: s.abbr || s.feed.state, stateName: s.name, tz: r.tz, preview: !s.live }));
      } catch { return []; }
    }));
    const now = Date.now(), until = now + 90 * 86400000;
    const startMs = (e) => (e.all_day ? Date.parse(`${e.start}T12:00:00Z`) : Date.parse(e.start));
    const all = got.flat().filter((e) => { const t = startMs(e); return t >= now - 86400000 && t <= until; }).sort((a, b) => startMs(a) - startMs(b));
    if (!all.length) {
      evBox.replaceChildren(el('p', { class: 'quiet' }, `No events in the next 90 days from the ${list.length} state calendars on the VOAD.net platform.`));
      return;
    }
    const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
    const dayFmt = (e) => (e.all_day
      ? new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${e.start}T12:00:00Z`))
      : new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: e.tz || undefined, timeZoneName: 'short' }).format(new Date(e.start)));
    const groups = new Map();
    for (const e of all) {
      const key = month.format(new Date(startMs(e)));
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }
    evBox.replaceChildren(
      el('p', { class: 'quiet' }, `${all.length} events in the next 90 days from ${list.length} state calendars. Times are in each state's own time zone.`),
      ...[...groups].map(([m, es]) => el('section', {},
        el('h2', {}, m),
        el('ul', { class: 'network-events' }, es.map((e) => el('li', {},
          el('span', { class: 'ev-state', title: e.stateName }, e.abbr || '?'), ' ',
          el('span', { class: 'ev-when' }, dayFmt(e)), ' ',
          el('b', {}, link(/^https?:\/\//.test(e.link || '') ? e.link : '', e.title)),
          e.location ? el('span', { class: 'quiet' }, ` · ${e.location}`) : null,
        ))),
      )),
    );
  }

  if (dirBox) directory();
  if (evBox) events();
})();
