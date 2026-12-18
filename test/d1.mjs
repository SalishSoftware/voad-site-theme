// Enough of Cloudflare D1 for the Worker, in memory. Like the real one, a batch is one transaction.
import { DatabaseSync } from 'node:sqlite';
import { TABLES } from '../worker/members.js';

export function d1() {
  const sql = new DatabaseSync(':memory:');
  const prepare = (text, args = []) => {
    const go = () => {
      const s = sql.prepare(text);
      if (/^\s*select/i.test(text)) return { results: s.all(...args), meta: { changes: 0 } };
      const r = s.run(...args);
      return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    };
    return { bind: (...a) => prepare(text, a), run: async () => go(), all: async () => go(), first: async () => go().results[0] ?? null, go };
  };
  return { prepare, batch: async (list) => {
    sql.exec('BEGIN');
    try { const out = list.map((s) => s.go()); sql.exec('COMMIT'); return out; } catch (e) { sql.exec('ROLLBACK'); throw e; }
  }, sql };
}

/** A database that already holds these members. */
export function withMembers(people) {
  const db = d1();
  for (const s of TABLES) db.sql.exec(s);
  const add = db.sql.prepare("INSERT INTO members (name, org, email, coordinator, listed, status, until, phone, board_only, created, updated) VALUES (?,?,?,?,?,?,?,?,?,'','')");
  for (const p of people) add.run(p.name, p.org ?? '', p.email ?? '', p.coordinator ? 1 : 0, p.listed === false ? 0 : 1, p.status ?? 'active', p.until ?? '', p.phone ?? '', p.board_only ? 1 : 0);
  return db;
}
