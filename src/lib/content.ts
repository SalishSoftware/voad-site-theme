// Shared page helpers.
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';
import { marked } from 'marked';
import site from './site';

const files = import.meta.glob<{ default: ImageMetadata }>(
  // Every picture under src/assets, in any folder the editor makes; pictures are found by file name.
  '/src/assets/**/*.{jpg,jpeg,png,webp,JPG,JPEG,PNG,WEBP}',
  { eager: true },
);

const byName = new Map(
  Object.entries(files).map(([path, mod]) => [path.split('/').pop()!.toLowerCase(), mod.default]),
);

/** Finds an uploaded image by file name, whatever folder prefix the editor stored. */
export function findImage(path?: string | null): ImageMetadata | undefined {
  return path ? byName.get(path.split('/').pop()!.toLowerCase()) : undefined;
}

/** "360-647-8750" -> "tel:+13606478750" */
export const telHref = (phone: string) => `tel:+1${phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')}`;

/** Replaces {{phone}}-style placeholders with values from Site Settings (any text setting). */
export function fill(text: string): string {
  const values = site as unknown as Record<string, unknown>;
  const swap = (m: string, k: string) => (typeof values[k] === 'string' ? (values[k] as string) : m);
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, swap).replace(/%7B%7B(\w+)%7D%7D/g, swap);
}

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? '';

const LAYOUT_WORDS = ['small', 'medium', 'half', 'left', 'right', 'center'];

/**
 * An image's title sets its size and place: "small", "medium", "half", "left", "right", "center",
 * or a width in pixels such as "400", in any combination ("small right"). Other titles stay as titles.
 */
function imageLayout(title: string): string {
  const words = title.toLowerCase().split(/[\s,]+/).filter(Boolean);
  const known = (w: string) => LAYOUT_WORDS.includes(w) || /^\d{2,4}(px)?$/.test(w);
  if (!words.length || !words.every(known)) return title ? ` title="${title}"` : '';
  const classes = words.filter((w) => LAYOUT_WORDS.includes(w)).map((w) => `img-${w}`);
  const px = words.find((w) => /^\d/.test(w));
  return `${classes.length ? ` class="${classes.join(' ')}"` : ''}${px ? ` style="width:${parseInt(px, 10)}px"` : ''}`;
}

/**
 * Slideshow blocks (editor Insert > Slideshow, public/admin/edit/components.js). The Markdown is
 * <div class="slides"> with one picture per paragraph; each picture's title is its caption, never a
 * size word. This turns the block into a strip of <figure>s that public/js/carousel.js makes into a
 * cross-fade with buttons. Anything other than pictures inside the block is dropped.
 * Options on the wrapper, carried to the <section>: a size class (slides-medium, slides-small) and
 * data-auto="5" (turns by itself every 5 seconds, 3 to 10, with a Pause button).
 */
export const SLIDES_MARK = 'data-slideshow';
function slideshows(html: string): string {
  return html.replace(/<div class="slides(?: slides-(medium|small))?"(?: data-auto="(\d+)")?>([\s\S]*?)<\/div>/g, (_m, size: string | undefined, auto: string | undefined, inner: string) => {
    const pictures = inner.match(/<img [^>]*>/g) ?? [];
    if (!pictures.length) return '';
    const figures = pictures.map((tag) => {
      const caption = attr(tag, 'title');
      const img = tag.replace(/\stitle="[^"]*"/, '');
      return `<figure class="slide">${img}${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;
    });
    const label = `Slideshow, ${pictures.length} picture${pictures.length === 1 ? '' : 's'}`;
    const cls = `slides${size ? ` slides-${size}` : ''}`;
    const seconds = auto ? ` data-auto="${Math.min(10, Math.max(3, parseInt(auto, 10)))}"` : '';
    return `<section class="${cls}" ${SLIDES_MARK}${seconds} aria-label="${label}"><div class="slides-track" tabindex="0">${figures.join('')}</div></section>`;
  });
}

/** Does this finished HTML hold a slideshow (so the page needs /js/carousel.js)? */
export const hasSlides = (...html: (string | undefined | null)[]) => html.some((h) => h?.includes(SLIDES_MARK));

/** Finishes rendered Markdown: settings values, slideshows, optimized images, and button links. */
export async function finishHtml(html: string): Promise<string> {
  let out = slideshows(fill(html)).replace(
    /<p>\s*<strong>\s*(<a [^>]*>)([\s\S]*?)<\/a>\s*<\/strong>\s*<\/p>/g,
    (_m, open, label) => `<p class="btn-row">${open.replace('<a ', '<a class="btn btn-primary" ')}${label}</a></p>`,
  );
  for (const tag of new Set(out.match(/<img [^>]*>/g) ?? [])) {
    const source = findImage(attr(tag, 'src'));
    if (!source) {
      // A picture that isn't in src/assets (National's shared files, an outside address): size words still apply.
      const title = attr(tag, 'title');
      if (title) out = out.replaceAll(tag, tag.replace(/\stitle="[^"]*"/, imageLayout(title)));
      continue;
    }
    const img = await getImage({
      src: source,
      widths: [480, 800, 1200, 1600].filter((w) => w <= source.width),
      sizes: '(min-width: 860px) 820px, calc(100vw - 32px)',
      format: 'webp',
    });
    const alt = attr(tag, 'alt');
    const size = `width="${img.attributes.width}" height="${img.attributes.height}"`;
    out = out.replaceAll(
      tag,
      `<img src="${img.src}" srcset="${img.srcSet.attribute}" sizes="${img.attributes.sizes}" ${size} alt="${alt}"${imageLayout(attr(tag, 'title'))} loading="lazy" decoding="async">`,
    );
  }
  return protectContacts(newTabLinks(out));
}

// New-tab links (14 Nov 2026). Outside websites and PDFs open in a new tab; any other link
// does too when its address ends in #new-tab (the editor's Insert > "Link in a new tab" writes that),
// and #same-tab keeps an outside link or PDF in this tab. Screen readers hear "opens in a new tab"
// (WCAG G201). rel is noopener only, so linked sites still see visits came from this site.
const OWN_HOSTS = new RegExp(`^(?:www\\.)?(?:${(site.hosts as string[]).map((h) => h.replace(/\./g, '\\.')).join('|')})$`, 'i');
const TAB_TAG = /#(new|same)-tab$/i;
export const NEW_TAB_NOTE = ' (opens in a new tab)';

/** Should this address open in a new tab? Ignores a #new-tab or #same-tab marker (see tabHref). */
export function opensNewTab(href?: string | null): boolean {
  if (!href) return false;
  const tag = href.match(TAB_TAG)?.[1]?.toLowerCase();
  if (tag) return tag === 'new';
  if (/\.pdf(?:[?#]|$)/i.test(href)) return true;
  const outside = href.match(/^(?:https?:)?\/\/([^/:?#]+)/i);
  return !!outside && !OWN_HOSTS.test(outside[1]);
}

/** The address without its #new-tab or #same-tab marker. */
export const tabHref = (href: string) => href.replace(TAB_TAG, '');

/** target/rel for a link in a template: {...tabAttrs(href)}. */
export const tabAttrs = (href?: string | null) =>
  opensNewTab(href) ? { target: '_blank', rel: 'noopener' } : {};

function newTabLinks(html: string): string {
  return html.replace(/<a ([^>]*)>([\s\S]*?)<\/a>/g, (whole, attrs: string, label: string) => {
    const href = attrs.match(/\bhref="([^"]*)"/)?.[1];
    if (!href || /\btarget=/.test(attrs)) return whole;
    const clean = attrs.replace(`href="${href}"`, `href="${tabHref(href)}"`);
    // #same-tab on an outside link: target="_self", so the last pass (tools/new-tab.mjs) leaves it alone.
    if (!opensNewTab(href)) return `<a ${clean}${/#same-tab$/i.test(href) ? ' target="_self"' : ''}>${label}</a>`;
    return `<a ${clean} target="_blank" rel="noopener">${label}<span class="visually-hidden">${NEW_TAB_NOTE}</span></a>`;
  });
}

export async function markdown(text?: string | null): Promise<string> {
  if (!text) return '';
  // Extra space: a line holding only &nbsp; (also typed without the ';', or escaped by the editor as
  // \&nbsp; or &amp;nbsp;) becomes a blank paragraph, so it never shows as text.
  const spaced = text.replace(/^[ \t]*\\?&(?:amp;)?nbsp;?[ \t]*$/gim, '&nbsp;');
  // breaks: a single line break is kept as a line break, so Shift+Enter in the editor's normal view
  // works without Markdown mode or a trailing backslash (which also still works).
  return finishHtml(await marked.parse(spaced, { breaks: true }));
}

/** Hides a value from scrapers: reversed, then base64. The page script in Base.astro turns it back into a link. */
export const encodeContact = (value: string) => Buffer.from([...value].reverse().join(''), 'utf8').toString('base64');

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE = /(?<![\w-])(?:\+?1[-. ]?)?\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}(?![\w-])/;

function protectedLink(kind: 'email' | 'phone', value: string): string {
  const shown = kind === 'email'
    ? value.replace('@', ' [at] ').replace(/\.(?=[^.]+$)/, ' [dot] ')
    : 'phone number hidden from spam robots';
  return `<span class="protect" data-kind="${kind}" data-k="${encodeContact(value)}">${shown}</span>`;
}

/**
 * Replaces every email address in finished HTML, in links and plain text alike. Phone numbers stay
 * plain and tappable on a business site; set hide_phones in Site Settings to hide them too.
 */
export function protectContacts(html: string): string {
  const phones = (site as { hide_phones?: boolean }).hide_phones === true;
  // Links first: <a href="mailto:..."> or <a href="tel:...">, whatever their label.
  const links = phones ? /<a [^>]*href="(mailto|tel):([^"]+)"[^>]*>[\s\S]*?<\/a>/gi : /<a [^>]*href="(mailto):([^"]+)"[^>]*>[\s\S]*?<\/a>/gi;
  let out = html.replace(links, (_m, scheme, target) =>
    protectedLink(scheme.toLowerCase() === 'mailto' ? 'email' : 'phone', decodeURIComponent(target.split('?')[0])));
  // Then plain text, skipping anything inside a tag's attributes.
  const pattern = new RegExp(phones ? `${EMAIL.source}|${PHONE.source}` : EMAIL.source, 'g');
  let inLink = false;
  out = out.split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith('<')) {
      if (/^<a[\s>]/i.test(part)) inLink = true;
      else if (/^<\/a>/i.test(part)) inLink = false;
      return part;
    }
    let done = part.replace(pattern, (match) => protectedLink(EMAIL.test(match) ? 'email' : 'phone', match));
    // Phone numbers left showing become tap-to-call links (not inside another link).
    if (!phones && !inLink) done = done.replace(new RegExp(PHONE.source, 'g'), (n) => `<a href="${telHref(n)}">${n}</a>`);
    return done;
  }).join('');
  return out;
}
