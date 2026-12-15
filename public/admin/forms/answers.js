// The Form answers page (/admin/forms/): reads /admin/forms/answers.json from the site's Worker (worker/forms.js).
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  let data = { answers: [] }, spam = false;
  const shown = () => data.answers.filter((a) => !$('which').value || a.form === $('which').value);
  function draw() {
    const list = shown();
    $('count').textContent = `${list.length} shown · ${data.counts?.kept ?? 0} kept, ${data.counts?.spam ?? 0} marked spam in all`;
    if (!data.connected) { $('list').innerHTML = '<p class="quiet">Answers are not being kept yet: the site has no FORMS_DB database. Ask the VOAD site webmaster (webmaster@voad.net).</p>'; return; }
    if (!list.length) { $('list').innerHTML = `<p class="quiet">${spam ? 'No spam.' : 'No answers yet.'}</p>`; return; }
    $('list').innerHTML = list.map((a) => `<article class="answer">
      <header><b>${esc(a.title)}</b><span>${esc(new Date(a.created).toLocaleString())}</span><span>${esc(a.page)}</span>
        ${a.reply_to ? `<span><a href="mailto:${esc(a.reply_to)}">Reply to ${esc(a.reply_to)}</a></span>` : ''}</header>
      <dl>${a.answers.map((x) => `<dt>${esc(x.label)}</dt><dd>${esc(x.value) || '<span class="quiet">(blank)</span>'}</dd>`).join('')}</dl>
      ${a.spam ? `<p class="warn">Marked spam (${esc(a.spam_reason)}), so not emailed.</p>` : a.mail_error ? `<p class="warn">Email failed: ${esc(a.mail_error)}</p>` : a.mailed_to ? `<p class="quiet">Emailed to ${esc(a.mailed_to)}</p>` : '<p class="quiet">Not emailed (the form has no Send to address).</p>'}
    </article>`).join('');
  }
  async function load() {
    $('list').innerHTML = '<p class="quiet">Loading…</p>';
    try {
      const res = await fetch(`/admin/forms/answers.json${spam ? '?spam=1' : ''}`, { credentials: 'same-origin' });
      data = await res.json();
    } catch {
      $('list').innerHTML = '<p class="quiet">The answers could not be loaded. Try again in a minute.</p>';
      return;
    }
    const forms = [...new Map(data.answers.map((a) => [a.form, a.title])).entries()];
    const keep = $('which').value;
    $('which').innerHTML = '<option value="">All forms</option>' + forms.map(([id, t]) => `<option value="${esc(id)}">${esc(t)}</option>`).join('');
    $('which').value = forms.some(([id]) => id === keep) ? keep : '';
    draw();
  }
  function csv() {
    const list = shown();
    const labels = [...new Set(list.flatMap((a) => a.answers.map((x) => x.label)))];
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Sent', 'Form', ...labels, 'Emailed to', 'Page'], ...list.map((a) => {
      const by = Object.fromEntries(a.answers.map((x) => [x.label, x.value]));
      return [a.created, a.title, ...labels.map((l) => by[l] ?? ''), a.mailed_to, a.page];
    })];
    const blob = new Blob(['﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' });
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `form-answers-${new Date().toISOString().slice(0, 10)}.csv` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  $('which').addEventListener('change', draw);
  $('spam').addEventListener('click', () => { spam = !spam; $('spam').setAttribute('aria-pressed', String(spam)); $('spam').textContent = spam ? 'Show answers' : 'Show spam'; load(); });
  $('csv').addEventListener('click', csv);
  load();
})();
