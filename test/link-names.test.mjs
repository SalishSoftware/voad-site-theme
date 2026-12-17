import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkNamesHtml } from '../tools/link-names.mjs';
const run = (h) => linkNamesHtml(h).html;
const NOTE = '<span class="visually-hidden"> (opens in a new tab)</span>';

test('a linked logo without a description is named after the website', () => {
  assert.equal(run(`<a href="https://www.redcross.org/x" target="_blank" rel="noopener"><img src="/a.png" alt="">${NOTE}</a>`),
    '<a href="https://www.redcross.org/x" target="_blank" rel="noopener" aria-label="redcross.org (opens in a new tab)"><img src="/a.png" alt=""></a>');
  assert.match(run('<a href="/how-to-help/"><img src="/a.png" alt=""></a>'), /aria-label="How to help"/);
  assert.match(run('<a href="/"><img src="/a.png" alt=""></a>'), /aria-label="Home page"/);
});

test('an empty link is removed, a template phone number included', () => {
  assert.equal(run(`<p>a<a href="/"></a>b<a href="tel:7777777777">\n</a><a href="https://x.org">&nbsp;${NOTE}</a></p>`), '<p>ab</p>');
});

test('links with words, a description, a name or a job for a script stay as they are', () => {
  for (const h of ['<a href="/x/">Read <b>more</b></a>', '<a href="/x/"><img src="a" alt="Logo"></a>', '<a href="/x/" aria-label="X"><svg></svg></a>',
    '<a id="ARC"></a>', '<a id="edit" href="/admin/" hidden></a>', '<a href="/x/" title="Next"></a>']) assert.equal(run(h), h);
});
