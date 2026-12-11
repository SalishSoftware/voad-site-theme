// Run by index.mjs before every build and dev start. Stops when the editor settings and the site
// disagree, because then edits would be lost quietly:
//  - admin/config.yml (the site's own copy in public/, or the theme's) must parse, or the editor won't open;
//  - every field the editor saves on a page must be one the site reads (src/collections.ts here),
//    or the site drops that value without a word.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const COLLECTIONS = fileURLToPath(new URL('../src/collections.ts', import.meta.url));

/** @param read (rel) => text of a served public file, e.g. 'admin/config.yml' */
export function checkEditor(_root, read) {
  const problems = [];
  let config;
  try {
    config = parse(read('admin/config.yml'));
  } catch (error) {
    return [`admin/config.yml can't be read, so the editor won't open:\n${error.message}`];
  }

  // Field names in each z.object schema in src/collections.ts, by collection.
  const source = readFileSync(COLLECTIONS, 'utf8');
  const schemaFields = (name) => {
    const start = source.search(new RegExp(`const ${name} = defineCollection\\(`));
    if (start < 0) return null;
    let block = source.slice(start, source.indexOf('\n});', start));
    // schema: pageSchema (a shared z.object, as pages and National's pages use): read that one.
    const shared = /schema: (\w+)[,\s]/.exec(block)?.[1];
    if (shared && shared !== 'z') {
      const at = source.search(new RegExp(`const ${shared} = z\\.object\\(`));
      if (at >= 0) block = 'schema: z.object({' + source.slice(at, source.indexOf('\n});', at));
    }
    const body = block.slice(block.indexOf('schema: z.object({'));
    return new Set([...body.matchAll(/^ {4}(\w+):/gm)].map((m) => m[1]));
  };

  const fieldsOf = (fields = []) => fields.map((f) => f.name);
  for (const collection of (config.collections ?? []).filter((c) => c.folder)) {
    const { name } = collection;
    const site = schemaFields(name);
    if (!site) { problems.push(`the theme has no "${name}" collection`); continue; }
    for (const field of fieldsOf(collection.fields)) {
      // The markdown body isn't front matter; the site always reads it.
      if (field !== 'body' && !site.has(field)) {
        problems.push(`editor field "${name}.${field}" isn't in the theme's src/collections.ts, so the site would ignore it`);
      }
    }
  }
  return problems;
}
