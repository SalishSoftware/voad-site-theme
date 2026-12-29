// Reading and writing the members spreadsheet (CSV) for Site tools > Members. No page code here, so test/members.test.mjs can run it.
(function (root) {
  // Headings people use, in any case and with any punctuation.
  const HEADINGS = {
    name: ['name', 'full name', 'contact', 'contact name', 'member name', 'person'],
    first: ['first', 'first name', 'given name'], last: ['last', 'last name', 'surname', 'family name'],
    org: ['organization', 'organisation', 'org', 'agency', 'company', 'member organization', 'organization name'],
    role: ['role', 'title', 'position', 'job title'],
    email: ['email', 'e mail', 'email address', 'e mail address'],
    phone: ['phone', 'phone number', 'telephone', 'mobile', 'cell', 'work phone'],
    until: ['access ends', 'until', 'term ends', 'term end', 'end date', 'expires'],
    listed: ['in directory', 'listed', 'show in directory'], status: ['status'],
  };
  const tidy = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  /** CSV (or tab-separated) text to rows of cells; quoted cells may hold commas, quotes and line breaks. */
  function cells(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/, 1)[0];
    const by = ['\t', ';', ','].reduce((best, c) => (first.split(c).length > first.split(best).length ? c : best), ',');
    const rows = [[]];
    let cell = '', quoted = false;
    const endCell = () => { rows[rows.length - 1].push(cell); cell = ''; };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
      else if (c === by) endCell();
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; endCell(); rows.push([]); }
      else cell += c;
    }
    endCell();
    return rows;
  }
  /** Excel turns 2027-12-31 into 12/31/2027 when it saves; take both. Anything else is passed on, and refused by the site. */
  function date(s) {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(s);
    return m ? `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : s;
  }
  /** { people, ignored: headings not used } or { error } */
  function read(text) {
    const all = cells(text);
    const heads = (all[0] ?? []).map((h) => Object.keys(HEADINGS).find((k) => HEADINGS[k].includes(tidy(h))) ?? '');
    if (!heads.includes('name') && !(heads.includes('first') && heads.includes('last'))) return { error: 'The first row needs a heading called Name (or First name and Last name).' };
    const people = [];
    all.slice(1).forEach((row, i) => {
      if (!row.some((c) => c.trim())) return;
      const p = { row: i + 2 };
      // A cell Excel could take for a formula is saved with a ' in front (see write); drop it again.
      row.forEach((c, n) => { const k = heads[n], v = c.trim().replace(/^'(?=[=+\-@])/, ''); if (k && v && !p[k]) p[k] = v; });
      p.name ??= [p.first, p.last].filter(Boolean).join(' ');
      delete p.first; delete p.last;
      if (p.until) p.until = date(p.until);
      if (p.listed) p.listed = !/^(no|n|false|0)$/i.test(p.listed);
      if (p.status) p.status = /^(ended|inactive|former|left)$/i.test(p.status) ? 'ended' : /^(active|current)$/i.test(p.status) ? 'active' : undefined;
      people.push(p);
    });
    return { people, ignored: (all[0] ?? []).filter((h, i) => h.trim() && !heads[i]) };
  }
  function write(people) {
    const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const rows = [['Name', 'Organization', 'Role', 'Email', 'Phone', 'Access ends', 'In directory', 'Status'],
      ...people.map((p) => [p.name, p.org, p.role, p.email, p.phone, p.until, p.listed ? 'Yes' : 'No', p.status === 'ended' ? 'Ended' : 'Active'])];
    return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
  }
  root.memberSheet = { read, write, cells, date }; // cells and date: also for Emergency contacts (admin/contacts/contacts-sheet.js)
})(globalThis);
