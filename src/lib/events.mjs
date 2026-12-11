// Events for the calendar page and the home page (theme Phase 6.2), from two places:
//   - the state's Google Calendar (or any calendar that publishes an iCal/.ics address): site.json calendar_ics
//   - events typed in the editor: src/data/events.json (Lists > Events), for states without a calendar
// Plain JavaScript shared by the build (Node) and the site's Worker (/api/events refreshes the list
// between publishes), so both read a feed the same way.
import ICAL from 'ical.js';

const DAY = 86400000;

/** Google Calendar's addresses (embed, public .ics, calendar id) all become the public .ics address. */
export function icsAddress(value) {
  const v = String(value ?? '').trim();
  if (!v) return '';
  if (/^webcal:\/\//i.test(v)) return v.replace(/^webcal:/i, 'https:');
  if (/^https?:\/\//i.test(v)) {
    const u = new URL(v);
    if (u.hostname === 'calendar.google.com' && u.pathname.includes('/embed')) {
      const src = u.searchParams.get('src');
      return src ? icsAddress(src) : '';
    }
    return u.href;
  }
  // A bare calendar id (abc@group.calendar.google.com or name@gmail.com), or the embed's base64 form.
  let id = v;
  if (!id.includes('@')) {
    try { const d = atob(id); if (d.includes('@')) id = d; } catch { /* not base64 */ }
  }
  return id.includes('@') ? `https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics` : '';
}

/** Minutes east of UTC for a time zone at a given moment. */
function offsetMinutes(tz, at) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(at).reduce((o, p) => (o[p.type] = p.value, o), {});
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** "2027-01-14" + "10:00" on the wall clock in tz, as a Date. */
function zoned(date, time, tz) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = (time || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - offsetMinutes(tz, new Date(guess)) * 60000;
  t = guess - offsetMinutes(tz, new Date(t)) * 60000; // once more, across a clock change
  return new Date(t);
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{1,2}:\d{2}$/;
const firstLink = (text) => String(text ?? '').match(/https?:\/\/[^\s<>"')]+/)?.[0] ?? '';
const plain = (text) => String(text ?? '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\n{3,}/g, '\n\n').trim();

/**
 * One event as the pages use it. start/end: an ISO time, or "YYYY-MM-DD" for all-day events
 * (end is the last day, not the day after).
 */
function event(o) {
  const details = plain(o.details).slice(0, 800);
  return {
    id: o.id,
    title: String(o.title ?? '').trim() || '(No title)',
    start: o.start,
    end: o.end || o.start,
    all_day: Boolean(o.all_day),
    location: String(o.location ?? '').trim(),
    details,
    link: String(o.link ?? '').trim() || firstLink(o.details),
    source: o.source,
  };
}

const sortKey = (e) => (e.all_day ? `${e.start}T00:00` : e.start);
/** When an event ends, for "is it over yet". */
const endsAt = (e, tz) => (e.all_day ? zoned(e.end, '23:59', tz) : new Date(e.end));

/**
 * Events in an iCal (.ics) feed between from and to, with repeating events written out one by one.
 * Cancelled events, and Google's "Busy" blocks (a calendar shared as free/busy only), are left out;
 * busy counts them so Site tools can say why the list is empty.
 */
export function readIcs(text, { from, to, max = 500 }) {
  const out = [];
  let busy = 0;
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz);
  const masters = new Map(), loose = [];
  for (const ve of root.getAllSubcomponents('vevent')) {
    const ev = new ICAL.Event(ve);
    if (ev.isRecurrenceException()) loose.push(ev);
    else masters.set(ev.uid, ev);
  }
  for (const ex of loose) {
    const m = masters.get(ex.uid);
    if (m) m.relateException(ex);
    else masters.set(`${ex.uid}#${ex.recurrenceId}`, ex);
  }
  const add = (item, start, end, key) => {
    if (String(item.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return;
    if (item.summary === 'Busy' && !item.description && !item.location) { busy++; return; }
    const allDay = start.isDate;
    let s, e;
    if (allDay) {
      s = start.toString().slice(0, 10);
      const last = end ? end.clone() : start.clone();
      if (end && end.compare(start) > 0) last.adjust(-1, 0, 0, 0);
      e = last.toString().slice(0, 10);
    } else {
      s = start.toJSDate().toISOString();
      e = (end ?? start).toJSDate().toISOString();
    }
    const url = item.component.getFirstPropertyValue('url');
    out.push(event({ id: key, title: item.summary, start: s, end: e, all_day: allDay, location: item.location, details: item.description, link: url ? String(url) : '', source: 'calendar' }));
  };
  const fromT = ICAL.Time.fromJSDate(new Date(from.getTime() - DAY), true);
  for (const [key, ev] of masters) {
    if (ev.isRecurring()) {
      const it = ev.iterator();
      for (let next, n = 0; (next = it.next()) && n < 2000; n++) {
        if (next.toJSDate() > to) break;
        if (next.compare(fromT) < 0) continue;
        const d = ev.getOccurrenceDetails(next);
        if (d.endDate && d.endDate.toJSDate() < from) continue;
        add(d.item, d.startDate, d.endDate, `${key}@${next.toString()}`);
      }
    } else if (ev.startDate) {
      if (ev.startDate.toJSDate() > to) continue;
      if ((ev.endDate ?? ev.startDate).toJSDate() < from && !ev.startDate.isDate) continue;
      add(ev, ev.startDate, ev.endDate, key);
    }
  }
  const tz = String(root.getFirstPropertyValue('x-wr-timezone') ?? '');
  return { events: out.filter((e) => endsAt(e, 'UTC') >= new Date(from.getTime() - DAY)).slice(0, max), busy, tz };
}

/** Events typed in the editor (src/data/events.json), as the pages use them. */
export function readTyped(list, tz) {
  const out = [], errors = [];
  (list ?? []).forEach((x, i) => {
    const where = `Lists > Events, event ${i + 1}${x?.title ? ` (“${x.title}”)` : ''}`;
    if (!x?.title) return errors.push(`${where}: needs a title`);
    if (!DATE.test(String(x.date ?? ''))) return errors.push(`${where}: needs a date`);
    if (x.end_date && !DATE.test(x.end_date)) return errors.push(`${where}: the last day isn't a date`);
    for (const k of ['time', 'end_time']) if (x[k] && !TIME.test(x[k])) return errors.push(`${where}: ${k === 'time' ? 'start' : 'end'} time should look like 13:30`);
    const allDay = !x.time;
    const endDate = x.end_date || x.date;
    out.push(event({
      id: `typed-${i}`,
      title: x.title,
      start: allDay ? x.date : zoned(x.date, x.time, tz).toISOString(),
      end: allDay ? endDate : zoned(endDate, x.end_time || x.time, tz).toISOString(),
      all_day: allDay,
      location: x.location,
      details: x.details,
      link: x.link,
      source: 'typed',
    }));
  });
  return { events: out, errors };
}

/** Coming events (and today's), soonest first. */
export function upcoming(events, { tz, now = new Date(), limit = 50 }) {
  return events.filter((e) => endsAt(e, tz) >= now).sort((a, b) => sortKey(a).localeCompare(sortKey(b))).slice(0, limit);
}

/**
 * Feed + typed events, as {events, tz, busy, error, errors}. tz: the site's setting, else the calendar's
 * own, else US Eastern. Never throws for a feed problem: the typed events still show.
 */
export async function loadEvents({ ics, typed, tz, days = 400, now = new Date(), fetcher = fetch }) {
  let feed = [], busy = 0, error = '', feedTz = '';
  const url = icsAddress(ics);
  if (url) {
    try {
      const res = await fetcher(url, { headers: { Accept: 'text/calendar' } });
      if (!res.ok) throw new Error(`the calendar address answered ${res.status}${res.status === 404 ? ' (is the calendar public?)' : ''}`);
      const text = await res.text();
      if (!text.includes('BEGIN:VCALENDAR')) throw new Error('the calendar address did not send a calendar (is the calendar public?)');
      ({ events: feed, busy, tz: feedTz } = readIcs(text, { from: new Date(now.getTime() - DAY), to: new Date(now.getTime() + days * DAY) }));
    } catch (e) {
      error = e.message;
    }
  }
  const zone = validZone(tz) || validZone(feedTz) || 'America/New_York';
  const mine = readTyped(typed, zone);
  return { events: upcoming([...feed, ...mine.events], { tz: zone, now, limit: 200 }), tz: zone, busy, error, errors: mine.errors };
}

const validZone = (tz) => {
  if (!tz) return '';
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch { return ''; }
};
