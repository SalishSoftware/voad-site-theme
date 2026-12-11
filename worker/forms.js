// The site's own forms (contact, join a committee, worksite...): a page shows one, a visitor sends it,
// and this keeps the answer in D1 and emails it to the form's addresses.
//
// The forms themselves are content: src/data/forms.json in the state's repo (edited under Lists > Forms).
// The build writes them, with their private "send to" addresses, to /admin/forms-settings.json, which
// only the Worker and signed-in site keepers can read.
//
// wrangler.jsonc, per site:
//   d1_databases FORMS_DB      where answers are kept (the table is made on first use)
//   send_email   EMAIL         Cloudflare Email Service; vars FORMS_FROM (an address on an onboarded domain)
//   vars FORMS_PREVIEW_TO      while a site is a preview: every form's email goes here instead, its
//                              subject saying who it would have gone to (so a preview never mails a state)
//   ratelimits   FORMS_LIMIT   optional; otherwise 5 a minute per visitor, counted in memory
//   secret       TURNSTILE_SECRET  with voad({ turnstile: '<sitekey>' }): answers need a passed Turnstile check
//
// Spam: a hidden field people never fill, a Turnstile check, a minimum time on the page, and limits on
// links. Doubtful answers are still kept (marked spam, shown on the Form answers page) but not emailed.

const SETTINGS = '/admin/forms-settings.json';
const MAX_FIELD = 5000;
const MIN_SECONDS = 3;
const seen = new Map();

/** A field's key in the answer: its label, lower-case, words joined by underscores. */
export const fieldKey = (label) => String(label ?? '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s-]+/g, '_').slice(0, 60) || 'field';

async function formSettings(request, env) {
  const res = await env.ASSETS.fetch(new Request(new URL(SETTINGS, request.url)));
  if (!res.ok) return [];
  return (await res.json().catch(() => ({}))).forms ?? [];
}

async function allowed(env, key) {
  if (env.FORMS_LIMIT?.limit) return (await env.FORMS_LIMIT.limit({ key })).success;
  const now = Date.now(), list = (seen.get(key) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  seen.set(key, list);
  if (seen.size > 5000) seen.clear();
  return list.length <= 5;
}

async function turnstileOk(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return { ok: true, skipped: true };
  if (!token) return { ok: false };
  const body = new FormData();
  body.append('secret', env.TURNSTILE_SECRET);
  body.append('response', token);
  if (ip) body.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body }).catch(() => null);
  const out = res ? await res.json().catch(() => ({})) : {};
  return { ok: Boolean(out.success), hostname: out.hostname };
}

const addresses = (s) => String(s ?? '').split(/[\s,;]+/).map((a) => a.trim().toLowerCase()).filter((a) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a));
const links = (s) => (String(s).match(/https?:\/\/|www\.|\[url|<a\s/gi) ?? []).length;

async function db(env) {
  if (!env.FORMS_DB) return null;
  await env.FORMS_DB.prepare(`CREATE TABLE IF NOT EXISTS answers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, form TEXT NOT NULL, title TEXT, created TEXT NOT NULL,
    answers TEXT NOT NULL, reply_to TEXT, spam INTEGER NOT NULL DEFAULT 0, spam_reason TEXT,
    mailed_to TEXT, mail_error TEXT, page TEXT, country TEXT)`).run();
  return env.FORMS_DB;
}

/** POST /api/forms/<id>: check, keep and email one answer. */
export async function receiveForm(request, env, { siteName }) {
  const url = new URL(request.url);
  const id = decodeURIComponent(url.pathname.slice('/api/forms/'.length)).replace(/\/$/, '');
  const wantsJson = (request.headers.get('Accept') ?? '').includes('application/json');
  const page = (() => { try { const r = new URL(request.headers.get('Referer') ?? ''); return r.host === url.host ? r.pathname : '/'; } catch { return '/'; } })();
  const answer = (status, ok, message) => wantsJson
    ? Response.json({ ok, message }, { status })
    : ok
      ? new Response(null, { status: 303, headers: { Location: `${page}?sent=${encodeURIComponent(id)}#form-${encodeURIComponent(id)}` } })
      : new Response(`${message}\n\nPlease go back and try again.`, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

  if (request.method !== 'POST') return answer(405, false, 'Forms are sent with the Send button.');
  const form = (await formSettings(request, env)).find((f) => f.id === id);
  if (!form) return answer(404, false, 'This form is no longer on the site.');
  const ip = request.headers.get('CF-Connecting-IP') ?? '';
  if (!(await allowed(env, `form:${ip}`))) return answer(429, false, 'Too many forms sent from here in a minute. Please wait a minute and try again.');

  const data = await request.formData().catch(() => null);
  if (!data) return answer(400, false, 'The form could not be read.');

  const reasons = [];
  if (String(data.get('website_url') ?? '').trim()) reasons.push('hidden field filled');
  const started = Number(data.get('_started'));
  if (started && Date.now() - started < MIN_SECONDS * 1000) reasons.push('sent in under 3 seconds');
  const check = await turnstileOk(env, data.get('cf-turnstile-response'), ip);
  if (!check.ok) return answer(400, false, 'The “not a robot” check didn’t pass. Please wait for it to finish, then send again.');

  // The answers, in the form's order, under each field's label.
  const answers = [];
  const missing = [];
  let replyTo = '';
  for (const f of form.fields ?? []) {
    const key = f.key ?? fieldKey(f.label);
    const raw = f.type === 'checkboxes' ? data.getAll(key).map(String) : [String(data.get(key) ?? '')];
    const allowedValues = Array.isArray(f.options) && f.options.length && ['select', 'radio', 'checkboxes'].includes(f.type) ? new Set(f.options.map(String)) : null;
    const values = raw.map((v) => v.replace(/\r\n/g, '\n').trim().slice(0, MAX_FIELD)).filter((v) => v && (!allowedValues || allowedValues.has(v)));
    const value = values.join(f.type === 'checkboxes' ? '; ' : '');
    if (f.required && !value) missing.push(f.label);
    if (f.type === 'email' && value) {
      if (!addresses(value).length) return answer(400, false, `“${f.label}” needs a whole email address.`);
      replyTo ||= addresses(value)[0];
    }
    if (f.type !== 'textarea' && links(value)) reasons.push(`link in ${f.label}`);
    if (links(value) > 2) reasons.push(`${links(value)} links in ${f.label}`);
    answers.push({ label: f.label, value });
  }
  if (missing.length) return answer(400, false, `Please fill in: ${missing.join(', ')}.`);

  const spam = reasons.length > 0;
  const now = new Date().toISOString();
  const preview = addresses(env.FORMS_PREVIEW_TO);
  const real = addresses(form.send_to);
  const to = preview.length ? preview : real;
  let mailError = '';
  let mailedTo = '';
  if (!spam && to.length) {
    if (!env.EMAIL?.send || !env.FORMS_FROM) mailError = 'EMAIL binding or FORMS_FROM missing';
    else {
      const text = answers.map((a) => `${a.label}:\n${a.value || '(blank)'}`).join('\n\n');
      const note = preview.length ? `\n\n---\nPreview site: on the live site this would go to ${real.join(', ') || '(no address set)'}.` : '';
      try {
        await env.EMAIL.send({
          from: { email: env.FORMS_FROM, name: `${siteName} website` },
          to: to.slice(0, 50),
          ...(replyTo ? { replyTo } : {}),
          subject: `${preview.length ? '[Preview] ' : ''}${form.subject || form.title || 'Website form'}`,
          text: `Sent with the “${form.title || id}” form on ${url.host}${page}, ${now.slice(0, 16).replace('T', ' ')} UTC.\n${replyTo ? 'Reply to this email to answer the sender.\n' : ''}\n${text}${note}\n\nAll answers: ${url.origin}/admin/forms/`,
        });
        mailedTo = to.join(', ');
      } catch (e) {
        mailError = String(e?.message ?? e).slice(0, 300);
        console.error('Form email failed', e);
      }
    }
  }

  const store = await db(env).catch((e) => { console.error('Forms D1', e); return null; });
  if (store) {
    await store.prepare('INSERT INTO answers (form, title, created, answers, reply_to, spam, spam_reason, mailed_to, mail_error, page, country) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, form.title ?? id, now, JSON.stringify(answers), replyTo, spam ? 1 : 0, reasons.join('; '), mailedTo, mailError, page, request.cf?.country ?? '')
      .run().catch((e) => console.error('Forms D1 insert', e));
  }
  if (!store && !mailedTo) {
    if (spam) return answer(200, true, form.thanks || 'Thank you. Your message was sent.');
    return answer(503, false, 'Sorry, the form could not be sent just now. Please email us instead.');
  }
  // Spam gets the same thanks, so senders learn nothing from it.
  return answer(200, true, form.thanks || 'Thank you. Your message was sent.');
}

/** GET /admin/forms/answers.json (signed-in site keepers only): the newest answers. */
export async function listAnswers(request, env) {
  const store = await db(env).catch(() => null);
  if (!store) return Response.json({ connected: false, answers: [] });
  const url = new URL(request.url);
  const spam = url.searchParams.get('spam') === '1' ? 1 : 0;
  const { results } = await store.prepare('SELECT id, form, title, created, answers, reply_to, spam, spam_reason, mailed_to, mail_error, page FROM answers WHERE spam = ? ORDER BY id DESC LIMIT 500').bind(spam).all();
  const counts = await store.prepare('SELECT spam, COUNT(*) AS n FROM answers GROUP BY spam').all();
  return Response.json({
    connected: true,
    counts: Object.fromEntries((counts.results ?? []).map((r) => [r.spam ? 'spam' : 'kept', r.n])),
    answers: (results ?? []).map((r) => ({ ...r, answers: JSON.parse(r.answers) })),
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
