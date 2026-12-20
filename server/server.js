const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PORT = +process.env.PORT || 8080;
const PROJ = path.join(DATA, 'projects');
const CFG = path.join(DATA, 'config.json');
const MAX_BODY = 100 * 1024 * 1024;
const TOKEN_TTL = 30 * 24 * 3600 * 1000;
fs.mkdirSync(PROJ, { recursive: true });

const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
let cfg;
if (fs.existsSync(CFG)) cfg = JSON.parse(fs.readFileSync(CFG, 'utf8'));
else {
  const pw = process.env.LATEX_PASSWORD || crypto.randomBytes(9).toString('base64url');
  const salt = crypto.randomBytes(16).toString('hex');
  cfg = { salt, hash: hashPw(pw, salt), secret: crypto.randomBytes(32).toString('hex') };
  fs.writeFileSync(CFG, JSON.stringify(cfg));
  console.log('Senha inicial:', pw, '(guarde; para trocar, apague', CFG + ')');
}

const sign = exp => crypto.createHmac('sha256', cfg.secret).update(String(exp)).digest('hex');
const mkToken = () => { const e = Date.now() + TOKEN_TTL; return e + '.' + sign(e); };
function authed(req) {
  const [e, s] = (req.headers.authorization || '').replace('Bearer ', '').split('.');
  if (!e || !s || +e < Date.now()) return false;
  const a = Buffer.from(s), b = Buffer.from(sign(e));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function endSessions() {
  cfg.secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(CFG + '.tmp', JSON.stringify(cfg)); fs.renameSync(CFG + '.tmp', CFG);
}

const MAX_FAILS = 10, MAX_ALL = 50, BLOCK = 15 * 60 * 1000, fails = new Map(), scrypt = require('util').promisify(crypto.scrypt);
let gate = Promise.resolve(), waiting = 0;
function client(req) {
  const ip = String(req.socket.remoteAddress).replace('::ffff:', ''), via = req.headers['x-forwarded-for'];
  return via && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd])/.test(ip) ? via.split(',').at(-1).trim().slice(0, 64) : ip;
}
function checkBlock(ip) {
  for (const [k, f] of fails) if (f.until < Date.now()) fails.delete(k);
  if (fails.get(ip)?.n >= MAX_FAILS || fails.get('*')?.n >= MAX_ALL) throw new HttpErr(429, 'muitas tentativas; espere 15 minutos');
}
async function login(ip, password) {
  checkBlock(ip);
  if (waiting >= 20) throw new HttpErr(429, 'muitas tentativas; tente de novo em instantes');
  waiting++;
  const run = gate.then(async () => {
    checkBlock(ip);
    if (crypto.timingSafeEqual(await scrypt(password, cfg.salt, 32), Buffer.from(cfg.hash, 'hex'))) { fails.delete(ip); return mkToken(); }
    for (const k of [ip, '*']) { const f = fails.get(k) || { n:0, until:Date.now() + BLOCK }; f.n++; fails.set(k, f); }
    await new Promise(r => setTimeout(r, 1000));
    throw new HttpErr(401, 'senha incorreta');
  });
  gate = run.catch(() => {}).then(() => { waiting--; });
  return run;
}

const okName = n => /^[\w][\w .-]{0,63}$/.test(n);
function projDir(name) { if (!okName(name)) throw new HttpErr(400, 'nome inválido'); return path.join(PROJ, name); }
const filePath = (name, rel) => inside(projDir(name), rel);
function inside(base, rel) {
  const full = path.resolve(base, rel || '');
  if (!rel || path.isAbsolute(rel) || !full.startsWith(base + path.sep)) throw new HttpErr(400, 'caminho inválido');
  return full;
}
function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { out.push({ path: path.relative(base, p).split(path.sep).join('/') + '/', size: 0 }); walk(p, base, out); }
    else if (e.isFile()) out.push({ path: path.relative(base, p).split(path.sep).join('/'), size: fs.statSync(p).size });
  }
  return out;
}

const TRASH = path.join(DATA, 'trash'), KEEP = 30 * 24 * 3600 * 1000, EVERY = 10 * 60 * 1000, versions = new Map();
const stat = f => fs.statSync(f, { throwIfNoEntry: false });
function keep(project, f, kind) {
  const id = Date.now() + '-' + crypto.randomBytes(4).toString('hex'), data = path.join(TRASH, project, id);
  const rel = path.relative(projDir(project), f).split(path.sep).join('/') + (stat(f).isDirectory() ? '/' : '');
  fs.mkdirSync(path.dirname(data), { recursive: true });
  fs.writeFileSync(data + '.json', JSON.stringify({ path: rel, kind, at: Date.now() }));
  if (kind === 'deleted') fs.renameSync(f, data); else fs.copyFileSync(f, data);
}
function keepVersion(project, f, body, force) {
  const st = stat(f);
  if (!st?.isFile() || !st.size || !force && Date.now() - versions.get(f) < EVERY || fs.readFileSync(f).equals(body)) return;
  keep(project, f, 'version'); versions.set(f, Date.now());
}
function listTrash(project) {
  const dir = path.join(TRASH, project);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(n => n.endsWith('.json') && fs.existsSync(path.join(dir, n.slice(0, -5))))
    .map(n => ({ id: n.slice(0, -5), ...JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')) })).sort((a, b) => b.at - a.at);
}
function restore(project, id) {
  const item = listTrash(project).find(x => x.id === id);
  if (!item) throw new HttpErr(404, 'arquivo não existe');
  const data = path.join(TRASH, project, id), to = filePath(project, item.path), now = stat(to);
  if (now && (now.isDirectory() || item.path.endsWith('/'))) throw new HttpErr(409, 'já existe um arquivo ou pasta com esse nome');
  if (now) keep(project, to, 'version');
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (item.kind === 'deleted') { fs.renameSync(data, to); fs.rmSync(data + '.json'); } else fs.copyFileSync(data, to);
}
function cleanTrash() {
  if (!fs.existsSync(TRASH)) return;
  for (const p of fs.readdirSync(TRASH)) for (const n of fs.readdirSync(path.join(TRASH, p)))
    if (parseInt(n) < Date.now() - KEEP) fs.rmSync(path.join(TRASH, p, n), { recursive: true, force: true });
}
cleanTrash(); setInterval(cleanTrash, 24 * 3600 * 1000);

const VERSIONS = path.join(DATA, 'versions');
function listVersions(project) {
  const dir = path.join(VERSIONS, project);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(n => /^\d+-[0-9a-f]{8}\.json$/.test(n)).map(n => ({ id: n.slice(0, -5), ...JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')) })).sort((a, b) => b.at - a.at);
}
function markVersion(project, name) {
  name = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 100) throw new HttpErr(400, 'dê um nome de até 100 letras à versão');
  const at = Date.now(), id = at + '-' + crypto.randomBytes(4).toString('hex'), dir = path.join(VERSIONS, project, id);
  try {
    fs.cpSync(projDir(project), dir, { recursive: true });
    fs.writeFileSync(dir + '.tmp', JSON.stringify({ name, at })); fs.renameSync(dir + '.tmp', dir + '.json');
  } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  return { id, name, at };
}
function versionDir(project, id) {
  const dir = path.join(VERSIONS, project, String(id));
  if (!/^\d+-[0-9a-f]{8}$/.test(id) || !fs.existsSync(dir + '.json')) throw new HttpErr(404, 'versão não existe');
  return dir;
}

const backup = require('./backup').backups(DATA, PROJ, walk);
backup.run(); setInterval(backup.run, 3600 * 1000);

class HttpErr extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const readBody = (req, max = MAX_BODY) => new Promise((ok, fail) => {
  const chunks = []; let n = 0;
  req.on('data', c => { n += c.length; if (n > max) { fail(new HttpErr(413, 'arquivo grande demais')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => ok(Buffer.concat(chunks)));
  req.on('error', fail);
});
const sendFile = (res, f) => {
  if (!stat(f)?.isFile()) throw new HttpErr(404, 'arquivo não existe');
  res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
  fs.createReadStream(f).on('error', () => res.destroy()).pipe(res);
};
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (p[0] !== 'api') throw new HttpErr(404, 'not found');

    if (p[1] === 'login' && req.method === 'POST') {
      const { password = '' } = JSON.parse((await readBody(req, 4096)).toString() || '{}');
      return json(res, 200, { token: await login(client(req), String(password)) });
    }
    if (!authed(req)) throw new HttpErr(401, 'não autenticado');
    if (p[1] === 'logout' && req.method === 'POST') { endSessions(); return json(res, 200, { ok: true }); }
    if (p[1] !== 'projects') throw new HttpErr(404, 'not found');

    if (p.length === 2) {
      if (req.method === 'GET') return json(res, 200, fs.readdirSync(PROJ, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name));
      if (req.method === 'POST') {
        const { name } = JSON.parse((await readBody(req)).toString() || '{}');
        const d = projDir(String(name));
        if (fs.existsSync(d)) throw new HttpErr(409, 'projeto já existe');
        fs.mkdirSync(d);
        fs.writeFileSync(path.join(d, 'main.tex'), '\\documentclass{article}\n\\begin{document}\nOlá, mundo!\n\\end{document}\n');
        return json(res, 201, { name });
      }
    }
    const dir = projDir(p[2]);
    if (!fs.existsSync(dir)) throw new HttpErr(404, 'projeto não existe');
    if (p[3] === 'tree' && req.method === 'GET') return json(res, 200, walk(dir));
    if (p[3] === 'trash' && req.method === 'GET') return json(res, 200, listTrash(p[2]));
    if (p[3] === 'restore' && req.method === 'POST') { restore(p[2], u.searchParams.get('id')); return json(res, 200, { ok: true }); }
    if (p[3] === 'versions') {
      if (!p[4] && req.method === 'GET') return json(res, 200, listVersions(p[2]));
      if (!p[4] && req.method === 'POST') return json(res, 201, markVersion(p[2], JSON.parse((await readBody(req, 4096)).toString() || '{}').name));
      if (p[4] && req.method === 'GET') {
        const v = versionDir(p[2], p[4]);
        if (p[5] === 'tree') return json(res, 200, walk(v));
        if (p[5] === 'file') return sendFile(res, inside(v, u.searchParams.get('path')));
      }
      throw new HttpErr(404, 'not found');
    }
    if (p[3] === 'backups' && req.method === 'GET') {
      if (!p[4]) return json(res, 200, await backup.list(p[2]));
      const zip = await backup.get(p[2], p[4]).catch(e => { throw new HttpErr(500, e.message); });
      if (!zip) throw new HttpErr(404, 'backup não existe');
      res.writeHead(200, { 'Content-Type': 'application/zip' });
      return res.end(zip);
    }
    if (p[3] === 'file') {
      const f = filePath(p[2], u.searchParams.get('path'));
      if (req.method === 'GET') return sendFile(res, f);
      if (req.method === 'PUT' || req.method === 'POST') {
        const body = await readBody(req);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        if (req.method === 'PUT') keepVersion(p[2], f, body, u.searchParams.has('keep'));
        fs.writeFileSync(f, body, { flag: req.method === 'POST' ? 'wx' : 'w' });
        return json(res, 200, { ok: true });
      }
      if (req.method === 'DELETE') { if (stat(f)) keep(p[2], f, 'deleted'); return json(res, 200, { ok: true }); }
    }
    if (p[3] === 'dir' && req.method === 'POST') {
      if (!fs.mkdirSync(filePath(p[2], u.searchParams.get('path')), { recursive: true })) throw new HttpErr(409, 'já existe');
      return json(res, 201, { ok: true });
    }
    if (p[3] === 'move' && req.method === 'POST') {
      const from = filePath(p[2], u.searchParams.get('path')), to = filePath(p[2], u.searchParams.get('to'));
      const ino = f => fs.statSync(f, { bigint: true }).ino;
      if (fs.existsSync(from) && fs.existsSync(to) && ino(from) !== ino(to)) throw new HttpErr(409, 'já existe um arquivo ou pasta com esse nome');
      fs.renameSync(from, to);
      return json(res, 200, { ok: true });
    }
    throw new HttpErr(404, 'not found');
  } catch (e) {
    if (['EEXIST', 'ENOTDIR', 'EISDIR'].includes(e.code)) e = new HttpErr(409, 'já existe um arquivo ou pasta com esse nome');
    if (e.code === 'ENOENT') e = new HttpErr(404, 'arquivo ou pasta não existe');
    if (e.code === 'EINVAL') e = new HttpErr(400, 'não dá para mover uma pasta para dentro dela mesma');
    if (e instanceof HttpErr) json(res, e.code, { error: e.message });
    else { console.error(e); json(res, 500, { error: 'erro interno' }); }
  }
}).listen(PORT, () => console.log('HomeTeX server em :' + PORT));
