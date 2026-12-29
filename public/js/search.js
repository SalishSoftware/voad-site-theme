// Search page. The index is built with the site by Pagefind (@voad/site-theme, after each build) and lives in /pagefind/; nothing is
// sent to another service. Searches as you type, and keeps the query in the address (?q=) so results can be shared.
import { evaluate, parse } from "./search-query.js";

const form = document.querySelector(".search-form");
const input = form.elements.q;
const status = document.querySelector(".search-status");
const list = document.querySelector(".search-results");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
let pagefind;
const load = () => (pagefind ??= import("/pagefind/pagefind.js").then(async (pf) => { await pf.options({ excerptLength: 28 }); await pf.init(); return pf; }));
let latest = 0;

async function run(q, now) {
  const me = ++latest;
  q = q.trim();
  history.replaceState(null, "", q ? `?q=${encodeURIComponent(q)}` : location.pathname);
  if (!q) { status.textContent = ""; list.replaceChildren(); return; }
  let found;
  try {
    if (!now) await new Promise((done) => setTimeout(done, 250)); // wait for a pause in the typing
    if (me !== latest) return;
    const pf = await load();
    const find = async (words) => (await pf.search(words)).results;
    const tree = parse(q); // null: just words, or one exact phrase
    found = tree ? await evaluate(tree, find) : await find(q);
  } catch (e) {
    status.textContent = "Search isn't working right now. The menu at the top lists every page.";
    console.error(e);
    return;
  }
  if (me !== latest) return; // a newer search replaced this one
  const pages = await Promise.all(found.slice(0, 40).map((r) => r.data()));
  if (me !== latest) return;
  const n = found.length;
  status.textContent = n ? `${n} page${n === 1 ? "" : "s"} found${n > 40 ? "; the best 40 are shown" : ""}.` : `Nothing found for “${q}”. Try fewer or different words.`;
  // Pagefind's excerpt is escaped text with <mark> around the matches
  list.innerHTML = pages.map((p) => `<li><a href="${esc(p.url)}">${esc(p.meta.title || p.url)}</a><p>${p.excerpt}</p></li>`).join("");
}

form.addEventListener("submit", (e) => { e.preventDefault(); run(input.value, true); });
input.addEventListener("input", () => run(input.value, false));
input.value = new URLSearchParams(location.search).get("q") || "";
if (input.value) run(input.value, true);
input.focus();
