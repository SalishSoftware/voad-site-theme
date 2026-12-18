# Help requests board offline: design (built in 0.42.0)

Design pass, 18 Dec 2026 (John: read-only last copy without family contacts, a clear offline notice, no queued
claims). Builds on Offline copies (0.34.0, README "Offline copies"). Built in 0.42.0 (README "Help requests board
offline"); the notes at the end say where the build differs from this design.

## The problem
During an outage a member opens the board and gets a network error: the service worker never keeps anything under
`/members/` (privacy on shared devices). The person who most needs the board offline is someone whose organization has
already claimed requests and is now out in the field with no signal.

## What a member gets
1. **Online, nothing changes,** except that each time the board loads, a trimmed copy is saved on the device (below).
2. **Offline, on the board page** (`/members/help-requests/` cannot load): the offline page the service worker already
   serves lists "Help requests: your last copy, saved Dec 18, 7:52 AM" when a copy exists. It links to
   `/offline/help-requests/`, a public page with no data in it. The data comes only from the device's storage.
3. **That page** shows the last copy read-only: the same tabs (Claimed by us first, then Open, Reported by us), the
   county map's counts, and the grey bar: "You're offline. This is your last copy of the board from Dec 18, 7:52 AM.
   Requests may have been claimed or handled since. Claims, releases and changes need a connection."
4. **No buttons** that change anything. There is no claim queue: two organizations could claim the same request while
   offline, and the second would learn that only after driving out.
5. **Back online,** the page says "You're back online. Open the live board" and links to it. It does not reload by
   itself (someone may be reading).

## What the copy keeps (and leaves out)
Built in `public/js/help-requests.js` from what the Worker already sent this person (so it can never show more than
they could see online), by one function `offlineCopy(board)` in `src/lib/help-requests.mjs` so tests can pin it:

| Kept | Left out |
|---|---|
| kind, summary, area, county, households, people, urgent, status, claimed_org, claimed/handled dates, mine, ours | `contact` (the family's name, phone, email, address): never |
| For requests **our organization claimed or reported**: the agency's organization and its phone/email (a caseworker or the county EOC, who puts you in touch with the family) | `agency` on every other request |
| The person's organization name, when the copy was made, and `details` (John, 18 Dec) | `claim_note`, `claimed_name`, `claimed_email`, the edit form's fields |

Handled and withdrawn requests are dropped too: they are not needed in the field.

## Where it lives, and how it goes away
- **IndexedDB** on the site's origin, one record keyed by the person's email (hashed, so the key does not name them).
  Not the service worker's Cache Storage, so "Off switch removes every copy" stays simple and separate.
- **Deleted** when: the person signs out; someone else signs in on the device (any other key is removed first);
  the copy is over **7 days** old (checked on open, offline page included); the board loads online and the person is no
  longer a member; the site turns the option off (the service worker's off switch also clears this store).
- **The incident's level** changes nothing here: family contacts are left out at every level, Open included.

## Switch
`voad({ offline: { board: true } })`, off by default even where `offline: true`, so each site decides. The page
`/offline/help-requests/` is added to the kept pages only when it is on. README section and Site tools Help text say
in plain words what stays on the device and for how long.

## Checks to build with it
- Unit (test/help-requests.test.mjs): `offlineCopy` never returns `contact` or a stranger's `agency`, at every level and
  for coordinators too; `details` is kept (decision 3 below).
- `tools/offline-check.mjs`: with `board: true`, load a fake board, go offline, the offline page links the copy, the copy
  page shows no family data and no buttons; sign-out removes it; a copy dated 8 days ago is deleted on open.
- axe on the copy page, light and dark.

## Decided (John, 18 Dec 2026)
1. Keep the agency's phone/email for requests our organization claimed or reported: yes.
2. A copy lasts 7 days: yes.
3. **Keep `details`** (John overrode the recommendation to leave it out). So `details` moves to the Kept column above;
   the Site tools Help text must say the copy includes each request's details.

## As built (0.42.0)
- `offlineCopy()` lives in `public/js/offline-board.mjs` (the browser loads it as it is); `src/lib/help-requests.mjs`
  re-exports it for the tests.
- The board's answer had no email, so the Worker now sends `me.key`, a hash of the email; the copy is filed under it.
- The agency's contact person's name is left out too: only the organization, phone and email are kept, as the table says.
- "No longer a member": the copy goes when the board refuses the person (401 or 403).
- With the option on, the service worker passes members page loads straight to the network (never kept), so that offline
  they get the offline page instead of the browser's error.
