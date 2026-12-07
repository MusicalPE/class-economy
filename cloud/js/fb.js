// 돈워리 3 — 파이어베이스와 이야기하는 곳은 이 파일 하나 (시험 때는 test/cloud/fb-mock.js 로 바꿔 끼움)
// 값 안의 특별한 표시: DEL 지우기 · NOW 서버 시각
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signInAnonymously, signOut as fbSignOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { initializeFirestore, doc, collection, getDoc as fsGet, setDoc as fsSet, deleteDoc as fsDelete, addDoc as fsAdd, getDocs, query, where, writeBatch, runTransaction, deleteField, serverTimestamp, Timestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig } from '../firebase-config.js';

export const DEL = { __del: 1 };
export const NOW = { __now: 1 };

let app, auth, db, userKnown;
export function init() {
  if (app) return;
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
  getRedirectResult(auth).catch(() => {});
  userKnown = new Promise((ok) => { const off = onAuthStateChanged(auth, () => { off(); ok(); }); });
}
export function ready() { return userKnown; }

// ---- 로그인 ----
function wrapUser(u) { return u ? { uid: u.uid, anon: u.isAnonymous, name: u.displayName || '', email: u.email || '' } : null; }
export function onUser(cb) { return onAuthStateChanged(auth, (u) => cb(wrapUser(u))); }
export function user() { return wrapUser(auth.currentUser); }
export async function signInGoogle() {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  try { await signInWithPopup(auth, p); }
  catch (e) {
    if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) return signInWithRedirect(auth, p);
    if (e && (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request')) return;
    throw e;
  }
}
export async function signInAnon() { if (auth.currentUser) return; await signInAnonymously(auth); }
export function signOut() { return fbSignOut(auth); }

// ---- 문서 ----
function conv(v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if ('__del' in v) return deleteField();
    if ('__now' in v) return serverTimestamp();
    const o = {}; for (const k in v) o[k] = conv(v[k]); return o;
  }
  return v;
}
function plain(v) {
  if (v instanceof Timestamp) return v.toMillis();
  if (v && typeof v === 'object' && !Array.isArray(v)) { const o = {}; for (const k in v) o[k] = plain(v[k]); return o; }
  if (Array.isArray(v)) return v.map(plain);
  return v;
}
const ref = (p) => doc(db, p);
export async function get(path) { const s = await fsGet(ref(path)); return s.exists() ? plain(s.data()) : null; }
export function set(path, data, merge) { return fsSet(ref(path), conv(data), merge ? { merge: true } : {}); }
export async function add(colPath, data) { const r = await fsAdd(collection(db, colPath), conv(data)); return r.id; }
export function del(path) { return fsDelete(ref(path)); }
export async function list(colPath) { const q = await getDocs(collection(db, colPath)); return q.docs.map((d) => ({ id: d.id, data: plain(d.data()) })); }
// 그 뒤로 바뀐 문서만 (field 가 서버 시각인 문서). cursor 는 지난번에 받은 글자, 비우면 전부
export async function listSince(colPath, field, cursor) {
  const col = collection(db, colPath); let q = col;
  if (cursor) { const p = String(cursor).split('.'); q = query(col, where(field, '>', new Timestamp(+p[0], +p[1]))); }
  const snap = await getDocs(q); let max = null;
  snap.docs.forEach((d) => { const v = d.data()[field]; if (v instanceof Timestamp && (!max || v.valueOf() > max.valueOf())) max = v; });
  return { docs: snap.docs.map((d) => ({ id: d.id, data: plain(d.data()) })), cursor: max ? max.seconds + '.' + max.nanoseconds : (cursor || '') };
}
function put(w, o) {
  if (o[0] === 'set') w.set(ref(o[1]), conv(o[2]), o[3] ? { merge: true } : {});
  else if (o[0] === 'del') w.delete(ref(o[1]));
}
export async function batch(ops) {
  for (let i = 0; i < ops.length; i += 450) { const b = writeBatch(db); ops.slice(i, i + 450).forEach((o) => put(b, o)); await b.commit(); }
}
// 돈을 다루므로 "내가 읽은 뒤로 아무도 안 고쳤을 때만" 저장함.
// revPath 문서의 n 이 expect 와 같을 때만 ops 를 쓰고 n 을 하나 올림. 다르면 code 'dw-stale' 오류 → 새로 읽고 다시 함
export async function commit(revPath, expect, ops) {
  const head = ops.slice(0, 480), rest = ops.slice(480);
  const n = await runTransaction(db, async (tx) => {
    const s = await tx.get(ref(revPath)); const cur = s.exists() ? (s.data().n || 0) : 0;
    if (cur !== expect) throw Object.assign(new Error('다른 기기에서 먼저 고쳤어요.'), { code: 'dw-stale' });
    head.forEach((o) => put(tx, o));
    tx.set(ref(revPath), { n: cur + 1, at: serverTimestamp() });
    return cur + 1;
  });
  if (rest.length) await batch(rest);   // 백업 되살리기처럼 아주 많을 때만
  return n;
}
export function errText(e) {
  const c = (e && e.code) || '';
  if (c.includes('permission-denied')) return '권한이 없어요. 로그인했는지, 이 학급의 선생님인지 확인해 주세요.';
  if (c.includes('unavailable') || c.includes('network')) return '인터넷 연결을 확인해 주세요.';
  if (c.includes('admin-restricted-operation') || c.includes('operation-not-allowed')) return '학생 입장(익명 로그인)이 아직 켜져 있지 않아요. (운영자: 파이어베이스 Authentication → 로그인 방법 → 익명 사용 설정)';
  if (c.includes('unauthorized-domain')) return '이 주소에서는 구글 로그인을 쓸 수 없어요. (운영자: 파이어베이스 승인된 도메인 확인)';
  return (e && e.message) || String(e);
}
