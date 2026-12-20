const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hometex-')), PORT = 8098, U = `http://127.0.0.1:${PORT}/api/`;
fs.mkdirSync(DATA_DIR + '/trash/p', { recursive:true });
fs.writeFileSync(DATA_DIR + '/trash/p/1000-aaaaaaaa', 'x'); fs.writeFileSync(DATA_DIR + '/trash/p/1000-aaaaaaaa.json', '{"path":"velho.tex","kind":"deleted","at":1000}');
const srv = spawn(process.execPath, [__dirname + '/server.js'], { env:{ ...process.env, DATA_DIR, PORT, LATEX_PASSWORD:'certa' }, stdio:['ignore', 'pipe', 'inherit'] });
let token = '';
const api = async (method, url, body, headers = {}) => {
  const r = await fetch(U + url, { method, body, headers:{ authorization:'Bearer ' + token, ...headers } }), t = await r.text();
  return { code:r.status, text:t, get json() { return JSON.parse(t); } };
};
const login = (password, ip) => api('POST', 'login', JSON.stringify({ password }), ip && { 'x-forwarded-for':ip });
(async () => {
  await new Promise(r => srv.stdout.on('data', d => /server em/.test(d) && r()));
  token = (await login('certa')).json.token;
  await api('POST', 'projects', '{"name":"p"}');
  const f = n => 'projects/p/file?path=' + n, read = async n => { const r = await api('GET', f(n)); return r.code === 200 ? r.text : r.code; };
  const trash = async () => (await api('GET', 'projects/p/trash')).json, back = id => api('POST', 'projects/p/restore?id=' + id).then(r => r.code);
  assert.deepEqual(await trash(), [], 'item vencido deveria ter sumido'); assert.ok(!fs.existsSync(DATA_DIR + '/trash/p/1000-aaaaaaaa'));

  await api('PUT', f('a.tex'), 'um'); await api('PUT', f('a.tex'), 'um'); assert.equal((await trash()).length, 0);
  await api('PUT', f('a.tex'), 'dois'); await api('PUT', f('a.tex'), 'tres');
  let t = await trash(); assert.deepEqual(t.map(x => [x.path, x.kind]), [['a.tex', 'version']]);
  await api('PUT', f('a.tex') + '&keep=1', 'quatro'); assert.equal((await trash()).length, 2);
  assert.equal(await back(t[0].id), 200); assert.equal(await read('a.tex'), 'um');
  const q = (await trash())[0]; await back(q.id); assert.equal(await read('a.tex'), 'quatro', 'restaurar não pode perder o atual');

  await api('PUT', f('cap/b.tex'), 'bbb'); assert.equal((await api('DELETE', f('cap'))).code, 200); assert.equal(await read('cap/b.tex'), 404);
  t = (await trash())[0]; assert.deepEqual([t.path, t.kind], ['cap/', 'deleted']);
  await api('POST', 'projects/p/dir?path=cap'); assert.equal(await back(t.id), 409, 'não mistura com a pasta nova'); await api('DELETE', f('cap'));
  assert.equal(await back(t.id), 200); assert.equal(await read('cap/b.tex'), 'bbb'); assert.ok(!(await trash()).some(x => x.id === t.id));
  for (const id of ['..%2F..%2Fconfig', '', 'x']) assert.equal(await back(id), 404);
  assert.equal(await read('cap'), 404); assert.equal(await read('a.tex'), 'quatro', 'pedir uma pasta não derruba o servidor');

  const old = token; assert.equal((await api('POST', 'logout')).code, 200);
  assert.equal((await api('GET', 'projects')).code, 401); token = ''; assert.equal((await api('POST', 'logout')).code, 401);
  token = (await login('certa')).json.token; assert.notEqual(token, old); assert.equal((await api('GET', 'projects')).code, 200);

  assert.notEqual(await api('POST', 'login', 'x'.repeat(1e6)).then(r => r.code, () => 'cortado'), 200);
  const t0 = Date.now(), codes = (await Promise.all(Array.from({ length:12 }, () => login('errada', '203.0.113.9')))).map(r => r.code);
  assert.deepEqual([codes.filter(c => c === 401).length, codes.filter(c => c === 429).length], [10, 2]); assert.ok(Date.now() - t0 > 9500);
  assert.equal((await login('certa', '203.0.113.9')).code, 429); assert.equal((await login('certa', '203.0.113.10')).code, 200);

  await api('PUT', f('ver.tex'), 'antes');
  const mark = name => api('POST', 'projects/p/versions', JSON.stringify({ name }));
  assert.equal((await mark('  ')).code, 400); assert.equal((await mark('x'.repeat(101))).code, 400);
  const v1 = (await mark('Enviada  ao orientador')).json; assert.equal(v1.name, 'Enviada ao orientador');
  await api('PUT', f('ver.tex'), 'depois'); const v2 = (await mark('Segunda')).json;
  assert.deepEqual((await api('GET', 'projects/p/versions')).json.map(v => v.id).sort(), [v1.id, v2.id].sort());
  const ofV1 = p => api('GET', 'projects/p/versions/' + v1.id + '/' + p);
  assert.equal((await ofV1('file?path=ver.tex')).text, 'antes'); assert.ok((await ofV1('tree')).json.some(x => x.path === 'ver.tex'));
  assert.notEqual((await ofV1('file?path=../' + v2.id + '/ver.tex')).code, 200, 'não sai da versão');
  assert.equal((await api('GET', 'projects/p/versions/..%2F..%2Fx/tree')).code, 404);
  assert.equal((await fetch(U + 'projects/p/versions')).status, 401);

  const b = (await api('GET', 'projects/p/backups')).json; assert.deepEqual([b.s3, b.error], [false, '']);
  assert.equal((await fetch(U + 'projects/p/backups')).status, 401); assert.equal((await api('GET', 'projects/p/backups/..%2F..%2Fconfig.json')).code, 404);

  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'hometex-')), fast = dir2 + '/fast.js', port2 = PORT + 1;
  fs.writeFileSync(fast, 'const st = setTimeout; globalThis.setTimeout = (f, ms, ...a) => st(f, ms === 1000 ? 1 : ms, ...a);');
  const srv2 = spawn(process.execPath, ['-r', fast, __dirname + '/server.js'], { env:{ ...process.env, DATA_DIR:dir2, PORT:port2, LATEX_PASSWORD:'certa' }, stdio:['ignore', 'pipe', 'inherit'] });
  try {
    await new Promise(r => srv2.stdout.on('data', d => /server em/.test(d) && r()));
    const seen = {};
    for (let i = 0; i < 60; i++) { const r = await fetch(`http://127.0.0.1:${port2}/api/login`, { method:'POST', body:'{"password":"errada"}', headers:{ 'x-forwarded-for':'203.0.113.' + i } }); seen[r.status] = (seen[r.status] || 0) + 1; }
    assert.deepEqual(seen, { 401:50, 429:10 });
  } finally { srv2.once('exit', () => fs.rmSync(dir2, { recursive:true, force:true })); srv2.kill(); }
  console.log('ok');
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => { srv.once('exit', () => fs.rmSync(DATA_DIR, { recursive:true, force:true })); srv.kill(); });
