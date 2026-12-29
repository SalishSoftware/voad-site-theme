// Site tools > Emergency contacts (/admin/contacts/): reads and changes /admin/contacts.json on the site's Worker
// (worker/contacts.js), which does all the checking. Spreadsheets: contacts-sheet.js.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const TEXTS = ['kind', 'name', 'area', 'does', 'phone', 'email', 'website', 'after_hours', 'person', 'cell', 'notes', 'checked'];
  const form = $('f'), field = form.elements;
  let data = { contacts: [], log: [], today: '' }, editing = null, sheet = null;
  const plural = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;
  const full = (c) => `${c.name}${c.area ? `, ${c.area}` : ''}`;

  /** The Worker's answer. A lapsed sign-in lands on the sign-in page, which isn't JSON. */
  async function ask(body) {
    try {
      const res = await fetch('/admin/contacts.json', body ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { credentials: 'same-origin' });
      if (!(res.headers.get('Content-Type') ?? '').includes('json')) return { ok: false, message: 'Your sign-in has run out. Reload this page to sign in again.' };
      return await res.json();
    } catch { return { ok: false, message: 'No connection. Please try again.' }; }
  }
  function take(answer) { data = answer; draw(); }

  function draw() {
    const q = $('find').value.trim().toLowerCase(), which = $('which').value;
    const shown = data.contacts.filter((c) => (!which || (which === 'public' ? c.public : c.kind === which))
      && (!q || `${c.name} ${c.area} ${c.does} ${c.person} ${c.email}`.toLowerCase().includes(q)));
    $('count').textContent = data.contacts.length ? `${plural(shown.length)} shown, of ${data.contacts.length}. ${data.contacts.filter((c) => c.public).length} shown to the public.` : 'Nothing is listed yet.';
    $('table').hidden = !shown.length;
    const lines = (...parts) => parts.filter(Boolean).join('<br>');
    $('rows').innerHTML = shown.map((c) => `<tr>
      <td>${lines(`<b>${esc(c.name)}</b>`, esc(c.area), `<span class="tag">${esc(contactSheet.KINDS[c.kind])}</span>${c.public ? '<span class="tag">Public</span>' : ''}`)}</td>
      <td>${lines(esc(c.phone), esc(c.email), esc(c.website))}</td>
      <td>${lines(c.after_hours && `After hours: ${esc(c.after_hours)}`, esc(c.person), c.cell && `Cell: ${esc(c.cell)}`, esc(c.notes))}</td>
      <td>${esc(c.checked) || '<span class="quiet">Not yet</span>'}</td>
      <td><button type="button" data-id="${c.id}" aria-label="Change ${esc(full(c))}">Change</button></td></tr>`).join('');
    $('log').innerHTML = data.log.length
      ? data.log.map((l) => `<tr><td>${esc(new Date(l.at).toLocaleString())}</td><td>${esc(l.action)}${l.note ? `: ${esc(l.note)}` : ''}</td><td>${esc(l.name)}</td><td>${esc(l.who)}</td></tr>`).join('')
      : '<tr><td colspan="4" class="quiet">No changes yet.</td></tr>';
  }

  function open(c) {
    editing = c ?? null;
    $('edit-h').textContent = c ? `Change ${c.name}` : 'Add an entry';
    for (const k of TEXTS) field[k].value = c?.[k] ?? (k === 'kind' ? 'state' : '');
    field.public.checked = c?.public ?? false;
    $('delete').hidden = !c;
    $('edit-say').textContent = '';
    $('edit').showModal();
  }
  async function send(body, button, say, done) {
    button.disabled = true;
    say.textContent = '';
    const answer = await ask(body);
    button.disabled = false;
    if (!answer.ok) { say.textContent = answer.message ?? 'Something went wrong. Please try again.'; return; }
    done(answer);
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const contact = { id: editing?.id, public: field.public.checked };
    for (const k of TEXTS) contact[k] = field[k].value;
    send({ action: 'save', contact }, form.querySelector('[type=submit]'), $('edit-say'), (answer) => { $('edit').close(); take(answer); $('say').textContent = `Saved ${contact.name.trim()}.`; });
  });
  $('delete').addEventListener('click', () => {
    if (!confirm(`Delete ${editing.name} for good?`)) return;
    const { id, name } = editing;
    send({ action: 'delete', id }, $('delete'), $('edit-say'), (answer) => { $('edit').close(); take(answer); $('say').textContent = `Deleted ${name}.`; });
  });
  $('rows').addEventListener('click', (e) => { const id = e.target.closest('button')?.dataset.id; if (id) open(data.contacts.find((c) => c.id === Number(id))); });
  $('add').addEventListener('click', () => open());
  $('find').addEventListener('input', draw);
  $('which').addEventListener('change', draw);
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

  $('csv').addEventListener('click', () => {
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([contactSheet.write(data.contacts)], { type: 'text/csv' })), download: `emergency-contacts-${data.today}.csv` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  $('file').addEventListener('change', async () => {
    const file = $('file').files[0];
    $('file').value = ''; // so the same file can be chosen again after fixing it
    if (!file) return;
    $('load-go').hidden = true;
    $('load-say').textContent = '';
    $('plan').innerHTML = '<p class="quiet">Reading…</p>';
    $('load').showModal();
    const read = contactSheet.read(await file.text());
    const answer = read.error ? { ok: false, message: read.error } : await ask({ action: 'import', rows: read.contacts, dry: true });
    if (!answer.ok) { $('plan').innerHTML = ''; $('load-say').textContent = answer.message; return; }
    sheet = read.contacts;
    const { add, update, same, problems } = answer.plan;
    const list = (title, items) => (items.length ? `<details${items.length < 15 ? ' open' : ''}><summary><b>${title}</b></summary><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul></details>` : '');
    $('plan').innerHTML = `${list(`${plural(add.length)} to add, for members only`, add.map((c) => esc(full(c))))}
      ${list(`${plural(update.length)} to update`, update.map((c) => `${esc(full(c))}: ${esc(c.changes.join(', '))}${c.public ? ' <b>(shown to the public)</b>' : ''}`))}
      ${list(`${problems.length} ${problems.length === 1 ? 'row' : 'rows'} left out`, problems.map((p) => `Row ${p.row}${p.name ? ` (${esc(p.name)})` : ''}: ${esc(p.message)}`))}
      <p class="quiet">${same} already up to date.${read.ignored.length ? ` Columns not used: ${esc(read.ignored.join(', '))}.` : ''}${add.length || update.length ? '' : ' There is nothing to save.'}</p>`;
    $('load-go').hidden = !(add.length || update.length);
  });
  $('load-go').addEventListener('click', () => send({ action: 'import', rows: sheet, dry: false }, $('load-go'), $('load-say'), (answer) => {
    $('load').close();
    take(answer);
    $('say').textContent = `Saved: ${answer.imported.added} added, ${answer.imported.changed} updated.`;
  }));

  ask().then((answer) => {
    if (answer.ok) return take(answer);
    $('count').textContent = answer.connected === false ? 'The contacts are not connected to the database yet. Ask the VOAD site webmaster (webmaster@voad.net).' : answer.message ?? 'The list could not be loaded. Please try again.';
    $('add').disabled = $('csv').disabled = $('file').disabled = true;
  });
})();
