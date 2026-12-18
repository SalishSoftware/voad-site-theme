// News posts (src/content/posts), newest first, with what the lists and post pages need.
import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'posts'>;

/** "2026-10-06" -> "October 6, 2026" (anything else is shown as typed). */
export function longDate(date?: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!m) return date ?? '';
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/** The first sentence-length run of plain text in a post, for the list when it has no summary. */
function firstText(body: string, n = 180): string {
  const text = body
    .replace(/^#+ .*$/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_`>#|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length <= n ? text : text.slice(0, n - 1).replace(/\s+\S*$/, '') + '…';
}

export async function getPosts() {
  return (await getCollection('posts', (p) => !p.data.hidden && !p.data.unlisted))
    .sort((a, b) => String(b.data.date ?? '').localeCompare(String(a.data.date ?? '')))
    .map((p) => ({ id: p.id, href: `/${p.id}/`, title: p.data.title, date: p.data.date ?? '', dateLabel: longDate(p.data.date), excerpt: p.data.excerpt || firstText(p.body ?? ''), post: p }));
}

/** The address of the first page set to show a list (news, calendar...), else fallback. */
export async function showPage(show: string, fallback = ''): Promise<string> {
  const page = (await getCollection('pages')).find((p) => p.data.show === show);
  return page ? `/${(page.data.path ?? page.id.replace(/^own\//, '')).replace(/^\/+|\/+$/g, '')}/` : fallback;
}

/** Where "All news" goes: the first page set to show news, else /news/. */
export const newsPage = () => showPage('news', '/news/');
