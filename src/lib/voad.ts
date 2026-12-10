// Helpers for the shared VOAD lists (members, leadership, minutes, downloads), kept in src/data/*.json
// and edited under "Lists" in the editor.
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export interface Doc { label: string; href: string; found: boolean; meta: string; note?: string }

/**
 * A document entry. It links only when its file is in public/ (or is on another site), so the
 * "Copy not yet recovered" note turns into a link as soon as the file is added.
 */
export function doc(label: string, file?: string | null, note?: string | null): Doc {
  const href = (file ?? '').trim();
  const outside = /^https?:\/\//i.test(href);
  let found = outside;
  let meta = '';
  if (href && !outside) {
    const path = join(process.cwd(), 'public', decodeURI(href.split(/[?#]/)[0]));
    if (existsSync(path)) {
      found = true;
      const ext = href.split('.').pop()!.toUpperCase();
      meta = `${ext}, ${Math.max(1, Math.round(statSync(path).size / 1024))} KB`;
    }
  }
  return { label, href, found, meta, note: note ?? undefined };
}

/** "2025-04" -> "April 2025" */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m ? `${MONTHS[m - 1]} ${y}` : String(y);
}

export interface Meeting { month: string; note?: string | null; file?: string | null }

/** Meetings grouped by year, newest year and month first. */
export function meetingsByYear(meetings: Meeting[]) {
  const sorted = [...meetings].filter((m) => /^\d{4}(-\d{2})?/.test(String(m.month ?? ''))).sort((a, b) => String(b.month).localeCompare(String(a.month)));
  const years = new Map<string, Doc[]>();
  for (const m of sorted) {
    const month = String(m.month).slice(0, 7);
    const year = month.slice(0, 4);
    const label = `${monthLabel(month)}${m.note ? ` (${m.note})` : ''}`;
    if (!years.has(year)) years.set(year, []);
    years.get(year)!.push(doc(label, m.file));
  }
  return [...years].map(([year, items]) => ({ year, items }));
}
