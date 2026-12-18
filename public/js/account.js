// The account button at the upper right (ROADMAP 1.30). Signed out it is the plain "Sign in" link in the page. The page is
// the same file for everyone, so the Worker leaves a readable cookie beside the real (HttpOnly) sign-in: voad_editor=1 or
// voad_member=1. It only says "ask who this is". The Worker answers with the name only to a real sign-in, and every link
// below is checked again where it leads.
(function () {
  var box = document.querySelector('.mh-account');
  if (!box) return;
  var has = function (name) { return new RegExp('(?:^|; )' + name + '=1(?:;|$)').test(document.cookie); };
  var editor = has('voad_editor'), member = has('voad_member');
  if (!editor && !member) return;

  function ask(url) {
    return fetch(url, { credentials: 'same-origin', redirect: 'manual', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }
  (editor ? ask('/admin/account.json') : Promise.resolve(null)).then(function (ed) {
    if (ed && ed.ok) return show(ed, true);
    if (member) ask('/api/members/me').then(function (me) { if (me && me.ok) show(me, me.via === 'editor'); });
  });

  function el(tag, props, parent) {
    var e = document.createElement(tag);
    for (var k in props) e[k] = props[k];
    if (parent) parent.appendChild(e);
    return e;
  }
  function initials(name) {
    var words = String(name).replace(/\(.*?\)/g, '').split(/[\s@._-]+/).filter(Boolean);
    return ((words[0] || '?').charAt(0) + (words.length > 1 ? words[words.length - 1].charAt(0) : '')).toUpperCase();
  }
  function show(who, isEditor) {
    var members = box.dataset.members === 'on';
    var name = who.name || who.email || 'Signed in';
    var acct = el('details', { className: 'mh-acct' });
    var summary = el('summary', { title: 'Your account' }, acct);
    el('span', { textContent: initials(name) }, summary).setAttribute('aria-hidden', 'true');
    el('span', { className: 'visually-hidden', textContent: 'Your account: ' + name }, summary);
    var pop = el('div', { className: 'm-pop' }, acct);
    var head = el('p', { className: 'm-whoami' }, pop);
    el('b', { textContent: name }, head);
    head.appendChild(document.createTextNode(who.role || (isEditor ? 'Editor' : 'Member')));
    var link = function (label, href) { return el('a', { textContent: label, href: href }, pop); };
    if (isEditor) {
      var edit = box.dataset.edit ? JSON.parse(box.dataset.edit)[0] : null;
      if (edit) link(edit.label, edit.href || '/admin/edit/#' + encodeURI(edit.to));
      link('Site tools', '/admin/');
    }
    if (members) {
      link('Members area', '/members/');
      if (box.dataset.helpRequests === 'on') link('Help requests', '/members/help-requests/');
    }
    // Only a POST signs out. It ends both kinds of sign-in, and forgets the editor's saved GitHub sign-in on this browser.
    var form = el('form', { method: 'post', action: isEditor ? '/admin/logout' : '/api/members/logout' }, pop);
    el('button', { type: 'submit', textContent: 'Sign out' }, form);
    form.addEventListener('submit', function (e) {
      ['sveltia-cms.user', 'decap-cms-user', 'netlify-cms-user'].forEach(function (key) {
        try { localStorage.removeItem(key); } catch (e) { console.warn('Sign out: could not remove', key, e); }
      });
      // The help requests board's offline copy (public/js/offline-board.mjs): deleted before the page leaves, which needs
      // no connection. Signing out goes on after at most 1.5 seconds whatever happens.
      if (!window.indexedDB) return;
      e.preventDefault();
      var go = function () { if (go) { go = null; form.submit(); } };
      try {
        var r = indexedDB.deleteDatabase('voad-board');
        r.onsuccess = r.onblocked = go;
        r.onerror = function () { console.warn('Sign out: could not remove the board copy', r.error); go(); };
      } catch (err) { console.warn('Sign out: could not remove the board copy', err); go(); }
      setTimeout(function () { if (go) go(); }, 1500);
    });
    box.textContent = '';
    box.appendChild(acct);
  }
})();
