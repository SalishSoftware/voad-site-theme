// Live National Weather Service alerts for the site's state, on the incidents page (src/components/voad/Lists.astro).
// Reads https://api.weather.gov/alerts/active (public, no key, open CORS); the site's CSP allows it in connect-src.
// Warnings first, then watches; advisories and statements are folded under "Other alerts". Refreshes every
// 5 minutes while the page is visible. Loaded as a file because the site's Content-Security-Policy blocks inline scripts.

const box = document.querySelector('.nws-alerts');
if (box) {
  const area = box.dataset.area;
  const status = box.querySelector('.nws-status');
  const list = box.querySelector('.nws-list');
  const API = `https://api.weather.gov/alerts/active?area=${encodeURIComponent(area)}&status=actual`;
  const EVERY = 5 * 60 * 1000;
  let last = 0;

  // Higher first: warnings, then watches, then the rest; within a kind, the more severe first.
  const kind = (event) => (/warning|emergency/i.test(event) ? 0 : /watch/i.test(event) ? 1 : 2);
  const SEVERITY = { Extreme: 0, Severe: 1, Moderate: 2, Minor: 3, Unknown: 4 };
  const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  // NWS text is hard-wrapped; keep its paragraphs, join its lines.
  const paras = (text) => (text || '').split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);

  function alertItem(p) {
    const k = kind(p.event);
    const item = el('details', `nws-alert nws-${['warning', 'watch', 'other'][k]}`);
    const sum = el('summary');
    sum.append(el('b', '', p.event));
    const until = p.ends || p.expires;
    if (until) sum.append(el('span', 'nws-until', ` until ${when(until)}`));
    sum.append(el('span', 'nws-area', p.areaDesc));
    item.append(sum);
    if (p.headline) item.append(el('p', 'nws-headline', p.headline));
    for (const t of paras(p.description)) item.append(el('p', '', t));
    if (p.instruction) {
      const what = el('div', 'nws-instruction');
      what.append(el('b', '', 'What to do: '));
      for (const t of paras(p.instruction)) what.append(el('p', '', t));
      item.append(what);
    }
    item.append(el('p', 'nws-meta', `${p.senderName || 'National Weather Service'} · issued ${when(p.sent)}`));
    return item;
  }

  async function load() {
    last = Date.now();
    try {
      const r = await fetch(API, { headers: { Accept: 'application/geo+json' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      // One entry per event and area: an update replaces the alert it updates, so drop any alert another one references.
      const props = (j.features || []).map((f) => f.properties);
      const replaced = new Set(props.flatMap((p) => (p.references || []).map((x) => x.identifier)));
      const alerts = props
        .filter((p) => !replaced.has(p.id) && p.messageType !== 'Cancel')
        .sort((a, b) => kind(a.event) - kind(b.event) || (SEVERITY[a.severity] ?? 4) - (SEVERITY[b.severity] ?? 4) || (a.event > b.event ? 1 : -1));
      const main = alerts.filter((p) => kind(p.event) < 2);
      const other = alerts.filter((p) => kind(p.event) === 2);
      list.replaceChildren(...main.map(alertItem));
      // For the county map: warnings only, by the county codes NWS gives ("053039" is county 53039).
      const rows = alerts.filter((p) => kind(p.event) === 0).map((p) => ({ label: p.event, fips: (p.geocode?.SAME ?? []).map((c) => c.slice(1)) }));
      document.dispatchEvent(new CustomEvent('voad:live', { detail: { source: 'warnings', ok: true, rows } }));
      if (other.length) {
        const more = el('details', 'nws-other');
        more.append(el('summary', '', `Other alerts: advisories and statements (${other.length})`), ...other.map(alertItem));
        list.append(more);
      }
      const n = main.length;
      status.textContent = alerts.length
        ? `${n ? `${n} warning${n === 1 ? '' : 's'} or watch${n === 1 ? '' : 'es'}` : 'No warnings or watches'}${other.length ? `, ${other.length} other alert${other.length === 1 ? '' : 's'}` : ''}. Checked ${when(new Date().toISOString())}.`
        : `No active weather alerts. Checked ${when(new Date().toISOString())}.`;
    } catch {
      document.dispatchEvent(new CustomEvent('voad:live', { detail: { source: 'warnings', ok: false } }));
      status.textContent = navigator.onLine ? 'Weather alerts could not be loaded just now. See the National Weather Service link below.' : 'You’re offline, so weather alerts can’t be loaded. Any shown here are not current.';
    }
  }

  load();
  setInterval(() => { if (!document.hidden) load(); }, EVERY);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > EVERY) load(); });
}
