// Members area (0.16.0). Runs on /members/ pages (the Worker has already checked the sign-in before sending the page):
//  - shows who is signed in, with a Sign out button, in the strip under the top of the page;
//  - on the directory page, fetches the people (names, roles, emails, phones) from the Worker, which answers members only.
// Nothing here decides who may see what; if the Worker says no, nothing is shown.
(function () {
  var bar = document.getElementById('member-bar');
  var who = document.getElementById('member-who');
  fetch('/api/members/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (me) {
      if (!me || !bar) return;
      who.textContent = 'Signed in as ' + me.name;
      // An editor's session is ended from Site tools, not here.
      if (me.via === 'editor') document.getElementById('member-out').hidden = true;
      bar.hidden = false;
    })
    .catch(function () {});

  var box = document.getElementById('member-people');
  if (!box) return;
  var list = box.querySelector('ul');
  var status = box.querySelector('.people-status');
  var filter = document.getElementById('people-filter');
  var people = [];
  var MOST = 300; // a long list is drawn in part; typing narrows it

  function line(parent, cls, text) {
    if (!text) return;
    var s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    parent.appendChild(s);
  }
  function render() {
    var q = filter.value.trim().toLowerCase();
    var shown = people.filter(function (p) { return !q || (p.name + ' ' + p.org + ' ' + p.role).toLowerCase().indexOf(q) >= 0; });
    list.textContent = '';
    shown.slice(0, MOST).forEach(function (p) {
      var li = document.createElement('li');
      var name = document.createElement('strong');
      name.textContent = p.name;
      li.appendChild(name);
      line(li, 'role', p.role);
      line(li, 'org', p.org);
      if (p.email || p.phone) {
        var c = document.createElement('span');
        c.className = 'contact';
        if (p.email) { var a = document.createElement('a'); a.href = 'mailto:' + p.email; a.textContent = p.email; c.appendChild(a); }
        if (p.phone) { var t = document.createElement('a'); t.href = 'tel:+1' + p.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); t.textContent = p.phone; c.appendChild(t); }
        li.appendChild(c);
      }
      list.appendChild(li);
    });
    status.textContent = shown.length > MOST ? 'Showing the first ' + MOST + ' of ' + shown.length + ' people. Type a name or organization to find someone.' : shown.length ? '' : (people.length ? 'No one matches that.' : 'No people are listed yet.');
    status.hidden = !status.textContent;
    list.hidden = !shown.length;
  }
  fetch(box.getAttribute('data-endpoint'), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
    .then(function (r) {
      if (r.status === 401) { location.reload(); return null; }
      return r.ok ? r.json() : null;
    })
    .then(function (data) {
      if (!data) { status.textContent = 'The people list could not be loaded. Please try again.'; return; }
      people = data.people || [];
      filter.hidden = false;
      filter.addEventListener('input', render);
      render();
    })
    .catch(function () { status.textContent = 'The people list could not be loaded. Please try again.'; });
})();
