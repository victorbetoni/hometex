if (typeof module !== 'undefined') globalThis.tr = require('./i18n.js').tr;

const COMMANDS = `\\documentclass{} \\usepackage{} \\begin{} \\end{} \\input{} \\include{} \\title{} \\author{} \\date{} \\maketitle \\tableofcontents \\today
\\part{} \\chapter{} \\section{} \\subsection{} \\subsubsection{} \\section*{} \\subsection*{} \\paragraph{} \\appendix \\abstract
\\textbf{} \\textit{} \\texttt{} \\textsc{} \\textrm{} \\textsf{} \\emph{} \\underline{} \\footnote{} \\tiny \\scriptsize \\footnotesize \\small \\large \\Large \\LARGE \\huge \\Huge
\\label{} \\ref{} \\eqref{} \\pageref{} \\cite{} \\bibliography{} \\bibliographystyle{} \\url{} \\href{}{} \\caption{} \\includegraphics{} \\centering
\\item \\hline \\multicolumn{}{}{} \\toprule \\midrule \\bottomrule \\newline \\newpage \\clearpage \\noindent \\hspace{} \\vspace{} \\quad \\qquad \\textwidth \\linewidth
\\newcommand{}{} \\renewcommand{}{} \\newenvironment{}{}{} \\newtheorem{}{} \\setlength{}{}
\\frac{}{} \\dfrac{}{} \\tfrac{}{} \\sqrt{} \\sum \\prod \\int \\oint \\iint \\lim \\infty \\partial \\nabla \\binom{}{} \\text{} \\mathrm{} \\mathbf{} \\mathbb{} \\mathcal{} \\mathfrak{} \\operatorname{}
\\hat{} \\bar{} \\vec{} \\tilde{} \\dot{} \\ddot{} \\overline{} \\overbrace{} \\underbrace{} \\left \\right \\big \\Big \\bigg \\Bigg \\langle \\rangle \\lfloor \\rfloor \\lceil \\rceil
\\alpha \\beta \\gamma \\delta \\epsilon \\varepsilon \\zeta \\eta \\theta \\vartheta \\iota \\kappa \\lambda \\mu \\nu \\xi \\pi \\rho \\sigma \\tau \\upsilon \\phi \\varphi \\chi \\psi \\omega
\\Gamma \\Delta \\Theta \\Lambda \\Xi \\Pi \\Sigma \\Upsilon \\Phi \\Psi \\Omega
\\leq \\geq \\neq \\approx \\equiv \\sim \\simeq \\cong \\propto \\pm \\mp \\times \\div \\cdot \\cdots \\ldots \\vdots \\ddots \\in \\notin \\subset \\subseteq \\supset \\cup \\cap \\setminus \\emptyset \\forall \\exists \\neg \\land \\lor
\\to \\rightarrow \\leftarrow \\Rightarrow \\Leftarrow \\Leftrightarrow \\iff \\implies \\mapsto \\sin \\cos \\tan \\log \\ln \\exp \\min \\max \\sup \\inf \\det \\dim \\ker`.split(/\s+/);
const ENVS = `document abstract itemize enumerate description figure figure* table table* tabular tabularx center flushleft flushright quote quotation verbatim lstlisting minipage
equation equation* align align* gather gather* multline multline* split cases matrix pmatrix bmatrix vmatrix array theorem lemma proof definition corollary thebibliography tikzpicture frame`.split(/\s+/);

const matches = (re, texts) => [...new Set(texts.flatMap(t => [...t.matchAll(re)].map(m => m[1])))];

function complete(before, texts) {
  const pick = (kind, word, all) => {
    const list = all.filter(c => c !== word && c.startsWith(word));
    return list.length ? { kind, word, list } : null;
  };
  let m;
  if (m = /\\(begin|end)\{([a-zA-Z*]*)$/.exec(before))
    return pick(m[1] === 'begin' ? 'begin' : 'arg', m[2], [...new Set([...ENVS, ...matches(/\\newenvironment\{(\w+)\}/g, texts), ...matches(/\\newtheorem\*?\{(\w+)\}/g, texts)])]);
  if (m = /\\(?:eq|page|auto|c|C)?ref\{([^{}]*)$/.exec(before)) return pick('arg', m[1], matches(/\\label\{([^{}]+)\}/g, texts));
  if (m = /\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\])*\{(?:[^{}]*,\s*)?([^{},\s]*)$/.exec(before))
    return pick('arg', m[1], [...matches(/@(?!string|comment|preamble)\w+\s*\{\s*([^\s,{}]+)\s*,/gi, texts), ...matches(/\\bibitem(?:\[[^\]]*\])?\{([^{}]+)\}/g, texts)]);
  if (m = /(?:^|[^\\])(?:\\\\)*(\\[a-zA-Z]*)$/.exec(before)) {
    const own = matches(/\\(?:re)?newcommand\*?\{?(\\[a-zA-Z]+)/g, texts).filter(c => !COMMANDS.some(k => k.split('{')[0] === c));
    return pick('cmd', m[1], [...COMMANDS, ...own]);
  }
  return null;
}

function lint(text) {
  const out = [], braces = [], envs = [];
  const re = /\\(begin|end)\s*\{([^{}]*)\}|\\verb\*?([^a-zA-Z\s*]).*?\3|\\[^]|%.*|[{}]|\n/g;
  let line = 0, start = 0, m;
  while (m = re.exec(text)) {
    const t = m[0], at = { line, ch:m.index - start, len:t.length };
    if (m[1]) {
      if (!braces.length) {
        if (m[1] === 'begin') envs.push({ ...at, name:m[2] });
        else {
          const i = envs.map(e => e.name).lastIndexOf(m[2]);
          if (i < 0) out.push({ ...at, msg:tr('\\end{{0}} sem \\begin{{0}}', m[2]) });
          else for (const e of envs.splice(i).slice(1)) out.push({ ...e, msg:tr('\\begin{{0}} sem \\end{{0}}', e.name) });
        }
      }
      if (m[1] === 'begin' && /^(verbatim|lstlisting|minted|comment)\*?$/.test(m[2])) {
        const end = text.indexOf(`\\end{${m[2]}}`, re.lastIndex);
        re.lastIndex = end < 0 ? text.length : end;
      }
    } else if (t === '{') braces.push(at);
    else if (t === '}') { if (!braces.pop()) out.push({ ...at, msg:tr('} sem { correspondente') }); }
    for (let i = text.indexOf('\n', m.index); i >= 0 && i < re.lastIndex; i = text.indexOf('\n', i + 1)) { line++; start = i + 1; }
  }
  for (const b of braces) out.push({ ...b, msg:tr('{ não foi fechada') });
  for (const e of envs) out.push({ ...e, msg:tr('\\begin{{0}} sem \\end{{0}}', e.name) });
  return out;
}

function parseErrors(log, files, main) {
  const dir = main.includes('/') ? main.replace(/[^/]*$/, '') : '', seen = new Set(), out = [];
  for (const l of log.split(/\r?\n/)) {
    const m = /^error: (?:(.+?):(\d+): )?(.*)$/.exec(l);
    if (!m || /^(something bad happened inside|the \w+ engine had)/.test(m[3])) continue;
    const key = m.slice(1).join(':');
    if (seen.has(key)) continue;
    seen.add(key);
    const f = m[1] && m[1].replace(/\\/g, '/').replace(/^\.\//, '');
    const file = f && [dir + f, dir + f + '.tex', f, f + '.tex'].find(x => files.includes(x));
    out.push({ file:file || '', line:m[2] ? +m[2] : 0, msg:(f && !file ? f + ': ' : '') + m[3].replace(/^!\s*/, '') });
  }
  return out;
}

function findAll(text, query) {
  const fold = s => {
    let out = '';
    const at = [];
    for (let i = 0; i < s.length; i++) {
      const c = /\s/.test(s[i]) ? (out.endsWith(' ') ? '' : ' ') : s[i].normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
      for (const x of c) { out += x; at.push(i); }
    }
    return { out, at };
  };
  const q = fold(query).out, t = fold(text), hits = [];
  if (!q.trim()) return hits;
  for (let i = t.out.indexOf(q); i >= 0; i = t.out.indexOf(q, i + q.length)) hits.push({ a:t.at[i], b:t.at[i + q.length - 1] + 1 });
  return hits;
}

const noComments = t => t.replace(/(^|[^\\])((?:\\\\)*)(%.*)/gm, (_, a, b, c) => a + b + ' '.repeat(c.length));
function packageLines(text) {
  const t = noComments(text), doc = t.indexOf('\\begin{document}');
  return { t, doc, uses:[...t.slice(0, doc < 0 ? t.length : doc).matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g)]
    .map(m => ({ at:m.index, end:m.index + m[0].length, list:m.index + m[0].length - 1 - m[1].length, names:m[1] })) };
}
const usedPackages = text => [...new Set(packageLines(text).uses.flatMap(u => u.names.split(',').map(n => n.trim()).filter(Boolean)))];
function addPackage(text, name) {
  const { doc } = packageLines(text);
  return doc < 0 ? null : { from:doc, to:doc, text:`\\usepackage{${name}}\n` };
}
function removePackage(text, name) {
  const { t, uses } = packageLines(text);
  for (const u of uses) {
    const parts = u.names.split(','), i = parts.findIndex(p => p.trim() === name);
    if (i < 0) continue;
    if (parts.filter(p => p.trim()).length > 1) {
      const from = u.list + parts.slice(0, i).join(',').length;
      return i ? { from, to:from + 1 + parts[i].length, text:'' } : { from:u.list, to:u.list + parts[0].length + 1, text:'' };
    }
    const bol = t.lastIndexOf('\n', u.at - 1) + 1, nl = t.indexOf('\n', u.end), eol = nl < 0 ? t.length : nl;
    return t.slice(bol, u.at).trim() || t.slice(u.end, eol).trim() ? { from:u.at, to:u.end, text:'' } : { from:bol, to:Math.min(eol + 1, t.length), text:'' };
  }
  return null;
}
function searchPackages(all, query) {
  const q = query.trim().toLowerCase(), words = q.split(/\s+/);
  const rank = n => n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : 3;
  return all.map(p => ({ p, n:p.name.toLowerCase() })).filter(({ p, n }) => words.every(w => n.includes(w) || p.main && p.desc.toLowerCase().includes(w)))
    .sort((a, b) => rank(a.n) - rank(b.n) || a.n.length - b.n.length || (a.n < b.n ? -1 : 1)).map(x => x.p);
}

const blank = s => s.replace(/[^\n]/g, ' ');
function body(text) {
  let t = noComments(text.replace(/\\begin\{(verbatim|lstlisting|minted|comment)(\*?)\}[^]*?\\end\{\1\2\}|\\verb\*?([^a-zA-Z\s*]).*?\3/g, blank));
  const a = t.indexOf('\\begin{document}'), b = t.indexOf('\\end{document}');
  if (b >= 0) t = t.slice(0, b) + blank(t.slice(b));
  return a < 0 ? t : blank(t.slice(0, a)) + t.slice(a);
}
const NOT_TEXT = /\\(?!href)(?:[a-zA-Z]*(?:ref|cite[a-zA-Z]*)|label|input|include|subfile|includegraphics|bibliography|bibliographystyle|addbibresource|usepackage|url|[vh]space|setlength|setcounter|addtocounter|(?:re)?newcommand|(?:page|thispage)style|pagenumbering|color|selectlanguage|foreignlanguage|graphicspath|hypersetup|lstinputlisting|bibitem|[Gg]ls(?:pl)?|ac[slp]?|newacronym|newtheorem|nomenclature)(?![a-zA-Z])\*?(?:\s*\[[^\]]*\]|\{(?:[^{}]|\{[^{}]*\})*\})*/g;
function prose(text) {
  return [
    /\\\\\*?(?:\[[^\]]*\])?|\\\$/g,
    /\\begin\{(equation|align|alignat|flalign|gather|multline|eqnarray|displaymath|math|tikzpicture|thebibliography)(\*?)\}[^]*?\\end\{\1\2\}/g,
    /\$\$[^]*?\$\$|\\\[[^]*?\\\]|\\\([^]*?\\\)|\$(?:(?!\n\s*\n)[^$])*\$/g,
    /\\(?:begin|end)\{[^{}]*\}(?:\[[^\]]*\]|\{(?:[^{}]|\{[^{}]*\})*\})*/g,
    NOT_TEXT,
    /\\(?:textcolor|colorbox|href)\{[^{}]*\}|\\multicolumn\{[^{}]*\}\{[^{}]*\}|\\multirow\{[^{}]*\}\{[^{}]*\}/g,
    /\\(?![cvuHk](?:\{[a-zA-Z]\}| [a-zA-Z]))[a-zA-Z@]+\*?(?:\[[^\]]*\])?/g,
  ].reduce((t, re) => t.replace(re, blank), body(text));
}
const MARK = { '`':'\u0300', "'":'\u0301', '^':'\u0302', '~':'\u0303', '"':'\u0308', c:'\u0327', v:'\u030c', u:'\u0306', H:'\u030b', k:'\u0328' };
const ACCENT = /\\(?:([`'^"~])\{?\\?([a-zA-Z])\}?|([cvuHk])(?:\{([a-zA-Z])\}| ([a-zA-Z])))/g;
const accents = s => s.replace(ACCENT, (_, m, x, n, y, z) => (x || y || z) + MARK[m || n]).normalize('NFC');
const WORD = (c => new RegExp(String.raw`\p{Script=Han}|${c}+(?:['’-]${c}+)*`, 'gu'))(`(?:${ACCENT.source}|(?!\\p{Script=Han})[\\p{L}\\p{M}\\p{N}])`);
const words = text => [...prose(text).matchAll(WORD)].map(m => ({ a:m.index, b:m.index + m[0].length, word:accents(m[0]) }));

const LEVELS = ['part', 'chapter', 'section', 'subsection', 'subsubsection'];
function outline(texts, main) {
  const items = [], files = [], dir = main.replace(/[^/]*$/, '');
  (function visit(file) {
    if (files.includes(file) || !Object.hasOwn(texts, file)) return;
    files.push(file);
    const t = body(texts[file]), re = new RegExp(`\\\\(${LEVELS.join('|')})(?:\\*|(?![a-zA-Z]))\\s*(?:\\[[^\\]]*\\]\\s*)?\\{|\\\\(?:input|include|subfile)\\s*\\{([^{}]*)\\}`, 'g');
    let line = 0, from = 0, m;
    while (m = re.exec(t)) {
      if (m[2] !== undefined) { const f = dir + m[2].trim().replace(/^\.\//, ''); visit(Object.hasOwn(texts, f) ? f : f + '.tex'); continue; }
      let depth = 1, i = re.lastIndex;
      for (; i < t.length && depth; i++) if (t[i] === '\\') i++; else depth += (t[i] === '{') - (t[i] === '}');
      for (let n; (n = t.indexOf('\n', from)) >= 0 && n < m.index; from = n + 1) line++;
      const title = accents(t.slice(re.lastIndex, i - 1).replace(/\\label\s*\{[^{}]*\}/g, '')).replace(/\\[a-zA-Z]+\*?|[{}$]/g, '').replace(/\\(.)/g, '$1').replace(/[\s~]+/g, ' ').trim();
      items.push({ level:LEVELS.indexOf(m[1]), title, file, line });
    }
  })(main);
  return { items, files };
}

const BABEL = { brazil:'pt-BR', brazilian:'pt-BR', portuguese:'pt-PT', portuges:'pt-PT', english:'en-US', american:'en-US', usenglish:'en-US', british:'en-GB', ukenglish:'en-GB', spanish:'es-ES', russian:'ru-RU', french:'fr-FR', german:'de-DE', ngerman:'de-DE', italian:'it-IT', chinese:'zh-CN' };
function docLang(text) {
  const t = noComments(text), pick = o => (/main\s*=\s*(\w+)/.exec(o)?.[1] ?? o).split(',').map(x => BABEL[x.trim().toLowerCase()]).filter(Boolean).at(-1);
  for (const re of [/\\set(?:main|default)language\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/, /\\usepackage\s*\[([^\]]*)\]\s*\{babel\}/, /\\documentclass\s*\[([^\]]*)\]/]) {
    const l = pick(re.exec(t)?.[1] ?? '');
    if (l) return l;
  }
  return null;
}

function findExact(text, q) {
  const hits = [];
  if (q) for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + q.length)) hits.push({ a:i, b:i + q.length });
  return hits;
}

function parseSync(text, main, files) {
  const names = {}, nodes = [], boxes = [];
  let root, page = 0, k = 1 / 65536 * 72 / 72.27;
  const stack = [];
  const slash = f => f.replace(/\\/g, '/').replace(/\/(?:\.\/)+/g, '/');
  for (const l of text.split('\n')) {
    let m;
    if (m = /^Input:(\d+):(.+)/.exec(l)) {
      const f = slash(m[2].trim());
      root ??= f.slice(0, f.length - main.length);
      const rel = f.startsWith(root) ? f.slice(root.length) : f;
      if (files.includes(rel)) names[m[1]] = rel;
    } else if (m = /^Unit:(\d+)/.exec(l)) k *= m[1];
    else if (m = /^Magnification:(\d+)/.exec(l)) k *= m[1] / 1000;
    else if (m = /^\{(\d+)/.exec(l)) page = +m[1];
    else if (l[0] === ')' || l[0] === ']') {
      const b = stack.pop();
      if (b && !b.n && b.file) { nodes.push({ page:b.page, box:b, file:b.file, line:b.line, x:b.x, y:b.y }); b.n++; }
    } else if (m = /^([[(xkg$hvr])(\d+),(\d+)(?:,-?\d+)?:(-?\d+),(-?\d+)(?::(-?\d+)(?:,(-?\d+),(-?\d+))?)?/.exec(l)) {
      const file = names[m[2]], line = +m[3], x = m[4] * k, y = m[5] * k;
      if (m[1] === '[') stack.push(null);
      else if (m[1] === '(') { const b = { page, file, line, x, y, w:m[6] * k, h:m[7] * k, d:m[8] * k, n:0 }; stack.push(b); boxes.push(b); }
      else if (file && stack.at(-1)) { const box = stack.at(-1); box.n++; nodes.push({ page, box, file, line, x, y }); }
    }
  }
  return { nodes, boxes:boxes.filter(b => b.n) };
}
const sameLine = (s, file, line) => s.nodes.filter(n => n.file === file && n.line === line);
function pdfToSource(s, page, x, y) {
  const off = (v, a, b) => Math.max(a - v, v - b, 0);
  let best, score;
  for (const b of s.boxes) if (b.page === page) {
    const v = [off(y, b.y - b.h, b.y + b.d), off(x, b.x, b.x + b.w), b.w * (b.h + b.d)];
    const i = best ? v.findIndex((n, i) => Math.abs(n - score[i]) > .01) : 0;
    if (i >= 0 && (!best || v[i] < score[i])) { best = b; score = v; }
  }
  if (!best) return null;
  const n = s.nodes.filter(n => n.box === best).reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a), all = sameLine(s, n.file, n.line);
  return { file:n.file, line:n.line, part:all.length > 1 ? all.indexOf(n) / (all.length - 1) : 0 };
}
function sourceToPdf(s, file, line, part) {
  let near = null;
  for (const n of s.nodes) if (n.file === file && (near === null || Math.abs(n.line - line) < Math.abs(near - line))) near = n.line;
  if (near === null) return null;
  const all = sameLine(s, file, near);
  return all[near === line ? Math.round(part * (all.length - 1)) : 0];
}

if (typeof module !== 'undefined') module.exports = { complete, lint, parseErrors, findAll, usedPackages, addPackage, removePackage, searchPackages, words, outline, docLang, findExact, parseSync, pdfToSource, sourceToPdf };
