const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');

const deflate = require('util').promisify(zlib.deflateRaw);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const ID = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ$/;
const when = id => Date.parse(id.replace(/T(\d\d)-(\d\d)-/, 'T$1:$2:'));
const entry = (id, size) => ({ id, at: when(id), size });

async function zip(files) {
  const out = [], dir = [];
  let at = 0;
  for (const { name, data } of files) {
    const n = Buffer.from(name), body = await deflate(data), h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(0x21, 8);
    h.writeUInt32LE(zlib.crc32(data), 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(n.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(name.endsWith('/') ? 0x10 : 0, 6); tail.writeUInt32LE(at, 10);
    dir.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, tail, n);
    out.push(Buffer.from('PK\x03\x04', 'latin1'), h, n, body);
    at += 30 + n.length + body.length;
  }
  const index = Buffer.concat(dir), end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(index.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...out, index, end]);
}

const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
function signV4({ method, url, headers = {}, hash, region, key, secret, date }) {
  const day = date.slice(0, 8), scope = `${day}/${region}/s3/aws4_request`;
  const all = { ...headers, host: url.host, 'x-amz-content-sha256': hash, 'x-amz-date': date }, names = Object.keys(all).sort();
  const canonical = [method, url.pathname, url.search.slice(1), ...names.map(n => `${n}:${all[n]}`), '', names.join(';'), hash].join('\n');
  const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
  const k = [day, region, 's3', 'aws4_request'].reduce(hmac, 'AWS4' + secret);
  const sig = hmac(k, ['AWS4-HMAC-SHA256', date, scope, sha(canonical)].join('\n')).toString('hex');
  return `AWS4-HMAC-SHA256 Credential=${key}/${scope},SignedHeaders=${names.join(';')},Signature=${sig}`;
}

function s3(env) {
  const bucket = env.S3_BUCKET, key = env.S3_ACCESS_KEY_ID, secret = env.S3_SECRET_ACCESS_KEY, region = env.S3_REGION || 'us-east-1';
  const given = [bucket, key, secret].filter(Boolean).length;
  if (given < 3) {
    if (given) console.error('S3 ignorado: preencha S3_BUCKET, S3_ACCESS_KEY_ID e S3_SECRET_ACCESS_KEY; usando a pasta do servidor');
    return null;
  }
  const endpoint = env.S3_ENDPOINT || `https://s3.${region}.amazonaws.com`, base = (/^https?:\/\//.test(endpoint) ? endpoint : 'https://' + endpoint).replace(/\/+$/, '') + '/' + enc(bucket);
  async function send(method, name, query = {}, body) {
    const q = Object.keys(query).sort().map(k => `${enc(k)}=${enc(query[k])}`).join('&');
    const url = new URL(`${base}/${name.split('/').map(enc).join('/')}${q && '?' + q}`);
    const hash = sha(body || ''), date = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
    const headers = { 'x-amz-content-sha256': hash, 'x-amz-date': date, authorization: signV4({ method, url, hash, region, key, secret, date }) };
    const r = await fetch(url, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(10 * 60 * 1000) }).catch(e => { throw Error(`S3: ${e.cause?.code || e.message}`); });
    if (!r.ok) throw Error(`S3: ${r.status} ${(await r.text()).match(/<Code>([^<]*)/)?.[1] || ''}`.trim());
    return Buffer.from(await r.arrayBuffer());
  }
  const object = (project, id) => `hometex/${project}/${id}.zip`;
  return {
    where: 's3:' + base,
    put: (project, id, data) => send('PUT', object(project, id), {}, data),
    get: (project, id) => send('GET', object(project, id)),
    async list(project) {
      const prefix = `hometex/${project}/`, out = [];
      for (let next; ;) {
        const xml = String(await send('GET', '', { 'list-type': '2', prefix, ...(next && { 'continuation-token': next }) }));
        for (const [, c] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
          const id = c.match(/<Key>([^<]*)<\/Key>/)[1].slice(prefix.length, -4);
          if (ID.test(id)) out.push(entry(id, +c.match(/<Size>(\d+)/)?.[1] || 0));
        }
        next = xml.match(/<NextContinuationToken>([^<]*)/)?.[1].replace(/&amp;/g, '&');
        if (!next) return out;
      }
    },
  };
}

function backups(data, projects, walk, env = process.env) {
  const root = path.join(data, 'backups'), memo = path.join(data, 'backups.json'), remote = s3(env), errors = {};
  const file = (project, id) => path.join(root, project, id + '.zip');
  const replace = (f, b) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', b); fs.renameSync(f + '.tmp', f); };
  const read = () => { try { return JSON.parse(fs.readFileSync(memo, 'utf8')); } catch { return {}; } };

  async function one(project) {
    const dir = path.join(projects, project), files = [];
    for (const { path: name } of walk(dir)) files.push({ name, data: name.endsWith('/') ? Buffer.alloc(0) : await fs.promises.readFile(path.join(dir, name)) });
    if (!files.length) return;
    const sum = sha(files.map(f => JSON.stringify([f.name, sha(f.data)])).join('\n')), last = read()[project], target = remote?.where || 'pasta';
    if (last?.sum === sum && last.where === target) return;
    const id = new Date().toISOString().replace(/\.\d+/, '').replace(/:/g, '-'), body = await zip(files);
    let where = target, failed;
    if (remote) await remote.put(project, id, body).catch(e => { failed = e; where = 'pasta'; });
    if (where === 'pasta' && !(last?.sum === sum && last.where === 'pasta')) replace(file(project, id), body);
    replace(memo, JSON.stringify({ ...read(), [project]: { sum, where } }));
    if (failed) throw failed;
  }
  let busy = false;
  async function run() {
    if (busy) return;
    busy = true;
    try {
      for (const e of fs.readdirSync(projects, { withFileTypes: true })) if (e.isDirectory()) {
        try { await one(e.name); delete errors[e.name]; } catch (x) { errors[e.name] = x.message; console.error(`backup de ${e.name}: ${x.message}`); }
      }
    } finally { busy = false; }
  }
  return {
    run,
    async list(project) {
      const dir = path.join(root, project), here = fs.existsSync(dir) ? fs.readdirSync(dir).map(n => n.slice(0, -4)).filter(id => ID.test(id) && fs.existsSync(file(project, id))).map(id => entry(id, fs.statSync(file(project, id)).size)) : [];
      let error = errors[project] || '', there = [];
      if (remote) try { there = await remote.list(project); } catch (e) { error = e.message; }
      return { s3: !!remote, error, items: [...here, ...there].sort((a, b) => b.at - a.at) };
    },
    async get(project, id) {
      if (!ID.test(id)) return null;
      if (fs.existsSync(file(project, id))) return fs.promises.readFile(file(project, id));
      return remote ? remote.get(project, id) : null;
    },
  };
}

module.exports = { backups, signV4, zip };
