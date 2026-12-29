// Emergency contacts (0.44.0). Fills the list on a page with show: contact_directory (members, every entry) or
// public_contacts (only entries marked public). The Worker (worker/contacts.js) decides what is sent.
(function () {
  var box = document.getElementById('contacts');
  if (!box) return;
  var list = box.querySelector('.contacts-list'), status = box.querySelector('.contacts-status'), filter = document.getElementById('contacts-filter');
  var members = box.getAttribute('data-endpoint').indexOf('/api/members/') === 0;
  var KINDS = [['state', 'State agencies'], ['county', 'County emergency management'], ['org', 'Disaster organizations'], ['other', 'Other contacts']];
  var all = [];
  var FAILED = 'The contacts could not be loaded. Please try again.';

  function el(tag, text, cls, parent) {
    var e = document.createElement(tag);
    if (text) e.textContent = text;
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }
  // A phone is a link only when it starts with a plain ten-digit number; an extension or a note after it stays readable.
  function phone(parent, label, text) {
    var p = el('span', label, '', parent);
    var m = /^\s*(?:\+?1[\s.-]*)?\(?(\d{3})\)?[\s.-]*(\d{3})[\s.-]*(\d{4})(?!\d)/.exec(text);
    if (!m) { p.appendChild(document.createTextNode(text)); return; }
    var a = el('a', m[0].trim(), '', p);
    a.href = 'tel:+1' + m[1] + m[2] + m[3];
    p.appendChild(document.createTextNode(text.slice(m[0].length)));
  }
  function card(c, ul) {
    var li = el('li', '', '', ul);
    el('strong', c.name, '', li);
    if (c.area) el('span', c.area, 'muted', li);
    if (c.does) el('span', c.does, '', li);
    if (c.phone) phone(li, '', c.phone);
    if (c.after_hours) phone(li, 'After hours: ', c.after_hours);
    if (c.email) el('a', c.email, '', li).href = 'mailto:' + c.email;
    if (/^https?:\/\//i.test(c.website || '')) {
      var a = el('a', 'Website', '', li);
      a.href = c.website; a.target = '_blank'; a.rel = 'noopener';
      el('span', ' of ' + c.name + ' (opens in a new tab)', 'visually-hidden', a);
    }
    if (c.person) el('span', 'Contact: ' + c.person, '', li);
    if (c.cell) phone(li, 'Cell: ', c.cell);
    if (c.notes) el('span', c.notes, 'muted', li);
    if (c.checked) el('span', 'Checked ' + c.checked, 'muted', li);
    if (members && c.public) el('span', 'Also public', 'tag', li);
  }
  function render() {
    var q = filter.value.trim().toLowerCase();
    var shown = all.filter(function (c) { return !q || [c.name, c.area, c.does, c.person].join(' ').toLowerCase().indexOf(q) >= 0; });
    list.textContent = '';
    KINDS.forEach(function (k) {
      var some = shown.filter(function (c) { return c.kind === k[0]; });
      if (!some.length) return;
      el('h2', k[1], '', list);
      var ul = el('ul', '', '', list);
      some.forEach(function (c) { card(c, ul); });
    });
    status.textContent = shown.length ? '' : all.length ? 'Nothing matches that.' : 'No contacts are listed yet.';
    status.hidden = !status.textContent;
  }
  fetch(box.getAttribute('data-endpoint'), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
    .then(function (r) {
      if (members && r.status === 401) { location.reload(); return null; }
      return r.ok ? r.json() : null;
    })
    .then(function (data) {
      if (!data) { status.textContent = FAILED; return; }
      all = data.contacts || [];
      filter.hidden = !all.length;
      filter.addEventListener('input', render);
      render();
    })
    .catch(function () { status.textContent = FAILED; });
})();
