// Site tools > Known good versions (/admin/versions/): reads and changes /admin/versions.json (worker/versions.js).
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const quiet = (text) => el('p', { className: 'quiet', textContent: text });
  const button = (textContent, className = '') => el('button', { type: 'button', textContent, className });
  const say = (text, bad) => { $('result').textContent = text; $('result').className = bad ? 'bad' : ''; };
  const WORD = { added: 'new since: a restore takes it away', removed: 'taken away since: a restore brings it back', modified: 'changed', renamed: 'renamed' };

  // "src/content/pages/contact-us.md" -> "Page: Contact us"
  const LISTS = { 'site.json': 'Site settings', 'menus.json': 'Menus', 'members.json': 'Member organizations', 'local-groups.json': 'Local groups', 'minutes.json': 'Meeting minutes',
    'downloads.json': 'Downloads', 'events.json': 'Events', 'forms.json': 'Forms', 'member-documents.json': 'Members area documents' };
  function plain(path) {
    const file = path.split('/').pop(), words = file.replace(/\.\w+$/, '').replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/[-_]+/g, ' ');
    const name = words.charAt(0).toUpperCase() + words.slice(1);
    const kind = path.match(/^src\/content\/([^/]+)\//)?.[1];
    if (kind) return `${{ pages: 'Page', updates: 'Update', posts: 'News post' }[kind] ?? 'Page'}: ${name}`;
    if (path.startsWith('src/data/')) return `List: ${LISTS[file] ?? name}`;
    return `${/\.(png|jpe?g|webp|gif|svg|avif)$/i.test(file) ? 'Picture' : 'File'}: ${file}`;
  }

  async function send(body, pressed, busy) {
    for (const b of document.querySelectorAll('#cards button, #cards input')) b.disabled = true;
    pressed.textContent = busy;
    say('');
    try {
      const res = await fetch('/admin/versions.json', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) throw new Error(out.message || 'That did not work. Reload the page to see where things stand.');
      show(out);
      say({ marked: '✓ This version is marked as good.', removed: '✓ The mark is gone. The site itself has not changed.', restored: '✓ Restored. The website shows it in a minute or two.', same: 'Nothing to restore: the site already matches that version.' }[out.done] ?? '');
    } catch (e) {
      await load();
      say(e.message, true);
    }
    $('result').scrollIntoView({ block: 'nearest' });
  }

  /** A button that asks before it acts. */
  function careful(label, question, yesLabel, act, className = '') {
    const start = button(label, className), yes = button(yesLabel), no = button('Cancel', 'plain');
    const ask = el('div', { hidden: true }, el('p', { textContent: question }), el('div', { className: 'go' }, yes, no));
    start.onclick = () => { start.hidden = true; ask.hidden = false; no.focus(); };
    no.onclick = () => { ask.hidden = true; start.hidden = false; start.focus(); };
    yes.onclick = () => act(yes);
    return el('div', {}, start, ask);
  }

  function fileChange(f) {
    const note = `(${WORD[f.change] ?? f.change}${f.was ? `, was ${plain(f.was)}` : ''})`;
    const out = [el('h4', {}, plain(f.path), ' ', el('span', { className: 'quiet', textContent: note }))];
    if (f.lines.length) {
      out.push(el('div', { className: 'lines' }, ...f.lines.map((l) => {
        const added = l[0] === '+';
        return el('div', { className: added ? 'in' : 'out' }, el('b', { textContent: added ? 'Added: ' : 'Removed: ' }), el(added ? 'ins' : 'del', { textContent: l.slice(1).trim() }));
      })));
    }
    if (f.cut) out.push(quiet(`and ${plural(f.cut, 'more line')}.`));
    return out;
  }

  /** "What's changed since": asked for only when someone opens it. */
  function changesSince(v) {
    const box = el('div', {}, quiet('Loading…'));
    const d = el('details', {}, el('summary', { textContent: 'What’s changed since' }), box);
    let asked = false;
    d.addEventListener('toggle', async () => {
      if (!d.open || asked) return;
      asked = true;
      try {
        const res = await fetch(`/admin/versions.json?since=${encodeURIComponent(v.id)}`, { credentials: 'same-origin', cache: 'no-store' });
        const c = await res.json().catch(() => ({}));
        if (!res.ok || !c.ok) throw new Error(c.message);
        box.replaceChildren(el('h3', { textContent: `Saves (${c.count})` }),
          el('ul', {}, ...c.saves.map((s) => el('li', {}, s.message, ' ', el('span', { className: 'quiet', textContent: `· ${[s.who, when(s.date)].filter(Boolean).join(', ')}` })))));
        if (c.count > c.saves.length) box.append(quiet(`Only ${c.saves.length} of them are listed.`));
        box.append(el('h3', { textContent: 'What is different now' }), ...c.files.flatMap(fileChange));
        if (!c.files.length) box.append(quiet('Nothing that a restore would put back.'));
        if (c.more) box.append(quiet('There are more changed files than can be listed here.'));
      } catch (e) {
        asked = false;
        box.replaceChildren(quiet(e.message || 'Could not load the changes. Close this and open it again.'));
      }
    });
    return d;
  }

  const title = (v) => v.comment || 'Marked version';

  function markCard(d, v) {
    const now = v.sha === d.head.sha;
    const card = el('section', { className: 'card' }, el('h2', { textContent: title(v) }),
      quiet(`${v.marked ? `Marked ${when(v.marked)}${v.by ? ` by ${v.by}` : ''}. ` : ''}Last save in it: ${when(v.version.date)}.`));
    if (now) card.append(el('p', { textContent: 'This is the newest version: nothing has changed since.' }));
    else {
      const would = v.files ? `A restore would change ${v.more ? 'more than ' : ''}${plural(v.files, 'file')}.` : 'A restore would change nothing.';
      card.append(el('p', { textContent: `${plural(v.saves, 'save')} since. ${would}` }), changesSince(v));
    }
    if (d.admin) {
      const go = el('div', { className: 'go' });
      if (!now && v.files) {
        go.append(careful('Restore this version…', `Put the site back to “${title(v)}” (${when(v.version.date)})? Everything saved since then comes off the website, for visitors too.`,
          'Yes, put the site back', (b) => send({ action: 'restore', head: d.head.sha, id: v.id }, b, 'Restoring…')));
      }
      go.append(careful('Remove mark…', 'Remove this mark? The site stays as it is, but you can no longer restore this version from here.',
        'Yes, remove the mark', (b) => send({ action: 'remove', head: d.head.sha, id: v.id }, b, 'Removing…'), 'plain'));
      card.append(go);
    }
    return card;
  }

  function nowCard(d) {
    const card = el('section', { className: 'card' }, el('h2', { textContent: 'The site now' }),
      el('p', {}, el('b', { textContent: when(d.head.date) }), el('br'), el('span', { className: 'quiet', textContent: d.head.message })));
    if (!d.admin) return card;
    const note = el('input', { type: 'text', maxLength: 200, placeholder: 'For example: Ready for the January meeting' });
    const b = button('Mark this version as good');
    b.onclick = () => send({ action: 'mark', head: d.head.sha, comment: note.value }, b, 'Marking…');
    note.addEventListener('keydown', (e) => { if (e.key === 'Enter') b.click(); });
    card.append(quiet('Look over the site first.'), el('label', { className: 'note' }, 'Comment', note));
    if (d.versions.length >= d.most) {
      const oldest = d.versions.at(-1);
      card.append(quiet(`There are ${d.most} marks, the most you can keep. Marking this one drops the oldest: “${title(oldest)}” (${when(oldest.marked ?? oldest.version.date)}).`));
    }
    card.append(b);
    return card;
  }

  function show(d) {
    if (!d.connected) {
      $('cards').replaceChildren(el('section', { className: 'card' }, el('h2', { textContent: 'Not connected yet' }),
        el('p', { textContent: 'This works once saving is turned on for this site. Until then, email webmaster@voad.net to have an earlier version put back.' })));
      return;
    }
    const cards = d.versions.map((v) => markCard(d, v));
    if (!d.versions.some((v) => v.sha === d.head.sha)) cards.unshift(nowCard(d));
    if (!d.versions.length) cards.push(quiet('No version is marked yet.'));
    if (!d.admin) cards.push(quiet('Only the site’s admins can mark or restore a version.'));
    $('cards').replaceChildren(...cards);
  }

  const load = () => fetch('/admin/versions.json', { credentials: 'same-origin', cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then(show)
    .catch(() => { $('cards').replaceChildren(); say('Could not load the versions. Try again in a minute.', true); });
  load();
})();
