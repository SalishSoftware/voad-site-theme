// Site tools > Your sign-in (/admin/passkeys/): reads and changes /admin/passkeys.json on the site's Worker
// (worker/passkeys.js), which does all the checking. The browser side of passkeys is /js/passkey.js.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const URL_ = '/admin/passkeys.json';
  const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const supported = Boolean(window.voadPasskey?.supported());
  let data = null;

  async function ask(body) {
    try {
      const res = await fetch(URL_, body ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { credentials: 'same-origin' });
      if (!(res.headers.get('Content-Type') ?? '').includes('json')) return { ok: false, message: 'Your sign-in has run out. Reload this page to sign in again.' };
      return await res.json();
    } catch { return { ok: false, message: 'No connection. Please try again.' }; }
  }
  const say = (text, bad) => { $('say').textContent = text || ''; $('say').classList.toggle('bad', Boolean(bad)); };

  function draw() {
    if (!data.connected) {
      $('state').textContent = "Passkeys aren't available on this site: it needs the emailed-code sign-in and the site's database. Ask Vashon Software (webmaster@voad.net) if you'd like them.";
      return;
    }
    $('state').textContent = `Signed in as ${data.me.name} (${data.me.email}).`;
    $('mine').hidden = false;
    const keys = data.passkeys;
    $('none').hidden = keys.length > 0;
    $('keys').hidden = !keys.length;
    $('key-rows').innerHTML = keys.map((k) => `<tr>
      <td><b>${esc(k.name)}</b>${k.backed_up ? '<br><span class="tag" title="Kept in your phone\'s or computer\'s password manager, so it is on your other devices too">Synced</span>' : ''}</td>
      <td>${esc(when(k.created))}</td>
      <td>${k.last_used ? esc(when(k.last_used)) : '<span class="quiet">Not yet</span>'}</td>
      <td><div class="row-buttons"><button type="button" data-rename="${esc(k.id)}" aria-label="Rename ${esc(k.name)}">Rename</button>
      <button type="button" class="danger" data-remove="${esc(k.id)}" aria-label="Remove ${esc(k.name)}">Remove</button></div></td></tr>`).join('');
    $('add').hidden = !supported;
    $('add').disabled = !data.fresh;
    $('stale').hidden = !supported || data.fresh;
    $('unsupported').hidden = supported;
    if (!data.admin) return;
    $('admin').hidden = false;
    $('people').innerHTML = data.people.map((p) => `<tr class="${p.lapsed ? 'off' : ''}">
      <td><b>${esc(p.name)}</b>${p.role ? `<br>${esc(p.role)}` : ''}${p.admin ? '<br><span class="tag">Admin</span>' : ''}${p.lapsed ? '<br><span class="tag">No access now</span>' : ''}</td>
      <td>${esc(p.email)}</td>
      <td>${p.passkeys || '<span class="quiet">None</span>'}</td>
      <td>${p.last_used ? esc(when(p.last_used)) : ''}</td>
      <td>${p.passkeys ? `<button type="button" class="danger" data-remove-all="${esc(p.email)}" aria-label="Remove all passkeys of ${esc(p.name)}">Remove all passkeys</button>` : ''}</td></tr>`).join('');
    $('record-help').textContent = `Editors' sign-ins and passkey changes from the last ${data.recordDays} days, newest first (the 100 most recent). Members who sign in only to the members area are not recorded.`;
    const how = (r) => (r.area === 'passkey' ? `Passkey ${r.method}` : r.method === 'passkey' ? 'Signed in with a passkey' : `Signed in with an emailed code${r.method.includes('members') ? ' (members page)' : ''}`);
    $('log').innerHTML = data.log.length
      ? data.log.map((r) => `<tr><td>${esc(when(r.at))}</td><td>${esc(r.email)}</td><td>${esc(how(r))}</td><td>${esc(r.country)}</td></tr>`).join('')
      : '<tr><td colspan="4" class="quiet">Nothing recorded yet.</td></tr>';
  }

  async function load() {
    const answer = await ask();
    if (!answer.ok) { $('state').textContent = answer.message; return; }
    data = answer;
    draw();
  }

  // The sign-in page shows its passkey button only in a browser that has one here (worker/email-signin.js, "voad-passkey").
  const remember = (has) => {
    try { if (has) localStorage.setItem('voad-passkey', '1'); else localStorage.removeItem('voad-passkey'); } catch { /* private browsing: nothing is remembered */ }
  };

  async function act(body, button, done) {
    if (button) button.disabled = true;
    say('');
    const answer = await ask(body);
    if (button) button.disabled = false;
    if (!answer.ok) { say(answer.message, true); return null; }
    if (body.action === 'register') remember(true);
    if (body.action === 'remove' && !answer.passkeys.length) remember(false);
    data = answer;
    draw();
    if (done) say(done);
    return answer;
  }

  $('add').addEventListener('click', async () => {
    const button = $('add');
    button.disabled = true;
    say('');
    const o = await ask({ action: 'options' });
    if (!o.ok) { button.disabled = false; say(o.message, true); return; }
    let response;
    try { response = await voadPasskey.create(o.options); } catch (e) {
      button.disabled = false;
      say(e?.name === 'NotAllowedError' ? 'No passkey was added.' : e?.name === 'InvalidStateError' ? 'This device already has a passkey for you here.' : 'This device could not add a passkey.', true);
      return;
    }
    const name = (prompt('A name for this passkey, so you can tell it apart later:', voadPasskey.deviceName()) ?? '').trim() || voadPasskey.deviceName();
    await act({ action: 'register', response, name }, button, `Passkey "${name}" added. We've emailed you to say so.`);
  });

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.rename) {
      const key = data.passkeys.find((k) => k.id === b.dataset.rename);
      const name = (prompt('New name for this passkey:', key?.name ?? '') ?? '').trim();
      if (name) await act({ action: 'rename', id: b.dataset.rename, name }, b, 'Renamed.');
    } else if (b.dataset.remove) {
      const key = data.passkeys.find((k) => k.id === b.dataset.remove);
      if (confirm(`Remove the passkey "${key?.name ?? ''}"? It will no longer sign you in. You can still use an emailed code.`)) {
        await act({ action: 'remove', id: b.dataset.remove }, b, 'Removed. Your device may still list it; you can delete it there too.');
      }
    } else if (b.dataset.removeAll) {
      const person = data.people.find((p) => p.email === b.dataset.removeAll);
      if (confirm(`Remove all passkeys of ${person?.name ?? b.dataset.removeAll}? They can still sign in with an emailed code, and they get an email saying you did this.`)) {
        await act({ action: 'remove-all', email: b.dataset.removeAll }, b, 'Removed.');
      }
    }
  });

  load();
})();
