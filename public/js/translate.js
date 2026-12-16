// Language menu in the header.
// 1. Where the browser has a built-in translator (Chrome 138+ on a computer: the Translator API), the page is
//    translated in place, on the device: nothing is sent anywhere. The choice is kept in this browser
//    (localStorage, not a cookie) so the next page opens in the same language.
// 2. Anywhere else, each language link opens Google Translate's copy of the page (works once the site is
//    public; a private preview behind Cloudflare Access can't be fetched by Google).
// Without JavaScript the links still go to Google Translate (their href is the page's public address).
(() => {
  const KEY = "voad-lang";
  const menu = document.querySelector(".lang-menu");
  if (!menu) return;
  const status = menu.querySelector(".lang-status");
  const original = menu.querySelector(".lang-original");
  const links = [...menu.querySelectorAll("a[data-lang]")];
  const RTL = new Set(["ar", "fa", "he", "ur"]);
  const onDevice = "Translator" in self;
  const say = (t) => { status.textContent = t; };

  // Google Translate fallback for this exact address
  for (const a of links)
    a.href = `https://translate.google.com/translate?sl=en&tl=${a.dataset.lang}&hl=${a.dataset.lang}&u=${encodeURIComponent(location.href)}`;

  // ---- in-place translation -------------------------------------------------------------------------
  const SKIP = "script, style, noscript, code, pre, svg, [translate='no'], .lang-menu";
  const ATTRS = ["alt", "title", "aria-label", "placeholder"];
  const saved = new Map(); // text node -> original text; [element, attribute] key string -> original value
  const savedAttrs = [];
  let job = 0;

  function textNodes() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (/\p{L}/u.test(n.nodeValue) && !n.parentElement.closest(SKIP) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    return nodes;
  }
  function attrTargets() {
    const out = [];
    for (const el of document.body.querySelectorAll(ATTRS.map((a) => `[${a}]`).join(","))) {
      if (el.closest(SKIP)) continue;
      for (const a of ATTRS) if (el.hasAttribute(a) && /\p{L}/u.test(el.getAttribute(a))) out.push([el, a]);
    }
    return out;
  }
  function restore() {
    for (const [node, text] of saved) node.nodeValue = text;
    for (const [el, a, v] of savedAttrs) el.setAttribute(a, v);
    saved.clear();
    savedAttrs.length = 0;
    document.documentElement.lang = "en";
    document.documentElement.dir = "ltr";
  }
  function mark(lang) {
    for (const a of links) a.dataset.lang === lang ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current");
    original.hidden = lang === "en";
  }
  // keep the spaces around a piece of text: the translator trims them
  async function tr(translator, text) {
    const [, pre, core, post] = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return pre + (await translator.translate(core)) + post;
  }

  // Returns false when this browser can't do the language on the device (caller falls back to Google).
  async function translateTo(lang, clicked) {
    const me = ++job;
    restore();
    mark(lang);
    if (lang === "en") { localStorage.removeItem(KEY); say(""); return true; }
    const opts = { sourceLanguage: "en", targetLanguage: lang };
    let translator;
    try {
      const availability = await Translator.availability(opts);
      if (availability === "unavailable") return false;
      if (availability !== "available" && !clicked) { mark("en"); return true; } // a download needs a click
      say(availability === "available" ? "Translating…" : "Getting the language ready (first time only)…");
      translator = await Translator.create({
        ...opts,
        monitor(m) { m.addEventListener("downloadprogress", (e) => say(`Getting the language ready: ${Math.round(e.loaded * 100)}%`)); },
      });
    } catch (e) {
      console.warn("On-device translation unavailable:", e);
      return false;
    }
    localStorage.setItem(KEY, lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = RTL.has(lang) ? "rtl" : "ltr";
    const nodes = textNodes();
    const attrs = attrTargets();
    const total = nodes.length + attrs.length;
    let done = 0;
    for (const node of nodes) {
      if (me !== job) return true; // another language was picked meanwhile
      const text = node.nodeValue;
      try { const t = await tr(translator, text); if (me !== job) return true; saved.set(node, text); node.nodeValue = t; } catch {}
      if (++done % 25 === 0) say(`Translating… ${Math.round((done / total) * 100)}%`);
    }
    for (const [el, a] of attrs) {
      if (me !== job) return true;
      const v = el.getAttribute(a);
      try { const t = await tr(translator, v); if (me !== job) return true; savedAttrs.push([el, a, v]); el.setAttribute(a, t); } catch {}
      done++;
    }
    translator.destroy?.();
    say("");
    return true;
  }

  // ---- menu ------------------------------------------------------------------------------------------
  menu.addEventListener("click", (e) => {
    const pick = e.target.closest("[data-lang]");
    if (!pick) return;
    const lang = pick.dataset.lang;
    if (lang === "en") { e.preventDefault(); translateTo("en"); menu.open = false; return; }
    if (!onDevice) return; // plain link: Google Translate
    e.preventDefault();
    const href = pick.href;
    translateTo(lang, true).then((ok) => {
      if (!ok) { mark("en"); const w = window.open(href, "_blank"); if (w) w.opener = null; else location.href = href; return; }
      if (!status.textContent) menu.open = false;
    });
  });
  document.addEventListener("click", (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && menu.open) { menu.open = false; menu.querySelector("summary").focus(); }
  });

  const remembered = localStorage.getItem(KEY);
  if (onDevice && remembered && links.some((a) => a.dataset.lang === remembered)) {
    const start = () => translateTo(remembered, false).then((ok) => { if (!ok) mark("en"); });
    document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", start) : start();
  }
})();
