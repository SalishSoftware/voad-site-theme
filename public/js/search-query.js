// AND, OR, NOT, "exact words" and parentheses for the search page (0.45.0). Pagefind itself only finds pages with all the words,
// or one exact phrase, so a query that uses more is split up here, each piece is searched, and the lists of pages are combined.
//   shelter food             both words (the same as shelter AND food)
//   shelter OR housing       either one
//   minutes NOT draft        leaves pages out (also: minutes -draft)
//   (flood OR fire) "red cross"
// AND, OR and NOT count only in capitals, so "search and rescue" is still just words. Half-typed queries never fail:
// a missing ")" is taken as read, and a stray operator is ignored.

/** The query as tokens: { op: 'AND' | 'OR' | 'NOT' | '(' | ')' } or { text, exact }. */
function tokens(q) {
  const out = [];
  let depth = 0;
  let i = 0;
  q = q.replace(/[“”]/g, '"');
  while (i < q.length) {
    const c = q[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '(') { out.push({ op: '(' }); depth++; i++; continue; }
    if (c === ')') { if (depth) { out.push({ op: ')' }); depth--; } i++; continue; }
    if (c === '-' && /[^\s-]/.test(q[i + 1] || '')) { out.push({ op: 'NOT' }); i++; continue; }
    if (c === '"') {
      const end = q.indexOf('"', i + 1);
      const text = q.slice(i + 1, end < 0 ? undefined : end).trim();
      if (text) out.push({ text, exact: true });
      i = end < 0 ? q.length : end + 1;
      continue;
    }
    // A word. Its own parentheses stay with it, as in 501(c)(3); one it didn't open closes the group around it.
    let j = i;
    let own = 0;
    while (j < q.length && !/[\s"]/.test(q[j])) {
      if (q[j] === '(') own++;
      else if (q[j] === ')') { if (own) own--; else if (depth) break; }
      j++;
    }
    const word = q.slice(i, j);
    out.push(/^(AND|OR|NOT)$/.test(word) ? { op: word } : { text: word, exact: false });
    i = j;
  }
  return out;
}

/**
 * null for a plain search (words, or one exact phrase), which goes to Pagefind as typed. Otherwise a tree:
 * { find: 'words' } | { and: [...] } | { or: [...] } | { not: node }.
 */
export function parse(q) {
  const t = tokens(q);
  if (!t.some((x) => x.op) && (t.length < 2 || !t.some((x) => x.exact))) return null;
  let p = 0;
  function either() {
    const parts = [all()];
    while (t[p]?.op === 'OR') { p++; parts.push(all()); }
    const real = parts.filter(Boolean);
    return real.length > 1 ? { or: real } : real[0] || null;
  }
  function all() {
    const parts = [];
    let words = [];
    const flush = () => { if (words.length) parts.push({ find: words.join(' ') }); words = []; };
    while (p < t.length && t[p].op !== 'OR' && t[p].op !== ')') {
      if (t[p].op === 'AND') { p++; continue; }
      if (t[p].text && !t[p].exact) { words.push(t[p++].text); continue; }
      const node = one();
      if (node) parts.push(node);
    }
    flush();
    return parts.length > 1 ? { and: parts } : parts[0] || null;
  }
  function one() {
    const x = t[p++];
    if (!x) return null;
    if (x.op === 'NOT') {
      while (t[p]?.op === 'AND' || t[p]?.op === 'NOT') p++;
      if (!t[p] || t[p].op === 'OR' || t[p].op === ')') return null;
      const node = one();
      return node && { not: node };
    }
    if (x.op === '(') {
      const node = either();
      if (t[p]?.op === ')') p++;
      return node;
    }
    return { find: x.exact ? `"${x.text}"` : x.text };
  }
  return either();
}

/** Runs a tree. find(words) answers Pagefind's list of results ({ id, score, data }). Best match first. */
export async function evaluate(tree, find) {
  const lists = new Map();
  const list = (words) => {
    if (!lists.has(words)) lists.set(words, Promise.resolve(find(words)).then((r) => new Map(r.map((x) => [x.id, x]))));
    return lists.get(words);
  };
  // The page stays the result of its better match, because that one holds the text shown under the title.
  const both = (a, b) => ({ ...(b.score > a.score ? b : a), score: a.score + b.score });
  async function run(node) {
    if (node.find) return list(node.find);
    if (node.not) return new Map(); // "NOT x" alone asks for nothing; it only takes pages away, below
    if (node.or) {
      const out = new Map();
      for (const m of await Promise.all(node.or.map(run))) for (const [id, r] of m) out.set(id, out.has(id) ? both(out.get(id), r) : r);
      return out;
    }
    const keep = await Promise.all(node.and.filter((n) => !n.not).map(run));
    const drop = await Promise.all(node.and.filter((n) => n.not).map((n) => run(n.not)));
    if (!keep.length) return new Map();
    const out = new Map();
    for (const [id, first] of keep[0]) {
      if (drop.some((m) => m.has(id)) || !keep.every((m) => m.has(id))) continue;
      out.set(id, keep.slice(1).reduce((r, m) => both(r, m.get(id)), first));
    }
    return out;
  }
  return tree ? [...(await run(tree)).values()].sort((a, b) => b.score - a.score) : [];
}
