import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// The editor can write null or leave a field out, so optional text accepts both.
const text = z.string().nullish();
// Sveltia saves a blank optional dropdown as '' rather than leaving it out; treat that as not set.
const choice = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), z.enum(values).nullish());

// A bare 2026 or 2026-03-01 in the front matter parses as a number or Date; keep it as typed.
const looseText = z.preprocess(
  (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'number' ? String(v) : v),
  text,
);

const button = z.object({ label: z.string(), link: z.string() });
const buttons = z.array(button).nullish();

// A card: text only (the 4 Cs), with an icon (home page), or with a photo (How to Help).
const card = z.object({
  heading: z.string(),
  text,
  icon: choice(['partnership', 'diversity', 'peace'] as const),
  image: text,
  image_alt: text,
  link_label: text,
  link: text,
});

// Home page parts. Each is optional, so a VOAD that doesn't want one leaves it empty.
const hero = z.object({ eyebrow: text, heading: z.string(), text, image: text, image_alt: text, buttons }).nullish();
const intro = z.object({ eyebrow: text, heading: text, text, image: text, image_alt: text, button_label: text, button_link: text }).nullish();
const principles = z.object({ heading: text, items: z.array(z.object({ heading: z.string(), text })).nullish() }).nullish();
const band = z.object({ heading: text, text, buttons }).nullish();

// What a page shows after its text: one of the site's lists, or a form.
export const SHOWS = ['members', 'local_groups', 'leadership', 'minutes', 'downloads', 'calendar', 'updates', 'news', 'capabilities', 'incidents', 'network', 'states', 'state_directory', 'network_events', 'exercise', 'member_directory', 'contact_directory', 'public_contacts', 'member_documents', 'help_requests', 'needs_board', 'contact_form', 'membership_form'] as const;

const pageSchema = z.object({
    title: z.string(),
    // Your own pages: the web address without slashes. Fixed pages: the file name is the address.
    path: z.string().optional(),
    heading: text,
    lede: text,
    description: text,
    show: choice(SHOWS),
    // One of the site's own forms (src/data/forms.json), by its id, shown after the list.
    form: text,
    // Big tables: the page text uses the full width instead of the reading column.
    wide: z.boolean().nullish(),
    after: text,
    cards_eyebrow: text,
    cards_heading: text,
    cards: z.array(card).nullish(),
    links: z.array(button).nullish(),
    hero,
    intro,
    principles,
    band,
    // Home page: how many of the newest news posts to show (0 or empty: none), under this heading.
    news_heading: text,
    news_count: z.number().int().nullish(),
    events_heading: text,
    events_count: z.number().int().nullish(),
});

const pages = defineCollection({
  loader: glob({ pattern: ['*.md', 'own/*.md'], base: './src/content/pages' }),
  schema: pageSchema,
});

// National VOAD's shared pages (ADR-0005), fetched into .cache/national at build by tools/national.mjs. Same fields
// as a page, plus order (National's own menu order); the state can hide them but never edit them.
const national = defineCollection({
  loader: glob({ pattern: '*.md', base: './.cache/national/pages' }),
  schema: pageSchema.extend({ order: z.number().nullish() }),
});

// FYSA (situational awareness) updates, newest first.
const updates = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/updates' }),
  schema: z.object({
    title: z.string(),
    date: looseText,
    date_label: text,
    hidden: z.boolean().nullish(),
  }),
});

// News posts: each has its own page at /<file name>/ (the old WordPress post address), listed newest first
// on any page set to show "news".
const posts = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    date: looseText,
    excerpt: text,
    hidden: z.boolean().nullish(),
    // Built at its own address but left off the news lists, the search and the sitemap.
    unlisted: z.boolean().nullish(),
  }),
});

// A small public page for a member organization that has no website of its own (ROADMAP 2.15), at
// /<member list page>/<file name>/. The member list links to it by name. Public information only: never
// contacts from the members area. example: a made-up sample, marked as one on the page and in the list.
const member_pages = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/member-pages' }),
  schema: z.object({
    name: z.string(),
    example: z.boolean().nullish(),
    byline: text,
    area: text,
    logo: text,
    can: z.array(z.string()).nullish(),
    help: text,
    phone: text,
    email: text,
    website: text,
    address: text,
    hidden: z.boolean().nullish(),
    unlisted: z.boolean().nullish(),
  }),
});

export const collections = { pages, updates, posts, national, member_pages };
