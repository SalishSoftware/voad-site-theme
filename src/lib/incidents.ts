// Each incident has its own page under the page that lists them: /incidents/<id>/.
import { getCollection } from 'astro:content';
import { data } from './data';
import { chaptersFor } from './red-cross.mjs';
import { incidents } from './network.mjs';

const pathOf = (p: { id: string; data: { path?: string } }) => (p.data.path ?? p.id.replace(/^own\//, '')).replace(/^\/+|\/+$/g, '');
const pageShowing = async (show: string) => (await getCollection('pages')).find((p) => p.data.show === show);

/** The address (no slashes) of the page that lists incidents, '' if the site has none. */
export async function incidentsPage() {
  const page = await pageShowing('incidents');
  return page ? pathOf(page) : '';
}

/** The member list's address, '' if none. */
export async function membersPage() {
  const page = await pageShowing('members');
  return page ? `/${pathOf(page)}/` : '';
}

export const allIncidents = () =>
  incidents(data('incidents'), { closed: true, redCross: (counties: string[], exercise: boolean) => chaptersFor(__VOAD_STATE__, counties, { exercise }) });
