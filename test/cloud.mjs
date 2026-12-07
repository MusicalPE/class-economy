// 돈워리 3 (클라우드) 화면 검사 — 가짜 파이어베이스로 선생님·학생 흐름을 실제로 밟아 봄
import { chromium } from 'playwright';
import fs from 'fs';
import { serve, fbOp } from './cloud/mock.mjs';

const QR_STUB = 'window.qrcode=function(){var t="";return{addData:function(x){t=x},make:function(){},createSvgTag:function(){return \'<svg xmlns="http://www.w3.org/2000/svg" data-qr="\'+t.replace(/"/g,"")+\'" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>\'}}};';

export async function runCloud(add) {
  const srv = await serve(0);
  const BASE = 'http://127.0.0.1:' + srv.address().port + '/class-economy/';
  const browser = await chromium.launch(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
  const errs = [];
  async function ctx(user, w = 1280, h = 860, signed) {
    const c = await browser.newContext({ viewport: { width: w, height: h } });
    await c.route('**/*', (r) => {
      const u = r.request().url();
      if (u.startsWith(BASE) || u.includes('/__fb')) return r.continue();
      if (u.includes('qrcode')) return r.fulfill({ status: 200, contentType: 'text/javascript', body: QR_STUB });
      return r.abort();
    });
    const p = await c.newPage();
    p.setDefaultTimeout(15000);
    p.on('pageerror', (e) => errs.push(String(e)));
    p.on('dialog', (d) => d.accept());
    await p.goto(BASE + 'manifest.webmanifest');
    await p.evaluate((u) => { localStorage.clear(); sessionStorage.clear(); if (u) localStorage.setItem('mock-google', JSON.stringify(u)); if (u && u.signed) localStorage.setItem('mock-user', JSON.stringify(Object.assign({ anon: false }, u))); }, signed ? Object.assign({ signed: 1 }, user) : user);
    return { c, p };
  }
  const T1 = { uid: 't1', name: '김선생', email: 't1@example.com' };
  const PW = 'sunny-2026!';
  const tcall = (p, fn, args) => p.evaluate(([f, a]) => window.call.apply(null, [f].concat(a)), [fn, args || []]);
  try {
    fbOp({ op: 'reset' });
    fbOp({ op: 'console_set', path: 'gate/main', data: { hash: '' } });

    /* ── 1. 입구 · 학급 만들기 ── */
    const { p: t } = await ctx(T1);
    await t.goto(BASE + '?cloud');
    await t.waitForSelector('#dwG');
    add('입구: 구글 로그인 단추', true);
    await t.click('#dwG');
    await t.waitForSelector('#dwNew');
    await t.click('#dwNew');
    await t.waitForSelector('#dwNm');
    await t.fill('#dwNm', '햇살초 6학년 1반');
    await t.fill('#dwGp', '틀린코드'); await t.fill('#dwPw', PW); await t.fill('#dwPw2', PW);
    await t.click('#dwMk'); await t.waitForTimeout(400);
    add('만들기: 가입 코드가 틀리면 막힘', /가입 코드/.test(await t.textContent('#dwM')));
    // 운영자가 가입 코드를 정해 둠
    const gh = await t.evaluate(async () => { const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('donworry-gate|햇살-2027'))); return [...h].map((b) => (b < 16 ? '0' : '') + b.toString(16)).join(''); });
    fbOp({ op: 'console_set', path: 'gate/main', data: { hash: gh } });
    await t.fill('#dwGp', '햇살-2027'); await t.click('#dwMk');
    await t.waitForSelector('#dwRc', { timeout: 20000 });
    const rc = (await t.textContent('#dwRc')).trim();
    add('만들기: 복구 코드가 나옴', /^[A-Z0-9]{4}(-[A-Z0-9]{4}){4}$/.test(rc), rc);
    await t.check('#dwOk'); await t.click('#dwGo');
    await t.waitForURL(/\?c=/);
    const cid = /c=([a-z0-9]+)/.exec(t.url())[1];
    await t.waitForFunction(() => document.querySelector('#admin-pw') && document.querySelector('#admin-pw').value === 'google');
    add('선생님 기기: 비밀번호 칸 없이 구글로 확인', !(await t.isVisible('#admin-pw')));
    await t.evaluate(() => window.doAdminLogin());
    await t.waitForSelector('#admin-screen.show, .app-screen.show', { timeout: 20000 });
    add('선생님: 관리자 화면이 열림', true);
    add('선생님: 왼쪽 메뉴에 학급 공간', await t.isVisible('#dw3-nav'));

    /* ── 2. 학생 등록 · 보너스 ── */
    for (const [n, nm] of [[1, '김하늘'], [2, '이바다'], [3, '박가온']]) await tcall(t, 'saveStudent', [{ editIdx: -1, num: n, name: nm, balance: 3000 }]);
    await tcall(t, 'treasuryDeposit', [{ type: '기타수입', detail: '운영비', amount: 50000, month: 12 }]);
    const bonus = await tcall(t, 'payBonus', [{ studentNums: ['1', '2'], amount: 1000, reason: '청소', month: 12 }]);
    add('선생님: 보너스 지급', bonus && bonus.ok !== false, JSON.stringify(bonus).slice(0, 80));
    const st1 = await tcall(t, 'loadAll');
    add('선생님: 잔액 반영 (4,000원)', st1.students.find((s) => s.num === '1').balance === 4000);
    // 저장된 것은 모두 암호문
    const dump = fbOp({ op: 'dump', prefix: 'classes/' + cid + '/book/' });
    const raw = JSON.stringify(dump);
    add('저장: 학생 이름이 그대로 저장되지 않음', !raw.includes('김하늘') && Object.keys(dump).length > 5, Object.keys(dump).length + '개 문서');
    add('저장: 표 이름 조각으로 저장', Object.keys(dump).some((k) => k.endsWith('/학생~00')));

    /* ── 3. 새로 고쳐도 그대로 ── */
    await t.reload();
    await t.waitForFunction(() => document.querySelector('#admin-pw') && document.querySelector('#admin-pw').value === 'google');
    const again = await tcall(t, 'loadAll');
    add('새로 고침: 학생 3명·금고 그대로', again.students.length === 3 && again.treasuryBalance === 48000, again.treasuryBalance);

    /* ── 4. 학생 QR ── */
    await t.evaluate(() => window.CE_cloudSpace());
    await t.waitForSelector('#dwLink');
    const link = await t.inputValue('#dwLink');
    add('학급 공간: 학생 QR 주소', link.includes('?c=' + cid + '#k=') && link.includes('&w='));
    add('학급 공간: QR 그림', await t.isVisible('.dw3-qr svg'));
    await t.click('#dwX');

    const { p: s } = await ctx(null, 420, 860);
    await s.goto(link);
    await s.waitForFunction(() => { const o = document.querySelector('#login-num option[value="1"]'); return !!o; }, null, { timeout: 20000 });
    add('학생 기기: QR로 들어오면 번호 목록', true);
    add('학생 기기: 주소창에서 열쇠가 지워짐', !s.url().includes('#k='));
    add('학생 기기: 교사 로그인 탭 숨김', !(await s.isVisible('#login-screen .login-tab:nth-child(2)')));
    const bad = await tcall(s, 'verifyStudentLogin', ['1', '9999']);
    add('학생: 틀린 비밀번호는 막힘', bad && bad.ok === false);
    await s.selectOption('#login-num', '1'); await s.fill('#login-pw', '1');
    await s.evaluate(() => window.doStudentLogin());
    await s.waitForSelector('#student-screen.show, #student-screen[style*="block"]', { timeout: 15000 }).catch(() => {});
    const me = await tcall(s, 'refreshStudentData', ['1']);
    add('학생: 내 잔액 4,000원', me && me.student && me.student.balance === 4000);
    // 학생 기기는 돈을 직접 못 고침
    let blocked = '';
    try { await tcall(s, 'payBonus', [{ studentNums: ['1'], amount: 100, reason: 'x', month: 12 }]); } catch (e) { blocked = String(e.message || e); }
    add('학생 기기: 보너스 같은 선생님 일은 막힘', /선생님 기기/.test(blocked), blocked.slice(0, 40));
    const me2 = await tcall(s, 'refreshStudentData', ['1']);
    add('학생 기기: 막힌 뒤 잔액 그대로', me2.student.balance === 4000);
    // 건의 보내기 → 선생님 기기가 합침
    const sug = await tcall(s, 'submitSuggestion', [{ studentNum: 1, category: '상점 물품', title: '지우개 팔아 주세요', body: '지우개가 없어요', reason: '' }]);
    add('학생: 건의 보내기', sug && sug.ok);
    // 남의 이름으로 보내기는 안 됨
    const fake = await tcall(s, 'submitSuggestion', [{ studentNum: 2, category: '기타', title: '가짜', body: '가짜', reason: '' }]);
    add('학생: 다른 학생 이름으로는 못 보냄', fake && fake.ok === false);
    // 비밀번호 바꾸기
    const ch = await tcall(s, 'changeStudentPwDirect', ['1', '1', '7777', '7777']);
    add('학생: 비밀번호 바꾸기', ch && ch.ok);
    const inbox = fbOp({ op: 'dump', prefix: 'classes/' + cid + '/inbox/' });
    add('학생 요청: 암호문으로 2건', Object.keys(inbox).length === 2 && !JSON.stringify(inbox).includes('7777') && !JSON.stringify(inbox).includes('지우개'));

    await t.waitForTimeout(2700);   // 선생님 기기는 2.5초에 한 번씩 학생 요청을 살핌
    const sugs = await tcall(t, 'getSuggestions', [null]);
    add('선생님: 학생 건의가 들어옴', sugs.some((x) => x.title === '지우개 팔아 주세요'), sugs.length);
    add('선생님: 합친 요청은 지움', Object.keys(fbOp({ op: 'dump', prefix: 'classes/' + cid + '/inbox/' })).length === 0);
    const pws = await tcall(t, 'getAllPasswords');
    add('선생님: 바꾼 비밀번호는 보이지 않음', pws.find((x) => x.num === '1').password.includes('바꾼') && pws.find((x) => x.num === '2').password === '2');
    const pwRaw = JSON.stringify(fbOp({ op: 'dump', prefix: 'classes/' + cid }));
    add('저장: 바꾼 비밀번호 글자가 어디에도 없음', !pwRaw.includes('7777'));
    const relog = await tcall(s, 'verifyStudentLogin', ['1', '7777']);
    add('학생: 새 비밀번호로 로그인', relog && relog.ok);

    /* ── 4-2. 상점지기 학생이 자기 기기에서 판매 → 선생님 기기가 합침 ── */
    await tcall(t, 'assignJob', [2, '상점지기']);
    await s.waitForTimeout(15100);   // 학생 기기는 15초마다 새로 읽음
    const sk = await tcall(s, 'verifyStudentLogin', ['2', '2']);
    add('상점지기 학생 로그인', sk && sk.ok && sk.data.shopPerms.length > 0);
    const sale = await tcall(s, 'processBuyByShopkeeper', [{ shopkeeperNum: 2, buyerNum: 1, itemIdx: 2, qty: 1, month: 12 }]);
    add('상점지기: 판매 (간식 쿠폰 1,500원)', sale && sale.ok !== false, JSON.stringify(sale).slice(0, 80));
    const noPerm = await tcall(s, 'processBuyByShopkeeper', [{ shopkeeperNum: 1, buyerNum: 2, itemIdx: 2, qty: 1, month: 12 }]);
    add('상점지기: 다른 학생 이름으로는 못 팖', noPerm && noPerm.ok === false);
    await t.waitForTimeout(2700);
    const afterSale = await tcall(t, 'loadAll');
    add('선생님 기기가 판매를 합침: 1번 잔액 4,000→2,500', afterSale.students.find((x) => x.num === '1').balance === 2500, afterSale.students.find((x) => x.num === '1').balance);
    add('판매 대금은 금고로 (48,000+1,500)', afterSale.treasuryBalance === 49500, afterSale.treasuryBalance);

    /* ── 4-3. 선생님 메뉴를 모두 열어 봄 ── */
    await t.evaluate(() => { try { closeUpdateGuide(); } catch (e) {} });
    const navs = await t.$$eval('.sidebar-nav .nav-item', (xs) => xs.map((x) => x.getAttribute('onclick') || x.id));
    for (const n of navs) {
      if (!n || !/showPage/.test(n)) continue;
      await t.evaluate((code) => { eval(code); }, n);
      await t.waitForTimeout(250);
    }
    add('선생님 메뉴 ' + navs.filter((n) => /showPage/.test(n || '')).length + '개를 열어도 오류 없음', errs.length === 0, errs[0]);

    /* ── 5. 두 선생님 기기가 동시에 (돈이 사라지지 않음) ── */
    const { p: t2 } = await ctx(T1, 1280, 860, true);   // 이미 구글로 로그인한 다른 기기
    await t2.goto(BASE + '?c=' + cid);
    await t2.waitForSelector('#dwPw');
    add('다른 기기: 처음엔 학급 비밀번호를 물음', true);
    await t2.fill('#dwPw', rc); await t2.click('#dwGo');
    await t2.waitForFunction(() => document.querySelector('#admin-pw') && document.querySelector('#admin-pw').value === 'google', null, { timeout: 20000 });
    add('다른 기기: 복구 코드로 열림', true);
    // 여러 번 겹쳐 봄 (읽는 순서가 어긋나면 가끔만 드러나서) — 10원씩 5번 × 두 기기
    await tcall(t2, 'loadAll'); await tcall(t, 'loadAll');
    for (let k = 0; k < 5; k++) {
      await Promise.all([
        tcall(t, 'payBonus', [{ studentNums: ['3'], amount: 10, reason: '가' + k, month: 12 }]),
        tcall(t2, 'payBonus', [{ studentNums: ['3'], amount: 10, reason: '나' + k, month: 12 }]),
        t.waitForTimeout(k * 37 % 90).then(() => tcall(t2, 'loadAll'))
      ]);
    }
    // 일부러 어긋나게: 2번 기기가 새로 읽는 동안(저장 차례 읽기가 늦게 옴) 1번 기기가 저장 → 그래도 둘 다 남아야 함
    await t.waitForTimeout(2700);
    await tcall(t, 'payBonus', [{ studentNums: ['3'], amount: 10, reason: '다', month: 12 }]);
    fbOp({ op: 'slow', path: 'classes/' + cid + '/meta/rev', ms: 700 });
    const late = tcall(t2, 'payBonus', [{ studentNums: ['3'], amount: 20, reason: '라', month: 12 }]);
    await t.waitForTimeout(1000);
    await tcall(t, 'payBonus', [{ studentNums: ['3'], amount: 30, reason: '마', month: 12 }]);
    await late;
    fbOp({ op: 'slow', path: 'classes/' + cid + '/meta/rev', ms: 0 });
    await t.waitForTimeout(2700);
    const fin = await tcall(t, 'loadAll');
    add('두 기기가 동시에·어긋나게 보너스 13번: 모두 반영 (3,000+160)', fin.students.find((x) => x.num === '3').balance === 3160, fin.students.find((x) => x.num === '3').balance);
    add('동시에: 금고도 모두 빠짐 (49,500-160)', fin.treasuryBalance === 49500 - 160, fin.treasuryBalance);

    /* ── 6. 규칙: 학생 기기가 표를 직접 고치려 하면 막힘 ── */
    const direct = await s.evaluate(async (c) => { try { const r = await fetch('/__fb', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'write', ops: [['set', 'classes/' + c + '/book/학생~00', { box: { ct: 'x', iv: 'y' } }]], auth: JSON.parse(localStorage.getItem('mock-user')) }) }); return (await r.json()).code; } catch (e) { return 'err'; } }, cid);
    add('규칙: 학생 기기는 표를 직접 못 씀', direct === 'permission-denied');

    /* ── 7. 다른 선생님 계정은 못 들어옴 ── */
    const { p: o } = await ctx({ uid: 'o1', name: '남선생', email: 'o1@example.com' }, 1280, 860, true);
    await o.goto(BASE + '?c=' + cid);
    await o.waitForSelector('#dwOut');
    add('다른 계정: 이 학급 선생님이 아니라고 안내', /선생님이 아니에요/.test(await o.textContent('#dw3')));

    add('돈워리 3: 화면 오류 없음', errs.length === 0, errs[0]);
  } finally {
    await browser.close(); srv.close();
  }
}

if (process.argv[1] && process.argv[1].endsWith('cloud.mjs')) {
  let fail = 0;
  await runCloud((name, ok, note) => { if (!ok) fail++; console.log((ok ? '  통과  ' : '  실패  ') + name + (note !== undefined && !ok ? '  — ' + note : '')); });
  process.exit(fail ? 1 : 0);
}
