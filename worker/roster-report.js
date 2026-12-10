// Roster v1 (ADR-0026): the quarterly access report. The Worker's cron trigger emails it to every admin in
// EDITORS and to REPORT_TO (the platform operator); `voad-roster report` prints the same text.
// EDITORS entries: { email, name, role?, until? (YYYY-MM-DD: rights end after this day), admin? }.

const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

/** The report as plain text. `list` is the EDITORS list; `on` is today (YYYY-MM-DD). */
export function reportText({ siteName, host, list, on = new Date().toISOString().slice(0, 10), contact }) {
  const soon = addDays(on, 90);
  const lines = [`Who can change the ${siteName} website${host ? ` (${host})` : ''}, as of ${on}:`, ''];
  for (const e of list) {
    const state = e.until && e.until < on ? `term lapsed ${e.until}, no access now` : e.until ? `until ${e.until}${e.until < soon ? ' (soon: renew the term or remove them)' : ''}` : 'no end date set';
    lines.push(`- ${e.name}${e.role ? `, ${e.role}` : ''} <${e.email}>: ${e.admin ? 'admin' : 'editor'}, ${state}`);
  }
  if (!list.length) lines.push('- Nobody.');
  lines.push('',
    'Is anyone missing, or listed who should not be? Change the Leadership list in the editor (Lists > Leadership)' + (contact ? `, or write to ${contact}.` : '.'),
    'Access ends by itself 60 days after a term ends, unless the term is renewed in the Leadership list.',
    '', `You get this because you are an admin of ${host || 'the site'}. It comes every three months.`);
  return lines.join('\n');
}

/** Cron trigger: email the report to the admins and to REPORT_TO. */
export async function sendReport(env, editorsList) {
  const siteName = env.SITE_NAME ?? 'State VOAD';
  const host = env.SITE_HOST ?? '';
  const to = new Map(editorsList.filter((e) => e.admin).map((e) => [e.email, e.name]));
  for (const a of String(env.REPORT_TO ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) if (!to.has(a)) to.set(a, a);
  if (!to.size) return console.log('Access report: no admins and no REPORT_TO, nothing sent');
  if (!env.EMAIL?.send || !env.SIGNIN_FROM) return console.error('Access report: the EMAIL binding or SIGNIN_FROM is missing');
  const text = reportText({ siteName, host, list: editorsList, contact: env.REPORT_TO?.split(',')[0]?.trim() });
  for (const [email, name] of to) {
    try {
      await env.EMAIL.send({ from: { email: env.SIGNIN_FROM, name: siteName }, to: { email, name }, subject: `${siteName} website: who has access (quarterly check)`, text });
    } catch (e) {
      console.error(`Access report: sending to ${email} failed`, e);
    }
  }
  console.log(`Access report sent to ${to.size}`);
}
