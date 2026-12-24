const assert = require('assert'), { linkAt, linkTarget, formatText, hostName, flatten, tokens, diffDoc, argAt, bibEntry, findLabel, region, bibFields, findDois, doiEntry, bibSetup, bibAdd, citeInsert, complete, lint, parseErrors, findAll, usedPackages, addPackage, removePackage, searchPackages, words, outline, docLang, findExact, parseSync, pdfToSource, sourceToPdf } = require('./frontend/dist/latex.js');
const L = t => lint(t).map(e => `${e.line}:${e.ch} ${e.msg}`);

assert.deepEqual(L('\\begin{a}\n{x} \\{ % {\n\\verb|{| \\\\\n\\end{a}'), []);
assert.deepEqual(L('\\begin{a}\n \\begin{b}\n\\end{a}'), ['1:1 \\begin{b} sem \\end{b}']);
assert.deepEqual(L('x\n\\end{a}\n}'), ['1:0 \\end{a} sem \\begin{a}', '2:0 } sem { correspondente']);
assert.deepEqual(L('a\\\nb\n\\textbf{c'), ['2:7 { não foi fechada']);
assert.deepEqual(L('\\begin{verbatim}\n{ \\begin{x}\n\\end{verbatim}\n}'), ['3:0 } sem { correspondente']);
assert.deepEqual(L('\\newcommand{\\be}{\\begin{equation}}'), []);

assert(complete('a \\sec', []).list.includes('\\section{}'));
assert.equal(complete('a \\\\', []), null);
assert.equal(complete('texto', []), null);
assert.equal(complete('\\item', []), null);
assert.deepEqual(complete('\\begin{item', []), { kind:'begin', word:'item', list:['itemize'] });
assert.deepEqual(complete('\\eqref{e', ['\\label{eq:1}\\label{fig}']).list, ['eq:1']);
assert.deepEqual(complete('\\citep[p.~2]{foo, k', ['@book{knuth,\n title={x}}']), { kind:'arg', word:'k', list:['knuth'] });
assert.deepEqual(complete('\\meu', ['\\newcommand{\\meucmd}{x}']).list, ['\\meucmd']);

const log = 'Fontconfig error: x\nerror: main.tex:3: Undefined\nerror: main.tex:3: Undefined\r\nerror: sec/a:2: Missing $\nerror: !File ended\nerror: the XeTeX engine had an unrecoverable error';
assert.deepEqual(parseErrors(log, ['main.tex', 'sec/a.tex'], 'main.tex'),
  [{ file:'main.tex', line:3, msg:'Undefined' }, { file:'sec/a.tex', line:2, msg:'Missing $' }, { file:'', line:0, msg:'File ended' }]);
assert.equal(parseErrors('error: m.tex:1: x', ['d/m.tex'], 'd/m.tex')[0].file, 'd/m.tex');

const F = (t, q) => findAll(t, q).map(h => t.slice(h.a, h.b));
assert.deepEqual(F('Seção e SECAO', 'seção'), ['Seção', 'SECAO']);
assert.deepEqual(F('de\n  novo, de novo', 'de novo'), ['de\n  novo', 'de novo']);
assert.deepEqual(F('e\u0301 o \ufb01m aaa', 'fim'), ['\ufb01m']);
assert.equal(F('aaaa', 'aa').length, 2);
assert.deepEqual(F('a b', ' '), []);
assert.deepEqual(F('x.*', '.*'), ['.*']);
const doc = '\\documentclass{a}\n\\usepackage[x]{um} % \\usepackage{nao}\n% \\usepackage{velho}\n\\usepackage{dois, tres,\n quatro}\\makeindex\n50\\% \\usepackage{cinco}\n\\begin{document}\n\\usepackage{fora}\n';
const edit = (t, e) => t.slice(0, e.from) + e.text + t.slice(e.to);
assert.deepEqual(usedPackages(doc), ['um', 'dois', 'tres', 'quatro', 'cinco']);
assert.deepEqual(usedPackages(edit(doc, addPackage(doc, 'novo'))), ['um', 'dois', 'tres', 'quatro', 'cinco', 'novo']);
assert.equal(addPackage('texto', 'x'), null);
assert.equal(addPackage('% \\begin{document}\n\\begin{document}', 'x').from, 19);
for (const n of usedPackages(doc)) assert.deepEqual(usedPackages(edit(doc, removePackage(doc, n))), usedPackages(doc).filter(x => x !== n), n);
assert.ok(edit(doc, removePackage(doc, 'um')).startsWith('\\documentclass{a}\n% \\usepackage{velho}'));
assert.ok(edit(doc, removePackage(doc, 'cinco')).includes('50\\% \n'));
assert.equal(removePackage(doc, 'velho'), null);
const P = (...n) => n.map(name => ({ name, desc:'Draw a Table', main:true }));
assert.deepEqual(searchPackages([...P('xtab', 'tabular', 'tab', 'zzz')], 'tab').map(p => p.name), ['tab', 'tabular', 'xtab', 'zzz']);
assert.equal(searchPackages(P('abc'), 'abc draw').length, 1);
assert.equal(searchPackages([{ ...P('abc')[0], main:false }], 'draw').length, 0);

const W = t => words(t).map(x => x.word).join(' ');
assert.equal(W('\\documentclass{article}\\title{Fora}\n\\begin{document}\nOlá, \\textbf{mundo} novo!\n\\end{document} resto'), 'Olá mundo novo');
assert.equal(W('a % b\nc $x+y$ d \\[ z \\] e \\(w\\) f \\\\[2pt] g custa R\\$ 5 ou \\$6 h'), 'a c d e f g custa R 5 ou 6 h');
assert.equal(W('ver \\ref{fig:a}, \\cite[p.~2]{silva} \\includegraphics[width=1cm]{img/a} \\label{x}\\footnote{nota \\emph{aqui}} \\href{http://a.b}{link}'), 'ver nota aqui link');
assert.equal(W('\\begin{tabular}{|c|c|} um & dois \\end{tabular} \\begin{equation}a\\end{equation} \\begin{figure}[ht] tres \\verb|quatro| \\end{figure}'), 'um dois tres');
assert.equal(W("informa\\c{c}\\~ao d'água guarda-chuva \\'arvore \\item fim"), "informação d'água guarda-chuva árvore fim");
assert.equal(W('你好 world привет'), '你 好 world привет');
const T0 = 'x \\emph{erro}'; assert.equal(T0.slice(words(T0)[1].a, words(T0)[1].b), 'erro');

const book = { 'p/main.tex':'\\documentclass{book}\n\\begin{document}\n\\chapter{Um}\n\\input{cap/a}\n%\\section{não}\n\\include{./cap/b.tex}\n\\section*{Fim}\\end{document}',
  'p/cap/a.tex':'\n\n\\section[curto]{T\\\'itulo \\emph{bem {longo}}\\label{s:a}}\n\\input{main}', 'p/cap/b.tex':'\\subsection{B~1}\\sectionmark{x}' };
const o = outline(book, 'p/main.tex');
assert.deepEqual(o.files, ['p/main.tex', 'p/cap/a.tex', 'p/cap/b.tex']);
assert.deepEqual(o.items.map(i => [i.level, i.title, i.file, i.line]), [[1, 'Um', 'p/main.tex', 2], [2, 'Título bem longo', 'p/cap/a.tex', 2], [3, 'B 1', 'p/cap/b.tex', 0], [2, 'Fim', 'p/main.tex', 6]]);
assert.deepEqual(outline({}, 'x.tex'), { items:[], files:[] });

for (const [t, l] of [['\\usepackage[english,brazil]{babel}', 'pt-BR'], ['\\usepackage[main=english,brazil]{babel}', 'en-US'], ['\\documentclass[12pt,english,brazil]{abntex2}\n\\usepackage{babel}', 'pt-BR'],
  ['\\setdefaultlanguage{spanish}', 'es-ES'], ['%\\usepackage[brazil]{babel}', null], ['\\documentclass[12pt]{article}', null]]) assert.equal(docLang(t), l, t);
assert.deepEqual(findExact('aXaxa', 'a'), [{ a:0, b:1 }, { a:2, b:3 }, { a:4, b:5 }]); assert.deepEqual(findExact('aaa', 'aa'), [{ a:0, b:2 }]); assert.deepEqual(findExact('a', ''), []);

{
  const u = 65781.76, p = (...n) => n.map(x => Math.round(x * u)).join(',');
  const s = parseSync(['Input:1:C:\\x\\tese\\main.tex', 'Input:2:', 'Magnification:1000', 'Unit:1', 'Input:3:C:\\x\\tese\\cap/um.tex', '{1', `[1,9:${p(72, 700)}:${p(400, 600, 0)}`,
    `(1,5:${p(100, 100)}:${p(300, 10, 2)}`, `g1,4:${p(150, 100)}`, `k1,4:${p(200, 100)}:${p(3)}`, `g1,5:${p(300, 100)}`, ')', `(3,2:${p(100, 120)}:${p(300, 10, 2)}`, ')', ']', '}1'].join('\n'), 'main.tex', ['main.tex', 'cap/um.tex']);
  assert.deepEqual(pdfToSource(s, 1, 152, 98), { file:'main.tex', line:4, part:0 }); assert.deepEqual(pdfToSource(s, 1, 210, 98), { file:'main.tex', line:4, part:1 });
  assert.equal(pdfToSource(s, 1, 350, 99).line, 5); assert.equal(pdfToSource(s, 1, 350, 119).file, 'cap/um.tex'); assert.equal(pdfToSource(s, 1, 10, 500).file, 'cap/um.tex'); assert.equal(pdfToSource(s, 2, 0, 0), null);
  const n = sourceToPdf(s, 'main.tex', 4, 1); assert.ok(n.page === 1 && Math.abs(n.x - 200) < .1 && Math.abs(n.y - 100) < .1);
  assert.equal(sourceToPdf(s, 'cap/um.tex', 40, .5).line, 2); assert.equal(sourceToPdf(s, 'nada.tex', 1, 0), null);
}
{
  const doc = (pre, mid = '') => `\\documentclass{article}\n${pre}\\begin{document}\nx${mid}\\end{document}\n`, one = (t, extra) => bibSetup({ 'p/m.tex':t, ...extra }, 'p/m.tex');
  const apply = (t, es) => es.toReversed().reduce((s, e) => s.slice(0, e.from) + e.text + s.slice(e.to), t);
  let t = doc(''); assert.deepEqual(one(t).files, ['p/referencias.bib']); assert.equal(one(t).format, 'bibtex');
  assert.equal(apply(t, one(t).edits), doc('', '\n\\bibliographystyle{plain}\n\\bibliography{referencias}\n'));
  t = doc('\\usepackage[style=abnt]{biblatex}\n'); assert.equal(apply(t, one(t).edits), doc('\\usepackage[style=abnt]{biblatex}\n\\addbibresource{referencias.bib}\n', '\n\\printbibliography\n'));
  assert.ok(one(doc('\\usepackage{natbib}\n')).edits[0].text.includes('plainnat')); assert.ok(!one(doc('\\usepackage[alf]{abntex2cite}\n')).edits[0].text.includes('style'));
  assert.deepEqual(one(doc('', '\\bibliography{a, ../b.bib}')), { format:'bibtex', files:['p/a.bib', 'b.bib'], edits:[] });
  assert.deepEqual(one(doc('\\input{pre}\n'), { 'p/pre.tex':'%\\addbibresource{nao.bib}\n\\addbibresource{minhas refs/ção.bib}' }), { format:'biblatex', files:['p/minhas refs/ção.bib'], edits:[] });
  assert.equal(one(doc('', '\\begin{thebibliography}{9}\\end{thebibliography}')), null); assert.ok(one(doc('', '\n%\\bibliography{x}\n')).edits.length);
  const bib = (k, title) => `\n@book{${k},\n\ttitle = {${title}},\n}\n`, A = { key:'AA11', bib:bib('silva_redes', 'Redes') }, B = { key:'BB22', bib:bib('silva_redes', 'Outras {Redes}') };
  const r = bibAdd([], [A, B, A]); assert.deepEqual(r.keys, ['silva_redes', 'silva_redes_2']);
  assert.equal(r.text, '\n@book{silva_redes,\n\tzoterokey = {AA11},\n\ttitle = {Redes},\n}\n\n@book{silva_redes_2,\n\tzoterokey = {BB22},\n\ttitle = {Outras {Redes}},\n}\n');
  assert.deepEqual(bibAdd([r.text], [B]), { keys:['silva_redes_2'], text:'' });
  assert.deepEqual(bibAdd([r.text.replace('silva_redes_2', 'meu')], [B]), { keys:['meu'], text:'' });
  assert.deepEqual(bibAdd(['@comment{x,}\n@Book{silva_redes, title={{Redes}}}'], [A]), { keys:['silva_redes'], text:'' });
  assert.deepEqual(bibAdd(['@book{Silva_Redes,\n title={Nada}}'], [A]).keys, ['silva_redes_2']); assert.deepEqual(bibAdd([], [{ key:'X', bib:'' }]).keys, []);
  assert.equal(citeInsert('como em ', '', ['a', 'b']), '\\cite{a,b}'); assert.equal(citeInsert('\\cite{a} e ', '.', ['b']), '\\cite{b}'); assert.equal(citeInsert('\\textcite[p.~2]{a', '}', ['b']), ',b');
  assert.equal(citeInsert('\\cite{', 'a}', ['b']), 'b,'); assert.equal(citeInsert('\\citep{a, ', '', ['b']), 'b');
}
{
  assert.deepEqual(bibFields('@a{k, title={A {B}, c}, Year=2020,month = May , note="x {"} y" }'), { title:'A {B}, c', year:'2020', month:'May', note:'x {"} y' }); assert.deepEqual(bibFields('@a{k}'), {});
  assert.deepEqual(findDois('https://doi.org/10.1038/nature14539. doi:10.1038/nature14539, (10.1000/a(b)c) https://x.com/doi/full/10.1080/1369118X.2012.678878?needAccess=true'), ['10.1038/nature14539', '10.1000/a(b)c', '10.1080/1369118X.2012.678878']);
  const sici = '10.1002/(SICI)1097-0258(19980815/30)17:15/16<1661::AID-SIM968>3.0.CO;2-2'; assert.deepEqual(findDois('https://doi.org/' + encodeURIComponent(sici)), [sici]); assert.deepEqual(findDois('100% nada'), []);
  assert.equal(doiEntry(' @inbook{Müller_2015, title={U-Net: A <i>DNA</i> study of H<sub>2</sub>O}, url={http://x/a&amp;b_c}, DOI={10.1/A_b}, booktitle={R&amp;D 100%}, month=July, pages={1–2} }'),
    '@incollection{Muller_2015,\n\ttitle = {{U-Net}: A {DNA} study of H\\textsubscript{2}O},\n\turl = {http://x/a&b_c},\n\tdoi = {10.1/A_b},\n\tbooktitle = {R\\&D 100\\%},\n\tmonth = jul,\n\tpages = {1--2},\n}');
  const z = doiEntry('@misc{https://doi.org/10.5281/z.1,\n  doi = {10.5281/Z.1},\n  author = {The pandas team, },\n  title = {pandas: X},\n  year = {2026}\n}');
  assert.equal(z, '@misc{Thepandasteam_2026,\n\tdoi = {10.5281/Z.1},\n\tauthor = {{The pandas team}},\n\ttitle = {pandas: X},\n\tyear = {2026},\n}'); assert.equal(doiEntry('<html>'), '');
  const d = bibAdd([], [{ bib:z }]); assert.deepEqual(d, { keys:['Thepandasteam_2026'], text:'\n' + z + '\n' });
  assert.deepEqual(bibAdd(['@misc{meu, title={outro}, doi = {https://doi.org/10.5281/z.1}}'], [{ bib:z }]), { keys:['meu'], text:'' });
  assert.deepEqual(bibAdd([d.text], [{ key:'ZZ', bib:'@misc{q,\n doi={10.5281/z.1},\n title={Pandas: {X}}}' }]), { keys:['Thepandasteam_2026'], text:'' });
  assert.deepEqual(bibAdd([d.text], [{ key:'ZZ', bib:'@misc{q,\n doi={10.5281/z.1},\n title={Capítulo 2}}' }]).keys, ['q']);
}
{
  const doc = (b, pre = '') => ({ main:'main.tex', texts:{ 'main.tex':`\\documentclass{article}\n${pre}\\begin{document}\n${b}\n\\end{document}\n` } });
  const inner = (a, b) => /\\begin\{document\}([^]*)\n\\end\{document\}/.exec(diffDoc(doc(a), doc(b)).text)[1].trim();
  assert.equal(inner('um dois três quatro cinco', 'um dois mil quatro cinco'), 'um dois \\DIFdel{três} \\DIFadd{mil} quatro cinco');
  assert.equal(inner('igual % nota\n\nfim', 'igual\n\nfim'), 'igual\n\nfim'); assert.equal(diffDoc(doc('a % x\nb'), doc('a\nb')).count, 0);
  assert.equal(inner('a\n\nb sai c\n\nd', 'a\n\nd'), 'a\n\n\\DIFdel{b sai c}\n\nd');
  assert.equal(inner('ver \\cite{a_b} e $x$ aqui sim', 'ver \\cite{c} e $y$ aqui sim'), 'ver \\DIFdel{\\mbox{[\\detokenize{a_b}]} e \\mbox{$x$}} {\\color{DIFa}\\cite{c}} \\DIFadd{e} {\\color{DIFa}$y$} aqui sim');
  assert.equal(inner('\\begin{itemize}\n\\item velho fica aqui\n\\item novo está bom\n\\end{itemize}', '\\begin{itemize}\n\\item novo está bom\n\\end{itemize}').replace(/\s+/g, ' '), '\\begin{itemize} \\item \\DIFdel{velho fica aqui} novo está bom \\end{itemize}');
  assert.equal(inner('\\begin{equation}a\\end{equation}', '\\begin{equation}b\\end{equation}'), '{\\color{DIFa}\\begin{equation}b\\end{equation}\n}');
  assert.equal(inner('x\n\n\\begin{table}[h]a & b\\end{table}\n\ny', 'x\n\ny'), 'x\n\n\\DIFdel{[table]}\n\ny');
  assert.equal(inner('x', 'x\n\n\\begin{figure}[h]\\caption{Oi}\\end{figure}'), 'x\n\n\\begin{figure}[h]\\color{DIFa}\\caption{Oi}\\end{figure}');
  const t = tokens("cora\\c{c}\\~ao 50\\% \\section{A {B} \\% c} \\begin{tabular}{l}\\\\ % \\end{tabular}\n\\end{tabular} \\verb|{| \\item[x] 中文");
  assert.deepEqual(t.map(x => x.kind), ['word', 'word', 'cmd', 'env', 'verb', 'cmd', 'word', 'word']); assert.equal(t[2].text, '\\section{A {B} \\% c}'); assert.ok(t[3].text.endsWith('\n\\end{tabular}'));
  assert.deepEqual(tokens('\\url{x%20y} a \\href{x%20}{b c} d').map(x => x.text), ['\\url{x%20y}', 'a', '\\href{x%20}{b c}', 'd']); assert.equal(inner('a \\href{x%20}{b c} d', 'a d'), 'a \\DIFdel{b c} d');
  const two = { main:'p/main.tex', texts:{ 'p/main.tex':'\\input{pre}\n\\begin{document}\n% \\input{cap/a}\n\\include{cap/a} fim\n\\verb|\\end{document}|\n\\end{document}', 'p/pre.tex':'', 'p/cap/a.tex':'Oi % nota\n\\input{cap/b}\n', 'p/cap/b.tex':'sub % fim\n' } };
  assert.deepEqual(flatten(two.texts, two.main), { top:'\\input{pre}\n', text:'\n% \\input{cap/a}\n\\clearpage\nOi % nota\nsub\n\\clearpage{} fim\n\\verb|\\end{document}|\n' });
  assert.equal(flatten({}, 'main.tex'), null);
  const big = n => Array.from({ length:n }, (_, i) => `Parágrafo ${i} com algumas palavras que se repetem de vez em quando no texto.`), x = big(3000), y = [...x]; y[1500] = y[1500].replace('algumas', 'muitas'); y.splice(700, 1);
  const s = Date.now(), r = diffDoc(doc(x.join('\n\n')), doc(y.join('\n\n'))); assert.equal(r.count, 3); assert.ok(Date.now() - s < 5000, `lento: ${Date.now() - s} ms`);
}
{
  const l = 'ver \\citep[p.~2]{um, dois} e \\cref{fig:a,eq:b} \\href{x}{y}';
  assert.deepEqual([6, l.indexOf('um'), l.indexOf('dois') + 1, l.indexOf('eq:b')].map(c => argAt(l, c)?.key), ['um', 'um', 'dois', 'eq:b']); assert.equal(argAt(l, 1), null); assert.equal(argAt(l, l.length - 3), null); assert.equal(argAt(l, l.indexOf('eq')).kind, 'ref');
  assert.deepEqual(bibEntry(["@article{a, title={O {DNA} \\& n\\'os}, author={Silva, Ana and {Grupo X}}, journal={Rev}, year=2020}"], 'a'), { title:'O DNA & nós', who:'Silva, Ana; Grupo X', where:'Rev, 2020' }); assert.equal(bibEntry(['@a{b,}'], 'a'), null);
  const f = { 'a.tex':'%\\label{fig:x}\n\\section{Um}\\label{s}\ntexto\n\\begin{figure}\n\\centering\n\\caption[c]{Minha figura\\label{fig:x}}\n\\end{figure}\n' }, g = findLabel(f, 'fig:x');
  assert.deepEqual([g.file, g.from, g.to, g.title], ['a.tex', 4, 7, 'Minha figura']); assert.deepEqual([findLabel(f, 's').title, findLabel(f, 's').from], ['Um', 2]); assert.equal(findLabel(f, 'nada'), null);
  const b1 = { x:10, y:50, w:100, h:8, d:2 }, b2 = { x:5, y:80, w:50, h:8, d:2 };
  assert.deepEqual(region({ nodes:[{ page:2, file:'a', line:4, box:b1 }, { page:2, file:'a', line:6, box:b2 }, { page:1, file:'a', line:9, box:b1 }] }, { file:'a', from:4, to:7 }), { page:2, x:5, y:42, w:105, h:40 });
}
assert.deepEqual(['https://latex.betoni.dev', 'https://latex.betoni.dev:8443/', 'http://192.168.0.5:8080', 'http://localhost:8080', 'http://[::1]:8080', ''].map(hostName), ['latex.betoni.dev', 'latex.betoni.dev', '192.168.0.5:8080', 'localhost:8080', '[::1]:8080', '']);
{
  const f = (s, kind) => {
    const a = s.indexOf('|'), t = s.replace('|', ''), z = t.indexOf('|'), text = t.replace('|', ''), r = formatText(text, a, z < 0 ? a : z, kind);
    if (!r) return null;
    const out = text.slice(0, r.a) + r.text + text.slice(r.b);
    return r.from === r.to ? `${out.slice(0, r.from)}|${out.slice(r.from)}` : `${out.slice(0, r.from)}|${out.slice(r.from, r.to)}|${out.slice(r.to)}`;
  };
  for (const [from, kind, to] of [
    ['a |b c| d', 'textbf', 'a \\textbf{|b c|} d'], ['a \\textbf{|b c|} d', 'textbf', 'a |b c| d'], ['|\\textit{b}|', 'textit', '|b|'], ['a| b ', 'textit', 'a\\textit{|} b '], ['a\\textit{|} b', 'textit', 'a| b'], ['a| b |c', 'textbf', 'a \\textbf{|b|} c'],
    ['|um\n\ndois|', 'textbf', '|\\textbf{um}\n\n\\textbf{dois}|'], ['|\\textbf{a} e \\textbf{b}|', 'textbf', '\\textbf{|\\textbf{a} e \\textbf{b}|}'],
    ['x\n|', 'itemize', 'x\n\\begin{itemize}\n  \\item |\n\\end{itemize}'], ['|um\n\ndois\n|três', 'enumerate', '\\begin{enumerate}\n  \\item um\n  \\item dois|\n\\end{enumerate}\ntrês'],
    ['\\begin{itemize}\n  \\item a|\n\\end{itemize}', 'enumerate', '\\begin{enumerate}\n  \\item a\n\\end{enumerate}|'], ['x\n\\begin{itemize}\n  \\item a|\n  \\item b\n\\end{itemize}\ny', 'itemize', 'x\na\nb|\ny'],
    ['\\begin{itemize}\n  \\item a\n\\end{itemize}\nb|', 'itemize', '\\begin{itemize}\n  \\item a\n\\end{itemize}\n\\begin{itemize}\n  \\item b|\n\\end{itemize}'],
    ['\\begin{enumerate}\n  \\item a\n  \\begin{itemize}\n    \\item b|\n  \\end{itemize}\n\\end{enumerate}', 'enumerate', '\\begin{enumerate}\n  \\item a\n  \\begin{enumerate}\n    \\item b\n  \\end{enumerate}|\n\\end{enumerate}'],
    ['Mé|todo \\label{m} % nota', 'section', '\\section{Método|} \\label{m} % nota'], ['|', 'paragraph', '\\paragraph{|}'], ['\\section*[c]{A {B} \\% c}\\label{s}|', 'subsection', '\\subsection*[c]{A {B} \\% c}\\label{s}|'],
    ['\\section*[c]{A {B} \\% c|}\\label{s}', 'normal', 'A {B} \\% c|\\label{s}'], ['te|xto', 'normal', 'te|xto'], ['\\chapter{X|}', 'section', '\\section{X|}'],
    ['\\begin{document}|', 'section', null], ['\\usepackage{a}|', 'itemize', null], ['\\item a|', 'section', null], ['a{|', 'section', null],
  ]) assert.equal(f(from, kind), to, from + ' ' + kind);
}
{
  const l = '\\include{cap/um} \\includegraphics[width=2cm]{fig/a} \\bibliography{refs,outro} \\cite[p.~2]{silva, souza} \\ref{fig:a} \\href{x}{y}', at = s => linkAt(l, l.indexOf(s) + 1);
  assert.deepEqual(at('cap/um'), { kind:'file', cmd:'include', key:'cap/um', from:l.indexOf('cap/um'), to:l.indexOf('cap/um') + 6 });
  assert.deepEqual([at('fig/a').key, at('outro').key, at('refs').key, at('souza').key, at('fig:a').kind, linkAt(l, l.indexOf('href') + 1)], ['fig/a', 'outro', 'refs', 'souza', 'ref', null]);
  assert.equal(linkAt(l, l.indexOf('width')).key, 'fig/a'); assert.equal(linkAt('texto comum', 3), null);
  const files = ['tese/main.tex', 'tese/cap/um.tex', 'tese/fig/a.png', 'tese/refs.bib', 'tese/abntex2.cls', 'tese/cap/b.tex', 'outro.tex'];
  const texts = { 'tese/main.tex':'%\\label{fig:a}\nx', 'tese/cap/um.tex':'a\n  b \\label{fig:a}', 'tese/refs.bib':'@book{souza,\n}\n\n@article{silva, title={x}}', 'tese/cap/b.tex':'\\bibitem{mao} Mão' };
  const go = (key, kind, cmd) => linkTarget({ kind, key, cmd }, texts, files, 'tese/main.tex', 'tese/cap/b.tex');
  assert.deepEqual([go('cap/um', 'file', 'include'), go('fig/a', 'file', 'includegraphics')?.file, go('b', 'file', 'input')?.file, go('./refs', 'file', 'bibliography')?.file, go('abntex2', 'file', 'documentclass')?.file, go('outro', 'file', 'input')?.file],
    [{ file:'tese/cap/um.tex', line:0, ch:0 }, 'tese/fig/a.png', 'tese/cap/b.tex', 'tese/refs.bib', 'tese/abntex2.cls', 'outro.tex']);
  assert.deepEqual([go('silva', 'cite'), go('mao', 'cite'), go('fig:a', 'ref')], [{ file:'tese/refs.bib', line:3, ch:0 }, { file:'tese/cap/b.tex', line:0, ch:0 }, { file:'tese/cap/um.tex', line:1, ch:4 }]);
  assert.deepEqual([go('nada', 'cite'), go('nada', 'ref'), go('amsmath', 'file', 'usepackage')], [null, null, null]);
}
{
  const { fileMatch } = require('./frontend/dist/latex.js');
  const fs = ['cap/', 'cap/intro.tex', 'main.tex', 'refs.bib', 'cap/metodo.tex', 'fig/intro.png'];
  const m = q => fileMatch(q, fs).map(r => r.file);
  assert.deepEqual(m('intro'), ['cap/intro.tex', 'fig/intro.png']);
  assert.deepEqual(m('cap'), ['cap/intro.tex', 'cap/metodo.tex']);
  assert.deepEqual(m('mtd'), ['cap/metodo.tex']);
  assert.deepEqual(m('ma tex'), ['main.tex']);
  assert.deepEqual(m(''), ['main.tex', 'refs.bib', 'cap/intro.tex', 'fig/intro.png', 'cap/metodo.tex']);
  assert.deepEqual(m('xyz'), []);
  assert.deepEqual(fileMatch('mtd', fs)[0].at, [4, 6, 8]);
}
console.log('ok');
