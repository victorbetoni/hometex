const assert = require('assert'), fs = require('fs'), { I18N } = require('./frontend/dist/i18n.js');
const holes = s => (s.match(/\{\d\}/g) || []).sort().join();
for (const [k, v] of Object.entries(I18N)) {
  assert.equal(v.length, 4, k);
  for (const x of v) { assert.ok(x.trim(), k); assert.equal(holes(x), holes(k), `${k} → ${x}`); }
}
const read = f => fs.readFileSync(`${__dirname}/${f}`, 'utf8'), used = new Set();
const all = (s, re) => { for (const m of s.matchAll(re)) if (/\p{L}/u.test(m[1])) used.add(m[1].replace(/\\\\/g, '\\')); };
const page = read('frontend/dist/index.html'), at = page.lastIndexOf('<script>'), html = page.slice(page.indexOf('<body>'), at);
for (const src of [page.slice(at), read('frontend/dist/latex.js')]) for (let i = src.indexOf('tr('); i >= 0; i = src.indexOf('tr(', i + 1)) {
  let j = i + 3, depth = 1, quote = '';
  for (; depth; j++) { const c = src[j]; if (quote) { if (c === '\\') j++; else if (c === quote) quote = ''; } else if (c === "'") quote = c; else if (c === '(') depth++; else if (c === ')') depth--; }
  if (/\w/.test(src[i - 1])) continue;
  all(src.slice(i, j), /'((?:[^'\\]|\\.)*)'/g);
}
all(html, /(?:title|placeholder|aria-label)="([^"]*\p{L}[^"]*)"/gu);
all(html, />\s*([^<>]*\p{L}[^<>]*?)\s*</gu);
for (const f of ['app.go', 'packages.go', 'sync.go', 'spell.go', 'zotero.go', 'doi.go', 'versions.go', 'backup.go', 'servers.go']) all(read(f), /\btr(?:Err)?\("([^"]+)"/g);
all(read('../server/server.js'), /(?:HttpErr\(\d+, |error: )'([^']+)'/g);
for (const x of ['src', 'HomeTeX', 'Tx', 'PDF', 'ZIP', 'DOI', 'not found', 'Ctrl+Shift+F', 'Ctrl+P', 'Ctrl+Enter', 'Ctrl+Shift+E']) used.delete(x);
assert.deepEqual([...used].filter(k => !I18N[k]), [], 'sem tradução');
assert.deepEqual(Object.keys(I18N).filter(k => !used.has(k)), [], 'tradução que ninguém usa');
console.log('ok');
