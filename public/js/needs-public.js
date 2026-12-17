// Open needs under each incident on the public incidents page, from /api/needs (worker/needs.js): kind of help, summary,
// area and counts; for a small need only the kind and the county. Never names, contacts or details: the Worker does not send them here. Nothing shows where the board is off.
(function () {
  var boxes = document.querySelectorAll('.needs-public');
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
  fetch('/api/needs', { headers: { Accept: 'application/json' } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (data) {
      if (!data || !data.needs) return;
      boxes.forEach(function (box) {
        var needs = data.needs.filter(function (n) { return n.incident === box.dataset.incident; });
        if (!needs.length) return;
        var open = needs.filter(function (n) { return n.status === 'open'; });
        box.append(el('h3', (data.mode === 'exercise' ? 'EXERCISE: ' : '') + open.length + ' open need' + (open.length === 1 ? '' : 's') + ', ' + (needs.length - open.length) + ' claimed'));
        if (open.length) {
          var ul = el('ul');
          open.forEach(function (n) {
            var li = el('li');
            li.append(el('b', n.kind_label), (n.summary ? ': ' + n.summary : '') + ' (' + ([n.area, size(n)].filter(Boolean).join('; ') || 'location shared with members') + ')');
            if (n.urgent) li.append(' ', el('span', 'Urgent', 'need-urgent'));
            ul.append(li);
          });
          box.append(ul);
        }
        var p = el('p'), a = el('a', 'Member organizations: sign in to claim a need');
        a.href = '/members/needs/';
        p.append(a);
        box.append(p);
        box.hidden = false;
      });
    })
    .catch(function () {});
})();
