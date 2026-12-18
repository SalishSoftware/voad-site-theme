// Open requests under each incident on the public incidents page, from /api/help-requests (worker/help-requests.js): kind of help, summary,
// area and counts; for a small request only the kind and the county. Never names, contacts or details: the Worker does not send them here. Nothing shows where the board is off.
(function () {
  var boxes = document.querySelectorAll('.help-requests-public');
  if (!boxes.length) return;
  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (text) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function size(n) {
    return [n.households ? n.households + (n.households === 1 ? ' household' : ' households') : '', n.people ? n.people + (n.people === 1 ? ' person' : ' people') : ''].filter(Boolean).join(', ');
  }
  function when(iso) { return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  var saved = null;
  fetch('/api/help-requests', { headers: { Accept: 'application/json' } })
    .then(function (r) { saved = r.headers.get('X-Voad-Saved'); return r.ok ? r.json() : null; })
    .then(function (data) {
      if (!data || !data.requests) return;
      boxes.forEach(function (box) {
        var requests = data.requests.filter(function (n) { return n.incident === box.dataset.incident; });
        if (!requests.length) return;
        var open = requests.filter(function (n) { return n.status === 'open'; });
        box.append(el('h3', (data.mode === 'exercise' ? 'EXERCISE: ' : '') + open.length + ' open help request' + (open.length === 1 ? '' : 's') + ', ' + (requests.length - open.length) + ' claimed'));
        // A copy kept for offline use (public/sw.js): say how old it is.
        if (saved) box.append(el('p', 'As of ' + when(saved) + '; may be out of date.', 'as-of'));
        if (open.length) {
          var ul = el('ul');
          open.forEach(function (n) {
            var li = el('li');
            li.append(el('b', n.kind_label), (n.summary ? ': ' + n.summary : '') + ' (' + ([n.area, size(n)].filter(Boolean).join('; ') || 'location shared with members') + ')');
            if (n.urgent) li.append(' ', el('span', 'Urgent', 'help-request-urgent'));
            ul.append(li);
          });
          box.append(ul);
        }
        var p = el('p'), a = el('a', 'Member organizations: sign in to claim a request');
        a.href = '/members/help-requests/';
        p.append(a);
        box.append(p);
        box.hidden = false;
      });
    })
    .catch(function () {
      if (navigator.onLine) return;
      boxes.forEach(function (box) { box.replaceChildren(el('p', 'You’re offline, so open requests can’t be loaded right now.', 'as-of')); box.hidden = false; });
    });
})();
