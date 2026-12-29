# Security: sign-in, access and data

How a site built on `@voad/site-theme` decides who may do what, what it keeps, and what to do when something goes wrong. It is for whoever looks after a VOAD site: the webmaster, and a VOAD's own admins. Code references are to this repo. Last reviewed 2026-12-17 (theme 0.37.0).

## Who can do what

| Who | How they get in | What they can do |
|---|---|---|
| Visitors | Nobody signs them in | Read public pages; send the site's forms |
| Members | Emailed code (members area) | Read `/members/` pages and documents and the member directory. Nothing under `/admin` |
| "Help requests only" members | Emailed code | The help requests board only |
| Editors | Emailed code or passkey | Everything members can, plus Site tools and the editor. Saves become commits on the site's GitHub repo |
| Admins (editors marked `"admin": true`) | Same as editors | Also: everyone's passkeys and the sign-in record (Site tools > Your sign-in), the quarterly access report |

Who is an editor comes from one place: the `EDITORS` list in the site's `wrangler.jsonc`, written by the build from the Leadership list (`src/data/leadership.json`, ADR-0026). An entry with an `until` date stops working the day after, even before the next publish. Members are kept in the site's database and changed on Site tools > Members.

**Removing someone works at once.** Every request checks the person against `EDITORS` (editors) or the members table (members). Their old sessions and passkeys stop working on their next click, even though nothing is "revoked".

## Signing in

### Emailed code (everyone)

`worker/email-signin.js`. The person types their address. If it is on the list, a 6-digit code goes from `SIGNIN_FROM` (for voad.net sites, `sign-in@voad.net`) and works for **10 minutes**. If it isn't on the list, the page gives exactly the same answer and sends nothing, so the page never says who is an editor or a member.

- Codes are not stored. The page gets a signed "challenge" (HMAC-SHA-256 with `SESSION_SECRET`) that only the right code for that address and time can match.
- Member codes and editor codes are signed differently, so one can never stand in for the other.
- Rate limits (Cloudflare rate limiting, `SIGNIN_LIMIT`, 5 a minute): code requests per IP address and per email address, and tries per address. Passkey sign-in requests share the same limiter, per IP address. Without the binding, a smaller in-memory limit per Worker instance applies (3 code requests per address).
- The code protects as well as the person's email account does. Anyone who can read their email can sign in as them, which is why editors and admins are offered passkeys.

### Passkeys (editors and admins; optional)

`worker/passkeys.js`, `public/js/passkey.js` (ROADMAP 1.34, theme 0.37.0). A passkey is a key pair on the editor's own device (Windows Hello, Face ID, a fingerprint, an Android or iPhone, or a security key). The site keeps only the **public** half, in its database, so a copy of the database can't sign anyone in. Passkeys can't be phished: the browser only uses them on the site they were made for.

- **Turned on** wherever the emailed-code sign-in is used and the site has a database (`FORMS_DB`): WA today. NC and us.voad.net still sign editors in through Cloudflare Access, so they get passkeys when they move to the emailed code. The Worker var `PASSKEYS = "off"` turns them off.
- **Signing in:** "Sign in with a passkey" on the sign-in page, or pick a passkey from the list under the email box. Both show only in a browser that has added or used a passkey on this site (remembered in that browser), so nobody is offered a passkey they don't have. Elsewhere a small "Have a passkey? Sign in with it" link covers passkeys kept on a phone or in a password manager. If the site doesn't know a passkey, the browser forgets it. A passkey request the person walked away from (moving on to the emailed code) never shows an error later. The browser asks for the device's PIN, face or fingerprint (user verification is **required**), then signs a one-time challenge from the site. Challenges last 5 minutes and work once. The sign-in counter is checked, so a cloned key is refused.
- **Adding one:** after signing in with a code, an editor is offered "Add a passkey?" once (with "Not now", remembered for 30 days in that browser), or can add one on Site tools > Your sign-in. Adding needs a sign-in **less than 30 minutes old**, so someone who finds a computer still signed in can't add their own passkey. Up to 10 per person.
- **Email notices:** the owner gets an email whenever a passkey is added or removed, including by an admin.
- **Optional for now** (John, 2026-12-17). The code still works for everyone. A later setting can require passkeys for admins or for all editors (`PLAN-passkeys.md`). Sessions already record how the person signed in, so that won't sign anyone out. When it comes, the members sign-in path, which also signs editors in as editors, must follow the same rule.
- **The address a passkey belongs to** is the host of the sign-in page (e.g. `wa.voad.net`). A passkey made there doesn't work on `wavoad.org`. At WA's move to wavoad.org, editors add a new one (Q-SV-103).
- **Members** keep the emailed code only (Q-SV-105). The members sign-in page shows "Editors: sign in with a passkey" for editors who use it.

### Sessions

A good code or passkey gives a cookie (`HttpOnly`, `Secure`, `SameSite=Lax`), signed with `SESSION_SECRET` and stored nowhere else:

| Cookie | Lasts | Opens |
|---|---|---|
| `admin_session` (editors) | 14 days, or the Worker var `EDITOR_SESSION_DAYS` (1 to 30; wavoad.org: 30) | Site tools, the editor, and the members area |
| `member_session` (members) | 30 days | The members area only |

The editor (Sveltia) gets the same editor session as a token for its calls to `/api/github/*`. Editor sessions (`v2`) record how the person signed in (`code` or `passkey`) and when. Older `v1` sessions still work until they expire, but they never count as a recent sign-in.

The readable cookies `voad_editor` and `voad_member` only tell the public pages to show the account button and "Edit this page". They hold no name and open nothing.

**Signing out** is a POST from the Sign out button. It clears both cookies in that browser. It doesn't end the session on other devices (there is nothing stored to end). To end every session at once, see "Sign everyone out" below.

### Cloudflare Access (older sites)

Before the emailed code, `/admin` was guarded by Cloudflare Access (Worker vars `ACCESS_TEAM`, `ACCESS_AUD`), and the Worker still checks Access's signed token where those are set. wa.voad.net stopped using it on 2026-12-10. It still guards wa-old.voad.net/admin and parts of us.voad.net. That is why Zero Trust > Users shows nobody for wa.voad.net: those users never pass through Access.

## The sign-in record

`signin_log` in the site's database, shown to admins on Site tools > Your sign-in.

- **What:** each editor sign-in (time, email, emailed code or passkey, country from Cloudflare) and each passkey added or removed. No IP addresses and no device details beyond the name the editor gives a passkey.
- **Who it covers:** editors. Members who sign in only to the members area are **not** recorded, until the VOAD agrees (Q-SV-104).
- **How long:** 90 days, then deleted automatically.
- **Who sees it:** admins only.

The quarterly access report (cron, `worker/roster-report.js`) separately emails each admin the list of who can edit and when each term ends.

## What the Worker protects, and how

- **Everything under `/admin`** goes through the Worker's gate (`worker/index.js`, `adminGate`). Nothing there is served without a session, except the look-only pages a site opens on purpose (`worker/look.js`, a list of what is open, so a new page starts closed).
- **Everything under `/members/`** goes through `memberGate`. The check reads the decoded, tidied path, so `%6Dembers`, `//members` and `/Members` can't get round it. If the database can't be reached, nobody gets in.
- **Changes need the site's own pages.** Every POST to Site tools data (members, passkeys, the activation banner, versions) must carry the site's own `Origin`, so another site can't make a signed-in person's browser change anything.
- **Strict headers on every Worker answer** (`lockDown`): a Content Security Policy that runs nothing, `frame-ancestors 'none'`, `nosniff`, `no-referrer`, HSTS, and a Permissions Policy with no camera, microphone, location, payment or USB. The sign-in page allows only its own scripts, by nonce.
- **GitHub:** the editor never holds a GitHub token. The Worker gets a GitHub App token limited to the one repo and to the contents it needs (write for saves, read for the status page), and each commit says who made it (`Edited by <name> <email>`).
- **Forms:** a hidden field, a Turnstile check where set up, a minimum time on the page, limits on links, and a rate limit. Doubtful answers are kept but marked spam and not emailed (`worker/forms.js`).

## What is stored where

| Data | Where | Who can see it |
|---|---|---|
| Pages, settings, the editor list | The site's GitHub repo | Its collaborators; the public site shows the pages |
| Emergency contacts | The site's D1 database (`FORMS_DB`) on Cloudflare | Signed-in members; the public only for entries an editor marked public, without the after-hours line, person, cell phone or notes (`worker/contacts.js`) |
| Members (names, contacts), the help requests board, form answers, passkeys (public halves), the sign-in record | The site's D1 database (`FORMS_DB`) on Cloudflare | Editors on Site tools; admins for passkeys and the record |
| Secrets (`SESSION_SECRET`, the GitHub App key, `TURNSTILE_SECRET`) | Worker secrets on Cloudflare, never in a repo | Nobody can read them back, not even in the dashboard |
| Backups of repos and databases | `D:\archives\_VOAD-backups` (weekly, with a restore test) | The webmaster |

## When something goes wrong

- **An editor lost a device:** an admin opens Site tools > Your sign-in and presses **Remove all passkeys** for them. They sign in with an emailed code and can add a new passkey. They get an email saying so.
- **Someone must lose access now:** take them off the Leadership list (editors) or end them on Site tools > Members (members). That takes effect on their next click once the site is published (editors) or at once (members). For an emergency with an editor, the webmaster can also edit `EDITORS` in the Cloudflare dashboard (Worker > Settings > Variables), which takes effect in seconds. The next publish writes the roster's list back, so fix the roster too.
- **Sign everyone out:** change the `SESSION_SECRET` secret (`npx wrangler secret put SESSION_SECRET`, any new long random string). Every editor and member session and every code in flight stops working. Passkeys keep working, since they don't depend on it.
- **An email account was taken over:** remove that person's passkeys, take them off the list until it is sorted, and sign everyone out if they were an admin.
- **A passkey email arrives that the person didn't expect:** remove the passkey on Site tools > Your sign-in at once, check the sign-in record, and sign everyone out.
- **A bad release:** see "Undoing a bad release" in the README. A rollback changes files and Worker code, not the database.

## Reporting a problem

`/.well-known/security.txt` on every site points to `webmaster@voad.net`.

## Checks

- `npm test`: the Worker tests, including `test/passkeys.test.mjs`. It covers adding, signing in, replayed answers, another site's origin, missing user verification, challenges of the wrong kind, a lapsed or removed editor, other people's passkeys, admin-only actions and cross-site requests.
- `node tools/passkey-check.mjs`: the real Worker under `wrangler dev` and real Chrome with a virtual authenticator. It adds a passkey, signs out, signs in with it, reads the record and removes the passkey. Run it after changing anything in sign-in.
