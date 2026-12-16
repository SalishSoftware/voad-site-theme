// The needs board on a members-only page (page setting show: needs_board). Draws what /api/members/needs sends and posts the
// buttons back to it. The Worker (worker/needs.js) decides who may see and do what; this only shows it. All text is set as
// text, never as HTML.
(function () {
  var app = document.getElementById('needs-app');
  if (!app) return;
  var KINDS = JSON.parse(document.getElementById('needs-kinds').textContent);
  var board = null, view = 'open', kindFilter = '', busy = false;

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
  var message = el('p', { className: 'needs-status', role: 'status' });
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

  function card(n) {
    var parts = [
      el('p', { className: 'incident-tags' }, [
        el('span', { className: 'tag-status', text: n.kind_label }),
        n.urgent && el('span', { className: 'need-urgent', text: 'Urgent' }),
        n.status !== 'open' && el('span', { text: { claimed: 'Claimed', handled: 'Handled', withdrawn: 'Withdrawn' }[n.status] }),
      ]),
      el('h3', { text: n.summary }),
      el('p', { className: 'need-where', text: [n.area, size(n), incidentName(n.incident), 'added ' + day(n.created)].filter(Boolean).join(' · ') }),
    ];
    if (n.details) parts.push(el('p', { className: 'need-details', text: n.details }));
    if (n.claimed_org && n.status !== 'open' && n.status !== 'withdrawn') {
      parts.push(el('p', {}, [
        el('b', { text: n.status === 'handled' ? 'Handled by ' : 'Claimed by ' }),
        n.claimed_org + (n.claimed_name ? ' (' + n.claimed_name + ')' : '') + ', ' + day(n.status === 'handled' ? n.closed_at : n.claimed_at) + (n.claim_note ? '. Note: ' + n.claim_note : ''),
      ]));
    }
    if (n.contact) {
      var c = n.contact, dl = el('dl', { className: 'need-contact' });
      [['Contact', c.name], ['Phone', c.phone, 'tel:' + c.phone.replace(/[^\d+]/g, '')], ['Email', c.email, 'mailto:' + c.email], ['Address', c.address], ['Reported by', n.source]].forEach(function (f) {
        if (!f[1]) return;
        dl.append(el('dt', { text: f[0] }), el('dd', {}, [f[2] ? el('a', { href: f[2], text: f[1] }) : f[1]]));
      });
      parts.push(dl);
    } else if (n.has_contact) {
      if (n.status === 'open') parts.push(el('p', { className: 'muted', text: 'The family’s contact details show once your organization claims this need.' }));
    } else if (n.status === 'open' || n.status === 'claimed') parts.push(el('p', { className: 'muted', text: 'No contact details on file. Ask the coordinator.' }));

    var row = el('div', { className: 'btn-row' });
    if (n.status === 'open') row.append(claimer(n));
    if (n.status === 'claimed' && (n.mine || board.me.coordinator)) {
      row.append(button('Mark handled', 'btn-primary', function () { send({ action: 'handled', id: n.id }, function () { say('Marked as handled. Thank you.'); }); }));
      row.append(button(n.mine ? 'Release: we can’t do this' : 'Release this claim', 'btn-ghost-dark', function () { send({ action: 'release', id: n.id }, function () { say('Released. It is open again for another organization.'); }); }));
    }
    if (board.me.coordinator && (n.status === 'open' || n.status === 'claimed')) {
      row.append(button('Withdraw', 'btn-ghost-dark', function () {
        if (confirm('Take this need off the board?')) send({ action: 'withdraw', id: n.id }, function () { say('Taken off the board.'); });
      }));
    }
    if (row.childNodes.length) parts.push(row);
    return el('li', { className: 'need status-' + n.status }, parts);
  }
  function claimer(n) {
    var input = el('input', { id: 'claim-' + n.id, maxLength: 300, autocomplete: 'off' });
    var form = el('form', { className: 'need-claim' }, [
      el('label', { htmlFor: input.id, text: 'Note for the coordinator (optional), such as “we can take 3 of the 5”' }),
      input,
      el('button', { type: 'submit', className: 'btn btn-primary', text: 'Claim for ' + (board.me.org || board.me.name) }),
    ]);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      send({ action: 'claim', id: n.id, note: input.value }, function () { view = 'mine'; say('Claimed. Any contact details are shown below. Please get in touch with the family.'); });
    });
    return form;
  }

  function field(label, name, props, help) {
    var id = 'need-' + name, tag = props.tag || 'input', rest = {};
    Object.keys(props).forEach(function (k) { if (k !== 'tag') rest[k] = props[k]; });
    rest.id = id;
    rest.name = name;
    var input = el(tag, rest), kids = [el('label', { htmlFor: id, text: label }), input];
    if (help) { kids.push(el('p', { className: 'help', id: id + '-help', text: help })); input.setAttribute('aria-describedby', id + '-help'); }
    return el('div', { className: 'need-field' }, kids);
  }
  function tick(name, label, value) { return el('label', { className: 'choice' }, [el('input', { type: 'checkbox', name: name, value: value || 'on' }), label]); }
  function addForm() {
    var made = board.mode === 'exercise';
    var incident = field('Incident', 'incident', { tag: 'select', required: true });
    board.incidents.forEach(function (i) { incident.querySelector('select').append(el('option', { value: i.id, text: (made ? 'EXERCISE: ' : '') + i.name })); });
    var form = el('form', { className: 'mc-form site-form need-form' }, [
      incident,
      el('fieldset', { className: 'choices' }, [
        el('legend', { text: 'Help needed' }),
        el('p', { className: 'help', text: 'Each kind you tick becomes its own need, so different organizations can each take one.' }),
        el('div', { className: 'need-kinds' }, KINDS.map(function (k) { return tick('kinds', k.label, k.id); })),
      ]),
      field('Summary', 'summary', { required: true, maxLength: 200 }, 'Shown to the public. No names, addresses or phone numbers.'),
      field('Town or county', 'area', { required: true, maxLength: 120 }, 'Shown to the public.'),
      el('div', { className: 'mc-row' }, [field('Households', 'households', { type: 'number', min: 0, max: 99999 }), field('People', 'people', { type: 'number', min: 0, max: 99999 })]),
      tick('urgent', 'Urgent'),
      field('Details for member organizations', 'details', { tag: 'textarea', rows: 3, maxLength: 2000 }, 'Every signed-in member can read this. Leave out names and contact details.'),
      el('fieldset', { className: 'choices need-private' }, [
        el('legend', { text: 'Private: family contact' }),
        el('p', { className: 'help', text: (made ? 'Made-up people only: phone numbers from 555-0100 to 555-0199, and emails at example.com. ' : '') + 'Seen only by coordinators and the organization that claims the need. Erased ' + board.keep_days + ' days after it is handled.' }),
        field('Name', 'c_name', { maxLength: 120, autocomplete: 'off' }),
        el('div', { className: 'mc-row' }, [field('Phone', 'c_phone', { type: 'tel', maxLength: 40, autocomplete: 'off' }), field('Email', 'c_email', { type: 'email', maxLength: 200, autocomplete: 'off' })]),
        field('Address', 'c_address', { maxLength: 250, autocomplete: 'off' }),
        field('Reported by', 'source', { maxLength: 200, autocomplete: 'off' }, 'For example, the county emergency operations center.'),
        tick('consent', 'The family agreed that we may share these details with the organization that helps them.'),
      ]),
      el('button', { type: 'submit', className: 'btn btn-primary', text: 'Add to the board' }),
    ]);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = new FormData(form), g = function (k) { return f.get(k) || ''; };
      send({
        action: 'add', incident: g('incident'), kinds: f.getAll('kinds'), summary: g('summary'), area: g('area'), households: g('households'), people: g('people'),
        urgent: f.has('urgent'), details: g('details'), source: g('source'), consent: f.has('consent'),
        contact: { name: g('c_name'), phone: g('c_phone'), email: g('c_email'), address: g('c_address') },
      }, function () { view = 'open'; kindFilter = ''; say('Added to the board.'); });
    });
    return el('details', { className: 'need-add' }, [el('summary', { text: 'Add a need' }), form]);
  }

  var TABS = [['open', 'Open'], ['mine', 'Ours'], ['claimed', 'Claimed'], ['closed', 'Handled']];
  var EMPTY = { open: 'No open needs.', mine: 'Your organization has no claimed needs right now.', claimed: 'Nothing is claimed right now.', closed: 'Nothing handled yet.' };
  function inView(n, v) {
    return v === 'mine' ? n.mine && n.status === 'claimed' : v === 'closed' ? n.status === 'handled' || n.status === 'withdrawn' : n.status === v;
  }
  var list = el('ul', { className: 'needs-list' });
  function drawList() {
    var shown = board.needs.filter(function (n) { return inView(n, view) && (!kindFilter || n.kind === kindFilter); });
    list.replaceChildren.apply(list, shown.length ? shown.map(card) : [el('li', { className: 'muted', text: kindFilter ? 'None of this kind here.' : EMPTY[view] })]);
  }
  function draw() {
    var kids = [];
    if (board.mode === 'exercise') kids.push(el('p', { className: 'ex-banner' }, [el('b', { text: 'EXERCISE' }), ' Every family here is made up. Please don’t enter real people.']));
    kids.push(el('p', { className: 'muted', text: board.me.coordinator ? 'You are a coordinator: you can add needs and see every contact.' : 'You are here for ' + (board.me.org || board.me.name) + '. Claim a need to see the family’s contact details.' }));
    if (board.me.coordinator && board.incidents.length) kids.push(addForm());
    var tabs = el('div', { className: 'needs-tabs', role: 'group', 'aria-label': 'Show' });
    TABS.forEach(function (t) {
      var total = board.needs.filter(function (n) { return inView(n, t[0]); }).length;
      var b = button(t[1] + ' (' + total + ')', '', function () {
        view = t[0];
        tabs.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        say('');
        drawList();
      });
      b.setAttribute('aria-pressed', String(view === t[0]));
      tabs.append(b);
    });
    var pick = el('select', { id: 'needs-kind', on: { change: function () { kindFilter = pick.value; drawList(); } } }, [el('option', { value: '', text: 'Every kind of help' })]);
    KINDS.filter(function (k) { return board.needs.some(function (n) { return n.kind === k.id; }); }).forEach(function (k) { pick.append(el('option', { value: k.id, text: k.label })); });
    pick.value = kindFilter;
    kids.push(el('div', { className: 'needs-bar' }, [tabs, el('div', {}, [el('label', { htmlFor: 'needs-kind', className: 'visually-hidden', text: 'Kind of help' }), pick])]), message, list);
    if (board.mode === 'exercise' && board.me.coordinator) {
      kids.push(el('p', {}, [button('Start the exercise over', 'btn-ghost-dark', function () {
        if (confirm('Clear the board and load the sample needs again?')) send({ action: 'reset' }, function () { view = 'open'; kindFilter = ''; say('The board is back to the sample needs.'); });
      })]));
    }
    app.replaceChildren.apply(app, kids);
    drawList();
  }

  // Other people's changes show by themselves, but never while someone is typing.
  function typing() {
    var a = document.activeElement;
    return busy || Boolean(app.querySelector('.need-add[open]')) || (app.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) ||
      Array.prototype.some.call(app.querySelectorAll('.need-claim input'), function (i) { return i.value; });
  }
  function load(always) {
    return fetch(app.dataset.endpoint, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.ok) throw new Error(d.message);
        if (!always && board && JSON.stringify(d.needs) === JSON.stringify(board.needs)) return;
        board = d;
        draw();
      });
  }
  load(true).catch(function () { app.replaceChildren(el('p', { className: 'needs-status', role: 'status', text: 'The needs board is not available just now. Please reload the page to try again.' })); });
  setInterval(function () { if (!document.hidden && board && !typing()) load().catch(function () {}); }, 30000);
})();
