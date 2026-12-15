// Site search: a Pagefind index of every public page (the part inside
// <main data-pagefind-body>) plus the text of every PDF on the site, written to dist/pagefind/.
// The search page is /search/ (src/pages/search.astro) with public/js/search.js.
//
// PDF text is slow to extract, so it is cached in the site's .cache/pdf-text.json by file hash (git-ignore it).
// Scanned PDFs with no text layer can't be searched; the build says how many.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { join, relative, dirname, basename } from "node:path";
import { createHash } from "node:crypto";
import * as pagefind from "pagefind";

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));
}

// "Bylaws_approved_at_01-21-2020_Meeting_signed.pdf" -> "Bylaws approved at 01-21-2020 Meeting signed"
const niceName = (file) => basename(file, ".pdf").replace(/[_+]+/g, " ").replace(/\s+/g, " ").trim();

async function pdfText(file) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(readFileSync(file)), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0 });
  try {
    const doc = await task.promise;
    const parts = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      parts.push(content.items.map((i) => i.str).join(" "));
      page.cleanup();
    }
    return parts.join("\n").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  } finally {
    await task.destroy();
  }
}

export async function buildSearch({ root, out, membersOn = false }) {
  const cacheFile = join(root, ".cache", "pdf-text.json");
  const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : {};
  const fresh = {};

  const { index, errors } = await pagefind.createIndex({ forceLanguage: "en" });
  if (!index) throw new Error(`search: Pagefind failed to start: ${errors.join("; ")}`);
  try {
    // Public pages only: they carry data-pagefind-body, so pages without it (Site tools, 404) are skipped.
    const pages = await index.addDirectory({ path: out });
    if (pages.errors.length) throw new Error(`search: ${pages.errors.join("; ")}`);

    let pdfs = 0, noText = 0;
    // Every PDF except Site tools (admin/) files.
    for (const file of walk(out).filter((f) => /\.pdf$/i.test(f) && !(membersOn ? /^(admin|members)\// : /^admin\//).test(relative(out, f).replace(/\\/g, "/")))) {
      const hash = createHash("sha1").update(readFileSync(file)).digest("hex");
      let text = cache[hash];
      if (text === undefined) {
        try { text = await pdfText(file); fresh[hash] = text; } catch (e) { console.warn(`search: couldn't read ${relative(out, file)}: ${e.message}`); text = ""; }
      } else fresh[hash] = text; // a failed read isn't cached, so the next build tries again
      if (text.length < 40) { noText++; continue; }
      const url = "/" + relative(out, file).replace(/\\/g, "/");
      const added = await index.addCustomRecord({ url, content: text, language: "en", meta: { title: niceName(file), kind: "PDF" } });
      if (added.errors.length) throw new Error(`search: ${url}: ${added.errors.join("; ")}`);
      pdfs++;
    }

    const written = await index.writeFiles({ outputPath: join(out, "pagefind") });
    if (written.errors.length) throw new Error(`search: ${written.errors.join("; ")}`);
    mkdirSync(dirname(cacheFile), { recursive: true });
    writeFileSync(cacheFile, JSON.stringify(fresh));
    // addDirectory counts the pages it looked at and skipped too; the entry file has the real total.
    const entry = JSON.parse(readFileSync(join(out, "pagefind", "pagefind-entry.json"), "utf8"));
    const records = Object.values(entry.languages).reduce((n, l) => n + l.page_count, 0);
    return { pages: records - pdfs, pdfs, noText };
  } finally {
    await pagefind.close();
  }
}
