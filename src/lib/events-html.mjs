// The events list as HTML, shared by the build (EventList.astro) and the Worker (/api/events), so the
// list a visitor first sees and the fresher one the page swaps in look the same.

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (tz, opts) => new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts });
const day = (iso) => new Date(`${iso}T12:00:00Z`);

/** "Pacific Time" for America/Los_Angeles. */
export function zoneName(tz) {
  try {
    return fmt(tz, { timeZoneName: 'longGeneric' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value ?? tz;
  } catch { return tz; }
}

/** The local calendar date ("2027-02-02") an event starts on, in tz. */
const startDate = (e, tz) => (e.all_day ? e.start : fmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(e.start)).replace(/(\d+)\/(\d+)\/(\d+)/, '$3-$1-$2'));

/** "Tue, Feb 2, 10:00 – 11:30 AM" in the site's time zone. */
export function when(e, tz) {
  const utc = { timeZone: 'UTC' };
  if (e.all_day) {
    const d = (iso, o) => fmt('UTC', { ...o, ...utc }).format(day(iso));
    if (e.end === e.start) return `${d(e.start, { weekday: 'short', month: 'short', day: 'numeric' })}, all day`;
    const sameMonth = e.start.slice(0, 7) === e.end.slice(0, 7);
    return `${d(e.start, { weekday: 'short', month: 'short', day: 'numeric' })} – ${d(e.end, sameMonth ? { weekday: 'short', day: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' })}`;
  }
  const s = new Date(e.start), en = new Date(e.end);
  const date = fmt(tz, { weekday: 'short', month: 'short', day: 'numeric' });
  const time = fmt(tz, { hour: 'numeric', minute: '2-digit' });
  const sameDay = startDate(e, tz) === startDate({ ...e, start: e.end }, tz);
  if (+en <= +s) return `${date.format(s)}, ${time.format(s)}`;
  if (sameDay) {
    const [a, b] = [time.format(s), time.format(en)];
    const ampm = (t) => t.slice(-2);
    return `${date.format(s)}, ${ampm(a) === ampm(b) ? a.slice(0, -3) : a} – ${b}`;
  }
  return `${date.format(s)}, ${time.format(s)} – ${date.format(en)}, ${time.format(en)}`;
}

const isUrl = (s) => /^https?:\/\/\S+$/i.test(s);
const linkify = (text) => esc(text).replace(/https?:\/\/[^\s<>"')]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u.length > 60 ? `${u.slice(0, 57)}…` : u}</a>`);

/** An online meeting address (Zoom, Teams, Meet...) gets a Join button; a street address a map link. */
function place(loc) {
  if (!loc) return '';
  const url = loc.match(/https?:\/\/[^\s<>"')]+/)?.[0];
  if (url) {
    const rest = loc.replace(url, '').replace(/^[\s:,-]+|[\s:,-]+$/g, '').replace(/^(zoom|teams|google meet|meet|online)$/i, '');
    return `<p class="event-where"><a class="event-join" href="${esc(url)}" target="_blank" rel="noopener">Join online</a>${rest ? ` <span>${esc(rest)}</span>` : ''}</p>`;
  }
  if (/^(online|virtual|zoom|teams|tbd|tba)$/i.test(loc.trim())) return `<p class="event-where">${esc(loc)}</p>`;
  return `<p class="event-where"><a href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(loc)}" target="_blank" rel="noopener">${esc(loc)}</a></p>`;
}

/**
 * @param {object[]} events upcoming events (src/lib/events.mjs)
 * @param {object} o
 * @param {string} o.tz      the site's time zone
 * @param {number} [o.count] show at most this many (home page); no month headings then
 * @param {'h2'|'h3'} [o.level] heading level of the month headings (with count: of the event titles)
 * @param {string} [o.empty] text when there are none
 */
export function eventsHtml(events, { tz, count, level = 'h2', empty = 'No events coming up. Check back soon.' }) {
  const list = events.slice(0, count || 60);
  if (!list.length) return `<p class="events-empty">${esc(empty)}</p>`;
  const sub = count ? level : level === 'h2' ? 'h3' : 'h4';
  let html = '', month = '';
  for (const e of list) {
    const d = startDate(e, tz);
    const m = fmt('UTC', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(day(d));
    if (!count && m !== month) {
      if (month) html += '</ol>';
      html += `<${level} class="events-month">${esc(m)}</${level}><ol class="events">`;
      month = m;
    } else if (!html) html += '<ol class="events">';
    const badge = fmt('UTC', { month: 'short', timeZone: 'UTC' }).format(day(d));
    const data = esc(JSON.stringify({ t: e.title, s: e.start, e: e.end, a: e.all_day, l: e.location, d: e.details, u: e.link }));
    html += `<li class="event" data-event="${data}">`
      + `<p class="event-date" aria-hidden="true"><span>${badge}</span><b>${Number(d.slice(8))}</b></p>`
      + `<div class="event-body"><${sub} class="event-title">${e.link && !isUrl(e.location) ? `<a href="${esc(e.link)}" target="_blank" rel="noopener">${esc(e.title)}</a>` : esc(e.title)}</${sub}>`
      + `<p class="event-when">${esc(when(e, tz))}</p>`
      + place(e.location)
      + (e.details ? (e.details.length > 160
        ? `<details class="event-details"><summary>More</summary><p>${linkify(e.details).replace(/\n/g, '<br>')}</p></details>`
        : `<p class="event-details">${linkify(e.details).replace(/\n/g, '<br>')}</p>`) : '')
      + '</div></li>';
  }
  return `${html}</ol>`;
}
