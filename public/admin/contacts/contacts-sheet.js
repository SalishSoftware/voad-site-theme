// Reading and writing the emergency contacts spreadsheet (CSV). Uses the CSV reader in /admin/members/spreadsheet.js.
// No page code here, so test/contacts.test.mjs can run it.
(function (root) {
  const COLUMNS = [ // [field, heading we write, other headings people use]
    ['kind', 'Type', ['kind', 'category']], ['name', 'Name', ['agency', 'organization', 'office']], ['area', 'County or area', ['county', 'area']],
    ['does', 'What it does', ['does', 'role', 'description']], ['phone', 'Phone', ['phone number', 'telephone']], ['email', 'Email', ['e mail', 'email address']],
    ['website', 'Website', ['web', 'url', 'link']], ['after_hours', 'After-hours line', ['after hours', '24 hour line', 'duty line']],
    ['person', 'Contact person', ['person', 'contact', 'contact name']], ['cell', 'Cell phone', ['cell', 'mobile', 'mobile phone']], ['notes', 'Notes', ['note']], ['checked', 'Last checked', ['checked', 'verified']],
  ];
  const KINDS = { state: 'State agency', county: 'County', org: 'Disaster organization', other: 'Other' };
  const tidy = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  /** { contacts, ignored: headings not used } or { error } */
  function read(text) {
    const all = root.memberSheet.cells(text);
    const heads = (all[0] ?? []).map((h) => COLUMNS.find(([, label, more]) => tidy(label) === tidy(h) || more.includes(tidy(h)))?.[0] ?? '');
    for (const need of ['kind', 'name']) if (!heads.includes(need)) return { error: `The first row needs a heading called ${need === 'kind' ? 'Type' : 'Name'}.` };
    const contacts = [];
    all.slice(1).forEach((row, i) => {
      if (!row.some((c) => c.trim())) return;
      const c = { row: i + 2 };
      // A cell Excel could take for a formula is saved with a ' in front (see write); drop it again.
      row.forEach((cell, n) => { const k = heads[n], v = cell.trim().replace(/^'(?=[=+\-@])/, ''); if (k && v && !c[k]) c[k] = v; });
      const kind = tidy(c.kind);
      c.kind = Object.keys(KINDS).find((k) => k === kind || tidy(KINDS[k]) === kind) ?? c.kind;
      if (c.checked) c.checked = root.memberSheet.date(c.checked);
      contacts.push(c);
    });
    return { contacts, ignored: (all[0] ?? []).filter((h, i) => h.trim() && !heads[i]) };
  }
  function write(contacts) {
    const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const rows = [[...COLUMNS.map(([, label]) => label), 'Shown to the public'],
      ...contacts.map((c) => [...COLUMNS.map(([f]) => (f === 'kind' ? KINDS[c.kind] : c[f])), c.public ? 'Yes' : 'No'])];
    return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
  }
  root.contactSheet = { read, write, KINDS };
})(globalThis);
