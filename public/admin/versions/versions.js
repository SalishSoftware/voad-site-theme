// Site tools > Known good version (/admin/versions/): reads and changes /admin/versions.json (worker/versions.js).
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const say = (text, bad) => { $('result').textContent = text; $('result').className = bad ? 'bad' : ''; };
  const WORD = { added: 'added since: will be taken away', removed: 'removed since: will come back', modified: 'changed since', renamed: 'renamed since' };
  const version = (v) => el('p', {}, el('b', { textContent: when(v.date) }), el('br'), el('span', { className: 'quiet', textContent: v.message }));

  async function send(body, button, busy) {
    for (const b of document.querySelectorAll('#cards button')) b.disabled = true;
    button.textContent = busy;
    say('');
    try {
      const res = await fetch('/admin/versions.json', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) throw new Error(out.message || 'That did not work. Reload the page to see where things stand.');
      show(out);
      say({ marked: '✓ This version is marked as good.', restored: '✓ Restored. The website shows it in a minute or two.', same: 'Nothing to restore: the site already matches the marked version.' }[out.done] ?? '');
    } catch (e) {
      await load();
      say(e.message, true);
    }
    $('result').scrollIntoView({ block: 'nearest' });
  }

  function show(d) {
    if (!d.connected) {
      $('cards').replaceChildren(el('section', { className: 'card' }, el('h2', { textContent: 'Not connected yet' }),
        el('p', { textContent: 'This works once saving is turned on for this site. Until then, email webmaster@voad.net to have an earlier version put back.' })));
      return;
    }
    const same = d.good?.sha === d.head.sha;
    const good = el('section', { className: 'card' }, el('h2', { textContent: 'Marked as good' }));
    if (!d.good) good.append(el('p', { textContent: 'No version is marked yet. Look over the site, then mark it below.' }));
    else {
      good.append(version(d.good));
      if (same) good.append(el('p', { textContent: 'This is also the newest version: nothing has changed since.' }));
      else if (!d.files.length) good.append(el('p', { textContent: `${plural(d.saves, 'save')} since, none of them to anything a restore puts back.` }));
      else {
        good.append(el('p', { textContent: `${plural(d.saves, 'save')} since then changed ${d.more ? 'more than ' : ''}${plural(d.files.length, 'file')}.` }),
          el('details', {}, el('summary', { textContent: 'What a restore would change' }), el('ul', {}, ...d.files.map((f) => el('li', {}, f.path, ' ', el('span', { className: 'quiet', textContent: `(${WORD[f.change] ?? f.change})` }))))));
        if (d.admin) {
          const first = el('button', { type: 'button', textContent: 'Restore this version…' });
          const yes = el('button', { type: 'button', textContent: 'Yes, put the site back' }), no = el('button', { type: 'button', className: 'plain', textContent: 'Cancel' });
          const ask = el('div', { hidden: true }, el('p', { textContent: `Put the site back to ${when(d.good.date)}? Everything saved since then comes off the website, for visitors too.` }), el('div', { className: 'go' }, yes, no));
          first.onclick = () => { first.hidden = true; ask.hidden = false; no.focus(); };
          no.onclick = () => { ask.hidden = true; first.hidden = false; first.focus(); };
          yes.onclick = () => send({ action: 'restore', head: d.head.sha, good: d.good.sha }, yes, 'Restoring…');
          good.append(el('p'), first, ask);
        }
      }
    }
    const cards = [good];
    if (!same) {
      const now = el('section', { className: 'card' }, el('h2', { textContent: 'Newest version' }), version(d.head));
      if (d.admin) {
        const mark = el('button', { type: 'button', className: 'plain', textContent: 'Mark this version as good' });
        mark.onclick = () => send({ action: 'mark', head: d.head.sha }, mark, 'Marking…');
        now.append(el('p', { className: 'quiet', textContent: `Look over the site first.${d.good ? ' This replaces the earlier mark.' : ''}` }), mark);
      }
      cards.push(now);
    }
    if (!d.admin) cards.push(el('p', { className: 'quiet', textContent: 'Only the site’s admins can mark or restore a version.' }));
    $('cards').replaceChildren(...cards);
  }

  const load = () => fetch('/admin/versions.json', { credentials: 'same-origin', cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then(show)
    .catch(() => { $('cards').replaceChildren(); say('Could not load the versions. Try again in a minute.', true); });
  load();
})();
