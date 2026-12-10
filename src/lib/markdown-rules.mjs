// Markdown rules for text written in the editor (page text and map notes, rendered by Astro's
// Sätteri processor; see markdown.processor in astro.config.mjs). The same rules apply to intros
// and map boxes in markdown() in src/lib/content.ts.
//  1. A single line break stays a line break (Shift+Enter in the editor), like a trailing backslash.
//  2. A paragraph holding only &nbsp; becomes an empty paragraph (extra space), also when typed
//     without the ';' or escaped by the editor (\&nbsp; or &amp;nbsp;), so it never shows as text.
const SPACE = /^\s*(?:&nbsp;?| )\s*$/i;

export const editorRules = {
  name: 'editor-rules',
  paragraph(node, ctx) {
    const kids = node.children ?? [];
    if (kids.length && kids.every((c) => c.type === 'text') && SPACE.test(kids.map((c) => c.value).join(''))) {
      ctx.replaceNode(node, { type: 'paragraph', children: [{ type: 'text', value: ' ' }] });
    }
  },
  text(node, ctx) {
    if (!node.value.includes('\n')) return;
    const parts = node.value.split('\n');
    ctx.replaceNode(node, parts.flatMap((value, i) => (i ? [{ type: 'break' }, { type: 'text', value }] : [{ type: 'text', value }])));
  },
};
