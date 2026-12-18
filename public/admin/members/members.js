// Site tools > Members (/admin/members/): reads and changes /admin/members.json on the site's Worker (worker/members.js),
// which does all the checking. Spreadsheets: spreadsheet.js.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const URL_ = '/admin/members.json', MOST = 300;
  const form = $('f'), field = form.elements;
  let data = { people: [], log: [], today: '' }, editing = null, sheet = null;
  const isCurrent = (p) => p.status === 'active' && (!p.until || p.until >= data.today);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  /** The Worker's answer. A lapsed sign-in lands on the sign-in page, which isn't JSON. */
  async function ask(body) {
    try {
      const res = await fetch(URL_, body ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { credentials: 'same-origin' });
      if (!(res.headers.get('Content-Type') ?? '').includes('json')) return { ok: false, message: 'Your sign-in has run out. Reload this page to sign in again.' };
      return await res.json();
    } catch { return { ok: false, message: 'No connection. Please try again.' }; }
  }
  function take(answer) { data = answer; draw(); }

  function draw() {
    const q = $('find').value.trim().toLowerCase(), which = $('which').value;
    const shown = data.people.filter((p) => (which === 'all' || isCurrent(p) === (which === 'current'))
      && (!q || `${p.name} ${p.org} ${p.role} ${p.email}`.toLowerCase().includes(q)));
    const now = data.people.filter(isCurrent);
    $('count').textContent = data.people.length
      ? `${plural(shown.length, 'person', 'people')} shown${shown.length > MOST ? ` (the first ${MOST} below)` : ''}. ${now.length} current in all, ${now.filter((p) => p.email).length} of them able to sign in.`
      : 'Nobody is listed yet.';
    $('table').hidden = !shown.length;
    $('rows').innerHTML = shown.slice(0, MOST).map((p) => `<tr class="${isCurrent(p) ? '' : 'off'}">
      <td><b>${esc(p.name)}</b>${p.role ? `<br>${esc(p.role)}` : ''}<br>${[
        p.status === 'ended' ? 'Ended' : !isCurrent(p) ? 'Past their date' : '', p.coordinator ? 'Help requests coordinator' : '', p.board_only ? 'Help requests only' : p.listed ? '' : 'Not in directory',
      ].filter(Boolean).map((t) => `<span class="tag">${t}</span>`).join('')}</td>
      <td>${esc(p.org)}</td>
      <td>${p.email ? esc(p.email) : '<span class="quiet">No email, so no sign-in</span>'}${p.phone ? `<br>${esc(p.phone)}` : ''}</td>
      <td>${esc(p.until) || '<span class="quiet">No date</span>'}</td>
      <td><button type="button" data-id="${p.id}" aria-label="Change ${esc(p.name)}">Change</button></td></tr>`).join('');
    $('orgs').innerHTML = [...new Set(data.people.map((p) => p.org).filter(Boolean))].sort().map((o) => `<option value="${esc(o)}">`).join('');
    $('log').innerHTML = data.log.length
      ? data.log.map((l) => `<tr><td>${esc(new Date(l.at).toLocaleString())}</td><td>${esc(l.action)}${l.note ? `: ${esc(l.note)}` : ''}</td><td>${esc(l.name)}</td><td>${esc(l.who)}</td></tr>`).join('')
      : '<tr><td colspan="4" class="quiet">No changes yet.</td></tr>';
  }

  function open(p) {
    editing = p ?? null;
    $('edit-h').textContent = p ? `Change ${p.name}` : 'Add a person';
    for (const k of ['name', 'org', 'role', 'email', 'phone', 'until']) field[k].value = p?.[k] ?? '';
    field.listed.checked = p?.listed ?? true;
    field.coordinator.checked = p?.coordinator ?? false;
    field.board_only.checked = p?.board_only ?? false;
    field.ended.checked = p?.status === 'ended';
    $('coordinator-row').hidden = !data.help_requests && !p?.coordinator;
    $('board-only-row').hidden = !data.help_requests && !p?.board_only;
    $('delete').hidden = !p;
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
    const person = { id: editing?.id, coordinator: field.coordinator.checked, board_only: field.board_only.checked, listed: field.listed.checked, status: field.ended.checked ? 'ended' : 'active' };
    for (const k of ['name', 'org', 'role', 'email', 'phone', 'until']) person[k] = field[k].value;
    send({ action: 'save', person }, form.querySelector('[type=submit]'), $('edit-say'), (answer) => { $('edit').close(); take(answer); $('say').textContent = `Saved ${person.name.trim()}.`; });
  });
  $('delete').addEventListener('click', () => {
    if (!confirm(`Delete ${editing.name} and their contact details for good? To keep a record of them, tick Ended instead.`)) return;
    const { id, name } = editing;
    send({ action: 'delete', id }, $('delete'), $('edit-say'), (answer) => { $('edit').close(); take(answer); $('say').textContent = `Deleted ${name}.`; });
  });
  $('rows').addEventListener('click', (e) => { const id = e.target.closest('button')?.dataset.id; if (id) open(data.people.find((p) => p.id === Number(id))); });
  $('add').addEventListener('click', () => open());
  $('find').addEventListener('input', draw);
  $('which').addEventListener('change', draw);
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

  $('csv').addEventListener('click', () => {
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([memberSheet.write(data.people)], { type: 'text/csv' })), download: `members-${data.today}.csv` });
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
    const read = memberSheet.read(await file.text());
    const answer = read.error ? { ok: false, message: read.error } : await ask({ action: 'import', rows: read.people, dry: true });
    if (!answer.ok) { $('plan').innerHTML = ''; $('load-say').textContent = answer.message; return; }
    sheet = read.people;
    const { add, update, same, problems } = answer.plan;
    const list = (title, items) => (items.length ? `<details${items.length < 15 ? ' open' : ''}><summary><b>${title}</b></summary><ul>${items.slice(0, 200).map((i) => `<li>${i}</li>`).join('')}${items.length > 200 ? `<li>and ${items.length - 200} more</li>` : ''}</ul></details>` : '');
    $('plan').innerHTML = `${list(`${plural(add.length, 'person', 'people')} to add`, add.map((p) => `${esc(p.name)}${p.org ? `, ${esc(p.org)}` : ''}${p.email ? '' : ' (no email, so no sign-in)'}`))}
      ${list(`${plural(update.length, 'person', 'people')} to update`, update.map((p) => `${esc(p.name)}: ${esc(p.changes.join(', '))}`))}
      ${list(`${plural(problems.length, 'row', 'rows')} left out`, problems.map((p) => `Row ${p.row}${p.name ? ` (${esc(p.name)})` : ''}: ${esc(p.message)}`))}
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
    $('count').textContent = answer.connected === false ? 'The members area is not connected to its database yet. Ask the VOAD site webmaster (webmaster@voad.net).' : answer.message ?? 'The list could not be loaded. Please try again.';
    $('add').disabled = $('csv').disabled = $('file').disabled = true;
  });
})();
