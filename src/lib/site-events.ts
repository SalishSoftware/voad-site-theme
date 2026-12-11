// The site's events, read once per build (src/lib/events.mjs): its calendar feed plus Lists > Events.
import { loadEvents, icsAddress } from './events.mjs';
import site from './site';
import { data } from './data';

/** The calendar's .ics address: Calendar address in Site Settings, else the older Google embed address. */
export const calendarFeed = () => icsAddress(site.calendar_ics || site.calendar_embed);

let loading: ReturnType<typeof loadEvents> | undefined;
export const siteEvents = () => (loading ??= loadEvents({ ics: calendarFeed(), typed: data('events').events ?? [], tz: site.timezone }).then((r) => {
  if (r.error) console.warn(`[events] Calendar not read: ${r.error}. The pages show the typed events; the Worker tries again for visitors.`);
  if (r.busy && !r.events.length) console.warn(`[events] The calendar is shared as "free/busy" only, so it shows no events. In Google Calendar: Settings > the calendar > Access permissions > Make available to public: See all event details.`);
  if (r.errors.length) throw new Error(`Events check failed:\n${r.errors.join('\n')}`);
  return r;
}));
