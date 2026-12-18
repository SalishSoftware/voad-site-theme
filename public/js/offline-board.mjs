// The help requests board offline (docs/offline-board.md; voad({ offline: { board: true } })): a trimmed, read-only copy of
// the board kept on the member's own device, for the field with no signal. Shared by the board (public/js/help-requests.js
// saves it), the copy page (/offline/help-requests/, public/js/offline-board-page.mjs) and the tests (src/lib/help-requests.mjs).
// No imports, so the browser loads it as it is.
//
// The copy is made only from what the Worker already sent this person, field by field (nothing is copied by default), so it
// can never hold more than they could see online, and it never holds a family's contact.

/** A copy older than this is deleted when it is next opened (public/sw.js reads the same number from its settings). */
export const KEEP_DAYS = 7;
export const DB_NAME = 'voad-board';
const STORE = 'copies';
const DAY = 86_400_000;

const text = (s, n = 2000) => String(s ?? '').slice(0, n);
const num = (v) => { const n = Math.floor(Number(v)); return n > 0 ? n : 0; };

/**
 * What may be saved on the device from one load of the board (what /api/members/help-requests answered).
 * Kept: each open or claimed request's kind, summary, place, size, urgency, status, who claimed it and when, its details,
 * and, only for requests this person's organization claimed or reported, the agency's organization, phone and email.
 * Never kept: the family's contact, any other request's agency, claim notes, who claimed it by name or email, the edit
 * form's fields, handled and withdrawn requests.
 */
export function offlineCopy(board, now = Date.now()) {
  const requests = (Array.isArray(board?.requests) ? board.requests : [])
    .filter((n) => n && (n.status === 'open' || n.status === 'claimed'))
    .map((n) => {
      const mine = n.mine === true, ours = n.ours === true;
      const a = (mine || ours) && n.agency && typeof n.agency === 'object' ? n.agency : null;
      return {
        id: num(n.id), incident: text(n.incident, 80), kind: text(n.kind, 40), kind_label: text(n.kind_label, 80),
        summary: text(n.summary, 200), area: text(n.area, 250), county: text(n.county, 80),
        households: num(n.households), people: num(n.people), urgent: n.urgent === true, status: n.status,
        claimed_org: n.status === 'claimed' ? text(n.claimed_org, 160) : '', claimed_at: n.status === 'claimed' ? text(n.claimed_at, 40) : '',
        created: text(n.created, 40), details: text(n.details, 2000), mine, ours,
        ...(a ? { agency: { org: text(a.org, 160), phone: text(a.phone, 40), email: text(a.email, 200) } } : {}),
      };
    });
  return {
    v: 1,
    at: new Date(now).toISOString(),
    org: text(board?.me?.org, 160),
    name: text(board?.me?.name, 120),
    exercise: board?.mode === 'exercise',
    incidents: (Array.isArray(board?.incidents) ? board.incidents : []).map((i) => ({ id: text(i?.id, 80), name: text(i?.name, 200) })),
    requests,
  };
}

/** Is a copy still within its 7 days? (A date in the future, from a wrong clock, counts as not.) */
export function fresh(copy, now = Date.now(), days = KEEP_DAYS) {
  const at = Date.parse(copy?.at);
  return Number.isFinite(at) && at > now - days * DAY && at <= now + 5 * 60_000;
}

// ---- on the device (IndexedDB, never the service worker's caches) ---------------------------------------------------
function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function run(db, mode, work) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode), out = work(t.objectStore(STORE));
    t.oncomplete = () => resolve(out?.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

/** Save this person's copy. key: the Worker's hashed key for the person (board.me.key). Any other person's copy goes first. */
export async function saveCopy(key, board, now = Date.now()) {
  if (!key) return;
  const db = await open();
  try { await run(db, 'readwrite', (s) => { s.clear(); return s.put(offlineCopy(board, now), String(key)); }); } finally { db.close(); }
}

/** The copy on this device, or null. One past its 7 days is deleted here. */
export async function readCopy(now = Date.now()) {
  const db = await open();
  try {
    const [copy] = (await run(db, 'readonly', (s) => s.getAll())) ?? [];
    if (!copy) return null;
    if (fresh(copy, now)) return copy;
    await run(db, 'readwrite', (s) => s.clear());
    return null;
  } finally { db.close(); }
}

/** Remove every copy (sign-out, refused by the Worker). */
export function dropCopies() {
  return new Promise((resolve) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = r.onerror = r.onblocked = () => resolve();
  });
}
