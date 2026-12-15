// Site tools > State sites (/admin/site-status/): reads /admin/site-status.json (worker/site-status.js).
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const WORD = { up: 'Up', down: 'Down', spam: 'Spam', parked: 'Parked', unchecked: 'Not yet', 'no-site': 'No site' };
  const ORDER = { down: 0, spam: 1, parked: 2, unchecked: 3, up: 4, 'no-site': 5 };
  const ago = (iso) => {
    if (!iso) return '';
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 60) return `${m} min ago`;
    if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
    return `${Math.round(m / 1440)} days ago`;
  };
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');
  let sites = [];
  function render() {
    const only = $('problems').checked;
    const counts = {};
    for (const s of sites) counts[s.status] = (counts[s.status] ?? 0) + 1;
    $('counts').innerHTML = Object.keys(WORD).filter((k) => counts[k]).map((k) => `<li><b>${counts[k]}</b>${esc(WORD[k])}</li>`).join('');
    const list = sites.filter((s) => !only || ['down', 'spam', 'parked'].includes(s.status))
      .sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || String(a.name).localeCompare(String(b.name)));
    $('rows').innerHTML = list.map((s) => {
      const name = s.url ? `<a href="${esc(s.url)}" rel="noopener noreferrer" target="_blank">${esc(s.name)}</a>` : esc(s.name);
      const preview = s.preview ? ` · <a href="${esc(s.preview)}">rebuilt preview</a>` : '';
      return `<tr><td>${name}${preview}</td><td><span class="st ${esc(s.status)}">${esc(WORD[s.status] ?? s.status)}</span></td><td>${esc(day(s.since))}</td><td>${esc(s.detail ?? '')}${s.ms && s.status === 'up' ? ` <span class="quiet">${(s.ms / 1000).toFixed(1)} s</span>` : ''}</td><td class="quiet">${esc(ago(s.checked))}</td></tr>`;
    }).join('') || '<tr><td colspan="5" class="quiet">Nothing to show.</td></tr>';
  }
  function show(data) {
    if (!data.listed) { $('rows').innerHTML = '<tr><td colspan="5" class="quiet">This site has no list of state sites (src/data/states.json).</td></tr>'; return; }
    if (!data.connected) { $('rows').innerHTML = '<tr><td colspan="5" class="quiet">The checks need the site\'s database (FORMS_DB), which this site doesn\'t have yet. Ask the VOAD site webmaster (webmaster@voad.net).</td></tr>'; return; }
    sites = data.sites ?? [];
    render();
  }
  $('problems').addEventListener('change', render);
  fetch('/admin/site-status.json', { credentials: 'same-origin' }).then((r) => r.json()).then(show)
    .catch(() => { $('rows').innerHTML = '<tr><td colspan="5" class="quiet">Could not load the checks. Try again in a minute.</td></tr>'; });
})();
