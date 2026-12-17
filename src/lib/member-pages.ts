// Member pages (ROADMAP 2.15): one small public page per member organization without a website of its own,
// at /<member list page>/<file name>/, or /organizations/<file name>/ on a site with no member list page.
import { getCollection, type CollectionEntry } from 'astro:content';
import { membersPage } from './incidents';

export type MemberPage = CollectionEntry<'member_pages'>;

/** The address the pages sit under, without slashes. */
export async function memberPagesBase() {
  return (await membersPage()).replace(/^\/+|\/+$/g, '') || 'organizations';
}

/** Every page that isn't hidden, A to Z, each with its address. */
export async function memberPages(): Promise<(MemberPage & { href: string; path: string })[]> {
  const base = await memberPagesBase();
  return (await getCollection('member_pages'))
    .filter((p) => !p.data.hidden)
    .sort((a, b) => a.data.name.localeCompare(b.data.name))
    .map((p) => ({ ...p, path: `${base}/${p.id}`, href: `/${base}/${p.id}/` }));
}

/** Names compared loosely, so "St. Mark's Church" in the member list finds "St Marks Church". */
export const sameName = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
