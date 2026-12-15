// A specimen of every part a skin styles, written into a built site as /skin-specimen/<page>/index.html, for the skin gallery
// (tools/skin-gallery.mjs). It reuses a built page's head, header and footer, so the skin, level and logos are the site's own;
// only the middle is replaced. The markup copies what the components write (src/components, public/js), with made-up content.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const forms = `
<div class="container prose">
  <h2>Forms</h2>
  <p>The site's own forms (Lists &gt; Forms), the Mailchimp contact form, the Cloudflare Turnstile check, and each state a form passes through.</p>
  <h3>Ready</h3>
  <section class="site-form-wrap"><form class="mc-form site-form" action="#" onsubmit="return false">
    <div class="mc-row"><label>Your name <span aria-hidden="true">*</span><input type="text" value="Pat Rivera"></label><label>Email address <span aria-hidden="true">*</span><input type="email" value="pat@example.org"></label></div>
    <label>Which county are you in?<select><option>Skamania</option><option>King</option></select></label>
    <fieldset class="choices"><legend>How can we help?</legend><label class="choice"><input type="radio" name="x" checked> Join as a member</label><label class="choice"><input type="radio" name="x"> Volunteer</label><label class="choice"><input type="checkbox"> Send me updates</label></fieldset>
    <label>Message<textarea rows="3">We would like to join the call on the 18th.</textarea></label>
    <div class="cf-turnstile"><div style="border:1px solid #777;border-radius:4px;padding:.9rem 1rem;background:#fff;color:#222;font:14px system-ui;display:flex;gap:.6rem;align-items:center"><span aria-hidden="true" style="width:1.3rem;height:1.3rem;border-radius:50%;background:#2e7d32;color:#fff;text-align:center;line-height:1.3rem">&#10003;</span> Success! (Cloudflare Turnstile)</div></div>
    <p class="help">Fields marked * are needed. Your answers go to the people who look after this; we don't share them.</p>
    <button type="submit" class="btn btn-accent">Send</button><p class="form-status" role="status"></p>
  </form></section>
  <h3>Sending</h3>
  <form class="mc-form site-form" onsubmit="return false"><button type="button" class="btn btn-accent is-busy">Sending…</button><p class="form-status"></p></form>
  <h3>Not sent</h3>
  <form class="mc-form site-form" onsubmit="return false"><button type="button" class="btn btn-accent">Send</button><p class="form-status" role="status">Not sent. Please check your connection and try again.</p></form>
  <h3>Sent</h3>
  <div class="form-thanks"><p class="form-thanks-head"><span aria-hidden="true">&#10003;</span> Sent</p><div><p>Thank you. Someone will write back within two working days.</p></div><button type="button" class="form-again">Send another</button></div>
  <h3>Search</h3>
  <form class="search-form" onsubmit="return false"><label for="q">Search this site</label><div class="search-row"><input id="q" type="search" value="shelter"><button class="btn btn-primary" type="submit">Search</button></div></form>
  <p class="search-status">2 results</p>
  <ol class="search-results"><li><a href="#">Situational Awareness</a><p>Open <mark>shelter</mark> locations and hours, updated each morning.</p></li><li><a href="#">Capabilities</a><p>Who can run a <mark>shelter</mark>, feeding site or animal care.</p></li></ol>
</div>`;

const events = `
<div class="container prose">
  <h2>Events calendar</h2>
  <p class="events-zone">Times are Pacific.</p>
  <h3 class="events-month">December 2026</h3>
  <ul class="events">
    <li class="event"><p class="event-date"><span>Dec</span><b>18</b></p><div class="event-body"><h4 class="event-title">Bimonthly membership meeting</h4><p class="event-when">Friday, 10:00 am to 11:30 am</p><p class="event-where">Online and at the state EOC conference room</p><p><a class="event-join" href="#">Join online</a></p><details class="event-details"><summary>Details</summary><p>Agenda is posted a week ahead. Guests are welcome.</p></details><button type="button" class="event-add">Add to my calendar</button></div></li>
    <li class="event"><p class="event-date"><span>Dec</span><b>22</b></p><div class="event-body"><h4 class="event-title">Exercise planning call</h4><p class="event-when">Tuesday, 2:00 pm to 3:00 pm</p><p class="event-where">Online</p><button type="button" class="event-add">Add to my calendar</button></div></li>
  </ul>
  <h3 class="events-month">January 2027</h3>
  <ul class="events"><li class="event"><p class="event-date"><span>Jan</span><b>6</b></p><div class="event-body"><h4 class="event-title">Long-term recovery roundtable</h4><p class="event-when">Wednesday, 9:00 am</p><p class="event-where">Yakima County Courthouse</p></div></li></ul>
  <p class="events-subscribe">Add all events to your calendar: <a href="#">subscribe</a>.</p>
  <h2>News</h2>
  <ul class="news-list"><li><h3><a href="#">Winter storm readiness check-in</a></h3><p><small>Dec 9, 2026</small></p><p>Members share what they have ready before the next storm.</p></li><li><h3><a href="#">New members join in November</a></h3><p><small>Nov 20, 2026</small></p><p>Three groups joined this fall; welcome.</p></li></ul>
</div>`;

const network = `
<div class="container prose">
  <h2>Activation banner</h2>
  <p>The three states Site tools can set: No banner (nothing shows), Monitoring, Activated.</p>
</div>
<div class="activation-banner monitoring"><div class="container"><b>Monitoring: </b>We are watching river levels in the Columbia Gorge. <a href="#">Latest updates</a></div></div>
<div style="height:.75rem"></div>
<div class="activation-banner activated"><div class="container"><b>Activated: </b>Shelters are open in Skamania County. <a href="#">Latest updates</a></div></div>
<div class="container prose">
  <h2>Capabilities</h2>
  <p class="cap-draft">2 of these entries are drafted from the member list and each organization's published services, and <b>not yet confirmed</b> by the organizations. Ask before relying on them.</p>
  <section class="cap-group"><h3>Shelter and feeding</h3><ul class="cap-list">
    <li><strong>Mass care sheltering</strong><span class="cap-reach reach-national">National</span><span class="cap-note">Statewide · 12 trained teams</span><a class="cap-contact" href="#">How to request</a></li>
    <li><strong>Mobile feeding</strong><span class="cap-reach reach-region">Region</span><span class="cap-unconfirmed">Not yet confirmed</span><span class="cap-note">Western counties</span></li>
    <li><strong>Animal care</strong><span class="cap-reach">Local</span><span class="cap-note">Spokane area</span></li></ul></section>
  <h2>Incidents</h2>
  <article class="incident status-active"><p class="incident-tags"><span class="tag-status">Active</span><span>Flood</span><span>Since Dec 12</span></p><h2>Skagit River flooding</h2><p class="incident-area">Skagit County</p><p>Roads are closed and about 200 homes are affected.</p><div class="incident-needs"><b>Help needed:</b> <ul><li>Sheltering</li><li>Volunteer coordination</li></ul></div><p><a href="#">More about this incident</a></p><p class="update-date">Updated Dec 14</p></article>
  <article class="incident exercise status-active"><p class="incident-tags"><span class="tag-exercise">Exercise</span><span class="tag-status">Active</span></p><h2>EXERCISE: Columbia Gorge wildfire</h2><p>This is an exercise, not a real fire.</p></article>
  <article class="incident status-recovery"><p class="incident-tags"><span class="tag-status">Recovery</span></p><h2>Okanogan wildfire recovery</h2><p>Long-term recovery group meets weekly.</p></article>
  <h2>Partners and integrations</h2>
  <aside class="partner-card" data-partner="crisis-cleanup"><p class="partner-by">Provided by <a href="#">Crisis Cleanup</a></p><h3>Request or offer cleanup help</h3><div class="partner-body"><p>Survivors can ask for help clearing debris. Volunteers can claim work orders near them.</p><p><a class="btn btn-primary" href="#">Open Crisis Cleanup</a></p></div><p class="partner-note">Updated every hour. Run by Crisis Cleanup, not by this site.</p></aside>
  <aside class="partner-card" data-partner="211"><p class="partner-by">Provided by <a href="#">211</a></p><h3>Find local services</h3><div class="partner-body"><p>Call or text 211 for food, housing and utility help.</p></div></aside>
  <aside class="partner-card feed-embed" data-partner="oregon-voad"><p class="partner-by">From the network: <a href="#">Oregon VOAD</a></p><h3>2 open incidents next door</h3><div class="partner-body"><ul><li>Hood River wildfire (Exercise)</li><li>Coast storm recovery</li></ul></div><p class="partner-note">Read from their network feed.</p></aside>
  <p class="owner-note">Maintained by National VOAD. Last changed December 1, 2026. <a href="#">National VOAD website</a></p>
</div>`;

const people = `
<div class="container prose">
  <h2>Leadership</h2>
  <ul class="people"><li><strong>Pat Rivera</strong><span class="role">Chair</span><span class="org">Community Aid Network</span><span class="reach"><a class="reveal" href="#"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg><span>pat@example.org</span></a></span></li><li><strong>Sam Ortiz</strong><span class="role">Treasurer</span><span class="term-ended">Term ended</span><span class="org">Hope Recovery</span></li></ul>
  <h2>Members</h2>
  <ul class="member-grid"><li><a href="#">American Red Cross</a></li><li><a href="#">Team Rubicon</a></li><li><a href="#">Salvation Army</a></li></ul>
  <h2>Callouts and facts</h2>
  <p class="callout">A short note that sits in the page text.</p><p class="callout warn">Check with your county before you travel.</p>
  <dl class="facts"><dt>Meets</dt><dd>Every other month</dd><dt>Members</dt><dd>38 organizations</dd></dl>
  <ul class="doc-list"><li><a href="#">2026 October minutes (PDF)</a><span class="meta">Oct 6, 2026</span></li><li><a href="#">By-laws</a><span class="meta">PDF, 220 KB</span></li></ul>
  <p class="btn-row"><a class="btn btn-primary" href="#">Primary</a> <a class="btn btn-accent" href="#">Accent</a> <a class="btn btn-ghost-dark" href="#">Outline</a></p>
</div>`;

const members = `
<div class="container prose">
  <h2>Members only: board packet</h2>
  <p>Pages under /members/ or /internal/ get a band at the top and a plainer, denser frame, so nobody mistakes them for the public site.</p>
  <ul class="doc-list"><li><a href="#">December board packet (PDF)</a><span class="meta">Members only</span></li><li><a href="#">Draft 2027 budget</a><span class="meta">Board only</span></li></ul>
  <div class="card"><h3>Next member call</h3><p>Friday at 10:00 am. The link is in your email.</p></div>
</div>`;

export const SPECIMENS = {
  forms: { title: 'Forms and search', html: forms },
  events: { title: 'Events and news', html: events },
  network: { title: 'Notices, capabilities, incidents, partners', html: network },
  people: { title: 'People, members, buttons', html: people },
  members: { title: 'Members only', html: members, internal: true },
};

/** Write the specimen pages into a built site (dist), borrowing the frame of one of its pages. */
export function writeSpecimens(dist, framePage = 'contact-us/index.html') {
  const frame = readFileSync(join(dist, framePage), 'utf8');
  const start = frame.search(/<main[^>]*>/), end = frame.indexOf('</main>');
  if (start < 0 || end < 0) throw new Error(`no <main> in ${framePage}`);
  const open = frame.slice(start).match(/<main[^>]*>/)[0];
  for (const [id, s] of Object.entries(SPECIMENS)) {
    let head = frame.slice(0, start);
    let page = head;
    if (s.internal) page = page.replace(/data-area="public"/, 'data-area="internal"').replace(/(<body[^>]*>)/, `$1<div class="members-band" role="note"><div class="container">Members only <span>This page is for members, not the public.</span></div></div>`);
    page = page.replace(/<title>[^<]*<\/title>/, `<title>${s.title}</title>`);
    const body = `${open}<div class="page-header"><div class="container"><h1>${s.title}</h1></div></div>${s.html}`;
    const dir = join(dist, 'skin-specimen', id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), page + body + frame.slice(end));
  }
}
