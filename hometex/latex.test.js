const assert = require('assert'), { complete, lint, parseErrors, findAll, usedPackages, addPackage, removePackage, searchPackages, words, outline, docLang, findExact, parseSync, pdfToSource, sourceToPdf } = require('./frontend/dist/latex.js');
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
console.log('ok');
