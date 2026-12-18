// Editor demo (voad({ editor: 'demo' })): the site's real editor settings on Sveltia's test-repo backend,
// seeded with the site's own content files. No sign-in; edits stay in the visitor's browser and nothing on
// the site changes. A bar across the top says so. Used until a site's saving is turned on.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const walk = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true })
  .flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)])) : []);

// `open`: visitors may look at the demo without signing in (worker/look.js), so people not shown on the site, who may edit,
// and members-only lists stay out of it.
const CLOSED = new Set(['src/data/member-documents.json', 'src/data/help-requests-exercise.json', 'src/data/mailchimp.json', 'src/data/tour.json']);

export function writeEditorDemo({ root, out, name, open = false }) {
  const dir = join(out, 'admin', 'edit');
  // Same collections and fields as the real editor; only the backend changes.
  const config = readFileSync(join(out, 'admin', 'config.yml'), 'utf8')
    .replace(/^backend:\n(?:[ \t]+.*\n)+/m, '# Demo: test-repo backend (no sign-in; edits stay in this browser).\nbackend:\n  name: test-repo\n');
  writeFileSync(join(dir, 'config.yml'), config);

  const files = [...walk(join(root, 'src', 'content')).filter((f) => f.endsWith('.md')), ...walk(join(root, 'src', 'data')).filter((f) => f.endsWith('.json'))]
    .map((f) => relative(root, f).replace(/\\/g, '/'))
    .filter((rel) => !open || !CLOSED.has(rel));
  for (const rel of files) {
    mkdirSync(dirname(join(dir, 'seed', rel)), { recursive: true });
    // The demo is public: the roster's private fields (ADR-0026) stay out of it.
    if (rel === 'src/data/leadership.json') {
      const data = JSON.parse(readFileSync(join(root, rel), 'utf8'));
      data.people = (data.people ?? []).map(({ email, sponsor, evidence, ...p }) => p);
      if (open) data.people = data.people.filter((p) => p.show !== false && (p.status ?? 'active') === 'active').map(({ access, status, term_ends, ...p }) => p);
      writeFileSync(join(dir, 'seed', rel), JSON.stringify(data, null, 2));
    } else if (rel === 'src/data/forms.json') {
      // Nor do the forms' private "send to" addresses.
      const data = JSON.parse(readFileSync(join(root, rel), 'utf8'));
      data.forms = (data.forms ?? []).map(({ send_to, ...f }) => f);
      writeFileSync(join(dir, 'seed', rel), JSON.stringify(data, null, 2));
    } else cpSync(join(root, rel), join(dir, 'seed', rel));
  }
  writeFileSync(join(dir, 'seed', 'files.json'), JSON.stringify({ files }));

  const page = join(dir, 'index.html');
  const bar = `<style>
      .demo-bar { position: fixed; inset: 0 0 auto 0; z-index: 2147483647; box-sizing: border-box; height: 40px; display: flex; align-items: center; gap: .5em; padding: 0 16px; overflow: hidden; background: #fff4ce; color: #3d2e00; border-bottom: 1px solid #e0c56e; font: 14px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif; white-space: nowrap; }
      .demo-bar b { flex: none; } .demo-bar span { overflow: hidden; text-overflow: ellipsis; } .demo-bar a { color: inherit; }
      #nc-root { position: fixed; inset: 40px 0 0 0; }
    </style>
  </head>`;
  const subject = encodeURIComponent(`Editor login for ${name}`);
  writeFileSync(page, readFileSync(page, 'utf8')
    .replace('<link href="/admin/config.yml" type="application/yaml" rel="cms-config-url" />', '<link href="/admin/edit/config.yml" type="application/yaml" rel="cms-config-url" />\n    <link href="/admin/edit/seed/files.json" rel="cms-seed-url" />')
    .replace('</head>', bar)
    .replace('<body>', `<body>\n    <div class="demo-bar" role="status"><b>Demo: saving is off.</b> <span>Changes stay in this browser only. ${open ? 'Try anything. <a href="/admin/">Back to Site tools</a>' : `To get a login that saves, email <a href="mailto:webmaster@voad.net?subject=${subject}">webmaster@voad.net</a>.`}</span></div>\n    <div id="nc-root"></div>`));

  const tools = join(out, 'admin', 'index.html');
  writeFileSync(tools, readFileSync(tools, 'utf8')
    .replace('<h2>Edit the site</h2>', '<h2>Try the editor</h2>')
    .replace(/<p>Pages, members, minutes, FYSA updates and Site Settings\. Sign in with GitHub\.<\/p>/, '<p>Pages, members, minutes, FYSA updates and Site Settings, with the site\'s own content. <b>Saving is not turned on yet:</b> changes stay in your browser and nothing on the site changes.</p>')
    .replace('>Open the editor</a>', '>Open the editor demo</a>'));
  // The welcome tour must not promise that Save publishes.
  const tourFile = join(out, 'admin', 'tour.json'), tour = JSON.parse(readFileSync(tourFile, 'utf8'));
  for (const step of [...tour.steps, ...Object.values(tour.tours ?? {}).flatMap((t) => t.steps)]) if (step.demo_text) step.text = step.demo_text;
  writeFileSync(tourFile, JSON.stringify(tour, null, 2));
  return files.length;
}
