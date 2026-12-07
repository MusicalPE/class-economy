// 돈워리 3 시험용 가짜 파이어베이스 (Firestore + 로그인 흉내). 규칙은 cloud/firestore-rules.txt 와 같은 뜻으로 흉내 냄
// 화면 파일도 함께 내줌: /class-economy/... (cloud/js/fb.js 자리에는 fb-mock.js 를 끼움)
import http from 'http';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gs': 'text/plain', '.webmanifest': 'application/manifest+json' };

export const store = new Map();
export const slow = {};               // 경로 → 밀리초: 그 문서 읽기에 늦게 답함 (읽는 순서가 어긋나는 경우를 일부러 만들려고)
export const denies = [];
let lastTick = 0; const tick = () => (lastTick = Math.max(Date.now(), lastTick + 1));
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));
function resolve(nv) {
  if (isObj(nv)) { if ('__now' in nv) return tick(); const o = {}; for (const k in nv) { if (isObj(nv[k]) && '__del' in nv[k]) continue; o[k] = resolve(nv[k]); } return o; }
  return nv;
}
function mergeDeep(old, nv) {
  const o = isObj(old) ? clone(old) : {};
  for (const k in nv) { const v = nv[k]; if (isObj(v) && '__del' in v) { delete o[k]; continue; } o[k] = isObj(v) && !('__now' in v) ? mergeDeep(o[k], v) : resolve(v); }
  return o;
}

// ---- 규칙 흉내 ----
function allowed(op, p, auth, after, before, st) {
  const signed = !!auth, google = signed && !auth.anon, uid = auth && auth.uid, seg = p.split('/'), g = (q) => st.get(q);
  const isMember = (c) => google && !!g('classes/' + c + '/members/' + uid);
  const isOwner = (c) => google && !!g('classes/' + c) && g('classes/' + c).owner === uid;
  const isAdmin = () => google && !!g('admins/' + uid);
  const keysOnly = (o, ks) => Object.keys(o || {}).every((k) => ks.includes(k));
  if (seg[0] === 'users') return google && uid === seg[1];
  if (seg[0] === 'admins') return op === 'get' && google && uid === seg[1];
  if (seg[0] === 'gate') return isAdmin();
  if (seg[0] === 'invites') {
    if (op === 'get') return google;
    if (op === 'create') return isMember(after.cid) && keysOnly(after, ['cid', 'by', 'exp']);
    if (op === 'delete') return google && before && isMember(before.cid);
    return false;
  }
  if (seg[0] !== 'classes') return false;
  const c = seg[1];
  if (seg.length === 2) {
    if (op === 'create') return google && after.owner === uid && (isAdmin() || (typeof after.gate === 'string' && g('gate/main') && after.gate === g('gate/main').hash));
    if (op === 'get') return isMember(c);
    if (op === 'list') return isAdmin();
    if (op === 'update') {
      const changed = ['owner', 'crypto', 'gate'].filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
      return isMember(c) && after.owner === before.owner && (isOwner(c) || !changed.length);
    }
    if (op === 'delete') return isOwner(c);
  }
  const sub = seg[2];
  if (sub === 'members') {
    if (op === 'get' || op === 'list') return isMember(c);
    if (op === 'create') {
      if (!(google && uid === seg[3])) return false;
      if (g('classes/' + c) && g('classes/' + c).owner === uid && after.role === 'owner') return true;
      const inv = after.code && g('invites/' + after.code);
      return after.role === 'teacher' && !!inv && inv.cid === c && inv.exp > Date.now();
    }
    if (op === 'update') return isOwner(c);
    if (op === 'delete') return google && (uid === seg[3] || isOwner(c));
  }
  if (sub === 'meta') { if (op === 'get') return signed; if (op === 'list') return false; return isMember(c); }
  if (sub === 'book') { if (op === 'get' || op === 'list') return signed; return isMember(c); }
  if (sub === 'keys') { if (op === 'get' || op === 'list') return false; return isMember(c); }
  if (sub === 'inbox') {
    if (op === 'get' || op === 'list') return signed;
    if (op === 'create') return signed && keysOnly(after, ['box', 'w', 't']) && isObj(after.box) && typeof after.box.ct === 'string' && after.box.ct.length <= 20000
      && typeof after.w === 'string' && after.w.length <= 40 && !!g('classes/' + c + '/keys/' + after.w);
    return isMember(c);
  }
  return false;
}
const deny = (op, p) => { denies.push(op + ' ' + p); return Object.assign(new Error('permission-denied: ' + op + ' ' + p), { code: 'permission-denied' }); };

function applyOps(ops, auth, st) {
  const next = new Map(st);
  for (const o of ops) {
    const p = o[1], before = next.get(p);
    if (o[0] === 'set') {
      const after = o[3] ? mergeDeep(before, o[2]) : resolve(o[2]);
      if (!allowed(before ? 'update' : 'create', p, auth, after, before, next)) throw deny(before ? 'update' : 'create', p);
      next.set(p, after);
    } else if (o[0] === 'del') {
      if (!allowed('delete', p, auth, null, before, next)) throw deny('delete', p);
      next.delete(p);
    }
  }
  return next;
}
function handle(b) {
  const auth = b.auth;
  switch (b.op) {
    case 'reset': store.clear(); denies.length = 0; return null;
    case 'console_set': store.set(b.path, b.data); return null;
    case 'dump': return Object.fromEntries([...store.entries()].filter(([k]) => !b.prefix || k.startsWith(b.prefix)));
    case 'denies': return denies.slice();
    case 'slow': if (b.ms) slow[b.path] = b.ms; else delete slow[b.path]; return null;
    case 'get': if (!allowed('get', b.path, auth, null, store.get(b.path), store)) throw deny('get', b.path); return store.has(b.path) ? clone(store.get(b.path)) : null;
    case 'list': {
      if (!allowed('list', b.path + '/x', auth, null, null, store)) throw deny('list', b.path);
      const depth = b.path.split('/').length + 1, out = [];
      for (const [k, v] of store) if (k.startsWith(b.path + '/') && k.split('/').length === depth) {
        if (b.field && b.since != null && !(+v[b.field] > b.since)) continue;
        out.push({ id: k.split('/').pop(), data: clone(v) });
      }
      return out;
    }
    case 'add': { const id = 'r' + tick().toString(36) + Math.random().toString(36).slice(2, 6); const p = b.path + '/' + id; const next = applyOps([['set', p, b.data]], auth, store); store.clear(); next.forEach((v, k) => store.set(k, v)); return id; }
    case 'write': { const next = applyOps(b.ops, auth, store); store.clear(); next.forEach((v, k) => store.set(k, v)); return null; }
    case 'commit': {
      if (!allowed('get', b.rev, auth, null, store.get(b.rev), store)) throw deny('get', b.rev);
      const cur = (store.get(b.rev) || {}).n || 0;
      if (cur !== b.expect) throw Object.assign(new Error('다른 기기에서 먼저 고쳤어요.'), { code: 'dw-stale' });
      const next = applyOps(b.ops.concat([['set', b.rev, { n: cur + 1, at: { __now: 1 } }]]), auth, store);
      store.clear(); next.forEach((v, k) => store.set(k, v)); return cur + 1;
    }
  }
  throw new Error('알 수 없는 op ' + b.op);
}

export function serve(port = 0) {
  const srv = http.createServer((req, res) => {
    if (req.url === '/__fb' && req.method === 'POST') {
      let body = ''; req.on('data', (d) => { body += d; });
      req.on('end', () => {
        const b = JSON.parse(body);
        const go = () => {
          let out; try { out = { ok: true, result: handle(b) }; } catch (e) { out = { ok: false, message: e.message, code: e.code || '' }; }
          res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
        };
        if (b.op === 'get' && slow[b.path]) setTimeout(go, slow[b.path]); else go();   // 늦게 답할 때는 그 시각의 값을 돌려줌
      });
      return;
    }
    let u = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
    if (!u.startsWith('/class-economy/')) { res.writeHead(404); return res.end(); }
    u = u.slice('/class-economy'.length);
    if (u.endsWith('/')) u += 'index.html';
    let f = path.join(ROOT, u);
    if (u === '/cloud/js/fb.js') f = path.join(ROOT, 'test/cloud/fb-mock.js');
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((ok) => srv.listen(port, '127.0.0.1', () => ok(srv)));
}
export const fbOp = (b) => handle(b);

if (process.argv[1] && process.argv[1].endsWith('mock.mjs')) serve(+(process.env.PORT || 8893)).then((s) => console.log('http://127.0.0.1:' + s.address().port + '/class-economy/'));
