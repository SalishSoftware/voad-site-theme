// Events lists (theme EventList.astro): swap in the latest list from the Worker, then give each event
// an "Add to my calendar" button that downloads it as an .ics file.
(() => {
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (iso) => iso.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const ymd = (s) => s.replace(/-/g, '');
  const nextDay = (s) => { const d = new Date(`${s}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`; };
  const text = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const fold = (line) => line.match(/.{1,73}/g).join('\r\n ');
  const ics = (e) => {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${location.host}//events//EN`, 'BEGIN:VEVENT',
      `UID:${Date.now()}-${Math.random().toString(36).slice(2)}@${location.host}`,
      `DTSTAMP:${stamp(new Date().toISOString())}`,
      e.a ? `DTSTART;VALUE=DATE:${ymd(e.s)}` : `DTSTART:${stamp(e.s)}`,
      e.a ? `DTEND;VALUE=DATE:${nextDay(e.e)}` : `DTEND:${stamp(e.e)}`,
      `SUMMARY:${text(e.t)}`];
    if (e.l) lines.push(`LOCATION:${text(e.l)}`);
    const desc = [e.d, e.u, `${location.origin}${location.pathname}`].filter(Boolean).join('\n\n');
    lines.push(`DESCRIPTION:${text(desc)}`, 'END:VEVENT', 'END:VCALENDAR');
    return lines.map(fold).join('\r\n') + '\r\n';
  };
  const addButtons = (root) => {
    for (const li of root.querySelectorAll('li.event[data-event]')) {
      if (li.querySelector('.event-add')) continue;
      let e;
      try { e = JSON.parse(li.dataset.event); } catch { continue; }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'event-add';
      b.textContent = 'Add to my calendar';
      b.setAttribute('aria-label', `Add “${e.t}” to my calendar`);
      b.addEventListener('click', () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([ics(e)], { type: 'text/calendar' }));
        a.download = `${e.t.replace(/[^\w -]+/g, '').trim().slice(0, 60) || 'event'}.ics`;
        document.body.append(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      });
      li.querySelector('.event-body')?.append(b);
    }
  };
  for (const wrap of document.querySelectorAll('.events-wrap')) {
    const list = wrap.querySelector('.events-list');
    addButtons(list);
    if (wrap.dataset.eventsLive === undefined) continue; // static files only: nothing answers /api/events
    const q = new URLSearchParams({ level: wrap.dataset.eventsLevel || 'h2' });
    if (wrap.dataset.eventsCount) q.set('count', wrap.dataset.eventsCount);
    fetch(`/api/events?${q}`, { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((out) => {
        if (!out?.html || out.html === list.innerHTML) return;
        list.innerHTML = out.html;
        addButtons(list);
      })
      .catch(() => {});
  }
})();
