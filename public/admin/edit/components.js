// Extra blocks for the editor's "+" (insert) menu. Loaded right after sveltia-cms.js.
// "Fold-out section": the editor user fills in a heading and the text, and the editor writes the
// <details><summary> code that the site turns into an accordion (styles: .prose details in
// src/styles/site.css). Typing that code in the normal view doesn't work: the editor escapes it.

// Rough Markdown for the preview pane only (the site itself uses a full Markdown renderer):
// paragraphs, lists, bold, italic and links.
const foldoutPreview = (md) => md.replace(/&/g, '&amp;').replace(/</g, '&lt;').split(/\n{2,}/).map((block) => {
  const inline = (t) => t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|\W)[*_](.+?)[*_](?=\W|$)/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, '<a href="$2">$1</a>')
    .replace(/\\?\n/g, '<br>');
  const lines = block.split('\n');
  return lines.every((l) => /^\s*[-*+]\s/.test(l))
    ? `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*+]\s/, ''))}</li>`).join('')}</ul>`
    : `<p>${inline(block)}</p>`;
}).join('');

CMS.registerEditorComponent({
  id: 'foldout',
  label: 'Fold-out section',
  fields: [
    { name: 'summary', label: 'Heading (always shown)', widget: 'string' },
    // Rich text, so the fold-out has its own toolbar (Bold, Italic, Link, lists).
    { name: 'body', label: 'Text (shown when opened)', widget: 'markdown' },
  ],
  pattern: /^<details>\s*<summary>([\s\S]*?)<\/summary>\s*([\s\S]*?)\s*<\/details>/,
  fromBlock: (m) => ({ summary: m[1].trim(), body: m[2].trim() }),
  toBlock: (d) => `<details>\n<summary>${(d.summary || 'Heading').trim()}</summary>\n\n${(d.body || '').trim()}\n\n</details>`,
  toPreview: (d) => `<details open><summary>${d.summary || ''}</summary>${foldoutPreview(d.body || '')}</details>`,
});

// "Extra space": one blank line's worth of space between paragraphs. Writes &nbsp; on a line of its
// own, which the site turns into an empty paragraph (markdown() in src/lib/content.ts); typing it by
// hand in the normal view doesn't work, because the editor escapes it.
CMS.registerEditorComponent({
  id: 'space',
  label: 'Extra space',
  fields: [],
  pattern: /^&nbsp;?$/m,
  fromBlock: () => ({}),
  toBlock: () => '&nbsp;',
  toPreview: () => '<p>&nbsp;</p>',
});

// "Link in a new tab": a link on a line of its own that opens in a new tab. Writes the address with
// #new-tab on the end, which the site turns into a new-tab link (newTabLinks() in src/lib/content.ts)
// and drops from the address. Links to other websites and PDFs open in a new tab without this; for a
// link inside a sentence, add #new-tab to the end of the address in the normal Link box.
CMS.registerEditorComponent({
  id: 'newtab',
  label: 'Link in a new tab',
  fields: [
    { name: 'text', label: 'Words to click', widget: 'string' },
    { name: 'url', label: 'Address (a page such as /about, or a full https:// address)', widget: 'string' },
  ],
  pattern: /^\[([^\]\n]+)\]\(([^)\s]+?)#new-tab\)$/m,
  fromBlock: (m) => ({ text: m[1], url: m[2] }),
  toBlock: (d) => `[${(d.text || d.url || 'Link').trim()}](${(d.url || '/').trim().replace(/#(new|same)-tab$/i, '')}#new-tab)`,
  toPreview: (d) => `<p><a href="${(d.url || '').replace(/"/g, '&quot;')}">${(d.text || d.url || '').replace(/</g, '&lt;')}</a> ↗</p>`,
});

// "Slideshow": pictures shown one at a time with ‹ › buttons, in page text, intros or map notes.
// Writes a <div class="slides"> holding ordinary Markdown pictures, one per paragraph, so it shows as
// a column of pictures anywhere the slideshow code isn't present. Each picture's Title is its caption
// (in a slideshow it is never a size word). The site builds the slideshow in finishHtml()
// (src/lib/content.ts) and public/js/carousel.js; styles are .slides in src/styles/site.css.
// A picture: ![description](/assets/maps/Photos/x.jpg "caption"); the address may be in <angle brackets>.
// Options on the wrapper: a size class (slides-medium, slides-small; none = full width) and
// data-auto="5" (turns by itself every 5 seconds, with a Pause button; none = waits for the visitor),
// e.g. <div class="slides slides-small" data-auto="5">. Older blocks are a plain <div class="slides">.
const SIZES = ['full', 'medium', 'small'];
const autoSeconds = (n) => Math.min(10, Math.max(3, Math.round(Number(n) || 5)));
const sizeOf = (d) => (SIZES.includes(d.size) ? d.size : 'full');
const SLIDE = /!\[((?:[^\]\\]|\\.)*)\]\(\s*(?:<([^>]+)>|([^)\s]+))(?:\s+"((?:[^"\\]|\\.)*)")?\s*\)/g;
const unescapeMd = (t) => (t || '').replace(/\\(.)/g, '$1');
const oneLine = (t) => (t || '').replace(/\s+/g, ' ').trim();
const slideMd = (s) => {
  const src = (s.src || '').trim();
  const address = /[\s()<>]/.test(src) ? `<${src.replace(/[<>]/g, '')}>` : src;
  const alt = oneLine(s.alt).replace(/([\\[\]])/g, '\\$1');
  const caption = oneLine(s.caption).replace(/(["\\])/g, '\\$1');
  return `![${alt}](${address}${caption ? ` "${caption}"` : ''})`;
};
const escapeHtml = (t) => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

CMS.registerEditorComponent({
  id: 'slideshow',
  label: 'Slideshow',
  icon: 'slideshow',
  fields: [
    {
      name: 'slides',
      label: 'Pictures (shown in this order)',
      label_singular: 'picture',
      widget: 'list',
      summary: '{{fields.alt}}',
      fields: [
        { name: 'src', label: 'Picture', widget: 'image' },
        { name: 'alt', label: 'Description (read aloud to blind visitors; required)', widget: 'string' },
        { name: 'caption', label: 'Caption (optional, shown under the picture)', widget: 'string', required: false },
      ],
    },
    {
      name: 'size',
      label: 'Size',
      widget: 'select',
      options: [
        { label: 'Full text width', value: 'full' },
        { label: 'Medium (about two thirds)', value: 'medium' },
        { label: 'Small (about half)', value: 'small' },
      ],
      default: 'full',
    },
    { name: 'auto', label: 'Turn the pictures by itself (visitors get a Pause button)', widget: 'boolean', default: false },
    {
      name: 'seconds',
      label: 'Seconds per picture, if it turns by itself (3 to 10)',
      widget: 'number',
      value_type: 'int',
      min: 3,
      max: 10,
      default: 5,
      required: false,
    },
  ],
  pattern: /^<div class="slides(?: slides-(medium|small))?"(?: data-auto="(\d+)")?>\s*([\s\S]*?)\s*<\/div>/,
  fromBlock: (m) => ({
    size: m[1] || 'full',
    auto: Boolean(m[2]),
    seconds: m[2] ? autoSeconds(m[2]) : 5,
    slides: [...m[3].matchAll(SLIDE)].map((p) => ({
      alt: unescapeMd(p[1]),
      src: p[2] || p[3],
      caption: unescapeMd(p[4]),
    })),
  }),
  toBlock: (d) => {
    const slides = (d.slides || []).filter((s) => s && s.src);
    const size = sizeOf(d) === 'full' ? '' : ` slides-${sizeOf(d)}`;
    const auto = d.auto ? ` data-auto="${autoSeconds(d.seconds)}"` : '';
    return `<div class="slides${size}"${auto}>\n\n${slides.map((s) => `${slideMd(s)}\n\n`).join('')}</div>`;
  },
  toPreview: (d, getAsset) => {
    const slides = (d.slides || []).filter((s) => s && s.src);
    if (!slides.length) return '<p><i>Slideshow: add pictures</i></p>';
    const url = (src) => {
      const asset = typeof getAsset === 'function' ? getAsset(src) : null;
      return (asset && (asset.url || (typeof asset === 'string' && asset))) || src;
    };
    const items = slides.map((s, i) => `<figure style="flex:0 0 auto;width:160px;margin:0">`
      + `<img src="${escapeHtml(url(s.src))}" alt="${escapeHtml(s.alt)}" style="width:160px;height:110px;object-fit:cover">`
      + `<figcaption style="font-size:12px">${i + 1}. ${escapeHtml(s.caption || s.alt || '(no description)')}</figcaption></figure>`).join('');
    const size = sizeOf(d) === 'full' ? '' : `, ${sizeOf(d)} size`;
    const how = d.auto ? `turns by itself every ${autoSeconds(d.seconds)} seconds` : 'one at a time on the site';
    return `<div><p><b>Slideshow</b>, ${slides.length} picture${slides.length === 1 ? '' : 's'}${size} (${how})</p>`
      + `<div style="display:flex;gap:8px;overflow-x:auto">${items}</div></div>`;
  },
});
