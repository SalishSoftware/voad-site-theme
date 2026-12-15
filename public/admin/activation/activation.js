// Site tools > Activation banner (/admin/activation/): reads and saves /admin/activation.json (worker/activation.js).
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const WORD = { none: 'No banner', monitoring: 'Monitoring', activated: 'Activated' };
  const level = () => document.querySelector('input[name=level]:checked')?.value ?? 'none';
  const local = (iso) => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  function preview() {
    const l = level(), p = $('preview');
    p.className = `preview ${l}`;
    p.textContent = l === 'none' ? 'No banner.' : `${WORD[l]}: ${$('message').value || '(banner text)'}${$('link').value ? ' More →' : ''}`;
  }
  function show(data) {
    if (!data.connected) {
      $('f').innerHTML = '<p class="quiet">The banner needs the site\'s database (FORMS_DB), which this site doesn\'t have yet. Ask the VOAD site webmaster (webmaster@voad.net).</p>';
      $('log').innerHTML = '';
      return;
    }
    const s = data.saved;
    if (s) {
      document.querySelector(`input[name=level][value="${s.level}"]`).checked = true;
      $('message').value = s.message ?? '';
      $('link').value = s.link ?? '';
      $('until').value = local(s.until);
    }
    preview();
    $('log').innerHTML = (data.log ?? []).map((r) => `<tr><td>${esc(new Date(r.updated).toLocaleString())}</td><td>${esc(WORD[r.level])}</td><td>${esc(r.message)}${r.until ? `<br><span class="quiet">until ${esc(new Date(r.until).toLocaleString())}</span>` : ''}</td><td>${esc(r.updated_by)}</td></tr>`).join('')
      || '<tr><td colspan="4" class="quiet">No changes yet.</td></tr>';
  }
  fetch('/admin/activation.json', { credentials: 'same-origin' }).then((r) => r.json()).then(show)
    .catch(() => { $('result').textContent = 'Could not load the banner. Try again in a minute.'; $('result').className = 'bad'; });
  $('f').addEventListener('input', preview);
  $('f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('f').querySelector('button[type=submit]');
    button.disabled = true;
    button.textContent = 'Saving…';
    $('result').textContent = '';
    try {
      const res = await fetch('/admin/activation.json', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level: level(), message: $('message').value, link: $('link').value, until: $('until').value ? new Date($('until').value).toISOString() : null }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) throw new Error(out.message || 'Not saved. Try again.');
      show(out);
      $('result').className = '';
      $('result').textContent = out.showing.level === 'none' ? '✓ Saved: no banner on the site.' : '✓ Saved: the banner is on the site (within a minute everywhere).';
    } catch (err) {
      $('result').className = 'bad';
      $('result').textContent = err.message;
    }
    button.disabled = false;
    button.textContent = 'Save';
  });
})();
