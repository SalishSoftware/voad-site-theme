// The help requests board on a members-only page (page setting show: help_requests). Draws what /api/members/help-requests sends and posts the
// buttons back to it. The Worker (worker/help-requests.js) decides who may see and do what; this only shows it. All text is set as
// text, never as HTML.
(function () {
  var app = document.getElementById('help-requests-app');
  if (!app) return;
  var KINDS = JSON.parse(document.getElementById('help-requests-kinds').textContent);
  var board = null, view = '', kindFilter = '', countyFilter = '', busy = false;

  function el(tag, props, kids) {
    var e = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === 'text') e.textContent = props[k];
      else if (k === 'on') Object.keys(props.on).forEach(function (t) { e.addEventListener(t, props.on[t]); });
      else if (k in e) e[k] = props[k];
      else e.setAttribute(k, props[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.append(c); });
    return e;
  }
  var message = el('p', { className: 'help-requests-status', role: 'status' });
  function say(text, bad) { message.textContent = text || ''; message.classList.toggle('bad', Boolean(bad)); }
  function day(iso) { return iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; }
  function size(n) {
    return [n.households ? n.households + (n.households === 1 ? ' household' : ' households') : '', n.people ? n.people + (n.people === 1 ? ' person' : ' people') : ''].filter(Boolean).join(', ');
  }
  function incidentName(id) { return (board.incidents.filter(function (i) { return i.id === id; })[0] || { name: 'Closed incident' }).name; }

  function send(body, done) {
    if (busy) return;
    busy = true;
    app.setAttribute('aria-busy', 'true');
    say('Saving…');
    fetch(app.dataset.endpoint, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) {
        return r.json().catch(function () { return { ok: false, message: 'Something went wrong. Please try again.' }; })
          .then(function (d) { d.status = r.status; return d; });
      })
      .then(function (d) {
        busy = false;
        if (!d.ok) {
          say(d.message, true);
          if (d.status === 409 || d.status === 404) load(true).catch(function () {});
          return;
        }
        board = d;
        done();
        draw();
      })
      .catch(function () { busy = false; say('No connection. Please check the board, then try again.', true); })
      .then(function () { app.removeAttribute('aria-busy'); });
  }
  function button(text, cls, act) { return el('button', { type: 'button', className: 'btn ' + cls, text: text, on: { click: act } }); }

  var shown = {}, editing = 0;
  function level(n) { return (board.privacy[n.incident] || { level: 'standard' }).level; }
  function whoSees(n) {
    var l = level(n), to = { tight: 'the organization whose claim a coordinator has approved', standard: 'the organization that claims the request', open: n.share_wide ? 'every signed-in member' : 'the organization that claims the request' }[l];
    return 'Never public. ' + (n.contact ? 'The family’s contact is seen only by coordinators, the agency that reported the request, and ' + to + '.' : 'Seen only by coordinators, the agency, and ' + (l === 'open' ? 'signed-in members.' : 'the organization that claims the request.'));
  }
  function contactBox(title, c, first) {
    var dl = el('dl', { className: 'help-request-contact' });
    (first || []).concat([['Name', c.name], ['Phone', c.phone, 'tel:' + String(c.phone || '').replace(/[^\d+]/g, '')], ['Email', c.email, 'mailto:' + c.email], ['Address', c.address]]).forEach(function (f) {
      if (f[1]) dl.append(el('dt', { text: f[0] }), el('dd', {}, [f[2] ? el('a', { href: f[2], text: f[1] }) : f[1]]));
    });
    return el('div', { className: 'help-request-contact-box' }, [el('h4', { text: title }), dl]);
  }
  var STATUS = { open: 'Open', claimed: 'Claimed', handled: 'Handled', withdrawn: 'Withdrawn' };
  function isEditing(n) { return editing === n.id && (board.me.coordinator || n.ours) && (n.status === 'open' || n.status === 'claimed'); }
  function editCard(n) { return el('li', { className: 'help-request help-request-editing status-' + n.status }, [el('h3', { text: 'Edit: ' + n.kind_label }), requestForm(n)]); }
  function urgentTag(n) { return n.urgent ? el('span', { className: 'help-request-urgent', text: 'Urgent' }) : null; }
  function where(n) { return el('p', { className: 'help-request-where', text: [n.area, size(n), incidentName(n.incident), 'added ' + day(n.created)].filter(Boolean).join(' · ') }); }
  function statusText(n) { return STATUS[n.status] + (n.claimed_org && (n.status === 'claimed' || n.status === 'handled') ? ': ' + n.claimed_org : ''); }
  // A button that shows or hides a request's details in place, without drawing the list again (so focus stays put).
  // A card (card is set) shows the start of a closed request under a fade, with the button below it; lines and rows hide it.
  function toggler(open, box, kids, flip, card) {
    var b = el('button', { type: 'button', className: card ? 'hr-toggle hr-more' : 'hr-toggle' }, kids);
    b._box = box; b._card = card;
    b.setAttribute('aria-controls', box.id);
    setOpen(b, open);
    b.addEventListener('click', function () {
      var now = b.getAttribute('aria-expanded') !== 'true';
      setOpen(b, now);
      flip(now);
    });
    return b;
  }
  function setOpen(b, open) {
    b.setAttribute('aria-expanded', String(open));
    if (!b._card) { b._box.hidden = !open; return; }
    b._card.classList.toggle('is-shut', !open);
    b._box.inert = !open;
    b.textContent = open ? 'Show less' : 'Show more';
  }
  // Cards start open (closed ones are remembered in cardShut); list lines and table rows start closed (rowOpen).
  var cardShut = {}, rowOpen = {};
  function card(n) {
    if (isEditing(n)) return editCard(n);
    var box = el('div', { className: 'help-request-body', id: 'hr-body-' + n.id }, body(n));
    var li = el('li', { className: 'help-request status-' + n.status }, [
      el('p', { className: 'incident-tags' }, [el('span', { className: 'tag-status', text: n.kind_label }), urgentTag(n), n.status !== 'open' ? el('span', { text: STATUS[n.status] }) : null]),
      el('h3', { text: n.summary }),
      where(n),
      box,
    ]);
    li.append(toggler(!cardShut[n.id], box, [], function (o) { if (o) delete cardShut[n.id]; else cardShut[n.id] = 1; }, li));
    return li;
  }
  function line(n) {
    if (isEditing(n)) return editCard(n);
    var open = Boolean(rowOpen[n.id]), box = el('div', { className: 'help-request-body', id: 'hr-body-' + n.id, hidden: !open }, [where(n)].concat(body(n)));
    var t = toggler(open, box, [
      el('span', { className: 'tag-status', text: n.kind_label, title: n.kind_label }),
      urgentTag(n),
      el('span', { className: 'hr-line-summary', text: n.summary, title: n.summary }),
      el('span', { className: 'hr-line-meta', text: [n.county, size(n), n.status !== 'open' ? statusText(n) : '', day(n.created)].filter(Boolean).join(' · ') }),
    ], function (o) { if (o) rowOpen[n.id] = 1; else delete rowOpen[n.id]; });
    return el('li', { className: 'help-request help-request-line status-' + n.status }, [t, box]);
  }
  var COLS = [['kind', 'Kind'], ['summary', 'Request'], ['county', 'County'], ['households', 'Households'], ['people', 'People'], ['status', 'Status'], ['created', 'Added']];
  function table(rows) {
    var head = el('tr', {}, COLS.map(function (c) {
      var on = sortKey === c[0], th = el('th', { scope: 'col' }, [button(c[1] + (on ? (sortDir > 0 ? ' ▲' : ' ▼') : ''), 'hr-sort', function () {
        sortDir = on ? -sortDir : (c[0] === 'created' || c[0] === 'households' || c[0] === 'people' ? -1 : 1);
        sortKey = c[0];
        keep();
        drawList();
        var b = results.querySelector('th:nth-child(' + (COLS.indexOf(c) + 1) + ') button');
        if (b) b.focus();
      })]);
      th.setAttribute('aria-sort', on ? (sortDir > 0 ? 'ascending' : 'descending') : 'none');
      return th;
    }));
    var tb = el('tbody');
    rows.forEach(function (n) {
      var now = isEditing(n), open = now || Boolean(rowOpen[n.id]);
      var detail = el('tr', { className: 'hr-detail status-' + n.status, id: 'hr-body-' + n.id, hidden: !open }, [el('td', { colSpan: COLS.length }, now ? [requestForm(n)] : [where(n)].concat(body(n)))]);
      tb.append(el('tr', { className: 'hr-row status-' + n.status }, [
        el('td', { text: n.kind_label }),
        el('td', {}, [urgentTag(n), toggler(open, detail, [n.summary], function (o) { if (o) rowOpen[n.id] = 1; else delete rowOpen[n.id]; })]),
        el('td', { text: n.county || '' }),
        el('td', { className: 'num', text: n.households || '' }),
        el('td', { className: 'num', text: n.people || '' }),
        el('td', { text: statusText(n) }),
        el('td', { text: day(n.created) }),
      ]), detail);
    });
    return el('div', { className: 'hr-table-wrap' }, [el('table', { className: 'hr-table' }, [el('caption', { className: 'visually-hidden', text: 'Help requests. Choose a column heading to sort; choose a request to see its details.' }), el('thead', {}, [head]), tb])]);
  }
  // Everything under a request's heading: details, who claimed it, contacts and buttons.
  function body(n) {
    var parts = [];
    if (n.details) parts.push(el('p', { className: 'help-request-details', text: n.details }));
    if (n.claimed_org && n.status !== 'open' && n.status !== 'withdrawn') {
      parts.push(el('p', {}, [
        el('b', { text: n.status === 'handled' ? 'Handled by ' : 'Claimed by ' }),
        n.claimed_org + (n.claimed_name ? ' (' + n.claimed_name + ')' : '') + ', ' + day(n.status === 'handled' ? n.closed_at : n.claimed_at) + (n.claim_note ? '. Note: ' + n.claim_note : ''),
      ]));
    }
    if (n.waiting) parts.push(el('p', { className: 'help-request-waiting', text: n.mine ? 'Waiting for a coordinator to approve your claim. Then the family’s contact shows here.' : 'This claim is waiting for a coordinator to approve it.' }));
    var boxes = [];
    if (n.agency) boxes.push(contactBox('Agency contact', n.agency, [['Agency', n.agency.org]]));
    if (n.contact) boxes.push(contactBox('Family contact (private)', n.contact));
    // Coordinators and the agency open contacts on purpose: their screen is often shared with a room.
    if (boxes.length && (board.me.coordinator || n.ours) && !n.mine) {
      parts.push(el('details', { className: 'help-request-contacts', open: Boolean(shown[n.id]), on: { toggle: function (e) { shown[n.id] = e.target.open; } } }, [el('summary', { text: 'Show contacts' }), el('p', { className: 'muted', text: whoSees(n) })].concat(boxes)));
    } else parts = parts.concat(boxes);
    if (!n.contact && !n.waiting && (n.status === 'open' || n.status === 'claimed')) {
      if (n.has_contact && n.status === 'open') parts.push(el('p', { className: 'muted', text: level(n) === 'tight' ? 'The agency’s contact shows once your organization claims this request, and the family’s once a coordinator approves the claim.' : n.agency ? 'The family’s contact shows once your organization claims this request.' : 'Contact details show once your organization claims this request.' }));
      else if (!n.has_contact && n.agency && (n.mine || !n.public)) parts.push(el('p', { className: 'muted', text: 'No family contact is kept here. The agency puts you in touch.' }));
      else if (!n.has_contact && n.status === 'open') parts.push(el('p', { className: 'muted', text: 'The agency’s contact shows once your organization claims this request. They put you in touch with the family.' }));
    }
    if (n.public && (n.status === 'open' || n.status === 'claimed')) {
      var p = n.public;
      parts.push(el('p', { className: 'muted help-request-public' }, [el('b', { text: 'The public sees: ' }), [p.kind_label + (p.summary ? ': ' + p.summary : ''), p.area, size(p)].filter(Boolean).join(' · ')]));
    }

    var row = el('div', { className: 'btn-row' });
    if (n.status === 'open' && (!n.ours || board.me.coordinator)) row.append(claimer(n));
    if (n.status === 'claimed' && (n.mine || board.me.coordinator)) {
      row.append(button('Mark handled', 'btn-primary', function () { send({ action: 'handled', id: n.id }, function () { say('Marked as handled. Thank you.'); }); }));
      row.append(button(n.mine ? 'Release: we can’t do this' : 'Release this claim', 'btn-ghost-dark', function () { send({ action: 'release', id: n.id }, function () { say('Released. It is open again for another organization.'); }); }));
    }
    if ((board.me.coordinator || n.ours) && (n.status === 'open' || n.status === 'claimed')) {
      if (n.waiting && board.me.coordinator) row.prepend(button('Approve this claim', 'btn-primary', function () { send({ action: 'approve', id: n.id }, function () { say('Approved. ' + n.claimed_org + ' can now see the family’s contact.'); }); }));
      row.append(button('Edit', 'btn-ghost-dark', function () { editing = n.id; say(''); drawList(); var f = app.querySelector('.help-request-editing input, .hr-detail .help-request-form input'); if (f) f.focus(); }));
      row.append(button('Withdraw', 'btn-ghost-dark', function () {
        if (confirm('Take this request off the board?')) send({ action: 'withdraw', id: n.id }, function () { say('Taken off the board.'); });
      }));
    }
    if (row.childNodes.length) parts.push(row);
    return parts;
  }
  function claimer(n) {
    var input = el('input', { id: 'claim-' + n.id, maxLength: 300, autocomplete: 'off' });
    var form = el('form', { className: 'help-request-claim' }, [
      el('label', { htmlFor: input.id, text: 'Note for the coordinator (optional), such as “we can take 3 of the 5”' }),
      input,
      el('button', { type: 'submit', className: 'btn btn-primary', text: 'Claim for ' + (board.me.org || board.me.name) }),
    ]);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      send({ action: 'claim', id: n.id, note: input.value }, function () { view = 'mine'; say('Claimed. Your contact for it is shown below.'); });
    });
    return form;
  }

  function field(label, name, props, help, prefix) {
    var id = 'help-request-' + (prefix || '') + name, tag = props.tag || 'input', rest = {};
    Object.keys(props).forEach(function (k) { if (k !== 'tag') rest[k] = props[k]; });
    rest.id = id;
    rest.name = name;
    var input = el(tag, rest), kids = [el('label', { htmlFor: id, text: label }), input];
    if (help) { kids.push(el('p', { className: 'help', id: id + '-help', text: help })); input.setAttribute('aria-describedby', id + '-help'); }
    return el('div', { className: 'help-request-field' }, kids);
  }
  function tick(name, label, value) { return el('label', { className: 'choice' }, [el('input', { type: 'checkbox', name: name, value: value || 'on' }), label]); }
  // One form for adding a request (no n) and for changing one.
  function requestForm(n) {
    var made = board.mode === 'exercise', org = n && !board.me.coordinator, id = n ? 'e' + n.id + '-' : '';
    var v = n || {}, a = v.agency || {}, c = v.contact || {};
    function put(label, name, props, help, value) {
      var f = field(label, name, props, help, id);
      if (value) f.querySelector('input,textarea').value = value;
      return f;
    }
    function box(name, label, on) { var t = tick(name, label); t.querySelector('input').checked = Boolean(on); return t; }
    var incident = null;
    if (!n) {
      incident = field('Incident', 'incident', { tag: 'select', required: true });
      board.incidents.forEach(function (i) { incident.querySelector('select').append(el('option', { value: i.id, text: (made ? 'EXERCISE: ' : '') + i.name })); });
    }
    var madeUp = made ? 'Made-up people only: phone numbers from 555-0100 to 555-0199, and emails at example.com. ' : '';
    var form = el('form', { className: 'mc-form site-form help-request-form' }, [
      incident,
      !n && el('fieldset', { className: 'choices' }, [
        el('legend', { text: 'Help needed' }),
        el('p', { className: 'help', text: 'Each kind you tick becomes its own request, so different organizations can each take one.' }),
        el('div', { className: 'help-request-kinds' }, KINDS.map(function (k) { return tick('kinds', k.label, k.id); })),
      ]),
      put('Summary', 'summary', { required: true, maxLength: 200 }, 'Shown to members. The public sees it too when the request is for 5 or more households. No names, addresses or phone numbers.', v.summary),
      el('div', { className: 'mc-row' }, [
        put('Town or neighborhood', 'area', { maxLength: 120 }, 'Shown to the public only for 5 or more households.', v.town),
        put('County', 'county', { required: true, maxLength: 80 }, 'Shown to the public.', v.county),
      ]),
      el('div', { className: 'mc-row' }, [put('Households', 'households', { type: 'number', min: 0, max: 99999 }, '', v.households), put('People', 'people', { type: 'number', min: 0, max: 99999 }, '', v.people)]),
      box('urgent', 'Urgent', v.urgent),
      put('Details for member organizations', 'details', { tag: 'textarea', rows: 3, maxLength: 2000 }, 'Every signed-in member can read this. Leave out names and contact details.', v.details),
      el('fieldset', { className: 'choices help-request-private' }, [
        el('legend', { text: 'Agency contact' }),
        el('p', { className: 'help', text: madeUp + 'Who the helping organization calls first, such as a caseworker or the county emergency operations center. They see this when they claim the request.' }),
        put('Agency or organization', 'agency_org', { required: !org, disabled: Boolean(org), maxLength: 160, autocomplete: 'off' }, org ? 'Ask a coordinator to change this.' : 'People the members list shows at this organization can edit this request.', a.org),
        put('Name', 'a_name', { maxLength: 120, autocomplete: 'off' }, '', a.name),
        el('div', { className: 'mc-row' }, [put('Phone', 'a_phone', { type: 'tel', maxLength: 40, autocomplete: 'off' }, '', a.phone), put('Email', 'a_email', { type: 'email', maxLength: 200, autocomplete: 'off' }, '', a.email)]),
        el('p', { className: 'help', text: 'A phone number or an email is needed.' }),
      ]),
      el('details', { className: 'help-request-family', open: Boolean(v.contact) }, [
        el('summary', { text: 'Family contact (optional, private)' }),
        el('fieldset', { className: 'choices help-request-private' }, [
          el('legend', { text: 'Family contact' }),
          el('p', { className: 'help', text: madeUp + 'Leave this empty if the agency can put people in touch. It is never public, and is erased ' + board.keep_days + ' days after the request is handled.' }),
          put('Name', 'c_name', { maxLength: 120, autocomplete: 'off' }, '', c.name),
          el('div', { className: 'mc-row' }, [put('Phone', 'c_phone', { type: 'tel', maxLength: 40, autocomplete: 'off' }, '', c.phone), put('Email', 'c_email', { type: 'email', maxLength: 200, autocomplete: 'off' }, '', c.email)]),
          put('Address', 'c_address', { maxLength: 250, autocomplete: 'off' }, '', c.address),
          box('consent', 'The family agreed that we may share these details with the organization that helps them.', v.contact),
          box('share_wide', 'The family also agreed that, in a fast-moving disaster, every signed-in member organization may see them.', v.share_wide),
        ]),
      ]),
      el('div', { className: 'btn-row' }, [
        el('button', { type: 'submit', className: 'btn btn-primary', text: n ? 'Save changes' : 'Add to the board' }),
        n && button('Cancel', 'btn-ghost-dark', function () { editing = 0; say(''); drawList(); }),
      ]),
    ]);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = new FormData(form), g = function (k) { return f.get(k) || ''; };
      var body = {
        action: n ? 'edit' : 'add', summary: g('summary'), area: g('area'), county: g('county'), households: g('households'), people: g('people'),
        urgent: f.has('urgent'), details: g('details'), consent: f.has('consent'), share_wide: f.has('share_wide'),
        agency: { org: g('agency_org'), name: g('a_name'), phone: g('a_phone'), email: g('a_email') },
        contact: { name: g('c_name'), phone: g('c_phone'), email: g('c_email'), address: g('c_address') },
      };
      if (n) { body.id = n.id; body.updated = n.updated; } else { body.incident = g('incident'); body.kinds = f.getAll('kinds'); }
      send(body, function () {
        if (n) { editing = 0; say('Saved.'); } else { view = 'open'; kindFilter = ''; say('Added to the board.'); }
      });
    });
    return form;
  }
  function addForm() { return el('details', { className: 'help-request-add' }, [el('summary', { text: 'Add a help request' }), requestForm()]); }

  // Coordinators: who sees contacts, one setting for each incident.
  function levelLabel(id) { return (board.levels.filter(function (l) { return l.id === id; })[0] || {}).label; }
  function privacyForm() {
    return el('details', { className: 'help-request-add help-request-privacy' }, [
      el('summary', { text: 'Who can see contacts: ' + board.incidents.map(function (i) { return levelLabel(board.privacy[i.id].level) + (board.incidents.length > 1 ? ' (' + i.name + ')' : ''); }).join(', ') }),
    ].concat(board.incidents.map(function (i) {
      var now = board.privacy[i.id], why = el('input', { id: 'why-' + i.id, name: 'why', required: true, maxLength: 300, autocomplete: 'off' });
      var form = el('form', { className: 'mc-form site-form help-request-form' }, [
        el('fieldset', { className: 'choices' }, [el('legend', { text: i.name })].concat(board.levels.map(function (l) {
          return el('label', { className: 'choice' }, [el('input', { type: 'radio', name: 'level', value: l.id, checked: l.id === now.level }), el('span', {}, [el('b', { text: l.label + '. ' }), l.text])]);
        }))),
        now.at && el('p', { className: 'help', text: 'Set by ' + now.who + ', ' + day(now.at) + ': ' + now.why + (now.until ? ' Ends ' + day(now.until) + '.' : '') }),
        el('div', { className: 'help-request-field' }, [el('label', { htmlFor: why.id, text: 'Reason for the change' }), why]),
        el('p', { className: 'help', text: 'No level makes a contact public. Going back to a tighter level can’t undo what people have already seen.' }),
        el('button', { type: 'submit', className: 'btn btn-primary', text: 'Change the level' }),
      ]);
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var f = new FormData(form);
        send({ action: 'privacy', incident: i.id, level: f.get('level'), why: f.get('why') }, function () { say('Changed to ' + levelLabel(board.privacy[i.id].level) + '.'); });
      });
      return form;
    })));
  }

  var TABS = [['ours', 'Reported by us'], ['open', 'Open'], ['mine', 'Claimed by us'], ['claimed', 'All claimed'], ['closed', 'Handled']];
  var EMPTY = { ours: 'Nothing here.', open: 'No open requests.', mine: 'Your organization has no claimed requests right now.', claimed: 'Nothing is claimed right now.', closed: 'Nothing handled yet.' };
  function inView(n, v) {
    return v === 'ours' ? n.ours && (n.status === 'open' || n.status === 'claimed') : v === 'mine' ? n.mine && n.status === 'claimed' : v === 'closed' ? n.status === 'handled' || n.status === 'withdrawn' : n.status === v;
  }
  // How the list is laid out (cards, list or table) and sorted, kept on this device.
  var LAYOUTS = [['cards', 'Cards'], ['list', 'List'], ['table', 'Table']];
  var SORTS = [['default', 1, 'Urgent first, then newest'], ['created', -1, 'Newest'], ['created', 1, 'Oldest'], ['county', 1, 'County'], ['kind', 1, 'Kind of help'], ['households', -1, 'Most households'], ['status', 1, 'Status']];
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem('voad-help-requests-view')) || {}; } catch (e) { saved = {}; }
  var layout = LAYOUTS.some(function (l) { return l[0] === saved.layout; }) ? saved.layout : 'cards';
  var sortKey = saved.sort || 'default', sortDir = saved.dir === -1 ? -1 : 1, query = '';
  function keep() { try { localStorage.setItem('voad-help-requests-view', JSON.stringify({ layout: layout, sort: sortKey, dir: sortDir })); } catch (e) { /* private browsing: not kept */ } }
  function value(n, k) {
    if (k === 'status') return ['open', 'claimed', 'handled', 'withdrawn'].indexOf(n.status);
    if (k === 'households' || k === 'people') return Number(n[k]) || 0;
    if (k === 'created') return n.created || '';
    return String((k === 'kind' ? n.kind_label : n[k]) || '').toLowerCase();
  }
  function order(a, b) {
    var first = (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || b.id - a.id;
    if (sortKey === 'default') return first;
    var x = value(a, sortKey), y = value(b, sortKey);
    return (x < y ? -1 : x > y ? 1 : 0) * sortDir || first;
  }
  function matches(n) {
    if (!query) return true;
    var a = n.agency || {};
    return [n.summary, n.details, n.area, n.town, n.county, n.kind_label, n.claimed_org, n.claim_note, a.org, incidentName(n.incident)].join('\n').toLowerCase().indexOf(query) >= 0;
  }

  var results = el('div', { className: 'help-requests-results' });
  var tally = el('p', { className: 'muted hr-tally', role: 'status' });
  function drawList() {
    var rows = board.requests.filter(function (n) { return inView(n, view) && (!kindFilter || n.kind === kindFilter) && matches(n); });
    drawMap(rows);
    if (countyFilter) rows = rows.filter(function (n) { return countyKey(n.county) === countyFilter; });
    rows.sort(order);
    var all = board.requests.filter(function (n) { return inView(n, view); }).length;
    tally.textContent = rows.length === all ? '' : 'Showing ' + rows.length + ' of ' + all + '.';
    var none = el('p', { className: 'muted', text: query ? 'Nothing matches “' + query + '” here.' : countyFilter ? 'None in this county here.' : kindFilter ? 'None of this kind here.' : EMPTY[view] });
    if (!rows.length) results.replaceChildren(none);
    else if (layout === 'table') results.replaceChildren(table(rows));
    else results.replaceChildren(el('ul', { className: layout === 'list' ? 'help-requests-list help-requests-lines' : 'help-requests-list' }, rows.map(layout === 'list' ? line : card)));
    bulk.hidden = layout === 'table' || rows.length < 2;
    bulk.dataset.ids = rows.map(function (n) { return n.id; }).join(',');
  }
  // Open or close every request on screen.
  var bulk = el('div', { className: 'btn-row hr-bulk' }, [
    button('Open all', 'btn-ghost-dark', function () { fold(true); }),
    button('Close all', 'btn-ghost-dark', function () { fold(false); }),
  ]);
  function fold(open) {
    bulk.dataset.ids.split(',').forEach(function (id) {
      if (layout === 'cards') { if (open) delete cardShut[id]; else cardShut[id] = 1; } else if (open) rowOpen[id] = 1; else delete rowOpen[id];
    });
    results.querySelectorAll('.hr-toggle').forEach(function (b) { setOpen(b, open); });
  }
  var search = el('input', { type: 'search', id: 'help-requests-search', placeholder: 'Search', autocomplete: 'off', on: { input: function () { query = search.value.trim().toLowerCase(); drawList(); } } });
  function viewBar() {
    var switcher = el('div', { className: 'help-requests-tabs hr-layouts', role: 'group', 'aria-label': 'Layout' });
    LAYOUTS.forEach(function (l) {
      var b = button(l[1], '', function () {
        layout = l[0];
        keep();
        switcher.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        sorter.parentNode.hidden = layout === 'table';
        drawList();
      });
      b.setAttribute('aria-pressed', String(layout === l[0]));
      switcher.append(b);
    });
    var sorter = el('select', { id: 'help-requests-sort', on: { change: function () { var s = SORTS[sorter.value]; sortKey = s[0]; sortDir = s[1]; keep(); drawList(); } } });
    var at = -1;
    SORTS.forEach(function (s, i) { sorter.append(el('option', { value: i, text: s[2] })); if (s[0] === sortKey && (s[0] === 'default' || s[1] === sortDir)) at = i; });
    // A sort picked from the table's headings that isn't on the list.
    if (at < 0) {
      var c = COLS.filter(function (x) { return x[0] === sortKey; })[0] || ['', sortKey];
      SORTS.push([sortKey, sortDir, c[1] + (sortDir > 0 ? ' (A to Z, low to high)' : ' (Z to A, high to low)')]);
      at = SORTS.length - 1;
      sorter.append(el('option', { value: at, text: SORTS[at][2] }));
    }
    sorter.value = String(at);
    var sortBox = el('div', { className: 'hr-sort-box', hidden: layout === 'table' }, [el('label', { htmlFor: 'help-requests-sort', text: 'Sort ' }), sorter]);
    return el('div', { className: 'help-requests-bar hr-view-bar' }, [
      el('div', { className: 'hr-search' }, [el('label', { htmlFor: 'help-requests-search', className: 'visually-hidden', text: 'Search the help requests' }), search]),
      sortBox,
      switcher,
    ]);
  }

  // The county map (components/voad/HelpRequestsMap.astro), when the site's state can be drawn. It counts the requests in the
  // tab and kind being viewed; nothing finer than a county is shown, and zoom stops at 4 times the whole state.
  var mapFig = document.getElementById('help-requests-map');
  var mapBox = el('div', { className: 'cm-layout hr-map-layout' });
  var mapText = el('div', { className: 'cm-text hr-map-text' });
  function countyKey(s) {
    return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+(City and Borough|Borough|Census Area|Municipality|Municipio|Parish|County)$/i, '')
      .toLowerCase().replace(/\bsaint\b/g, 'st').replace(/[^a-z0-9]/g, '');
  }
  function pickCounty(k) {
    countyFilter = countyFilter === k ? '' : k;
    say('');
    drawList();
    var c = picked();
    if (c && zoom.k > 1) setZoom(zoom.k, c[0], c[1]);
  }
  // The middle of the county being shown, to zoom toward.
  function picked() {
    var p = countyFilter && mapFig && mapFig.querySelector('.hr-map-counties path[data-key="' + countyFilter + '"]');
    return p ? [Number(p.dataset.x), Number(p.dataset.y)] : null;
  }
  function drawMap(rows) {
    if (!mapFig) return;
    var counts = {}, paths = mapFig.querySelectorAll('.hr-map-counties path'), names = {}, nums = mapFig.querySelector('.hr-map-nums'), off = [];
    rows.forEach(function (n) { var k = countyKey(n.county); if (k) counts[k] = (counts[k] || 0) + 1; });
    nums.replaceChildren();
    paths.forEach(function (p) {
      var k = p.dataset.key, c = counts[k] || 0;
      names[k] = p.dataset.name;
      p.setAttribute('class', 'cm-county' + (c ? ' hr-' + (c >= 5 ? 3 : c >= 2 ? 2 : 1) : '') + (k === countyFilter ? ' on' : ''));
      p.querySelector('title').textContent = p.dataset.name + ': ' + (c === 1 ? '1 request' : c + ' requests');
      if (c) {
        var t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        t.setAttribute('class', 'cm-num');
        t.setAttribute('x', p.dataset.x);
        t.setAttribute('y', Number(p.dataset.y) + 7);
        t.textContent = c;
        nums.append(t);
      }
    });
    scaleNums();
    var keys = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || String(names[a] || a).localeCompare(names[b] || b); });
    var ul = el('ul', { className: 'hr-map-list' });
    keys.forEach(function (k) {
      if (!names[k]) { off.push(k); return; }
      var b = button(names[k] + ': ' + counts[k], 'btn-ghost-dark', function () { pickCounty(k); });
      b.setAttribute('aria-pressed', String(k === countyFilter));
      ul.append(el('li', {}, [b]));
    });
    var named = rows.filter(function (n) { return off.indexOf(countyKey(n.county)) >= 0; }).map(function (n) { return n.county; });
    mapText.replaceChildren(
      el('h3', { text: 'By county' }),
      keys.length > off.length ? ul : el('p', { className: 'muted', text: 'No requests in this list.' }),
      countyFilter && el('p', {}, [button('Show every county', 'btn-primary', function () { pickCounty(countyFilter); })]),
      named.length ? el('p', { className: 'muted', text: 'Not on the map (county not recognized): ' + named.filter(function (c, i) { return named.indexOf(c) === i; }).join(', ') + '.' }) : null
    );
  }

  // Zoom: buttons, and dragging once zoomed in. Never past 4 times, and never off the state.
  var zoom = { k: 1, x: 0, y: 0, aim: null }, base = mapFig ? mapFig.dataset.view.split(' ').map(Number) : null, svg = mapFig && mapFig.querySelector('svg');
  function scaleNums() {
    if (!mapFig) return;
    mapFig.querySelectorAll('.hr-map-nums text').forEach(function (t) { t.style.fontSize = Math.max(9, 20 / zoom.k) + 'px'; t.style.strokeWidth = 4 / zoom.k + 'px'; });
  }
  function setZoom(k, cx, cy) {
    var w = base[2] / k, h = base[3] / k;
    zoom.k = k;
    // Where was asked for, kept apart from the view, which stops at the state's edge: zooming on toward a county by the
    // border then stays on it.
    zoom.aim = [Math.min(Math.max(cx, base[0]), base[0] + base[2]), Math.min(Math.max(cy, base[1]), base[1] + base[3])];
    zoom.x = Math.min(Math.max(cx - w / 2, base[0]), base[0] + base[2] - w);
    zoom.y = Math.min(Math.max(cy - h / 2, base[1]), base[1] + base[3] - h);
    svg.setAttribute('viewBox', [zoom.x, zoom.y, w, h].join(' '));
    mapFig.classList.toggle('zoomed', k > 1);
    mapFig.querySelector('[data-zoom="in"]').disabled = k >= 4;
    mapFig.querySelector('[data-zoom="out"]').disabled = mapFig.querySelector('[data-zoom="all"]').disabled = k <= 1;
    scaleNums();
  }
  function centre() { return [zoom.x + base[2] / zoom.k / 2, zoom.y + base[3] / zoom.k / 2]; }
  function aim() { return zoom.aim || centre(); }
  if (mapFig) {
    setZoom(1, base[0] + base[2] / 2, base[1] + base[3] / 2);
    mapFig.querySelector('.hr-map-tools').addEventListener('click', function (e) {
      var z = e.target.closest('[data-zoom]');
      if (!z) return;
      var c = (zoom.k <= 1 && picked()) || aim(), k = { in: Math.min(4, zoom.k * 1.6), out: Math.max(1, zoom.k / 1.6), all: 1 }[z.dataset.zoom];
      setZoom(k, c[0], c[1]);
    });
    var drag = null;
    svg.addEventListener('pointerdown', function (e) {
      drag = { x: e.clientX, y: e.clientY, c: centre(), moved: false, target: e.target };
    });
    svg.addEventListener('pointermove', function (e) {
      if (!drag || zoom.k <= 1) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
      if (!drag.moved) { drag.moved = true; svg.setPointerCapture(e.pointerId); }
      var per = base[2] / zoom.k / svg.getBoundingClientRect().width;
      setZoom(zoom.k, drag.c[0] - dx * per, drag.c[1] - dy * per);
    });
    svg.addEventListener('pointerup', function () {
      var d = drag;
      drag = null;
      if (d && !d.moved && d.target.dataset && d.target.dataset.key) pickCounty(d.target.dataset.key);
    });
    svg.addEventListener('pointercancel', function () { drag = null; });
  }
  function draw() {
    var kids = [], reporter = board.requests.some(function (n) { return n.ours; });
    if (!view || (view === 'ours' && !reporter)) view = reporter && !board.me.coordinator ? 'ours' : 'open';
    if (board.mode === 'exercise') kids.push(el('p', { className: 'ex-banner' }, [el('b', { text: 'EXERCISE' }), ' Every family here is made up. Please don’t enter real people.']));
    kids.push(el('p', { className: 'muted', text: board.me.coordinator ? 'You are a coordinator: you can add and change requests, and see every contact.' : 'You are here for ' + (board.me.org || board.me.name) + '. ' + (reporter ? 'You can change the requests you reported, and see who claimed them.' : 'Claim a request to see whom to contact.') }));
    board.incidents.forEach(function (i) {
      var p = board.privacy[i.id];
      if (p.level === 'open') kids.push(el('p', { className: 'ex-banner' }, [el('b', { text: 'Open sharing' }), ' Until ' + day(p.until) + ', signed-in members see the contacts for ' + i.name + ' that may be shared.']));
    });
    if (board.me.coordinator && board.incidents.length) kids.push(addForm(), privacyForm());
    var tabs = el('div', { className: 'help-requests-tabs', role: 'group', 'aria-label': 'Show' });
    TABS.forEach(function (t) {
      if (t[0] === 'ours' && !reporter) return;
      var total = board.requests.filter(function (n) { return inView(n, t[0]); }).length;
      var b = button(t[1] + ' (' + total + ')', '', function () {
        view = t[0];
        countyFilter = '';
        tabs.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        say('');
        drawList();
      });
      b.setAttribute('aria-pressed', String(view === t[0]));
      tabs.append(b);
    });
    var pick = el('select', { id: 'help-requests-kind', on: { change: function () { kindFilter = pick.value; drawList(); } } }, [el('option', { value: '', text: 'Every kind of help' })]);
    KINDS.filter(function (k) { return board.requests.some(function (n) { return n.kind === k.id; }); }).forEach(function (k) { pick.append(el('option', { value: k.id, text: k.label })); });
    pick.value = kindFilter;
    kids.push(el('div', { className: 'help-requests-bar' }, [tabs, el('div', {}, [el('label', { htmlFor: 'help-requests-kind', className: 'visually-hidden', text: 'Kind of help' }), pick])]));
    if (mapFig && board.requests.length) { mapFig.hidden = false; mapBox.replaceChildren(mapFig, mapText); kids.push(mapBox); }
    if (board.requests.length) kids.push(viewBar(), el('div', { className: 'hr-under-bar' }, [tally, bulk]));
    kids.push(message, results);
    if (board.mode === 'exercise' && board.me.coordinator) {
      kids.push(el('p', {}, [button('Start the exercise over', 'btn-ghost-dark', function () {
        if (confirm('Clear the board and load the sample requests again?')) send({ action: 'reset' }, function () { view = 'open'; kindFilter = ''; say('The board is back to the sample requests.'); });
      })]));
    }
    app.replaceChildren.apply(app, kids);
    drawList();
  }

  // Other people's changes show by themselves, but never while someone is typing.
  function typing() {
    var a = document.activeElement;
    return busy || Boolean(app.querySelector('.help-request-add[open], .help-request-editing')) || (app.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) ||
      Array.prototype.some.call(app.querySelectorAll('.help-request-claim input'), function (i) { return i.value; });
  }
  // A load that hasn't answered in 20 seconds gives up (a phone on a weak signal could otherwise wait for ever).
  function load(always) {
    var stop = window.AbortController ? new AbortController() : null;
    var timer = stop && setTimeout(function () { stop.abort(); }, 20000);
    return fetch(app.dataset.endpoint, { credentials: 'same-origin', headers: { Accept: 'application/json' }, signal: stop ? stop.signal : undefined })
      .then(function (r) {
        // Signed out, or no longer allowed: the copy kept for offline use goes too.
        if (r.status === 401 || r.status === 403) offline(function (m) { return m.dropCopies(); });
        return r.json();
      })
      .then(function (d) {
        clearTimeout(timer);
        if (!d.ok) throw new Error(d.message);
        offline(function (m) { return m.saveCopy(d.me && d.me.key, d); });
        if (!always && board && JSON.stringify(d.requests) === JSON.stringify(board.requests)) return;
        board = d;
        draw();
      }, function (e) { clearTimeout(timer); throw e; });
  }
  // The read-only copy for when the connection drops (voad({ offline: { board: true } }), docs/offline-board.md). The copy
  // leaves out every family's contact; public/js/offline-board.mjs decides what it keeps.
  function offline(work) {
    if (app.dataset.offline !== 'on' || !window.indexedDB) return;
    import('/js/offline-board.mjs').then(work).catch(function (e) { console.warn('Help requests offline copy:', e); });
  }
  function first() {
    load(true).catch(function () {
      var again = button('Try again', 'btn-primary', function () { app.replaceChildren(el('p', { className: 'help-requests-status', role: 'status', text: 'Loading the help requests board…' })); first(); });
      app.replaceChildren(el('p', { className: 'help-requests-status', role: 'status', text: 'The help requests board did not load. Check your connection, then try again.' }), again);
    });
  }
  // For a page that changes who is looking (the sample page on new.voad.net).
  app.addEventListener('help-requests:reload', function () { view = ''; kindFilter = ''; countyFilter = ''; query = ''; search.value = ''; editing = 0; shown = {}; cardShut = {}; rowOpen = {}; say(''); load(true); });
  first();
  setInterval(function () { if (!document.hidden && board && !typing()) load().catch(function () {}); }, 30000);
})();
