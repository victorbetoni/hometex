const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { backups, signV4 } = require('./backup');
const { execFileSync } = require('child_process');

const aws = { method: 'GET', region: 'us-east-1', key: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', date: '20130524T000000Z', hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' };
assert.ok(signV4({ ...aws, url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'), headers: { range: 'bytes=0-9' } }).endsWith('Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41'));
assert.ok(signV4({ ...aws, url: new URL('https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J') }).endsWith('Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7'));

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'hometex-')), projects = path.join(data, 'projects'), P = 'minha tese', dir = path.join(projects, P);
  const walk = (d, base = d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => { const p = path.join(d, e.name), rel = path.relative(base, p).replace(/\\/g, '/'); return e.isDirectory() ? [{ path: rel + '/' }, ...walk(p, base)] : [{ path: rel }]; });
  const store = new Map(); let down = true;
  const srv = http.createServer((q, r) => {
    const chunks = []; q.on('data', c => chunks.push(c)).on('end', () => {
      const u = new URL(q.url, 'http://x'), body = Buffer.concat(chunks), [, key] = q.headers.authorization.match(/Credential=(\w+)\//);
      const good = signV4({ method: q.method, url: new URL(q.url, 'http://' + q.headers.host), hash: require('crypto').createHash('sha256').update(body).digest('hex'), region: 'us-east-1', key, secret: 'segredo', date: q.headers['x-amz-date'] });
      if (down || good !== q.headers.authorization) { r.writeHead(403); return r.end('<Error><Code>SignatureDoesNotMatch</Code></Error>'); }
      if (q.method === 'PUT') { store.set(decodeURIComponent(u.pathname), body); return r.end(); }
      if (!u.searchParams.has('list-type')) return r.end(store.get(decodeURIComponent(u.pathname)));
      const all = [...store.keys()].map(k => k.slice('/balde/'.length)).filter(k => k.startsWith(u.searchParams.get('prefix'))), i = +(u.searchParams.get('continuation-token') || '0').split('=')[0];
      r.end(`<L>${all.slice(i, i + 1).map(k => `<Contents><Key>${k}</Key><Size>${store.get('/balde/' + k).length}</Size></Contents>`).join('')}${i + 1 < all.length ? `<NextContinuationToken>${i + 1}=</NextContinuationToken>` : ''}</L>`);
    });
  });
  try {
    fs.mkdirSync(path.join(dir, 'cap'), { recursive: true }); fs.mkdirSync(path.join(dir, 'vazia'));
    fs.writeFileSync(path.join(dir, 'cap', 'introdução.tex'), 'olá'.repeat(1000)); fs.writeFileSync(path.join(dir, 'main.tex'), 'a');
    const tick = () => new Promise(r => setTimeout(r, 1010)), local = backups(data, projects, walk, { S3_BUCKET: 'so-o-nome' });
    await local.run(); await local.run();
    let l = await local.list(P); assert.equal(l.items.length, 1, 'sem mudança não repete'); assert.deepEqual([l.s3, l.error], [false, '']); assert.ok(Math.abs(l.items[0].at - Date.now()) < 5000);
    const z = path.join(data, 'x.zip'); fs.writeFileSync(z, await local.get(P, l.items[0].id));
    const out = execFileSync('python', ['-c', 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None\nprint(json.dumps({n:len(z.read(n).decode()) for n in z.namelist()}))', z]);
    assert.deepEqual(JSON.parse(out), { 'cap/': 0, 'cap/introdução.tex': 3000, 'main.tex': 1, 'vazia/': 0 });
    assert.equal(await local.get(P, '../../config'), null);
    await tick(); fs.writeFileSync(path.join(dir, 'main.tex'), 'b'); await backups(data, projects, walk, {}).run(); assert.equal((await local.list(P)).items.length, 2);

    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const env = { S3_BUCKET: 'balde', S3_ACCESS_KEY_ID: 'ABC', S3_SECRET_ACCESS_KEY: 'segredo', S3_ENDPOINT: `http://127.0.0.1:${srv.address().port}/` }, cloud = backups(data, projects, walk, env);
    await tick(); fs.writeFileSync(path.join(dir, 'main.tex'), 'c'); await cloud.run(); await cloud.run();
    l = await cloud.list(P); assert.equal(l.items.length, 3, 'S3 fora: guarda uma cópia na pasta'); assert.equal(l.error, 'S3: 403 SignatureDoesNotMatch');
    down = false; await tick(); await cloud.run(); await cloud.run(); assert.equal(store.size, 1);
    await tick(); fs.writeFileSync(path.join(dir, 'main.tex'), 'd'); await cloud.run();
    l = await cloud.list(P); assert.deepEqual([l.items.length, l.error, l.s3], [5, '', true]);
    assert.deepEqual(await cloud.get(P, l.items[0].id), [...store.values()][1]); assert.equal(fs.readdirSync(path.join(data, 'backups', P)).length, 3);
    console.log('ok');
  } finally { srv.close(); srv.closeAllConnections(); fs.rmSync(data, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exitCode = 1; });
