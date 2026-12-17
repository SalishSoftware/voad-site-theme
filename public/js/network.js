// Network view (/network/): reads every platform state's network feed (/voad-feed/v1.json) and live activation
// status, and lines them up: status board, incidents with offers from other states, capabilities by state, and
// organizations that belong to more than one state VOAD. Feed data is shown with textContent only.
(() => {
  const app = document.getElementById('network-app');
  const exampleBox = document.getElementById('network-example');
  if (!app) return;

  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'href') { if (/^(https?:\/\/|\/|#|mailto:)/i.test(v)) n.setAttribute('href', v); }
      else n.setAttribute(k, v === true ? '' : v);
    }
    if (n.href && /^https?:/.test(n.href) && new URL(n.href).host !== location.host) { n.target = '_blank'; n.rel = 'noopener'; } // another website: new tab
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : String(kid));
    return n;
  };
  const link = (href, text) => (href ? el('a', { href }, text) : text);
  const REACH = { local: 'Local', state: 'Statewide', region: 'Neighboring states', national: 'Anywhere' };
  const LEVEL = { none: 'No banner', monitoring: 'Monitoring', activated: 'Activated' };
  const outOfState = (c) => c.reach === 'region' || c.reach === 'national';
  // "The Salvation Army Disaster Relief" and "The Salvation Army" are one organization; so are regions of one.
  const orgKey = (name) => String(name).toLowerCase().replace(/[‘’']/g, "'").replace(/\(.*?\)/g, '').split(',')[0]
    .replace(/^the\s+/, '').replace(/\s+(disaster relief|usa)$/, '').replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

  let config, feeds = [];

  async function getJson(url) {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error(`${r.status}`);
    return r.json();
  }

  async function load() {
    config = JSON.parse(document.getElementById('network-config')?.textContent || '{}');
    feeds = await Promise.all((config.feeds || []).map(async (url) => {
      try {
        const feed = await getJson(url);
        // A feed that doesn't say which state it is (no flair.state yet): take it from the address (xx.voad.net) or the state list.
        if (!feed.state) {
          const host = new URL(feed.site || url).host;
          const known = (config.states || []).find((s) => [s.url, s.preview].some((u) => u && new URL(u).host === host));
          feed.state = known?.abbr || (host.match(/^([a-z]{2})\.voad\.net$/) || [])[1]?.toUpperCase() || '';
          if (!feed.state_name && known) feed.state_name = known.state;
        }
        const status = await getJson(feed.links?.activation).catch(() => null);
        return { url, feed, status };
      } catch (e) {
        return { url, error: String(e.message || e) };
      }
    }));
    render();
  }

  function withExample() {
    const ok = feeds.filter((f) => f.feed).map((f) => ({ ...f, feed: { ...f.feed, incidents: [...(f.feed.incidents || [])] } }));
    const ex = config.example;
    if (exampleBox?.checked && ex) ok.find((f) => f.feed.state === ex.state)?.feed.incidents.unshift(ex.incident);
    return ok;
  }

  // The states map (Lists.astro). A feed that couldn't be read is marked "?", never drawn as quiet.
  function usMap(ok) {
    const box = document.querySelector('.us-map');
    if (!box) return;
    const unread = feeds.filter((f) => f.error).map((f) => {
      const host = new URL(f.url, location.href).host;
      const known = (config.states || []).find((s) => [s.url, s.preview].some((u) => u && new URL(u).host === host));
      return { abbr: known?.abbr || (host.match(/^([a-z]{2})\.voad\.net$/) || [])[1]?.toUpperCase() || '', name: known?.state || host };
    });
    const svg = box.querySelector('svg'), marks = box.querySelector('.us-marks');
    const shape = (tag, attrs) => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      return e;
    };
    marks.replaceChildren();
    const labels = [];
    for (const path of svg.querySelectorAll('.cm-state')) {
      const abbr = path.dataset.abbr;
      const feed = ok.find((f) => f.feed.state === abbr)?.feed;
      const open = (feed?.incidents || []).filter((i) => i.status !== 'closed');
      const failed = !feed && unread.some((u) => u.abbr === abbr);
      const real = open.some((i) => !i.exercise), practice = open.some((i) => i.exercise);
      path.setAttribute('class', `cm-state${feed ? ' on' : ''}${real ? ' real' : practice ? ' practice' : ''}${failed ? ' unread' : ''}`);
      if (practice) marks.append(shape('path', { class: 'cm-hatch', d: path.getAttribute('d'), fill: 'url(#cm-hatch)' }));
      if (open.length || failed) {
        const t = shape('text', { class: 'cm-num', x: path.dataset.x, y: Number(path.dataset.y) + 7 });
        t.textContent = failed ? `${abbr} ?` : abbr;
        labels.push(t);
      }
    }
    marks.append(...labels); // above every stripe
    const items = ok.flatMap(({ feed }) => (feed.incidents || []).filter((i) => i.status !== 'closed').map((i) => el('li', {},
      el('b', {}, `${feed.state_name || feed.state}: `),
      link(i.link || feed.links?.incidents || feed.site, i.exercise ? `EXERCISE: ${i.name}` : i.name),
      el('span', { class: 'cm-line' }, `${i.status === 'recovery' ? 'Recovery' : 'Active response'}. ${i.counties?.length ? i.counties.join(', ') : 'No counties listed'}.`),
      i.updated ? el('span', { class: 'cm-line' }, `Updated ${i.updated}`) : null,
    )));
    const read = ok.map(({ feed }) => feed.state_name || feed.state).sort();
    box.querySelector('.cm-text').replaceChildren(...[
      items.length ? el('ul', { class: 'cm-list plain' }, items) : el('p', {}, read.length ? 'No active incidents listed by the states that could be read.' : 'No state feed could be read.'),
      read.length ? el('p', { class: 'cm-line' }, `Read: ${read.join(', ')}.`) : null,
      unread.length ? el('p', { class: 'cm-line' }, `Could not be read, so we can’t say whether there are incidents: ${unread.map((u) => u.name).join(', ')}.`) : null,
    ].filter(Boolean));
  }

  function render() {
    const ok = withExample();
    usMap(ok);
    const categories = ok[0]?.feed.categories || [];
    const label = (id) => categories.find((c) => c.id === id)?.label || id;
    app.replaceChildren(
      statusBoard(ok),
      incidents(ok, label),
      matrix(ok, categories),
      shared(ok),
      others(ok),
    );
  }

  // 1. Status board: one row per platform state.
  function statusBoard(ok) {
    const failed = feeds.filter((f) => f.error);
    return el('section', { class: 'network-section' },
      el('h2', {}, 'States on the platform'),
      el('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': 'States on the platform' }, el('table', { class: 'network-table' },
        el('thead', {}, el('tr', {}, ['State', 'Status now', 'Active incidents', 'Members', 'Capabilities listed', 'Feed updated'].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, ok.map(({ feed, status }) => {
          const level = status?.level || 'none';
          const active = (feed.incidents || []).filter((i) => i.status !== 'closed');
          return el('tr', {},
            el('th', { scope: 'row' }, link(feed.site, `${feed.state} · ${feed.state_name || feed.name}`)),
            el('td', {}, el('span', { class: `level level-${level}` }, LEVEL[level] || level), status?.message ? el('div', { class: 'quiet' }, status.message) : null),
            el('td', {}, active.length ? active.map((i) => el('div', {}, i.exercise ? 'EXERCISE: ' : '', i.name)) : '—'),
            el('td', {}, link(feed.links?.members, String(feed.members?.length || 0))),
            el('td', {}, link(feed.links?.capabilities, `${feed.capabilities?.length || 0} organizations`)),
            el('td', { class: 'quiet' }, (feed.generated || '').slice(0, 10)),
          );
        })),
      )),
      failed.length ? el('p', { class: 'quiet' }, `Couldn't read: ${failed.map((f) => new URL(f.url).host).join(', ')}.`) : null,
    );
  }

  // 2. Incidents across states, each need beside the organizations elsewhere that offer it and travel.
  function incidents(ok, label) {
    const list = ok.flatMap(({ feed }) => (feed.incidents || []).filter((i) => i.status !== 'closed').map((i) => ({ i, feed })));
    const section = el('section', { class: 'network-section' }, el('h2', {}, 'Incidents and help needed'));
    if (!list.length) {
      section.append(el('p', {}, 'No state on the platform has an active incident right now. Tick “Show an exercise” above to see how it looks.'));
      return section;
    }
    for (const { i, feed } of list) {
      const card = el('article', { class: `incident${i.exercise ? ' exercise' : ''}` },
        el('p', { class: 'incident-tags' }, i.exercise ? el('span', { class: 'tag-exercise' }, 'Exercise') : null, el('span', {}, feed.state), i.type ? el('span', {}, i.type) : null, i.started ? el('span', {}, `Since ${i.started}`) : null),
        el('h3', {}, i.exercise ? `EXERCISE: ${i.name}` : i.name),
        i.area ? el('p', { class: 'quiet' }, i.area) : null,
        i.summary ? el('p', {}, i.summary) : null,
        i.needs_note ? el('p', {}, el('b', {}, 'Needed: '), i.needs_note) : null,
        i.link ? el('p', {}, el('a', { href: i.link }, `${feed.state}'s update on this incident`)) : null,
      );
      if (i.needs?.length) {
        const rows = i.needs.map((need) => {
          const home = (feed.capabilities || []).filter((c) => c.categories.includes(need));
          const away = ok.filter((f) => f.feed !== feed).flatMap((f) => (f.feed.capabilities || [])
            .filter((c) => c.categories.includes(need) && outOfState(c)).map((c) => ({ c, state: f.feed.state })));
          return el('tr', {},
            el('th', { scope: 'row' }, label(need)),
            el('td', {}, home.length ? `${home.length}: ${home.map((c) => c.org).join(', ')}` : el('span', { class: 'gap' }, 'none listed')),
            el('td', {}, away.length ? el('ul', { class: 'offer-list' }, away.map(({ c, state }) => el('li', {}, el('b', {}, state), ' ', c.org, el('span', { class: 'quiet' }, ` · ${REACH[c.reach]}${c.confirmed ? '' : ' · not yet confirmed'}`)))) : '—'),
          );
        });
        card.append(el('table', { class: 'network-table needs-table' },
          el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Help needed'), el('th', { scope: 'col' }, `In ${feed.state} already`), el('th', { scope: 'col' }, 'Offered from other states (teams that travel)'))),
          el('tbody', {}, rows)));
        if (i.exercise) card.append(el('p', { class: 'quiet' }, 'Exercise, not a real commitment: these organizations are listed because they offer this kind of help, not because they have agreed to respond.'));
      }
      section.append(card);
    }
    return section;
  }

  // 3. Capabilities by state: how many organizations list each category; in brackets, how many travel.
  function matrix(ok, categories) {
    const head = el('tr', {}, el('th', { scope: 'col' }, 'Kind of help'), ok.map(({ feed }) => el('th', { scope: 'col' }, feed.state)));
    const body = categories.map((cat) => el('tr', {}, el('th', { scope: 'row' }, cat.label), ok.map(({ feed }) => {
      const orgs = (feed.capabilities || []).filter((c) => c.categories.includes(cat.id));
      if (!orgs.length) return el('td', { class: 'gap' }, '—');
      const travel = orgs.filter(outOfState).length;
      return el('td', { title: orgs.map((c) => c.org).join('\n') }, String(orgs.length), travel ? el('span', { class: 'quiet' }, ` (${travel} travel)`) : null);
    })));
    const unconfirmed = ok.reduce((n, { feed }) => n + (feed.capabilities || []).filter((c) => !c.confirmed).length, 0);
    return el('section', { class: 'network-section' },
      el('h2', {}, 'Capabilities by state'),
      el('p', {}, 'Organizations listing each kind of help, from each state’s Capabilities list. Point at a number for the names.'),
      el('div', { class: 'table-scroll' }, el('table', { class: 'network-table matrix' }, el('thead', {}, head), el('tbody', {}, body))),
      unconfirmed ? el('p', { class: 'quiet' }, `${unconfirmed} entries are drafts from the states’ member lists, not yet confirmed by the organizations.`) : null,
    );
  }

  // 4. Organizations that belong to more than one state VOAD (from the member lists).
  function shared(ok) {
    const byOrg = new Map();
    for (const { feed } of ok) for (const m of feed.members || []) {
      const key = orgKey(m.name);
      if (!key) continue;
      const entry = byOrg.get(key) || { name: m.name, states: new Set() };
      entry.states.add(feed.state);
      byOrg.set(key, entry);
    }
    const multi = [...byOrg.values()].filter((e) => e.states.size > 1).sort((a, b) => a.name.localeCompare(b.name));
    return el('section', { class: 'network-section' },
      el('h2', {}, `Organizations in more than one state VOAD (${multi.length})`),
      el('p', {}, 'Matched by name across the states’ member lists. These are the natural first calls when one state needs help from another.'),
      multi.length ? el('ul', { class: 'shared-orgs' }, multi.map((e) => el('li', {}, e.name, el('span', { class: 'quiet' }, ` · ${[...e.states].join(', ')}`)))) : el('p', {}, 'None yet.'),
    );
  }

  // 5. Everyone else: not on the platform yet.
  function others(ok) {
    const on = new Set(ok.map((f) => f.feed.state));
    const rest = (config.states || []).filter((s) => !on.has(s.abbr));
    return el('section', { class: 'network-section' },
      el('h2', {}, `Not on the platform yet (${rest.length})`),
      el('p', {}, 'Their own sites, and a rebuilt preview where there is one. Each joins this view when its site moves onto the VOAD.net platform.'),
      el('ul', { class: 'state-chips' }, rest.map((s) => el('li', {}, link(s.url, s.abbr), s.preview ? el('a', { href: s.preview, class: 'quiet' }, ' preview') : null))),
    );
  }

  exampleBox?.addEventListener('change', () => config && render());
  load().catch((e) => {
    app.replaceChildren(el('p', {}, `Couldn't read the network list (${e.message}).`));
    document.querySelector('.us-map .cm-text')?.replaceChildren(el('p', {}, 'The state feeds could not be read, so the map shows nothing about them.'));
  });
})();
