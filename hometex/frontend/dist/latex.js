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

function bibSetup(texts, main) {
  const dir = main.replace(/[^/]*$/, ''), raw = texts[main], top = noComments(raw), at = f => new URL(f.trim(), 'http://x/' + dir.replace(/[^/]+/g, encodeURIComponent)).pathname.slice(1).split('/').map(decodeURIComponent).join('/');
  const inputs = [...top.matchAll(/\\(?:input|include)\s*\{([^{}]+)\}/g)].map(m => at(m[1])).flatMap(f => [f, f + '.tex']).filter(f => Object.hasOwn(texts, f));
  const all = [...new Set([main, ...inputs, ...outline(texts, main).files])].map(f => noComments(texts[f])).join('\n');
  const local = [...all.matchAll(/\\addbibresource\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}/g)].filter(m => !/location\s*=\s*remote/.test(m[1])).map(m => m[2]);
  const classic = [...all.matchAll(/\\bibliography\s*\{([^{}]+)\}/g)].flatMap(m => m[1].split(',')).filter(f => f.trim()).map(f => f.trim().replace(/(\.bib)?$/, '.bib'));
  const packages = usedPackages(all.replaceAll('\\begin{document}', '')), format = local.length || packages.includes('biblatex') ? 'biblatex' : 'bibtex';
  const files = (local.length ? local : classic).map(at), edits = [];
  if (files.length) return { format, files, edits };
  const start = top.indexOf('\\begin{document}'), end = top.lastIndexOf('\\end{document}');
  if (start < 0 || end < start || /\\begin\s*\{thebibliography\}/.test(all)) return null;
  const before = s => ({ from:end, to:end, text:(raw[end - 1] === '\n' ? '' : '\n') + s });
  if (format === 'biblatex') {
    edits.push({ from:start, to:start, text:'\\addbibresource{referencias.bib}\n' });
    if (!/\\printbibliography/.test(all)) edits.push(before('\\printbibliography\n'));
  } else {
    const style = /\\bibliographystyle\s*\{/.test(all) || packages.includes('abntex2cite') ? '' : `\\bibliographystyle{${packages.includes('natbib') ? 'plainnat' : 'plain'}}\n`;
    edits.push(before(style + '\\bibliography{referencias}\n'));
  }
  return { format, files:[dir + 'referencias.bib'], edits };
}
function bibFields(entry) {
  const out = {}, re = /\s*,?\s*([\w-]+)\s*=\s*/y;
  re.lastIndex = entry.indexOf(',') + 1;
  for (let m; re.lastIndex && (m = re.exec(entry));) {
    const from = re.lastIndex, open = entry[from];
    let i = from, depth = 0;
    for (; i < entry.length; i++) {
      const c = entry[i];
      if (c === '\\') { i++; continue; }
      if (open === '"' ? c === '"' && i > from && !depth : open !== '{' && /[,}\n]/.test(c) && !depth) { i += open === '"'; break; }
      depth += (c === '{') - (c === '}');
      if (open === '{' && !depth) { i++; break; }
    }
    out[m[1].toLowerCase()] = /[{"]/.test(open) ? entry.slice(from + 1, i - 1) : entry.slice(from, i).trim();
    re.lastIndex = i;
  }
  return out;
}
function findDois(text) {
  try { text = decodeURIComponent(text); } catch {}
  return [...new Set([...text.matchAll(/\b10\.\d{4,9}\/[^\s"?#]+/g)].map(m => {
    let d = m[0];
    for (;;) {
      const c = d.at(-1);
      if (/[.,;:'”’]/.test(c) || ')]}>'.includes(c) && d.split(c).length > d.split('([{<'[')]}>'.indexOf(c)]).length) d = d.slice(0, -1); else return d;
    }
  }))];
}
function doiEntry(raw) {
  const m = /^\s*@(\w+)\s*\{\s*([^,]*),/.exec(raw);
  if (!m) return '';
  const f = bibFields(raw), loose = f.title && !/[{$]/.test(f.title), decode = s => s.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e) => ({ amp:'&', lt:'<', gt:'>', quot:'"', nbsp:' ' })[e] ?? "'");
  for (const k in f) {
    if (k === 'url' || k === 'doi') { f[k] = decode(f[k]); continue; }
    f[k] = decode(f[k].replace(/<(su[bp])>(.*?)<\/\1>/gi, (_, t, s) => `\\text${t.toLowerCase()}script{${s}}`).replace(/<\/?[a-z][^<>]*>/gi, '')).replace(/\s+/g, ' ').trim()
      .replace(f[k].includes('$') ? /(?<!\\)[&%#]/g : /(?<!\\)[&%#_]/g, '\\$&');
  }
  if (loose) f.title = f.title.replace(/(?<![\\\p{L}])[\p{L}\p{N}][\p{L}\p{N}-]*\p{Lu}[\p{L}\p{N}-]*/gu, '{$&}');
  if (f.pages) f.pages = f.pages.replace(/\s*[–—]\s*/g, '--');
  if (f.author) f.author = f.author.split(/\s+and\s+/).map(a => /,\s*$/.test(a) ? `{${a.replace(/,\s*$/, '')}}` : a).join(' and ');
  const type = m[1].toLowerCase() === 'inbook' && f.booktitle ? 'incollection' : m[1].toLowerCase();
  const plain = s => s.normalize('NFD').replace(/[^\w:.-]/g, ''), who = plain((f.author || f.title || '').replace(/[{}]/g, '').split(/,|\sand\s/)[0]).slice(0, 30);
  const key = !/^https?:|\//.test(m[2]) && plain(m[2]) || [who, f.year].filter(Boolean).join('_') || 'ref';
  return `@${type}{${key},\n${Object.entries(f).filter(([, v]) => v).map(([k, v]) => `\t${k} = ${k === 'month' && /^[a-z]{3,}$/i.test(v) ? v.slice(0, 3).toLowerCase() : `{${v}}`},\n`).join('')}}`;
}
function bibAdd(bibs, refs) {
  const START = /@(?!string\b|comment\b|preamble\b)\w+\s*[{(]\s*([^\s,{}]+)\s*,/gi, entries = [];
  for (const t of bibs) { const ms = [...t.matchAll(START)]; ms.forEach((m, i) => entries.push({ key:m[1], text:t.slice(m.index, ms[i + 1]?.index) })); }
  const title = t => bibFields(t).title?.replace(/\\[a-zA-Z]+|[^\p{L}\p{N}]/gu, '').toLowerCase(), keys = [];
  const doi = t => bibFields(t).doi?.replace(/^https?:\/\/(dx\.)?doi\.org\/|\\/gi, '').toLowerCase();
  let text = '';
  for (const r of refs) {
    const own = new RegExp(START.source, 'i').exec(r.bib);
    if (!own) continue;
    const id = doi(r.bib);
    let e = r.key && entries.find(e => new RegExp(`\\bzoterokey\\s*=\\s*[{"]${r.key}[}"]`, 'i').test(e.text))
      || entries.find(e => e.key === own[1] && !(r.key && /\bzoterokey\s*=/i.test(e.text)) && title(e.text) === title(r.bib))
      || id && entries.find(e => doi(e.text) === id && (!r.key || title(e.text) === title(r.bib)));
    if (!e) {
      let key = own[1];
      for (let n = 2; entries.some(e => e.key.toLowerCase() === key.toLowerCase()); n++) key = `${own[1]}_${n}`;
      const head = own[0].slice(0, own[0].lastIndexOf(own[1]));
      e = { key, text:`${head}${key},${r.key ? `\n\tzoterokey = {${r.key}},` : ''}${r.bib.slice(own.index + own[0].length).trimEnd()}\n` };
      entries.push(e); text += '\n' + e.text;
    }
    keys.push(e.key);
  }
  return { keys:[...new Set(keys)], text };
}
function citeInsert(before, after, keys) {
  if (!/\\[a-zA-Z]*cite[a-zA-Z]*\*?\s*(?:\[[^\]]*\]\s*)*\{[^{}]*$/i.test(before)) return `\\cite{${keys}}`;
  return (/[{,]\s*$/.test(before) ? '' : ',') + keys + (/^\s*([,}]|$)/.test(after) ? '' : ',');
}

const TEXT_ENV = /^(document|abstract|resumo|itemize|enumerate|description|quote|quotation|verse|citacao|center|flushleft|flushright|apendicesenv|anexosenv|theorem|lemma|proof|definition|corollary|proposition|remark|example)\*?$/;
const LIST_ENV = /^(itemize|enumerate|description)\*?$/;
function flatten(texts, main) {
  if (!Object.hasOwn(texts, main)) return null;
  const dir = main.replace(/[^/]*$/, '');
  const open = (file, above) => {
    const raw = texts[file], t = body(raw);
    let out = '', at = 0;
    for (const m of t.matchAll(/\\(input|include)\s*\{([^{}\n]+)\}/g)) {
      const name = dir + m[2].trim().replace(/^\.\//, ''), f = [name, name + '.tex'].find(x => Object.hasOwn(texts, x));
      if (!f || above.includes(f) || file === main && m.index < t.indexOf('\\begin{document}')) continue;
      const sub = open(f, [...above, f]).trimEnd(), line = sub.lastIndexOf('\n') + 1, text = sub.slice(0, line) + noComments(sub.slice(line)).trimEnd();
      out += raw.slice(at, m.index) + (m[1] === 'include' ? `\\clearpage\n${text}\n\\clearpage{}` : text);
      at = m.index + m[0].length;
    }
    return out + raw.slice(at);
  };
  const all = open(main, [main]), t = body(all), from = t.indexOf('\\begin{document}'), end = noComments(all).lastIndexOf('\\end{document}');
  if (from < 0) return null;
  return { top:all.slice(0, from), text:all.slice(from + 16, end < 0 ? all.length : end) };
}
function closing(s, i) {
  const open = s[i], close = { '{':'}', '[':']' }[open];
  for (let depth = 0, j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') { j++; continue; }
    if (c === '%') { const n = s.indexOf('\n', j); if (n < 0) return -1; j = n; continue; }
    if (c === '{' && open === '[') { const e = closing(s, j); if (e < 0) return -1; j = e - 1; continue; }
    if (c === open) depth++;
    else if (c === close) { if (!--depth) return j + 1; }
    else if (c === '}') return -1;
  }
  return -1;
}
const DIFF_WORD = new RegExp(String.raw`(?:${ACCENT.source}|\\[%&#_$\-,; ]|(?!\p{Script=Han})[^\s\\{}$%.,;:!?()&#^_])+|\p{Script=Han}|[.,;:!?()]`, 'uy');
function tokens(s) {
  const out = [];
  let i = 0, ws = '';
  const push = (kind, to, name = '') => { const text = s.slice(i, to); out.push({ kind, name, ws, text, key:kind + text.replace(/\s+/g, ' ') }); ws = ''; i = to; };
  const args = j => {
    for (;;) {
      const gap = /[ \t]*(?:\n[ \t]*)?(?=\{)/y; gap.lastIndex = j;
      const k = s[j] === '[' ? j : gap.test(s) ? gap.lastIndex : -1, end = k < 0 ? -1 : closing(s, k);
      if (end < 0) return j;
      j = end;
    }
  };
  while (i < s.length) {
    let m;
    const at = re => { re.lastIndex = i; return m = re.exec(s); };
    if (at(/\s*\n[ \t]*\n\s*/y)) { out.push({ kind:'par', name:'', ws:'', text:'\n\n', key:'par' }); ws = ''; i += m[0].length; }
    else if (at(/\s+/y)) { ws = m[0].includes('\n') ? '\n' : ' '; i += m[0].length; }
    else if (at(/%[^\n]*(?:\n[ \t]*|$)/y)) { i += m[0].length; if (s[i] === '\n') i--; }
    else if (at(/\\verb\*?([^a-zA-Z\s*])[^\n]*?\1/y)) push('verb', i + m[0].length);
    else if (at(/\\(url|nolinkurl|href)\s*\{[^{}\n]*\}/y)) push('cmd', m[1] === 'href' ? args(i + m[0].length) : i + m[0].length, m[1]);
    else if (at(/\\begin\s*\{([^{}]*)\}/y)) {
      const name = m[1], from = i + m[0].length;
      if (TEXT_ENV.test(name)) { push('begin', s[from] === '[' ? args(from) : from, name); continue; }
      const raw = /^(verbatim|lstlisting|minted|comment)\*?$/.test(name), q = name.replace(/\*/g, '\\*');
      const re = new RegExp(raw ? `\\\\end\\{${q}\\}` : `\\\\(begin|end)\\s*\\{${q}\\}|\\\\[^]|%[^\\n]*`, 'g');
      let depth = 1, e;
      re.lastIndex = from;
      while (depth && (e = re.exec(s))) depth += raw || e[1] === 'end' ? -1 : e[1] === 'begin' ? 1 : 0;
      push('env', e ? re.lastIndex : s.length, name);
    }
    else if (at(/\\end\s*\{([^{}]*)\}/y)) push('end', i + m[0].length, m[1]);
    else if (at(/\\\[[^]*?\\\]|\$\$[^]*?\$\$/y)) push('env', i + m[0].length, 'math');
    else if (at(/\\\([^]*?\\\)|\$(?:\\[^]|[^$\\])+\$/y)) push('math', i + m[0].length);
    else if (at(DIFF_WORD)) push('word', i + m[0].length);
    else if (at(/\\(?:def|gdef|edef|let|[hv]skip|kern|parindent|parskip|baselineskip)(?![a-zA-Z])[^\n]*/y)) push('cmd', i + m[0].length);
    else if (at(/\\([a-zA-Z@]+)\*?/y)) {
      const to = i + m[0].length;
      push('cmd', m[1] !== 'item' ? args(to) : s[to] === '[' ? Math.max(closing(s, to), to) : to, m[1]);
    }
    else if (at(/\\\\\*?(?:\[[^\]\n]*\])?/y)) push('cmd', i + m[0].length, '\\');
    else if (s[i] === '{' && closing(s, i) > 0) push('cmd', closing(s, i), '{');
    else push('cmd', i + (s[i] === '\\' ? 2 : 1), s[i]);
  }
  return out;
}
function lcs(a, b) {
  let p = 0, q = 0;
  while (p < a.length && p < b.length && a[p].key === b[p].key) p++;
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q].key === b[b.length - 1 - q].key) q++;
  const n = a.length - p - q, m = b.length - p - q, out = Array.from({ length:p }, (_, i) => [i, i]);
  if (n && m && n * m <= 16e6) {
    const w = m + 1, t = new Uint16Array((n + 1) * w), same = (i, j) => a[p + i].key === b[p + j].key;
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i * w + j] = same(i, j) ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (same(i, j)) out.push([p + i++, p + j++]);
      else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++; else j++;
    }
  }
  for (let i = q; i; i--) out.push([a.length - i, b.length - i]);
  return out;
}
function changes(a, b) {
  const out = [];
  const add = (kind, list) => { if (!list.length) return; if (out.at(-1)?.kind !== kind) out.push({ kind, list:[] }); for (const t of list) out.at(-1).list.push(t); };
  const paras = ts => {
    const ps = [[]];
    for (const t of ts) { ps.at(-1).push(t); if (t.kind === 'par') ps.push([]); }
    return ps.filter(p => p.length).map(list => ({ list, key:list.map(t => t.key).join('\x01') }));
  };
  const words = (x, y) => {
    const ops = [];
    let i = 0, j = 0;
    const op = (kind, t) => ops.at(-1)?.kind === kind ? ops.at(-1).list.push(t) : ops.push({ kind, list:[t] });
    for (const [p, q] of [...lcs(x, y), [x.length, y.length]]) {
      while (i < p) op('del', x[i++]);
      while (j < q) op('add', y[j++]);
      if (p < x.length) { op('eq', y[j++]); i++; }
    }
    let del = [], ins = [];
    const close = () => { add('del', del); add('add', ins); del = []; ins = []; };
    ops.forEach((o, n) => {
      if (o.kind === 'eq' && n && n < ops.length - 1 && o.list.length < 3 && o.list.every(t => t.kind === 'word')) { del.push(...o.list); ins.push(...o.list); }
      else if (o.kind === 'eq') { close(); add('eq', o.list); }
      else (o.kind === 'del' ? del : ins).push(...o.list);
    });
    close();
  };
  const x = paras(a), y = paras(b);
  let i = 0, j = 0;
  for (const [p, q] of [...lcs(x, y), [x.length, y.length]]) {
    words(x.slice(i, p).flatMap(v => v.list), y.slice(j, q).flatMap(v => v.list));
    if (p < x.length) add('eq', y[q].list);
    i = p + 1; j = q + 1;
  }
  return out;
}
const SECTION = /^(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)$/, REF = /^(?!href$)([a-z]*cite[a-z]*|[a-z]*ref)$/i;
const STYLED = /^(textbf|textit|texttt|textsc|textsf|textrm|textsl|emph|underline|footnote|text|enquote|mbox|textsuperscript|textsubscript|textcolor|gls[a-z]*|ac[a-z]?|url|nolinkurl|href)$/i;
const FLOAT = /^(figure|table|sidewaysfigure|sidewaystable|algorithm|quadro)\*?$/;
function lastArg(s) {
  let at = s.indexOf('{'), out = '';
  while (at >= 0 && s[at] === '{') {
    const e = closing(s, at);
    if (e < 0) break;
    out = s.slice(at + 1, e - 1); at = e + /^\s*/.exec(s.slice(e))[0].length;
  }
  return out;
}
const literal = s => `\\detokenize{${s.replace(/[{}%\\#]/g, '')}}`;
function struck(ts) {
  let s = '', run = '', gap = '';
  const close = () => { if (run) s += `${gap}\\DIFdel{${run}}`; run = ''; };
  const put = (t, text = t.text) => { if (run) run += (t.ws ? ' ' : '') + text; else { gap = t.ws ? ' ' : ''; run = text; } };
  for (const t of ts) {
    if (t.kind === 'word') put(t);
    else if (t.kind === 'par') { close(); if (s) s += '\n\n'; }
    else if (t.kind === 'math') put(t, `\\mbox{${t.text}}`);
    else if (t.kind === 'verb') put(t, `\\mbox{${literal(t.text.replace(/^\\verb\*?.|.$/g, ''))}}`);
    else if (t.kind === 'env') { close(); s += `\\DIFdel{[${t.name.replace(/\W/g, '')}]}`; }
    else if (t.kind !== 'cmd') continue;
    else if (REF.test(t.name)) put(t, `\\mbox{[${literal(lastArg(t.text))}]}`);
    else if (SECTION.test(t.name)) { close(); s += `\n\n${struck(tokens(lastArg(t.text)))}\n\n`; }
    else if (/url$/.test(t.name)) put(t, `\\mbox{${literal(t.text.slice(t.text.indexOf('{')))}}`);
    else if (STYLED.test(t.name)) { close(); s += (t.ws ? ' ' : '') + struck(tokens(lastArg(t.text.replace(/^\\href\s*\{[^{}]*\}/, '')))).trim(); }
    else if (t.name === '{') { close(); s += (t.ws ? ' ' : '') + struck(tokens(t.text.slice(1, -1))).trim(); }
  }
  close();
  return s;
}
function diffDoc(old, now) {
  const a = flatten(old.texts, old.main), b = flatten(now.texts, now.main);
  if (!a || !b) return null;
  const lists = [], held = [];
  let out = '', count = 0;
  const put = t => {
    if (t.kind === 'begin' && LIST_ENV.test(t.name)) lists.push(true);
    else if (t.kind === 'end' && LIST_ENV.test(t.name)) lists.pop();
    if (t.name !== 'item') return;
    if (lists.length) lists[lists.length - 1] = false;
    if (held.length) out += ' ' + held.splice(0).join(' ');
  };
  const added = ts => {
    let run = '', gap = '';
    const close = () => { if (run) out += `${gap}\\DIFadd{${run}}`; run = ''; };
    for (const t of ts) {
      if (t.kind === 'word') { if (run) run += (t.ws ? ' ' : '') + t.text; else { gap = t.ws; run = t.text; } continue; }
      close(); out += t.ws;
      if (t.kind === 'env' && FLOAT.test(t.name)) out += t.text.replace(/^\\begin\s*\{[^{}]*\}\s*(?:\[[^\]]*\])?/, '$&\\color{DIFa}');
      else if (t.kind === 'env') out += `{\\color{DIFa}${t.text}\n}`;
      else if (t.kind === 'math' || t.kind === 'verb' || t.kind === 'cmd' && [SECTION, REF, STYLED].some(re => re.test(t.name))) out += `{\\color{DIFa}${t.text}}`;
      else out += t.text;
      put(t);
    }
    close();
  };
  const ops = changes(tokens(a.text), tokens(b.text));
  ops.forEach((o, n) => {
    if (o.kind === 'eq') { for (const t of o.list) { out += t.ws + t.text; put(t); } return; }
    if (o.list.some(t => t.kind !== 'par')) count++;
    if (o.kind === 'add') return added(o.list);
    const pair = ops[n + 1]?.kind === 'add' ? ops[n + 1].list.filter(t => t.kind === 'env').map(t => t.name) : [];
    const s = struck(o.list.filter(t => t.kind !== 'env' || !pair.includes(t.name)));
    if (!s.trim()) return;
    if (lists.at(-1)) held.push(s); else out += s;
  });
  const load = (p, o) => `\\@ifpackageloaded{${p}}{}{\\RequirePackage${o}{${p}}}`;
  return { count, text:`${b.top}\\makeatletter${load('xcolor', '')}${load('ulem', '[normalem]')}\\makeatother
\\definecolor{DIFa}{rgb}{0,0.15,0.75}\\definecolor{DIFd}{rgb}{0.75,0,0}
\\DeclareRobustCommand{\\DIFadd}[1]{{\\color{DIFa}\\uline{#1}}}\\DeclareRobustCommand{\\DIFdel}[1]{{\\color{DIFd}\\sout{#1}}}
\\begin{document}${out}\n\\end{document}\n` };
}

function hostName(addr) {
  if (!URL.canParse(addr)) return addr;
  const { hostname, host } = new URL(addr);
  return /^(localhost|[\d.]+|\[.*\])$/.test(hostname) ? host : hostname;
}
function argAt(line, ch) {
  for (const m of line.matchAll(/\\([a-zA-Z]*cite[a-zA-Z]*|[a-zA-Z]*ref)\*?\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}/gi)) {
    if (ch < m.index || ch > m.index + m[0].length || /^href$/i.test(m[1])) continue;
    let at = m.index + m[0].length - 1 - m[2].length;
    const parts = [];
    for (const k of m[2].split(',')) { if (k.trim()) parts.push({ key:k.trim(), from:at + k.search(/\S/), to:at + k.length }); at += k.length + 1; }
    const hit = parts.find(p => ch <= p.to) || parts.at(-1);
    return hit ? { kind:/cite/i.test(m[1]) ? 'cite' : 'ref', key:hit.key, from:hit.from } : null;
  }
  return null;
}
function bibEntry(texts, key) {
  const plain = s => accents((s || '').replace(/\\([&%#_$])/g, '$1')).replace(/\\[a-zA-Z]+\s*|[{}]/g, '').replace(/~/g, ' ').replace(/--+/g, '–').replace(/\s+/g, ' ').trim();
  for (const t of texts) for (const m of t.matchAll(/@(?!string\b|comment\b|preamble\b)\w+\s*[{(]\s*([^\s,{}]+)\s*,/gi)) if (m[1] === key) {
    const f = bibFields(t.slice(m.index)), who = (f.author || f.editor || '').split(/\s+and\s+/).map(plain).filter(Boolean);
    return { title:plain(f.title), who:who.slice(0, 4).join('; ') + (who.length > 4 ? ' et al.' : ''),
      where:[f.journal || f.journaltitle || f.booktitle || f.publisher || f.school || f.institution, f.year || f.date].map(plain).filter(Boolean).join(', ') };
  }
  return null;
}
function findLabel(texts, key) {
  const clean = s => accents(lastArg(s)).replace(/\\label\s*\{[^{}]*\}/g, '').trim();
  for (const [file, raw] of Object.entries(texts)) {
    if (!/\.tex$/i.test(file)) continue;
    const t = body(raw), i = t.indexOf(`\\label{${key}}`), line = n => t.slice(0, n).split('\n').length, stack = [];
    if (i < 0) continue;
    for (const m of t.slice(0, i).matchAll(/\\(begin|end)\s*\{([^{}]*)\}/g)) if (m[1] === 'begin') stack.push({ name:m[2], at:m.index }); else stack.pop();
    const env = stack.findLast(e => !/^(document|center|minipage|itemize|enumerate|description|flushleft|flushright)$/.test(e.name));
    if (env) {
      const re = new RegExp(`\\\\end\\s*\\{${env.name.replace(/\*/g, '\\*')}\\}`, 'g'); re.lastIndex = i;
      const end = re.exec(t) ? re.lastIndex : t.length, source = raw.slice(env.at, end), c = t.slice(env.at, end).search(/\\caption\*?\s*(\[[^\]]*\]\s*)?\{/);
      return { file, from:line(env.at), to:line(end), title:c < 0 ? '' : clean(source.slice(c)), source };
    }
    const head = [...t.slice(0, i + 1).matchAll(new RegExp(`\\\\(?:${LEVELS.join('|')})\\*?\\s*(?:\\[[^\\]]*\\]\\s*)?\\{`, 'g'))].at(-1), at = head ? head.index : t.lastIndexOf('\n', i) + 1;
    return { file, from:line(at), to:line(at), title:head ? clean(raw.slice(at)) : '', source:raw.slice(at, at + 300).split('\n')[0] };
  }
  return null;
}
function region(s, { file, from, to }) {
  const count = {}, hits = s.nodes.filter(n => n.file === file && n.line >= from && n.line <= to);
  for (const n of hits) count[n.page] = (count[n.page] || 0) + 1;
  const page = +Object.keys(count).sort((a, b) => count[b] - count[a])[0], bs = hits.filter(n => n.page === page).map(n => n.box);
  if (!bs.length) return null;
  const x = Math.min(...bs.map(b => b.x)), y = Math.min(...bs.map(b => b.y - b.h));
  return { page, x, y, w:Math.max(...bs.map(b => b.x + b.w)) - x, h:Math.max(...bs.map(b => b.y + b.d)) - y };
}

const HEADING = /^([ \t]*)\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)(\*?)[ \t]*(?=[[{])/;
const FIXED = /^[ \t]*\\(begin|end|documentclass|usepackage)\b/m;
function formatText(text, a, b, kind) {
  if (kind === 'textbf' || kind === 'textit') return styled(text, a, b, `\\${kind}{`);
  if (b > a && text[b - 1] === '\n') b--;
  const from = text.lastIndexOf('\n', a - 1) + 1, end = (text + '\n').indexOf('\n', b);
  return kind === 'itemize' || kind === 'enumerate' ? listed(text, from, end, kind) : headed(text, from, (text + '\n').indexOf('\n', a), a, kind);
}
function styled(text, a, b, open) {
  const sel = text.slice(a, b), n = open.length;
  if (text.slice(Math.max(0, a - n), a) === open && text[b] === '}') return { a:a - n, b:b + 1, text:sel, from:a - n, to:b - n };
  if (sel.startsWith(open) && closing(sel, n - 1) === sel.length) return { a, b, text:sel.slice(n, -1), from:a, to:b - n - 1 };
  if (!sel.trim()) return { a, b, text:`${open}${sel}}`, from:a + n, to:b + n };
  const parts = sel.split(/(\n[ \t]*\n\s*)/), out = parts.map((p, i) => i % 2 ? p : p.replace(/^(\s*)([\s\S]*\S)/, (_, s, x) => `${s}${open}${x}}`)).join('');
  const lead = sel.search(/\S/), one = parts.filter((p, i) => i % 2 === 0 && p.trim()).length === 1;
  return one ? { a, b, text:out, from:a + lead + n, to:a + n + sel.trimEnd().length } : { a, b, text:out, from:a, to:a + out.length };
}
function listed(text, from, end, kind) {
  const code = noComments(text), open = [];
  let list;
  for (const m of code.matchAll(/\\(begin|end)\{(itemize|enumerate)\}/g)) {
    if (m[1] === 'begin') open.push(m);
    else if (open.length) {
      const s = open.pop();
      if (s.index < end && m.index >= from && (!list || s.index > list[0].index)) list = [s, m];
    }
  }
  if (list) {
    const [s, m] = list, inner = text.slice(s.index + s[0].length, m.index), a = s.index, b = m.index + m[0].length;
    if (s[2] !== kind) { const t = `\\begin{${kind}}${inner}\\end{${kind}}`; return { a, b, text:t, from:a + t.length, to:a + t.length }; }
    let depth = 0;
    const t = inner.replace(/^\[[^\]]*\]/, '').replace(/%.*|\\(begin|end)\{(?:itemize|enumerate|description)\}|\\item\b[ \t]*/g, (x, be) => { if (be) depth += be === 'begin' ? 1 : -1; return !be && x[0] === '\\' && !depth ? '' : x; })
      .replace(/^[ \t]*\n/, '').replace(/\n[ \t]*$/, '').replace(/^ {2}/gm, '').trim();
    return { a, b, text:t, from:a + t.length, to:a + t.length };
  }
  const sel = text.slice(from, end);
  if (FIXED.test(sel)) return null;
  const tab = sel.match(/^[ \t]*/)[0], lines = sel.split('\n').filter(l => l.trim());
  const items = (lines.length ? lines : ['']).map(l => `${tab}  ${/^\s*(%|\\item\b)/.test(l) ? '' : '\\item '}${l.trim()}`);
  const t = `${tab}\\begin{${kind}}\n${items.join('\n')}\n`, at = from + t.length - 1;
  return { a:from, b:end, text:`${t}${tab}\\end{${kind}}`, from:at, to:at };
}
function headed(text, from, end, at, kind) {
  const m = text.slice(from).match(HEADING);
  if (m) {
    const name = from + m[1].length + 1;
    if (kind !== 'normal') return { a:name, b:name + m[2].length, text:kind, from:Math.max(name, at + kind.length - m[2].length), to:Math.max(name, at + kind.length - m[2].length) };
    let i = from + m[0].length;
    if (text[i] === '[') { i = closing(text, i); while (i > 0 && /[ \t]/.test(text[i])) i++; }
    const e = i > 0 && text[i] === '{' ? closing(text, i) : -1;
    if (e < 0) return null;
    const t = m[1] + text.slice(i + 1, e - 1);
    return { a:from, b:e, text:t, from:from + t.length, to:from + t.length };
  }
  if (kind === 'normal') return { a:at, b:at, text:'', from:at, to:at };
  const line = text.slice(from, end), code = noComments(line).trimEnd(), [, tab, core, labels] = code.match(/^([ \t]*)(.*?)((?:\s*\\label\{[^}]*\})*)$/);
  if (FIXED.test(line) || /^\\item\b/.test(core) || closing(`{${core}}`, 0) !== core.length + 2) return null;
  const t = `${tab}\\${kind}{${core}`;
  return { a:from, b:end, text:`${t}}${labels}${line.slice(code.length)}`, from:from + t.length, to:from + t.length };
}
const FILE_EXT = { input:['', '.tex'], include:['.tex', ''], subfile:['', '.tex'], includegraphics:['', '.pdf', '.png', '.jpg', '.jpeg', '.eps', '.svg'], bibliography:['.bib', ''], addbibresource:[''], usepackage:['.sty'], documentclass:['.cls'] };
function linkAt(line, ch) {
  const ref = argAt(line, ch);
  if (ref) return { ...ref, to:ref.from + ref.key.length };
  for (const m of line.matchAll(/\\(input|include|subfile|includegraphics|bibliography|addbibresource|usepackage|documentclass)\*?\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}/g)) {
    let at = m.index + m[0].length - 1 - m[2].length;
    if (ch < m.index || ch > m.index + m[0].length) continue;
    for (const k of m[2].split(',')) {
      const key = k.trim(), from = at + k.search(/\S/);
      if (key && ch <= at + k.length) return { kind:'file', cmd:m[1], key, from, to:from + key.length };
      at += k.length + 1;
    }
    return null;
  }
  return null;
}
function linkTarget(link, texts, files, main, current) {
  const lineOf = (t, i) => { const a = t.slice(0, i).split('\n'); return { line:a.length - 1, ch:a.at(-1).length }; };
  if (link.kind === 'file') {
    const dirs = [...new Set([main, current].map(f => f.replace(/[^/]*$/, '')).concat(''))], key = link.key.replace(/^\.\//, '');
    for (const d of dirs) for (const e of FILE_EXT[link.cmd]) if (files.includes(d + key + e)) return { file:d + key + e, line:0, ch:0 };
    return null;
  }
  if (link.kind === 'cite') {
    for (const [file, t] of Object.entries(texts)) {
      const re = /\.bib$/i.test(file) ? /@(?!string\b|comment\b|preamble\b)\w+\s*[{(]\s*([^\s,{}]+)\s*,/gi : /\\bibitem\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/g;
      for (const m of t.matchAll(re)) if (m[1] === link.key) return { file, ...lineOf(t, m.index) };
    }
    return null;
  }
  for (const [file, t] of Object.entries(texts)) {
    const i = /\.tex$/i.test(file) ? noComments(t).indexOf(`\\label{${link.key}}`) : -1;
    if (i >= 0) return { file, ...lineOf(t, i) };
  }
  return null;
}
function fileMatch(q, files) {
  q = q.toLowerCase().replace(/\s+/g, '');
  const seq = (t, off) => { const at = []; let i = 0; for (let j = 0; j < t.length && i < q.length; j++) if (t[j] === q[i]) { at.push(off + j); i++; } return i === q.length ? at : null; };
  const run = (t, off) => { const i = t.indexOf(q); return i < 0 ? null : [...q].map((_, k) => off + i + k); };
  return files.filter(f => !f.endsWith('/')).flatMap(f => {
    const low = f.toLowerCase(), cut = low.lastIndexOf('/') + 1, name = low.slice(cut);
    const tries = [run(name, cut), run(low, 0), seq(name, cut), seq(low, 0)], rank = tries.findIndex(Boolean);
    return rank < 0 ? [] : [{ file:f, at:tries[rank], rank }];
  }).sort((a, b) => a.rank - b.rank || a.file.length - b.file.length || a.file.localeCompare(b.file));
}
if (typeof module !== 'undefined') module.exports = { fileMatch, linkAt, linkTarget, formatText, hostName, flatten, tokens, diffDoc, argAt, bibEntry, findLabel, region, bibFields, findDois, doiEntry, bibSetup, bibAdd, citeInsert, complete, lint, parseErrors, findAll, usedPackages, addPackage, removePackage, searchPackages, words, outline, docLang, findExact, parseSync, pdfToSource, sourceToPdf };
