// /offline/help-requests/ (src/pages/offline-help-requests.astro): draws the board's last copy from this device's storage,
// read only. No button here changes anything: claims, releases and changes need a connection (docs/offline-board.md).
// All text is set as text, never as HTML.
import { KEEP_DAYS, readCopy } from './offline-board.mjs';

const app = document.getElementById('offline-board');

function el(tag, props = {}, kids = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') e.textContent = v;
    else if (k === 'on') for (const [t, f] of Object.entries(v)) e.addEventListener(t, f);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const c of kids) if (c) e.append(c);
  return e;
}
const day = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const size = (n) => [n.households ? `${n.households} ${n.households === 1 ? 'household' : 'households'}` : '', n.people ? `${n.people} ${n.people === 1 ? 'person' : 'people'}` : ''].filter(Boolean).join(', ');
// The same key HelpRequestsMap.astro and help-requests.js make from a county's name.
const countyKey = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+(City and Borough|Borough|Census Area|Municipality|Municipio|Parish|County)$/i, '')
  .toLowerCase().replace(/\bsaint\b/g, 'st').replace(/[^a-z0-9]/g, '');

const TABS = [['mine', 'Claimed by us'], ['open', 'Open'], ['ours', 'Reported by us']];
const EMPTY = { mine: 'Your organization had no claimed requests.', open: 'No open requests.', ours: 'Nothing reported by your organization.' };
const inView = (n, v) => (v === 'mine' ? n.mine && n.status === 'claimed' : v === 'ours' ? n.ours : n.status === 'open');

let copy = null, view = 'mine', county = '';

function bar() {
  const online = navigator.onLine;
  const p = el('p', { className: 'offline-board-bar', role: 'status' });
  if (online) p.append('You’re back online. ', el('a', { href: '/members/help-requests/', text: 'Open the live board' }), '. This copy is from ' + day(copy.at) + '.');
  else p.append(`You’re offline. This is your last copy of the board from ${day(copy.at)}. Requests may have been claimed or handled since. Claims, releases and changes need a connection.`);
  return p;
}

function card(n) {
  const incident = (copy.incidents.find((i) => i.id === n.incident) || { name: '' }).name;
  const parts = [
    el('p', { className: 'incident-tags' }, [
      el('span', { className: 'tag-status', text: n.kind_label }),
      n.urgent && el('span', { className: 'help-request-urgent', text: 'Urgent' }),
      n.status === 'claimed' && el('span', { text: 'Claimed' }),
    ]),
    el('h3', { text: n.summary }),
    el('p', { className: 'help-request-where', text: [n.area, size(n), incident, n.created && 'added ' + day(n.created)].filter(Boolean).join(' · ') }),
  ];
  if (n.details) parts.push(el('p', { className: 'help-request-details', text: n.details }));
  if (n.status === 'claimed' && n.claimed_org) parts.push(el('p', {}, [el('b', { text: 'Claimed by ' }), n.claimed_org + (n.claimed_at ? ', ' + day(n.claimed_at) : '')]));
  if (n.agency) {
    const dl = el('dl', { className: 'help-request-contact' });
    for (const [label, value, href] of [['Agency', n.agency.org], ['Phone', n.agency.phone, 'tel:' + String(n.agency.phone).replace(/[^\d+]/g, '')], ['Email', n.agency.email, 'mailto:' + n.agency.email]]) {
      if (value) dl.append(el('dt', { text: label }), el('dd', {}, [href ? el('a', { href, text: value }) : value]));
    }
    parts.push(el('div', { className: 'help-request-contact-box' }, [el('h4', { text: 'Agency contact' }), dl, el('p', { className: 'muted', text: 'They put you in touch with the family.' })]));
  }
  return el('li', { className: 'help-request status-' + n.status }, parts);
}

// The county map: counts for the tab being viewed, like the live board. Nothing finer than a county.
const mapFig = document.getElementById('help-requests-map');
const mapText = el('div', { className: 'cm-text hr-map-text' });
function drawMap(rows) {
  if (!mapFig) return;
  const counts = {}, names = {};
  for (const n of rows) { const k = countyKey(n.county); if (k) counts[k] = (counts[k] || 0) + 1; }
  const nums = mapFig.querySelector('.hr-map-nums');
  nums.replaceChildren();
  for (const p of mapFig.querySelectorAll('.hr-map-counties path')) {
    const k = p.dataset.key, c = counts[k] || 0;
    names[k] = p.dataset.name;
    p.setAttribute('class', 'cm-county' + (c ? ' hr-' + (c >= 5 ? 3 : c >= 2 ? 2 : 1) : '') + (k === county ? ' on' : ''));
    p.querySelector('title').textContent = `${p.dataset.name}: ${c === 1 ? '1 request' : c + ' requests'}`;
    if (c) {
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('class', 'cm-num');
      t.setAttribute('x', p.dataset.x);
      t.setAttribute('y', Number(p.dataset.y) + 7);
      t.textContent = c;
      nums.append(t);
    }
  }
  const keys = Object.keys(counts).filter((k) => names[k]).sort((a, b) => counts[b] - counts[a] || names[a].localeCompare(names[b]));
  const ul = el('ul', { className: 'hr-map-list' });
  for (const k of keys) {
    const b = el('button', { type: 'button', className: 'btn btn-ghost-dark', text: `${names[k]}: ${counts[k]}`, on: { click: () => pick(k) } });
    b.setAttribute('aria-pressed', String(k === county));
    ul.append(el('li', {}, [b]));
  }
  mapText.replaceChildren(el('h3', { text: 'By county' }), keys.length ? ul : el('p', { className: 'muted', text: 'No requests in this list.' }));
}
function pick(k) { county = county === k ? '' : k; drawList(); }

const list = el('ul', { className: 'help-requests-list' });
function drawList() {
  let rows = copy.requests.filter((n) => inView(n, view));
  drawMap(rows);
  if (county) rows = rows.filter((n) => countyKey(n.county) === county);
  list.replaceChildren(...(rows.length ? rows.map(card) : [el('li', { className: 'muted', text: county ? 'None in this county here.' : EMPTY[view] })]));
}

let top = null;
function draw() {
  const kids = [];
  top = bar();
  kids.push(top);
  if (copy.exercise) kids.push(el('p', { className: 'ex-banner' }, [el('b', { text: 'EXERCISE' }), ' Every family here is made up.']));
  kids.push(el('p', { className: 'muted', text: `Saved for ${copy.org || copy.name}. Families’ contacts are never kept on a device: the agency puts you in touch. This copy is deleted when you sign out, and after ${KEEP_DAYS} days.` }));
  if (!copy.requests.some((n) => n.mine && n.status === 'claimed')) view = 'open';
  const tabs = el('div', { className: 'help-requests-tabs', role: 'group', 'aria-label': 'Show' });
  for (const [id, label] of TABS) {
    if (id === 'ours' && !copy.requests.some((n) => n.ours)) continue;
    const b = el('button', { type: 'button', className: 'btn', text: `${label} (${copy.requests.filter((n) => inView(n, id)).length})`, on: { click: () => {
      view = id; county = '';
      for (const x of tabs.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
      drawList();
    } } });
    b.setAttribute('aria-pressed', String(view === id));
    tabs.append(b);
  }
  kids.push(el('div', { className: 'help-requests-bar' }, [tabs]));
  if (mapFig && copy.requests.length) {
    mapFig.hidden = false;
    // Read only and simple: no zoom; a county or its button filters the list.
    mapFig.querySelector('.hr-map-tools')?.remove();
    const hint = mapFig.querySelector('figcaption .muted');
    if (hint) hint.textContent = 'Click a county to show only its requests.';
    kids.push(el('div', { className: 'cm-layout hr-map-layout' }, [mapFig, mapText]));
  }
  kids.push(list);
  app.replaceChildren(...kids);
  drawList();
}

if (mapFig) mapFig.querySelector('svg').addEventListener('click', (e) => { if (e.target.dataset?.key) pick(e.target.dataset.key); });
addEventListener('online', () => { if (copy && top) top.replaceWith(top = bar()); });
addEventListener('offline', () => { if (copy && top) top.replaceWith(top = bar()); });

readCopy().then((c) => {
  copy = c;
  if (copy) return draw();
  app.replaceChildren(
    el('p', { className: 'offline-board-bar', role: 'status', text: 'There is no copy of the help requests board on this device.' }),
    el('p', { text: `A copy is saved each time you open the board while online, and kept for ${KEEP_DAYS} days or until you sign out.` }),
    el('p', {}, [el('a', { href: '/members/help-requests/', text: 'Open the help requests board' }), ' (needs a connection).']),
  );
}, (e) => {
  console.warn('Help requests offline copy:', e);
  app.replaceChildren(el('p', { className: 'help-requests-status bad', role: 'status', text: 'The copy saved on this device could not be read. This browser may block saved data (private browsing).' }));
});
