// 돈워리 3 — 설치 없이 구글 로그인만으로 쓰는 판
// · 지금 돈워리 화면(index.html · app.js)을 그대로 쓰고, 저장하는 곳만 파이어베이스로 바꿈
// · 서버 코드(gas/Code.gs)를 미리보기처럼 이 브라우저 안에서 돌림. 구글 시트 대신 "가짜 표"를 쓰고,
//   그 표를 학급 키로 잠가서 Firestore 에 저장함 → 운영자도 학생 이름·잔액을 볼 수 없음
// · 선생님 기기(구글 로그인 + 학급 비밀번호): 표를 읽고 고침. 돈이 오가는 일은 모두 여기서
//   "내가 읽은 뒤로 다른 기기가 안 고쳤을 때만" 저장함 (fb.commit) — 두 기기가 동시에 고쳐도 돈이 사라지지 않게
// · 학생 기기(QR 하나): 표를 읽기만 함. 건의·비밀번호 바꾸기·상점지기 판매·은행직원 적금 접수는
//   "요청"(inbox)으로 남기고, 선생님 기기가 열릴 때 그 학생이 맞는지 확인한 뒤 표에 합침
import * as fb from './fb.js';
import * as C from './crypto.js';
import { Sheet, pwKey } from './sheet.js';

export const CLOUD_VERSION = '3.0.0';
const CID = (window.DW3 && window.DW3.cid) || '';
const BASE = location.origin + location.pathname;
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
const ss = { get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { sessionStorage.removeItem(k); } catch (e) {} } };
const never = () => new Promise(() => {});
const pad2 = (n) => (n < 10 ? '0' : '') + n;

// 학생 QR 로 들어왔으면 열쇠를 이 기기에 기억하고 주소창에서는 지움
function takeHash() {
  if (!CID || !location.hash) return false;
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('k') && h.get('w')) { ls.set('dw3:stu:' + CID, { k: h.get('k'), w: h.get('w') }); history.replaceState(null, '', location.pathname + location.search); return true; }
  return false;
}
takeHash();
window.addEventListener('hashchange', () => { if (takeHash()) location.reload(); });

// ================= 겉모습 (돈워리 색) =================
const style = document.createElement('style');
style.textContent = [
  '#dw3{position:fixed;inset:0;z-index:99990;overflow-y:auto;background:linear-gradient(160deg,#1b2a4a 0%,#14213b 60%,#1e4d3a 140%);display:flex;justify-content:center;align-items:flex-start;padding:40px 16px;font-family:"Noto Sans KR",sans-serif;word-break:keep-all}',
  '#dw3.over{background:rgba(2,8,23,.55);backdrop-filter:blur(3px);z-index:420}',
  '.dw3-card{background:#fff;border-radius:22px;width:480px;max-width:100%;padding:28px 26px;box-shadow:0 24px 60px rgba(2,8,23,.35);color:#0f172a}',
  '.dw3-card.wide{width:640px}',
  '.dw3-h{font-size:20px;font-weight:800;letter-spacing:-.4px;margin:0 0 4px}',
  '.dw3-sub{font-size:13px;color:#64748b;margin:0 0 18px;line-height:1.6}',
  '.dw3-card label{display:block;font-size:12.5px;font-weight:700;color:#334155;margin:12px 0 0}',
  '.dw3-card input,.dw3-card select{display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:11px 13px;border:1px solid #e2e8f0;border-radius:11px;font:inherit;font-size:14px}',
  '.dw3-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 18px;border:0;border-radius:12px;background:#1b2a4a;color:#fff;font:inherit;font-size:14px;font-weight:800;cursor:pointer;text-decoration:none}',
  '.dw3-btn:hover{background:#243759}.dw3-btn:disabled{opacity:.55;cursor:default}',
  '.dw3-btn.gold{background:#fbbf24;color:#3b2a05}.dw3-btn.gold:hover{background:#fcd34d}',
  '.dw3-btn.line{background:#fff;color:#1b2a4a;border:1px solid #cbd5e1}.dw3-btn.line:hover{background:#f8fafc}',
  '.dw3-btn.red{background:#fff;color:#dc2626;border:1px solid #fecaca}',
  '.dw3-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:16px}',
  '.dw3-msg{padding:10px 12px;border-radius:10px;margin:12px 0 0;font-weight:700;font-size:13px}',
  '.dw3-ok{background:#dcfce7;color:#14532d}.dw3-err{background:#fee2e2;color:#7f1d1d}.dw3-warn{background:#fef3c7;color:#78350f}',
  '.dw3-hint{font-size:12.5px;color:#64748b;line-height:1.65;margin:8px 0 0}',
  '.dw3-list a{display:flex;justify-content:space-between;align-items:center;min-height:48px;padding:0 16px;border:1px solid #e2e8f0;border-radius:12px;text-decoration:none;color:#0f172a;font-weight:800;margin-bottom:8px}',
  '.dw3-list a:hover{border-color:#fbbf24;background:#fffbeb}',
  '.dw3-code{font-family:ui-monospace,Menlo,monospace;font-size:20px;font-weight:800;letter-spacing:.06em;background:#fef3c7;color:#78350f;padding:14px;border-radius:12px;text-align:center;word-break:break-all}',
  '.dw3-sec{border-top:1px solid #f1f5f9;margin-top:18px;padding-top:16px}',
  '.dw3-sec h3{font-size:14.5px;font-weight:800;margin:0 0 6px}',
  '.dw3-qr{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:10px;width:200px}.dw3-qr svg{display:block;width:100%;height:auto}',
  '.dw3-top{display:flex;justify-content:space-between;align-items:center;gap:10px}',
  '.dw3-x{width:44px;height:44px;border:0;background:none;border-radius:12px;font-size:26px;color:#64748b;cursor:pointer}',
  '.dw3-foot{font-size:11.5px;color:#94a3b8;text-align:center;margin-top:18px}',
  '.dw3-chk{display:flex!important;gap:8px;align-items:center;font-weight:700}.dw3-chk input{width:auto!important;display:inline!important;margin:0!important}',
  '@media print{body>*:not(#dw3){display:none!important}#dw3{position:static;background:#fff}.dw3-noprint{display:none!important}}'
].join('');
document.head.appendChild(style);

function view(html, over) {
  let el = $('#dw3');
  if (!el) { el = document.createElement('div'); el.id = 'dw3'; document.body.appendChild(el); }
  el.className = over ? 'over' : '';
  el.innerHTML = html; el.scrollTop = 0;
  return el;
}
function closeView() { const el = $('#dw3'); if (el) el.remove(); }
function card(title, sub, body, wide) {
  return '<div class="dw3-card' + (wide ? ' wide' : '') + '"><div class="dw3-h">' + esc(title) + '</div>' + (sub ? '<p class="dw3-sub">' + esc(sub) + '</p>' : '') + body +
    '<div class="dw3-foot">돈워리 ' + CLOUD_VERSION + ' · 학생 이름과 잔액은 모두 암호화해서 저장합니다</div></div>';
}
function msg(sel, text, kind) { const el = typeof sel === 'string' ? $(sel) : sel; if (el) el.innerHTML = text ? '<div class="dw3-msg dw3-' + (kind || 'ok') + '">' + esc(text) + '</div>' : ''; }
function busy(b, on) { if (!b) return; b.disabled = on; if (on) { b.dataset.t = b.textContent; b.textContent = '잠시만요…'; } else if (b.dataset.t) b.textContent = b.dataset.t; }
function viewFail(e) { console.error(e); view(card('문제가 생겼어요', '', '<div class="dw3-msg dw3-err">' + esc(fb.errText(e)) + '</div><div class="dw3-row"><button type="button" class="dw3-btn" onclick="location.reload()">다시 불러오기</button></div>')); }

// ================= 상태 · 로그인 =================
const S = { user: null, mode: '', key: null, wtok: '', cls: null, pub: null, rev: 0, actor: null };
fb.init();
let firstUser; const userReady = new Promise((ok) => { firstUser = ok; });
let lastSig = null;
fb.onUser((u) => {
  S.user = u; const sig = u ? u.uid + (u.anon ? 'a' : 'g') : '-';
  if (lastSig === null) { lastSig = sig; firstUser(); return; }
  if (sig !== lastSig) { lastSig = sig; location.reload(); }   // 로그인·로그아웃하면 처음부터 다시
});
const CLS = 'classes/' + CID, BOOK = CLS + '/book', INBOX = CLS + '/inbox', REV = CLS + '/meta/rev';
const isTeacher = () => S.mode === 'teacher';

let opening = null;
function open() { if (!opening) opening = doOpen(); return opening; }
async function doOpen() {
  await userReady;
  if (!CID) { entry().catch(viewFail); return never(); }
  const u = S.user, stu = ls.get('dw3:stu:' + CID);
  if (u && !u.anon) {
    let cls = null; try { cls = await fb.get(CLS); } catch (e) { cls = null; }
    if (cls) {
      S.cls = cls; S.mode = 'teacher'; S.wtok = cls.wtok;
      S.key = await C.recallKey(CID);
      if (S.key) { try { await C.open(S.key, cls.crypto.check, CID + '/check'); } catch (e) { S.key = null; await C.forgetKey(CID); } }
      if (!S.key) { viewUnlock(); return never(); }
      return afterOpen();
    }
    if (!stu) { viewNotMember(); return never(); }
  }
  if (stu) {
    if (!u) { try { await fb.signInAnon(); } catch (e) { viewFail(e); } return never(); }   // 로그인되면 onUser 가 새로 고침
    S.mode = 'student'; S.wtok = stu.w;
    try { S.key = await C.importKeyUrl(stu.k); } catch (e) { ls.del('dw3:stu:' + CID); viewNeedQR('QR이 올바르지 않아요. 선생님 QR을 다시 찍어 주세요.'); return never(); }
    S.actor = ss.get('dw3:actor:' + CID);
    return afterOpen();
  }
  viewNeedQR(); return never();
}
async function afterOpen() {
  S.pub = await fb.get(CLS + '/meta/pub');
  if (!S.pub) throw new Error('이 학급을 찾을 수 없어요. 주소나 QR을 확인해 주세요.');
  ls.set('dw3:last', CID);
  await bootCode();
  await loadBook();
  try { await checkStudentKey(); } catch (e) { ls.del('dw3:stu:' + CID); viewNeedQR('QR이 바뀌었어요. 선생님이 새로 띄운 QR을 찍어 주세요.'); return never(); }
  afterReadyUi();
  return true;
}
// 학생 열쇠가 맞는지: 표 하나라도 풀리는지
async function checkStudentKey() { if (S.mode === 'student' && badDocs > 0 && !Object.keys(plainDocs).length) throw new Error('bad key'); }

// ================= Code.gs 를 이 브라우저에서 돌리기 =================
let CODE = null;
const book = { sheets: {}, getName() { return (S.pub && S.pub.name) || '돈워리'; }, getId() { return CID; }, getUrl() { return ''; },
  getSheetByName(n) { return this.sheets[n] || null; }, insertSheet(n) { const s = new Sheet(n); this.sheets[n] = s; return s; },
  getSheets() { return Object.keys(this.sheets).map((k) => this.sheets[k]); } };
let NOW = null;                      // 학생 요청을 다시 돌릴 때만, 그 요청을 넣은 시각으로 시계를 맞춤
const RealDate = Date;
function FakeDate() {
  const a = Array.prototype.slice.call(arguments);
  if (!a.length) return new RealDate(NOW !== null ? NOW : RealDate.now());
  return new (Function.prototype.bind.apply(RealDate, [null].concat(a)))();
}
FakeDate.prototype = RealDate.prototype; FakeDate.now = () => (NOW !== null ? NOW : RealDate.now()); FakeDate.UTC = RealDate.UTC; FakeDate.parse = RealDate.parse;
function formatDate(d, tz, fmt) {    // 늘 한국 시각으로
  if (!(d instanceof RealDate)) d = new RealDate(d);
  const k = new RealDate(d.getTime() + 9 * 3600000);
  const y = k.getUTCFullYear(), M = k.getUTCMonth() + 1, D = k.getUTCDate(), h = k.getUTCHours(), mi = k.getUTCMinutes(), s = k.getUTCSeconds();
  return fmt.replace(/yyyy|MM|dd|HH|mm|ss|M|d/g, (t) => ({ yyyy: y, MM: pad2(M), dd: pad2(D), HH: pad2(h), mm: pad2(mi), ss: pad2(s), M, d: D }[t]));
}
const trig = { timeBased() { return trig; }, atHour() { return trig; }, nearMinute() { return trig; }, everyDays() { return trig; }, create() { return trig; } };
const G = {
  SpreadsheetApp: { getActiveSpreadsheet() { return book; } },
  Utilities: { formatDate },
  Session: { getScriptTimeZone() { return 'Asia/Seoul'; } },
  ScriptApp: { getProjectTriggers() { return []; }, deleteTrigger() {}, newTrigger() { return trig; }, getService() { return { getUrl() { return BASE + '?c=' + CID; } }; } },
  ContentService: { createTextOutput(t) { return { setMimeType() { return t; } }; }, MimeType: { JSON: 'json' } },
  HtmlService: { createHtmlOutput() { return {}; }, XFrameOptionsMode: {} },
  Date: FakeDate,
  PWKEY: (n, pw) => pwKey(CID, n, pw),
  IS_TEACHER: () => isTeacher()
};
// 돈워리 3 에서만 다르게 하는 것 (Code.gs 뒤에 붙여 같은 이름의 함수를 덮음)
// · 학생 비밀번호는 그대로 두지 않고 PWKEY(학급·번호·비밀번호) 값으로 저장 — 학급 키로 표를 여는 학생 기기에서도 남의 비밀번호가 보이지 않게
// · 관리자 비밀번호 대신 구글 로그인
const OVERRIDE = `
function _ensurePassword(n,d){const sh=getSheet(SHEET_NAMES.PASSWORDS),rows=sheetToArray(SHEET_NAMES.PASSWORDS);if(rows.findIndex(r=>String(r[0])===String(n))<0)sh.appendRow([n,PWKEY(n,d)]);}
function _getStoredPw(n){const rows=sheetToArray(SHEET_NAMES.PASSWORDS),row=rows.find(r=>String(r[0])===String(n));return row&&row[1]!==''?String(row[1]):PWKEY(n,String(n));}
function _pwOk(n,pw){return PWKEY(n,String(pw))===_getStoredPw(n);}
function _setPwHash(n,h){const sh=getSheet(SHEET_NAMES.PASSWORDS),rows=sheetToArray(SHEET_NAMES.PASSWORDS),ri=rows.findIndex(r=>String(r[0])===String(n));if(ri>=0)sh.getRange(ri+2,2).setValue(h);else sh.appendRow([n,h]);return{ok:true};}
function setStudentPwAdmin(n,newPw){return _setPwHash(n,PWKEY(n,String(newPw)));}
function verifyStudentLogin(n,pw){
  const s=getStudents().find(x=>String(x.num)===String(n));
  if(!s)return{ok:false,msg:'학생을 찾을 수 없습니다.'};
  if(!_pwOk(n,pw))return{ok:false,msg:'비밀번호가 올바르지 않습니다.'};
  const data=_loadStudentData(n);
  if(!data)return{ok:false,msg:'학생 정보를 불러오지 못했습니다.'};
  return{ok:true,data:data};
}
function changeStudentPwDirect(n,cur,nw,cf){
  if(nw!==cf)return{ok:false,msg:'새 비밀번호가 일치하지 않습니다.'};
  if(!nw||String(nw).length<4)return{ok:false,msg:'비밀번호는 4자리 이상이어야 합니다.'};
  if(!_pwOk(n,cur))return{ok:false,msg:'현재 비밀번호가 올바르지 않습니다.'};
  setStudentPwAdmin(n,nw);return{ok:true};
}
function requestPwChange(){return{ok:false,msg:'비밀번호는 바로 바꿀 수 있어요.'};}
function getAllPasswords(){
  return getStudents().filter(s=>s.num!==''&&s.num!==null&&s.num!==undefined).map(s=>({num:_s(s.num),name:_s(s.name),
    password:_getStoredPw(s.num)===PWKEY(s.num,String(s.num))?_s(s.num):'(학생이 바꾼 비밀번호)'}));
}
function verifyAdminLogin(){return{ok:IS_TEACHER(),isDefault:false};}
function changeAdminPw(){return{ok:false,msg:'돈워리 3은 구글 로그인이 관리자 비밀번호를 대신해요.'};}
function getServerInfo(){return{ok:true,version:APP_VERSION,sheetUrl:''};}
function __reset(){_SETTINGS_CACHE=null;_initDone=false;}
`;
async function bootCode() {
  const r = await fetch(new URL('../../gas/Code.gs', import.meta.url), { cache: 'no-cache' });
  if (!r.ok) throw new Error('프로그램 파일을 받지 못했어요. 새로 고쳐 주세요.');
  const src = await r.text() + '\n' + OVERRIDE;
  const names = []; const re = /^function\s+([A-Za-z_$][\w$]*)\s*\(/gm; let m;
  while ((m = re.exec(src))) if (names.indexOf(m[1]) < 0) names.push(m[1]);
  const keys = Object.keys(G);
  const f = new Function(keys.join(','), src + '\n;return {' + names.map((n) => JSON.stringify(n) + ':' + n).join(',') + ',__table:_apiTable(),APP_VERSION:APP_VERSION};');
  CODE = f.apply(null, keys.map((k) => G[k]));
}
function run(fn, args) {
  const t = CODE.__table;
  if (!Object.prototype.hasOwnProperty.call(t, fn)) throw new Error('허용되지 않은 요청입니다: ' + fn);
  if (fn !== 'ping') CODE.ensureInit();
  const out = t[fn].apply(null, args || []);
  return out === undefined ? null : JSON.parse(JSON.stringify(out));
}

// ================= 표 ↔ Firestore =================
// 표 하나를 400줄씩 끊어 문서 하나에 담음 (이름~00, 이름~01 …). 바뀐 조각만 다시 잠가 올림
const PART = 400;
const enc = (v) => (v instanceof RealDate ? { __d: v.getTime() } : v);
const dec = (v) => (v && typeof v === 'object' && '__d' in v ? new RealDate(v.__d) : v);
const rowsJson = (rows) => JSON.stringify(rows.map((r) => r.map(enc)));
const rowsParse = (j) => JSON.parse(j).map((r) => r.map(dec));
const seal = (name, text) => C.seal(S.key, { t: text }, CID + '/book/' + name);
let encDocs = {};                    // 문서 이름 → Firestore 에서 받은 그대로 ({box, at} 또는 {gone})
let plainDocs = {};                  // 문서 이름 → 푼 글자 (서버에 있는 그대로)
let memo = {};                       // 문서 이름 → { iv, t } (같은 암호문을 다시 풀지 않게)
let cursor = '';
let pending = [];                    // 아직 표에 합치지 않은 학생 요청 [{id, t, fn, args, a, h}]
let baseline = '';                   // 표를 다시 만든 직후의 모습 (학생 기기에서 몰래 바뀌었는지 보려고)
let badDocs = 0;
let loadedAt = 0, inboxAt = 0;

function sheetsDocs() {
  const out = {};
  Object.keys(book.sheets).forEach((n) => {
    const rows = book.sheets[n].rows; if (n.indexOf('~') >= 0) return;
    if (!rows.length) { out[n + '~00'] = '[]'; return; }
    for (let i = 0; i < rows.length; i += PART) out[n + '~' + pad2(i / PART)] = rowsJson(rows.slice(i, i + PART));
  });
  return out;
}
const snapshot = () => JSON.stringify(sheetsDocs());
function rebuild() {
  const groups = {};
  Object.keys(plainDocs).sort().forEach((id) => { const n = id.split('~')[0]; (groups[n] = groups[n] || []).push(id); });
  const sheets = {};
  Object.keys(groups).forEach((n) => { let rows = []; groups[n].forEach((id) => { rows = rows.concat(rowsParse(plainDocs[id])); }); sheets[n] = new Sheet(n, rows); sheets[n]._trim(); });
  book.sheets = sheets;
  CODE.__reset();
  pending.forEach(replay);
  CODE.__reset();
  baseline = snapshot();
}
async function loadBook() {
  // 저장 차례(rev)를 반드시 먼저 읽고 그다음에 표를 읽음. 동시에 읽으면 "옛 표 + 새 차례"를 받을 수 있고,
  // 그 상태로 저장하면 다른 기기가 방금 한 일(보너스·판매)을 덮어써 버림. 이 순서면 최악이 "새 표 + 옛 차례"라 저장이 거절되고 다시 읽음
  const rev = await fb.get(REV).catch(() => null);
  const [r, ib] = await Promise.all([fb.listSince(BOOK, 'at', cursor), fb.list(INBOX).catch(() => [])]);
  S.rev = rev ? rev.n || 0 : 0;
  r.docs.forEach((d) => { encDocs[d.id] = d.data; });
  cursor = r.cursor;
  const next = {}; badDocs = 0;
  await Promise.all(Object.keys(encDocs).map(async (id) => {
    const d = encDocs[id]; if (!d || d.gone || !d.box) return;
    const m = memo[id]; if (m && m.iv === d.box.iv) { next[id] = m.t; return; }
    try { const t = (await C.open(S.key, d.box, CID + '/book/' + id)).t; memo[id] = { iv: d.box.iv, t }; next[id] = t; } catch (e) { badDocs++; }
  }));
  plainDocs = next;
  const acts = [];
  await Promise.all(ib.map(async (x) => {
    if (!x.data || !x.data.box) return;
    try { const o = await C.open(S.key, x.data.box, CID + '/inbox'); acts.push(Object.assign({ id: x.id, t: x.data.t || 0 }, o)); } catch (e) {}
  }));
  pending = acts.sort((a, b) => a.t - b.t);
  rebuild();
  loadedAt = inboxAt = Date.now();
}

// ---- 학생 요청: 학생 기기가 남기고, 선생님 기기가 확인해 표에 합침 ----
// 함수 이름 → 그 요청을 한 학생 번호가 어디 들어 있는지 (요청한 학생과 같아야 하고, 그 학생의 비밀번호 값이 맞아야 합침)
const STU = {
  submitSuggestion: (a) => a[0] && a[0].studentNum,
  _setPwHash: (a) => a[0],
  createSaving: (a) => a[0] && a[0].bankStaffNum,
  processBuyByShopkeeper: (a) => a[0] && a[0].shopkeeperNum,
  shopkeeperChangePrice: (a) => a[0] && a[0].shopkeeperNum,
  shopkeeperChangeStock: (a) => a[0] && a[0].shopkeeperNum,
  shopkeeperSaveItem: (a) => a[0] && a[0].shopkeeperNum,
  shopkeeperDeleteItem: (a) => a[0] && a[0].shopkeeperNum
};
function replay(x) {
  try {
    const who = STU[x.fn] ? STU[x.fn](x.args || []) : null;
    if (who == null || String(who) !== String(x.a)) return;
    if (CODE._getStoredPw(x.a) !== x.h) return;
    NOW = x.t || null;
    CODE.ensureInit(); CODE[x.fn].apply(null, x.args || []);
  } catch (e) { console.warn('학생 요청을 합치지 못했어요', x.fn, e); }
  finally { NOW = null; }
}
async function sendRequest(fn, args) {
  const body = { fn, args, a: S.actor.num, h: S.actor.h };
  await fb.add(INBOX, { box: await C.seal(S.key, body, CID + '/inbox'), w: S.wtok, t: fb.NOW });
}

// 선생님 기기: 바뀐 조각 + 합친 학생 요청 지우기를 한꺼번에 (다른 기기가 먼저 고쳤으면 dw-stale)
async function save() {
  const want = sheetsDocs(), ops = [];
  for (const n of Object.keys(want)) if (want[n] !== plainDocs[n]) ops.push(['set', BOOK + '/' + n, { box: await seal(n, want[n]), at: fb.NOW }]);
  Object.keys(plainDocs).forEach((n) => { if (!(n in want)) ops.push(['set', BOOK + '/' + n, { gone: true, at: fb.NOW }]); });   // 지우지 않고 '없어짐' 표시 — 바뀐 것만 묻는 다른 기기도 알 수 있게
  pending.forEach((x) => ops.push(['del', INBOX + '/' + x.id]));
  if (!ops.length) return;
  S.rev = await fb.commit(REV, S.rev, ops);
  plainDocs = want; pending = []; baseline = snapshot();
}

// ---- 하루 한 번: 적금 만기 · 물품 자동 리필 (시트판의 시간 트리거 대신, 선생님 기기가 열릴 때) ----
const kstDay = () => formatDate(new RealDate(), '', 'yyyy-MM-dd');
function daily() {
  CODE.ensureInit();
  const p = CODE._props(), today = kstDay();
  if (p.getProperty('DW3_DAILY') === today) return;
  try { CODE.processMatureSavings(); } catch (e) { console.warn(e); }
  try { CODE.processAutoRefill(); } catch (e) { console.warn(e); }
  p.setProperty('DW3_DAILY', today);
}

// ================= 화면이 부르는 곳 (api.js 의 call) =================
let chain = Promise.resolve();
export function call(fn, args) {
  const go = chain.then(() => callNow(fn, args || []));
  chain = go.catch(() => {});
  return go;
}
const READ = /^(get|load|refresh|verify|ping)/;
async function fresh() {
  if (isTeacher()) {
    if (Date.now() - inboxAt < 2500) return;
    const [rev, ib] = await Promise.all([fb.get(REV).catch(() => null), fb.list(INBOX).catch(() => [])]);
    inboxAt = Date.now();
    const known = {}; pending.forEach((x) => { known[x.id] = 1; });
    if ((rev ? rev.n || 0 : 0) !== S.rev || ib.some((x) => !known[x.id])) await loadBook();
  } else if (Date.now() - loadedAt > 15000) await loadBook();
}
async function callNow(fn, args) {
  await open();
  if (fn === 'getServerInfo') return { ok: true, version: CODE.APP_VERSION, sheetUrl: '', cloud: CLOUD_VERSION, name: book.getName() };
  await fresh();
  if (isTeacher()) {
    for (let i = 0; ; i++) {
      let out;
      try { daily(); out = run(fn, args); }
      catch (e) { rebuild(); throw e; }
      try { await save(); return out; }
      catch (e) {
        if (e && e.code === 'dw-stale' && i < 2) { await loadBook(); continue; }   // 다른 기기가 먼저 고침 → 새로 읽고 한 번 더
        await loadBook().catch(() => {});
        throw new Error(fb.errText(e));
      }
    }
  }
  return studentCall(fn, args);
}
async function studentCall(fn, args) {
  if (fn === 'verifyStudentLogin' || fn === 'refreshStudentData') {
    const out = run(fn, args);
    if (fn === 'verifyStudentLogin' && out && out.ok) { S.actor = { num: String(args[0]), h: pwKey(CID, args[0], args[1]) }; ss.set('dw3:actor:' + CID, S.actor); }
    return out;
  }
  if (fn === 'changeStudentPwDirect') {
    if (!S.actor || String(S.actor.num) !== String(args[0])) return { ok: false, msg: '로그아웃한 뒤 다시 로그인해 주세요.' };
    const out = run(fn, args);
    if (!out || !out.ok) { rebuild(); return out; }
    const nh = pwKey(CID, args[0], args[2]);
    try { await sendRequest('_setPwHash', [String(args[0]), nh]); } catch (e) { rebuild(); return { ok: false, msg: fb.errText(e) }; }
    pending.push({ id: '', t: Date.now(), fn: '_setPwHash', args: [String(args[0]), nh], a: S.actor.num, h: S.actor.h });
    S.actor.h = nh; ss.set('dw3:actor:' + CID, S.actor);
    return out;
  }
  if (STU[fn]) {
    const who = STU[fn](args);
    if (!S.actor || String(S.actor.num) !== String(who)) return { ok: false, msg: '로그아웃한 뒤 다시 로그인해 주세요.' };
    const out = run(fn, args);
    if (out && out.ok === false) { rebuild(); return out; }
    try { await sendRequest(fn, args); } catch (e) { rebuild(); return { ok: false, msg: fb.errText(e) }; }
    pending.push({ id: '', t: Date.now(), fn, args, a: S.actor.num, h: S.actor.h });
    return out;
  }
  const out = run(fn, args);
  if (snapshot() !== baseline) { rebuild(); if (!READ.test(fn)) throw new Error('이 일은 선생님 기기에서 해요.'); }
  return out;
}

// ================= 입구: 로그인 · 내 학급 · 새로 만들기 =================
async function entry() {
  view(card('돈워리 3', '불러오는 중…', ''));
  await userReady;
  if (S.user && !S.user.anon) return viewClasses();
  view(card('돈워리 3', '설치 없이, 구글 로그인만으로 쓰는 우리 반 경제',
    '<p class="dw3-hint" style="margin-top:0">선생님은 구글로 로그인해 학급 공간을 만들어요. 학생은 로그인하지 않고, 선생님이 띄운 QR을 찍으면 바로 들어와요.</p>' +
    '<div class="dw3-row"><button type="button" class="dw3-btn gold" id="dwG">구글로 로그인</button><a class="dw3-btn line" href="' + esc(BASE + '?demo') + '">미리보기</a></div><div id="dwM"></div>'));
  $('#dwG').onclick = () => fb.signInGoogle().catch((e) => msg('#dwM', fb.errText(e), 'err'));
}
let adminP = null;
function isAdmin() { if (!adminP) adminP = fb.get('admins/' + S.user.uid).then((d) => !!d).catch(() => false); return adminP; }
async function gateHash(pass) { const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('donworry-gate|' + String(pass).trim().normalize('NFC')))); return [...h].map((b) => (b < 16 ? '0' : '') + b.toString(16)).join(''); }
async function viewClasses() {
  let my = null; try { my = await fb.get('users/' + S.user.uid); } catch (e) { my = null; }
  const cl = (my && my.classes) || {}, ids = Object.keys(cl);
  view(card('내 학급', S.user.email || S.user.name,
    (ids.length ? '<div class="dw3-list">' + ids.map((id) => '<a href="' + esc(BASE + '?c=' + id) + '"><span>' + esc(cl[id]) + '</span><span class="dw3-hint" style="margin:0">열기</span></a>').join('') + '</div>'
      : '<p class="dw3-hint" style="margin-top:0">아직 학급이 없어요. 새로 만들거나, 함께 쓰는 선생님께 받은 초대 코드를 넣어 주세요.</p>') +
    '<div class="dw3-row"><button type="button" class="dw3-btn gold" id="dwNew">새 학급 만들기</button></div>' +
    '<div class="dw3-sec"><h3>초대 코드로 함께하기</h3><input id="dwInv" maxlength="12" autocomplete="off" placeholder="초대 코드 8자"><div class="dw3-row"><button type="button" class="dw3-btn line" id="dwJoin">함께하기</button><button type="button" class="dw3-btn line" id="dwOut">로그아웃</button></div></div><div id="dwM"></div>'));
  $('#dwOut').onclick = () => fb.signOut();
  $('#dwNew').onclick = () => viewCreate().catch(viewFail);
  if (await isAdmin()) { $('#dwNew').insertAdjacentHTML('afterend', '<button type="button" class="dw3-btn line" id="dwGate">가입 코드 (운영자)</button>'); $('#dwGate').onclick = () => viewGate(); }
  $('#dwJoin').onclick = async () => {
    const code = $('#dwInv').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 6) return msg('#dwM', '초대 코드를 확인해 주세요.', 'err');
    const b = $('#dwJoin'); busy(b, true);
    try {
      const inv = await fb.get('invites/' + code);
      if (!inv || inv.exp < Date.now()) throw new Error('초대 코드가 없거나 기한이 지났어요. 새 코드를 받아 주세요.');
      await fb.set('classes/' + inv.cid + '/members/' + S.user.uid, { role: 'teacher', code, name: S.user.name || '', joined: fb.NOW });
      const pub = await fb.get('classes/' + inv.cid + '/meta/pub');
      await fb.set('users/' + S.user.uid, { classes: { [inv.cid]: (pub && pub.name) || '학급' } }, true);
      location.href = BASE + '?c=' + inv.cid;
    } catch (e) { busy(b, false); msg('#dwM', fb.errText(e), 'err'); }
  };
}
function viewGate() {
  view(card('가입 코드 (운영자)', '새 학급을 만들 때 넣는 공통 코드',
    '<p class="dw3-hint" style="margin-top:0">이 코드를 아는 선생님만 새 학급을 만들 수 있어요. 바꾸면 그 뒤로는 새 코드만 통해요. 이미 만든 학급은 그대로예요.</p>' +
    '<label>새 가입 코드 <input id="dwGc" autocomplete="off" placeholder="예: 햇살-2027"></label>' +
    '<div class="dw3-row"><button type="button" class="dw3-btn" id="dwGs">저장</button><a class="dw3-btn line" href="' + esc(BASE + '?cloud') + '">← 내 학급</a></div><div id="dwM"></div>'));
  $('#dwGs').onclick = async () => {
    const v = $('#dwGc').value.trim(); if (v.length < 4) return msg('#dwM', '4자 이상으로 정해 주세요.', 'err');
    const b = $('#dwGs'); busy(b, true);
    try { await fb.set('gate/main', { hash: await gateHash(v), at: fb.NOW }); busy(b, false); msg('#dwM', '저장했어요. 선생님들께 이 코드를 알려 주세요.'); }
    catch (e) { busy(b, false); msg('#dwM', fb.errText(e), 'err'); }
  };
}
async function viewCreate() {
  const admin = await isAdmin();
  view(card('새 학급 만들기', '반마다 하나씩 만들어요',
    '<label>학급 이름 <input id="dwNm" maxlength="30" placeholder="예: 햇살초 6학년 1반"></label>' +
    (admin ? '' : '<label>가입 코드 <input id="dwGp" autocomplete="off" placeholder="운영자에게 받은 가입 코드"></label>') +
    '<div class="dw3-sec"><h3>학급 비밀번호 정하기</h3><p class="dw3-hint" style="margin-top:0">학생 이름과 잔액은 이 비밀번호로 잠가서 저장해요. 운영자도 풀 수 없어요. 새 기기에서 처음 열 때 한 번 넣어요.</p>' +
    '<label>학급 비밀번호 (8자 이상) <input id="dwPw" type="password" autocomplete="new-password"></label>' +
    '<label>한 번 더 <input id="dwPw2" type="password" autocomplete="new-password"></label></div>' +
    '<div class="dw3-row"><button type="button" class="dw3-btn gold" id="dwMk">만들기</button><a class="dw3-btn line" href="' + esc(BASE + '?cloud') + '">← 내 학급</a></div><div id="dwM"></div>'));
  $('#dwMk').onclick = async () => {
    const name = $('#dwNm').value.trim().replace(/\s+/g, ' '), pw = $('#dwPw').value, pw2 = $('#dwPw2').value, gp = admin ? '' : $('#dwGp').value.trim();
    if (!name) return msg('#dwM', '학급 이름을 적어 주세요.', 'err');
    if (!admin && !gp) return msg('#dwM', '가입 코드를 넣어 주세요.', 'err');
    if (pw.length < 8) return msg('#dwM', '비밀번호는 8자 이상으로 해 주세요.', 'err');
    if (pw !== pw2) return msg('#dwM', '두 비밀번호가 달라요.', 'err');
    const b = $('#dwMk'); busy(b, true);
    try {
      const cid = C.randId(24), wtok = C.randId(24), rc = C.newRecoveryCode(), key = await C.newTeamKey();
      const crypto = { wrap: await C.wrapKey(key, pw), recovery: await C.wrapKey(key, C.normRecovery(rc)), check: await C.seal(key, { ok: 1 }, cid + '/check') };
      const qbox = await C.seal(key, { k: await C.exportKeyUrl(key) }, cid + '/qbox');
      const uid = S.user.uid, doc = { owner: uid, name, created: fb.NOW, crypto, qbox, wtok, v: 1 };
      if (!admin) doc.gate = await gateHash(gp);
      await fb.set('classes/' + cid, doc);
      await fb.set('classes/' + cid + '/members/' + uid, { role: 'owner', name: S.user.name || '', joined: fb.NOW });
      await fb.batch([
        ['set', 'classes/' + cid + '/meta/pub', { name }],
        ['set', 'classes/' + cid + '/meta/rev', { n: 0, at: fb.NOW }],
        ['set', 'classes/' + cid + '/keys/' + wtok, { t: fb.NOW }],
        ['set', 'users/' + uid, { classes: { [cid]: name } }, true]
      ]);
      await C.rememberKey(cid, key);
      viewRecovery(cid, rc, name);
    } catch (e) { busy(b, false); msg('#dwM', String(e && e.code).includes('permission-denied') ? '학급을 만들 수 없어요. 가입 코드가 맞는지 확인해 주세요.' : fb.errText(e), 'err'); }
  };
}
function viewRecovery(cid, rc, name) {
  view(card('복구 코드를 적어 두세요', '학급 비밀번호를 잊었을 때 쓰는 하나뿐인 열쇠',
    '<p class="dw3-hint" style="margin-top:0">학급 비밀번호를 잊으면 이 코드로만 학생 이름과 잔액을 다시 열 수 있어요. 운영자도 대신 찾아 줄 수 없어요.</p>' +
    '<div class="dw3-code" id="dwRc">' + esc(rc) + '</div>' +
    '<div class="dw3-row dw3-noprint"><a class="dw3-btn line" id="dwMail" target="_blank" rel="noopener">내 메일로 보내 두기</a><button type="button" class="dw3-btn line" id="dwCp">복사</button><button type="button" class="dw3-btn line" onclick="window.print()">인쇄</button></div>' +
    '<p class="dw3-hint dw3-noprint">[내 메일로 보내 두기]를 누르면 로그인한 구글 메일로 보내는 편지가 열려요. [보내기]를 눌러야 보내져요.</p>' +
    '<label class="dw3-chk dw3-noprint"><input type="checkbox" id="dwOk"> 안전한 곳에 적어 두었어요</label><div class="dw3-row dw3-noprint"><button type="button" class="dw3-btn gold" id="dwGo" disabled>계속</button></div>'));
  const em = (S.user && S.user.email) || '';
  const body = '돈워리 3 복구 코드입니다. 이 편지를 지우지 말고 보관해 주세요.\n\n학급: ' + name + '\n복구 코드: ' + rc + '\n여는 주소: ' + BASE + '?c=' + cid + '\n\n학급 비밀번호를 잊었을 때, 비밀번호 칸에 이 복구 코드를 넣으면 열려요.';
  const su = '[돈워리] 복구 코드 — ' + name;
  const a = $('#dwMail');
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) { a.href = 'mailto:' + encodeURIComponent(em) + '?subject=' + encodeURIComponent(su) + '&body=' + encodeURIComponent(body); a.removeAttribute('target'); }
  else a.href = 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(em) + '&su=' + encodeURIComponent(su) + '&body=' + encodeURIComponent(body);
  $('#dwCp').onclick = () => navigator.clipboard && navigator.clipboard.writeText(rc);
  $('#dwOk').onchange = (e) => { $('#dwGo').disabled = !e.target.checked; };
  $('#dwGo').onclick = () => { location.href = BASE + '?c=' + cid; };
}
function viewNotMember() {
  view(card('이 학급의 선생님이 아니에요', (S.user && S.user.email) || '', '<p class="dw3-hint" style="margin-top:0">함께 쓰려면 이 학급의 선생님께 초대 코드를 받아 [내 학급]에서 넣어 주세요. 학생이라면 선생님 QR을 찍어 주세요.</p><div class="dw3-row"><a class="dw3-btn line" href="' + esc(BASE + '?cloud') + '">내 학급</a><button type="button" class="dw3-btn line" id="dwOut">다른 계정으로 로그인</button></div>'));
  $('#dwOut').onclick = () => fb.signOut();
}
function viewNeedQR(text) {
  view(card('QR로 들어와 주세요', '', (text ? '<div class="dw3-msg dw3-warn">' + esc(text) + '</div>' : '') + '<p class="dw3-hint">학생은 선생님이 띄운 QR을 찍으면 들어와요. 선생님이라면 구글로 로그인해 주세요.</p><div class="dw3-row"><button type="button" class="dw3-btn" id="dwG">선생님 구글 로그인</button></div><div id="dwM"></div>'));
  $('#dwG').onclick = () => fb.signInGoogle().catch((e) => msg('#dwM', fb.errText(e), 'err'));
}
async function unwrapAny(v) {
  const cr = S.cls.crypto;
  const key = C.looksLikeRecovery(v) ? await C.unwrapKey(cr.recovery, C.normRecovery(v), true) : await C.unwrapKey(cr.wrap, v, true);
  await C.open(key, cr.check, CID + '/check');
  return key;
}
function viewUnlock() {
  view(card(S.cls.name + ' 열기', '이 기기에서 처음 열 때 한 번만',
    '<label>학급 비밀번호 또는 복구 코드 <input id="dwPw" type="password" autocomplete="current-password"></label><div class="dw3-row"><button type="button" class="dw3-btn gold" id="dwGo">열기</button><a class="dw3-btn line" href="' + esc(BASE + '?cloud') + '">← 내 학급</a></div><div id="dwM"></div>'));
  const go = async () => {
    const v = $('#dwPw').value; if (!v) return;
    const b = $('#dwGo'); busy(b, true);
    try { const key = await unwrapAny(v); await C.rememberKey(CID, key); location.reload(); }
    catch (e) { busy(b, false); msg('#dwM', '비밀번호(또는 복구 코드)가 맞지 않아요.', 'err'); }
  };
  $('#dwGo').onclick = go; $('#dwPw').onkeydown = (e) => { if (e.key === 'Enter') go(); };
}

// ================= 학급 공간 (선생님): 학생 QR · 함께 쓰는 선생님 · 비밀번호 · 백업 =================
let qrLib = null;
function loadQr() {
  if (window.qrcode) return Promise.resolve();
  if (!qrLib) qrLib = new Promise((ok, no) => { const t = document.createElement('script'); t.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js'; t.onload = ok; t.onerror = () => no(new Error('QR 도구를 불러오지 못했어요.')); document.head.appendChild(t); });
  return qrLib;
}
function qrSvg(text) { if (typeof window.qrcode !== 'function') return '<p class="dw3-hint">QR 도구를 불러오지 못했어요. 아래 주소를 알려 주세요.</p>'; const q = window.qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); }
async function studentLink() { const q = await C.open(S.key, S.cls.qbox, CID + '/qbox'); return BASE + '?c=' + CID + '#k=' + q.k + '&w=' + S.cls.wtok; }
function download(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }

export async function spacePage() {
  await open(); if (!isTeacher()) return;
  await loadQr().catch(() => {});
  const link = await studentLink();
  const owner = S.cls.owner === S.user.uid;
  view('<div class="dw3-card wide"><div class="dw3-top"><div class="dw3-h">학급 공간 · ' + esc(book.getName()) + '</div><button type="button" class="dw3-x dw3-noprint" id="dwX" aria-label="닫기">&times;</button></div>' +
    '<p class="dw3-sub">' + esc(S.user.email || '') + ' 로 로그인했어요</p>' +
    '<div class="dw3-sec"><h3>학생 접속 QR</h3><p class="dw3-hint" style="margin-top:0">학생은 이 QR을 한 번 찍으면 그 기기에서 계속 들어와요. 번호와 비밀번호로 로그인해요.</p>' +
    '<div class="dw3-row" style="align-items:flex-start"><div class="dw3-qr">' + qrSvg(link) + '</div><div class="dw3-noprint" style="flex:1;min-width:200px"><input id="dwLink" readonly value="' + esc(link) + '"><div class="dw3-row"><button type="button" class="dw3-btn line" id="dwCopy">주소 복사</button><button type="button" class="dw3-btn line" onclick="window.print()">인쇄</button></div></div></div></div>' +
    '<div class="dw3-sec dw3-noprint"><h3>함께 쓰는 선생님</h3><p class="dw3-hint" style="margin-top:0">초대 코드를 만들어 알려 주면, 그 선생님이 [내 학급]에서 넣고 들어와요. 학급 비밀번호도 함께 알려 주세요. 코드는 사흘 동안만 써요.</p><div class="dw3-row"><button type="button" class="dw3-btn line" id="dwInvite">초대 코드 만들기</button></div><div id="dwInvM"></div></div>' +
    '<div class="dw3-sec dw3-noprint"><h3>학급 비밀번호 바꾸기</h3>' + (owner ? '<label>지금 비밀번호 또는 복구 코드 <input id="dwOld" type="password"></label><label>새 비밀번호 (8자 이상) <input id="dwNew1" type="password" autocomplete="new-password"></label><label>한 번 더 <input id="dwNew2" type="password" autocomplete="new-password"></label><div class="dw3-row"><button type="button" class="dw3-btn line" id="dwPwGo">바꾸기</button></div>' : '<p class="dw3-hint" style="margin-top:0">학급을 만든 선생님만 바꿀 수 있어요.</p>') + '<div id="dwPwM"></div></div>' +
    '<div class="dw3-sec dw3-noprint"><h3>백업</h3><p class="dw3-hint" style="margin-top:0">모든 표를 파일 하나로 받아 둡니다. 이 파일은 잠겨 있지 않으니 안전한 곳에 두세요.</p><div class="dw3-row"><button type="button" class="dw3-btn line" id="dwBk">백업 파일 받기</button>' + (owner ? '<label class="dw3-btn line" style="margin:0">백업에서 되살리기<input type="file" id="dwRs" accept=".json,application/json" style="display:none"></label>' : '') + '</div><div id="dwBkM"></div></div>' +
    '<div class="dw3-sec dw3-noprint"><div class="dw3-row" style="margin-top:0"><a class="dw3-btn line" href="' + esc(BASE + '?cloud') + '">내 학급 목록</a><button type="button" class="dw3-btn line" id="dwOut">로그아웃</button></div></div>' +
    '<div class="dw3-foot">돈워리 ' + CLOUD_VERSION + '</div></div>', true);
  $('#dwX').onclick = closeView;
  $('#dw3').onclick = (e) => { if (e.target.id === 'dw3') closeView(); };
  $('#dwCopy').onclick = () => { $('#dwLink').select(); try { navigator.clipboard.writeText(link); } catch (e) { document.execCommand('copy'); } };
  $('#dwOut').onclick = async () => { await C.forgetKey(CID); ls.del('dw3:last'); fb.signOut(); };
  $('#dwInvite').onclick = async () => {
    const b = $('#dwInvite'); busy(b, true);
    try {
      const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', r = C.rand(8); let code = ''; for (let i = 0; i < 8; i++) code += A[r[i] % A.length];
      await fb.set('invites/' + code, { cid: CID, by: S.user.uid, exp: Date.now() + 3 * 864e5 });
      busy(b, false); $('#dwInvM').innerHTML = '<div class="dw3-code" style="margin-top:12px">' + esc(code) + '</div>';
    } catch (e) { busy(b, false); msg('#dwInvM', fb.errText(e), 'err'); }
  };
  if (owner) $('#dwPwGo').onclick = async () => {
    const o = $('#dwOld').value, n1 = $('#dwNew1').value, n2 = $('#dwNew2').value;
    if (n1.length < 8) return msg('#dwPwM', '새 비밀번호는 8자 이상으로 해 주세요.', 'err');
    if (n1 !== n2) return msg('#dwPwM', '두 비밀번호가 달라요.', 'err');
    const b = $('#dwPwGo'); busy(b, true);
    try { const key = await unwrapAny(o); const wrap = await C.wrapKey(key, n1); await fb.set(CLS, { crypto: Object.assign({}, S.cls.crypto, { wrap }) }, true); S.cls.crypto.wrap = wrap; busy(b, false); msg('#dwPwM', '바꿨어요. 다른 기기는 그대로 열려 있어요. 새 기기에서는 새 비밀번호를 넣어요.'); }
    catch (e) { busy(b, false); msg('#dwPwM', e && e.code ? fb.errText(e) : '지금 비밀번호(또는 복구 코드)가 맞지 않아요.', 'err'); }
  };
  $('#dwBk').onclick = () => {
    const out = { app: 'donworry', v: CLOUD_VERSION, name: book.getName(), at: new RealDate().toISOString(), sheets: {} };
    Object.keys(book.sheets).forEach((n) => { out.sheets[n] = book.sheets[n].rows.map((r) => r.map(enc)); });
    download('돈워리_백업_' + kstDay() + '.json', JSON.stringify(out));
  };
  if (owner) $('#dwRs').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (!j || j.app !== 'donworry' || !j.sheets) throw new Error('돈워리 백업 파일이 아니에요.');
      if (!window.confirm('지금 학급의 모든 표를 이 백업(' + (j.at || '').slice(0, 10) + ')으로 바꿀까요? 되돌릴 수 없어요.')) return;
      await call('ping', []);   // 줄 세우기: 다른 저장이 끝난 뒤에
      const sheets = {}; Object.keys(j.sheets).forEach((n) => { sheets[n] = new Sheet(n, j.sheets[n].map((r) => r.map(dec))); });
      book.sheets = sheets; CODE.__reset();
      await save();
      msg('#dwBkM', '되살렸어요. 화면을 새로 고칩니다.'); setTimeout(() => location.reload(), 900);
    } catch (err) { msg('#dwBkM', fb.errText(err), 'err'); await loadBook().catch(() => {}); }
  };
}

// ================= 돈워리 화면에 맞추기 =================
function afterReadyUi() {
  const apply = () => {
    const tabs = $$('#login-screen .login-tab');
    if (isTeacher()) {
      const pw = $('#admin-pw'); if (pw) { pw.value = 'google'; const row = pw.closest('.form-row'); if (row) row.style.display = 'none'; }
      const hint = $('#form-teacher .login-hint'); if (hint) hint.textContent = (S.user.email || '구글 계정') + ' 로 확인했어요';
      if (!ss.get('dw3:tab')) { try { window.switchLoginTab('teacher'); } catch (e) {} ss.set('dw3:tab', 1); }
      const nav = $('.sidebar-nav');
      if (nav && !$('#dw3-nav')) {
        nav.insertAdjacentHTML('beforeend', '<div class="nav-item" id="dw3-nav"><i class="ti ti-cloud"></i><span>학급 공간 · QR</span></div>');
        $('#dw3-nav').onclick = () => spacePage().catch(viewFail);
      }
      // 학생 기기에서 온 요청(판매·적금 접수·건의)을 가만히 있어도 1분마다 합쳐 둠 — 교실에 켜 둔 선생님 기기
      if (!window.__dw3poll) window.__dw3poll = setInterval(() => { if (document.visibilityState === 'visible') call('ping', []).catch(() => {}); }, 60000);
    } else if (tabs[1]) tabs[1].style.display = 'none';
    const hintS = $('#form-student .login-hint'); if (hintS && !isTeacher()) hintS.innerHTML = '초기 비밀번호는 <strong>출석번호</strong>입니다';
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply); else apply();
}

export const info = () => ({ mode: S.mode, name: book.getName(), version: CLOUD_VERSION, cid: CID });
window.DW3API = { call, spacePage, info, version: CLOUD_VERSION };
if (!CID) open();   // 학급 없이 들어오면(?cloud) 바로 입구 화면
