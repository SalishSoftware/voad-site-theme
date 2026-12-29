// "Edit this page" (public/js/edit-page.js): where each public page is edited, as addresses inside the editor
// (Sveltia's #/collections/<collection>/entries/<file name>). Collection and file names are those in public/admin/config.yml.
import site from './site';

/** `to` is an address inside the editor; `href` is a Site tools page instead. */
export interface EditLink { label: string; to?: string; href?: string }
const entry = (collection: string, name: string) => `/collections/${collection}/entries/${name}`;

// What a page shows after its text lives in a list, not in the page, so the button offers that too.
const LISTS: Record<string, EditLink> = {
  members: { label: 'Edit the member list', to: entry('lists', 'members') },
  local_groups: { label: 'Edit the local groups', to: entry('lists', 'local_groups') },
  leadership: { label: 'Edit the leadership list', to: entry('lists', 'leadership') },
  minutes: { label: 'Edit the meeting minutes', to: entry('lists', 'minutes') },
  downloads: { label: 'Edit the downloads', to: entry('lists', 'downloads') },
  calendar: { label: 'Edit the events list', to: entry('lists', 'events') },
  capabilities: { label: 'Edit the capabilities', to: entry('lists', 'capabilities') },
  incidents: { label: 'Edit the incidents', to: entry('lists', 'incidents') },
  member_directory: { label: 'Edit the members area people', href: '/admin/members/' },
  contact_directory: { label: 'Edit the emergency contacts', href: '/admin/contacts/' },
  public_contacts: { label: 'Edit the emergency contacts', href: '/admin/contacts/' },
  member_documents: { label: 'Edit the members area documents', to: entry('lists', 'member_documents') },
  updates: { label: 'Edit the FYSA updates', to: '/collections/updates' },
  news: { label: 'Edit the news posts', to: '/collections/posts' },
};

/** A page's editor links, from its source file (src/content/...). None for National's shared pages, which a state can't edit. */
export function editLinks(filePath: string | undefined, data: { show?: string | null; form?: string | null } = {}): EditLink[] {
  const m = /(?:^|\/)src\/content\/(pages\/own|pages|posts)\/([^/]+)\.md$/.exec((filePath ?? '').replaceAll('\\', '/'));
  if (!m) return [];
  const post = m[1] === 'posts';
  const links: EditLink[] = [{ label: post ? 'Edit this post' : 'Edit this page', to: entry(post ? 'posts' : m[1] === 'pages' ? 'fixed_pages' : 'pages', m[2]) }];
  // With a calendar feed, the events come from that calendar, so the typed list would be the wrong place to send people.
  const fed = data.show === 'calendar' && (site.calendar_ics || site.calendar_embed);
  if (data.show && LISTS[data.show] && !fed) links.push(LISTS[data.show]);
  if (data.form) links.push({ label: 'Edit the form', to: entry('lists', 'forms') });
  return links;
}
