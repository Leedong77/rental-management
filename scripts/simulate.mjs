// 임대장부 전체 흐름 시뮬레이션 (가짜 데이터, 별도 DB) — 실행: npm test
// "오늘"을 바꿔가며 서버를 다시 띄워서 할 일·연동·예외 상황을 확인한다.
// 실제 데이터(data/)는 건드리지 않고 임시 폴더에 새 DB를 만들어 쓴다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(os.tmpdir(), 'rental-sim-' + process.pid);
fs.rmSync(DATA, { recursive: true, force: true });
const PORT = 4200;
const B = `http://localhost:${PORT}/api`;

let server;
async function startAt(today) {
  if (server) { server.kill(); await new Promise((r) => setTimeout(r, 400)); }
  server = spawn(process.execPath, ['--no-warnings', 'server/index.js'], {
    cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), FAKE_TODAY: today }, stdio: ['ignore', 'ignore', 'pipe'],
  });
  server.stderr.on('data', (d) => { const s = String(d); if (!s.includes('ExperimentalWarning')) errLog.push(s); });
  for (let i = 0; i < 50; i++) {
    try { await fetch(B + '/buildings'); return; } catch { await new Promise((r) => setTimeout(r, 150)); }
  }
  throw new Error('server did not start');
}
const errLog = [];
const req = async (m, u, b) => {
  const r = await fetch(B + u, { method: m, headers: b ? { 'Content-Type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, ...((Array.isArray(j) ? { list: j } : j)) };
};
const get = (u) => req('GET', u), post = (u, b) => req('POST', u, b), put = (u, b) => req('PUT', u, b), del = (u) => req('DELETE', u);
const upload = async (u, files, extra = {}) => {
  const fd = new FormData();
  for (const [name, content] of files) fd.append('files', new Blob([content]), name);
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  const r = await fetch(B + u, { method: 'POST', body: fd });
  return { status: r.status, ...(await r.json()) };
};

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) { pass++; } else { fail++; failures.push(`✗ ${name}${detail ? '  → ' + detail : ''}`); }
}
const titles = (d) => d.todos.map((t) => t.title);
const hasTodo = (d, re) => d.todos.some((t) => re.test(t.title));

// ================================================================ 11월 3일
await startAt('2026-11-03');
const bA = await post('/buildings', { name: '가나빌딩', owner_biz_no: '100-00-00001', owner_biz_name: '가나임대', bank_name: '농협' });
const bB = await post('/buildings', { name: '다라상가', owner_biz_no: '200-00-00002', owner_biz_name: '다라임대', bank_name: '신한' });
const U = {};
for (const [b, n] of [[bA, '101호'], [bA, '102호'], [bA, '201호'], [bB, '101호']]) U[`${b.name}${n}`] = (await post('/units', { building_id: b.id, name: n })).id;

const L1 = await post('/leases', { tenant: { name: '박카페', biz_name: '카페오늘', biz_no: '111-11-11111', email: 'a@x.com' },
  contract: { unit_id: U['가나빌딩101호'], start_date: '2025-03-01', end_date: '2026-12-20', deposit: 30000000, rent: 2200000, mgmt_fee: 100000, pay_day: 10, vat_included: 1, tax_invoice: 1 } });
const L2 = await post('/leases', { tenant: { name: '최원장', biz_name: '바른정형외과', biz_no: '222-22-22222', email: 'b@x.com' },
  contract: { unit_id: U['가나빌딩201호'], start_date: '2024-06-01', end_date: '2027-05-31', deposit: 50000000, rent: 3300000, mgmt_fee: 0, pay_day: 1, vat_included: 1, tax_invoice: 1 } });
const L3 = await post('/leases', { tenant: { name: '이상사', biz_name: '(주)이상사', biz_no: '333-33-33333', email: 'c@x.com' },
  contract: { unit_id: U['가나빌딩102호'], start_date: '2026-11-15', end_date: '2028-11-14', deposit: 10000000, rent: 880000, mgmt_fee: 50000, pay_day: 15, vat_included: 1, tax_invoice: 1 } });
check('새 계약 3건 등록', L1.id && L2.id && L3.id, JSON.stringify([L1, L2, L3]));

// --- 잘못된 입력은 막혀야 함
const tenantsBefore = (await get('/tenants')).list.length;
check('종료일 < 시작일 거절', (await post('/leases', { tenant: { name: 'X' }, contract: { unit_id: U['다라상가101호'], start_date: '2026-12-01', end_date: '2026-01-01' } })).status === 400);
const occ = await post('/leases', { tenant: { name: 'X' }, contract: { unit_id: U['가나빌딩101호'], start_date: '2026-12-01', end_date: '2027-12-01' } });
check('계약 중인 호실에 새 계약 거절', occ.status === 400 && /계약 중인 임차인/.test(occ.error), occ.error);
check('납부일 40일 거절', (await post('/leases', { tenant: { name: 'X' }, contract: { unit_id: U['다라상가101호'], start_date: '2026-12-01', end_date: '2027-12-01', pay_day: 40 } })).status === 400);
check('음수 월세 거절', (await post('/leases', { tenant: { name: 'X' }, contract: { unit_id: U['다라상가101호'], start_date: '2026-12-01', end_date: '2027-12-01', rent: -5 } })).status === 400);
check('이름 없는 새 임차인 거절', (await post('/leases', { tenant: { name: '  ' }, contract: { unit_id: U['다라상가101호'], start_date: '2026-12-01', end_date: '2027-12-01' } })).status === 400);
check('거절된 요청은 임차인을 만들지 않음', (await get('/tenants')).list.length === tenantsBefore);
check('없는 호실 거절', (await post('/leases', { tenant: { name: 'X' }, contract: { unit_id: 9999, start_date: '2026-12-01', end_date: '2027-12-01' } })).status === 400);

// --- 지난 계약 등록 (지금 다른 사람이 있는 호실)
const P1 = await post('/leases', { tenant: { name: '김옛날', biz_name: '옛날상회', biz_no: '444-44-44444' },
  contract: { status: 'ended', unit_id: U['가나빌딩101호'], start_date: '2023-01-01', end_date: '2024-12-31', rent: 1100000, pay_day: 5, vat_included: 1, tax_invoice: 1 } });
check('지난 계약 등록 가능 (현재 계약 중인 호실)', !!P1.id, P1.error);
const P2 = await post('/leases', { tenant: { name: 'Y' }, contract: { status: 'ended', unit_id: U['가나빌딩101호'], start_date: '2024-06-01', end_date: '2025-06-30' } });
check('기간 겹치는 지난 계약 거절', P2.status === 400, P2.error);
const leases = await get('/leases');
check('지난 계약은 종료 탭에', leases.contracts.find((c) => c.id === P1.id)?.status === 'ended');

// --- 이번 달 수납 대상
let pay = (await get('/payments?month=2026-11')).list;
const ids = (l) => l.map((r) => r.contract_id).sort();
check('11월 수납 대상 = 계약 중 3건 (지난 계약 제외)', JSON.stringify(ids(pay)) === JSON.stringify([L1.id, L2.id, L3.id].sort()), JSON.stringify(ids(pay)));
check('청구액 = 월세+관리비', pay.find((r) => r.contract_id === L1.id).amount_due === 2300000);
check('11월 중순 시작 계약도 11월 포함', pay.some((r) => r.contract_id === L3.id));
check('10월에는 11월 시작 계약 없음', !(await get('/payments?month=2026-10')).list.some((r) => r.contract_id === L3.id));
check('2024년 5월에는 지난 계약 포함', (await get('/payments?month=2024-05')).list.some((r) => r.contract_id === P1.id));
check('2025년 3월에는 지난 계약 없음', !(await get('/payments?month=2025-03')).list.some((r) => r.contract_id === P1.id));

// --- 할 일 (11/3): 납부일 1일 지난 정형외과만 미납, 세금계산서는 아직
// (장부 시작 달 = 11월이라 10월 자료가 없어도 10월 미납이 할 일에 넘치면 안 됨)
let d = await get('/dashboard');
check('처음 쓰는 달: 지난달(10월) 미납·미발행이 할 일에 안 나옴', !hasTodo(d, /10월/), titles(d).join(' / '));
check('11/3 미납 = 정형외과 1건', d.unpaid.length === 1 && d.unpaid[0].contract_id === L2.id, JSON.stringify(d.unpaid.map((r) => r.biz_name)));
check('11/3 할 일에 세금계산서 없음 (말일 27일 전)', !hasTodo(d, /세금계산서/), titles(d).join(' / '));
check('11/3 세금계산서 배지 0', d.badges.tax === 0);
check('11/3 납부 예정(5일 이내) 없음', !hasTodo(d, /월세 납부 예정/), titles(d).join(' / '));
check('입주 2/4 (11/15 시작 계약은 아직 공실)', d.occupied === 2 && d.units === 4, `${d.occupied}/${d.units}`);

// --- 수납: 직접 완납 → 할 일에서 빠짐
await put('/payments', { contract_id: L2.id, month: '2026-11', amount_due: 3300000, amount_paid: 3300000, paid_date: '2026-11-01' });
d = await get('/dashboard');
check('완납 처리 후 미납 0', d.unpaid.length === 0);

// --- 은행 입금내역: 이미 완납 표시, 새 입금 연결, 중복 방지
const csv = '\ufeff거래일시,출금금액,입금금액,잔액,거래내용,거래기록사항\n' +
  '2026-11-01 09:00,0,"3,300,000",1,인터넷,바른정형외과\n' +
  '2026-11-10 09:00,0,"2,300,000",2,인터넷,카페오늘\n' +
  '2026-11-11 09:00,"50,000",0,3,인터넷,관리업체\n' +
  '2024-05-05 09:00,0,"1,100,000",4,인터넷,옛날상회\n';
let bank = await upload('/bank/parse', [['n.csv', csv]]);
const byDesc = (re) => bank.rows.find((r) => re.test(r.description));
check('은행: 출금은 제외', bank.rows.length === 3, bank.rows.length);
check('은행: 정형외과 이미 완납 표시', byDesc(/정형외과/)?.already_paid === true);
check('은행: 카페오늘 → 101호 계약', byDesc(/카페/)?.contract_id === L1.id);
check('은행: 2024년 입금 → 지난 계약에 연결', byDesc(/옛날/)?.contract_id === P1.id, JSON.stringify(byDesc(/옛날/)));
let imp = await post('/bank/import', { bank: '농협', rows: bank.rows.filter((r) => r.contract_id && !r.already_paid) });
check('은행: 2건 수납 처리', imp.imported === 2, JSON.stringify(imp));
imp = await post('/bank/import', { bank: '농협', rows: bank.rows.filter((r) => r.contract_id && !r.already_paid) });
check('은행: 다시 올려도 0건', imp.imported === 0);
pay = (await get('/payments?month=2026-11')).list;
check('은행 입금이 수납에 반영', pay.find((r) => r.contract_id === L1.id).amount_paid === 2300000);

// --- 세금계산서 대상과 금액
let tax = (await get('/tax-invoices?month=2026-11')).list;
check('11월 계산서 대상 3건', tax.length === 3, tax.length);
const t1 = tax.find((r) => r.contract_id === L1.id);
check('부가세 포함 월세 2,200,000 → 2,000,000 + 200,000', t1.supply_amount === 2000000 && t1.vat_amount === 200000, `${t1.supply_amount}+${t1.vat_amount}`);
check('10월 계산서 대상 2건 (11월 시작 계약 제외)', (await get('/tax-invoices?month=2026-10')).list.length === 2);

// ================================================================ 11월 26일 (말일 4일 전)
await startAt('2026-11-26');
d = await get('/dashboard');
const taxTodo = d.todos.find((t) => /세금계산서/.test(t.title));
check('11/26 세금계산서 할 일 등장', !!taxTodo, titles(d).join(' / '));
check('11/26 D-4 표시', taxTodo?.right === 'D-4', taxTodo?.right);
check('11/26 세금계산서 배지 3', d.badges.tax === 3, d.badges.tax);
check('11/26 상사(15일 납부) 미납으로', d.unpaid.some((r) => r.contract_id === L3.id));

// ================================================================ 11월 25일 (말일 5일 전) / 24일 (6일 전)
await startAt('2026-11-25');
check('11/25(5일 전) 등장', hasTodo(await get('/dashboard'), /세금계산서/));
await startAt('2026-11-24');
check('11/24(6일 전) 아직 없음', !hasTodo(await get('/dashboard'), /세금계산서/));

// ================================================================ 11월 30일 (말일)
await startAt('2026-11-30');
d = await get('/dashboard');
const tt = d.todos.find((t) => /세금계산서/.test(t.title));
check('말일 당일 "오늘" + 빨강', tt?.right === '오늘' && tt?.tone === 'neg', JSON.stringify(tt));

// ================================================================ 12월 2일 (지난달 남은 일)
await startAt('2026-12-02');
d = await get('/dashboard');
check('12/2 지난달 세금계산서 미발행 3건 표시', hasTodo(d, /11월 세금계산서 3건 미발행/), titles(d).join(' / '));
check('12/2 지난달 미납(상사) 표시', hasTodo(d, /11월 월세 미납 1건/), titles(d).join(' / '));
check('12/2 이번달 미납(정형외과 1일) 표시', hasTodo(d, /12월 월세 미납 1건/), titles(d).join(' / '));
check('12/2 이번달 계산서는 아직 (말일 29일 전)', !hasTodo(d, /12월 세금계산서/));
check('12/2 만료 임박(카페 12/20) 표시', hasTodo(d, /계약 만료 임박 1건/) && d.badges.contracts === 1, titles(d).join(' / '));
check('12/2 월세 납부 예정 월세(카페 10일 X, 8일 뒤)', !hasTodo(d, /월세 납부 예정/), titles(d).join(' / '));
const prevTodo = d.todos.find((t) => /11월 세금계산서/.test(t.title));
check('지난달 할 일 링크에 달 포함', prevTodo?.to === '/tax-invoices?month=2026-11', prevTodo?.to);

// --- 홈택스 엑셀로 11월분 처리 → 지난달 할 일 사라짐
const htx = '\ufeff작성일자,승인번호,공급자사업자등록번호,공급받는자사업자등록번호,상호,합계금액,공급가액,세액,전자세금계산서분류,전자세금계산서종류\n' +
  '2026-11-30,20261130-00000001-00000001,100-00-00001,111-11-11111,카페오늘,2200000,2000000,200000,세금계산서,일반\n' +
  '2026-11-30,20261130-00000001-00000002,100-00-00001,222-22-22222,바른정형외과,3300000,3000000,300000,세금계산서,일반\n' +
  '2026-11-30,20261130-00000001-00000003,100-00-00001,333-33-33333,(주)이상사,880000,800000,80000,세금계산서,일반\n' +
  '2024-05-31,20240531-00000001-00000009,100-00-00001,444-44-44444,옛날상회,1100000,1000000,100000,세금계산서,일반\n' +
  '2026-11-30,20261130-00000001-00000004,100-00-00001,999-99-99999,모르는곳,110000,100000,10000,세금계산서,일반\n';
let hp = await upload('/tax-invoices/parse', [['h.csv', htx]]);
const st = Object.fromEntries(hp.rows.map((r) => [r.buyer_name, r.status]));
check('홈택스: 3건 새로 + 지난 계약 1건 + 모르는 곳 unmatched', st['카페오늘'] === 'new' && st['바른정형외과'] === 'new' && st['(주)이상사'] === 'new' && st['옛날상회'] === 'new' && st['모르는곳'] === 'unmatched', JSON.stringify(st));
const hi = await post('/tax-invoices/import', { rows: hp.rows.map((r) => ({ ...r, use: ['new', 'update'].includes(r.status) })) });
check('홈택스: 4건 기록, 원본 5건 보관', hi.imported === 4 && hi.archived === 5, JSON.stringify(hi));
d = await get('/dashboard');
check('홈택스 반영 후 지난달 계산서 할 일 사라짐', !hasTodo(d, /11월 세금계산서/), titles(d).join(' / '));
check('2024-05 지난 계약 계산서 발행됨', (await get('/tax-invoices?month=2024-05')).list.find((r) => r.contract_id === P1.id)?.issued === true);
hp = await upload('/tax-invoices/parse', [['h.csv', htx]]);
check('홈택스 다시 올리면 전부 이미 가져옴', hp.rows.every((r) => r.status === 'duplicate'), JSON.stringify(hp.rows.map((r) => r.status)));
check('홈택스 다시 기록해도 0건', (await post('/tax-invoices/import', { rows: hp.rows })).imported === 0);

// ================================================================ 12월 21일: 퇴실 → 새 계약
await startAt('2026-12-21');
const mo = await put(`/moveouts/${L1.id}`, { moveout_date: '2026-12-20', checklist: { keys: true }, deduction: 300000, refund_amount: 29700000 });
check('퇴실 처리', mo.ok === true, JSON.stringify(mo));
check('퇴실일 < 시작일 거절', (await put(`/moveouts/${L2.id}`, { moveout_date: '2020-01-01' })).status === 400);
d = await get('/dashboard');
check('퇴실 후 101호 공실', d.vacant.some((u) => u.id === U['가나빌딩101호']));
check('반환 대기 배지 표시', d.badges.refunds > 0);
check('보증금 반환 할 일 등장', hasTodo(d, /보증금 반환/), titles(d).join(' / '));
check('12월 수납에 퇴실한 계약 남아있음', (await get('/payments?month=2026-12')).list.some((r) => r.contract_id === L1.id));
check('1월 수납에는 없음', !(await get('/payments?month=2027-01')).list.some((r) => r.contract_id === L1.id));
check('1월 계산서 대상에도 없음', !(await get('/tax-invoices?month=2027-01')).list.some((r) => r.contract_id === L1.id));
const over = await post('/leases', { tenant: { name: '겹침' }, contract: { unit_id: U['가나빌딩101호'], start_date: '2026-12-15', end_date: '2027-12-14' } });
check('퇴실일 전부터 시작하는 새 계약 거절', over.status === 400, over.error);
const L4 = await post('/leases', { tenant: { name: '정새로', biz_no: '555-55-55555' }, contract: { unit_id: U['가나빌딩101호'], start_date: '2026-12-21', end_date: '2028-12-20', rent: 2000000, pay_day: 21 } });
check('퇴실 다음날 시작 새 계약 가능', !!L4.id, L4.error);
check('새 계약 있으면 퇴실 취소 거절', (await del(`/moveouts/${L1.id}`)).status === 400);
const l1 = await get(`/contracts/${L1.id}`);
const edited = await put(`/contracts/${L1.id}`, { ...l1, memo: '퇴실 후 메모' });
check('종료된 계약 메모 수정 가능 (전에는 막혔음)', edited.memo === '퇴실 후 메모', edited.error);
check('연장 시 잘못된 날짜 거절', (await post(`/contracts/${L2.id}/renew`, { end_date: '2020-01-01' })).status === 400);
await put(`/moveouts/${L1.id}`, { moveout_date: '2026-12-20', checklist: {}, deduction: 300000, refund_amount: 29700000, refunded_date: '2026-12-21' });
check('반환 처리 후 배지 해제', (await get('/dashboard')).badges.refunds === 0);
check('보증금 반환 기록 후 할 일 사라짐', !hasTodo(await get('/dashboard'), /보증금 반환/));

// --- 삭제 보호
check('계약 있는 임차인 삭제 거절', (await del(`/tenants/${L2.tenant_id}`)).status === 400);
check('계약 있는 호실 삭제 거절', (await del(`/units/${U['가나빌딩201호']}`)).status === 400);
check('계약 있는 건물 삭제 거절', (await del(`/buildings/${bA.id}`)).status === 400);
check('빈 호실 삭제 가능', (await del(`/units/${U['다라상가101호']}`)).ok === true);

// --- 서류
const up = await upload('/documents', [['임대차계약서.hwp', 'x'], ['사진.jpg', 'y']], { category: '계약서', contract_id: L4.id, tenant_id: L4.tenant_id });
check('서류 2개 업로드', up.ids?.length === 2);
check('계약 화면에 서류 연결', (await get(`/contracts/${L4.id}`)).documents.length === 2);
await del(`/documents/${up.ids[0]}`);
check('서류 삭제', (await get(`/contracts/${L4.id}`)).documents.length === 1);

// --- 계약 삭제 → 수납/계산서 함께 정리, 원본은 남음
const before = (await get('/hometax-records/summary'));
await del(`/contracts/${L3.id}`);
check('계약 삭제 후 수납에서 사라짐', !(await get('/payments?month=2026-11')).list.some((r) => r.contract_id === L3.id));
const after = (await get('/hometax-records/summary'));
check('계약 삭제해도 홈택스 원본은 남고 연결만 풀림', after.total === before.total && after.unlinked === before.unlinked + 1, JSON.stringify([before, after]));

// ================================================================ 다음해 6월: 계약 기간 지났는데 퇴실 안 함
await startAt('2027-06-10');
d = await get('/dashboard');
check('종료일 지난 계약도 퇴실 전까지 수납 대상 (묵시적 갱신)', (await get('/payments?month=2027-06')).list.some((r) => r.contract_id === L2.id));
check('만료 계약은 임박과 구분해 표시', hasTodo(d, /계약 만료 \d+건/) && d.badges.contracts > 0, titles(d).join(' / '));

// ================================================================ 가상 자료 점검에서 찾은 경우들 (2027년 7월 1일 기준)
await startAt('2027-07-01');
const bC = await post('/buildings', { name: '검사빌딩', owner_biz_no: '300-00-00003' });
const uc1 = (await post('/units', { building_id: bC.id, name: 'A' })).id;
const uc2 = (await post('/units', { building_id: bC.id, name: 'B' })).id;
const R = await post('/leases', { tenant: { name: '연장씨', biz_name: '연장상회', biz_no: '600-00-00006', ceo_name: '연장씨' },
  contract: { unit_id: uc1, start_date: '2026-08-01', end_date: '2027-07-31', rent: 1100000, mgmt_fee: 100000, pay_day: 5, vat_included: 1, tax_invoice: 1 } });
const M = await post('/leases', { tenant: { name: '오오오', biz_name: '튼튼내과의원', biz_no: '700-00-00007' },
  contract: { unit_id: uc2, start_date: '2026-01-01', end_date: '2027-12-31', rent: 3300000, pay_day: 10, vat_included: 1, tax_invoice: 1 } });

// --- 계약 연장: 연장 전 달은 옛 금액, 이후는 새 금액 (전에는 지난 달까지 바뀌었음)
const RN = await post(`/contracts/${R.id}/renew`, { end_date: '2028-07-31', deposit: 0, rent: 1210000, mgmt_fee: 100000 });
check('연장하면 새 계약이 다음 날부터 생김', RN.start_date === '2027-08-01' && RN.status === 'active', JSON.stringify(RN));
const dueOf = async (m, cid) => (await get(`/payments?month=${m}`)).list.find((r) => r.contract_id === cid)?.amount_due;
check('연장 전 7월 청구 = 옛 금액', (await dueOf('2027-07', R.id)) === 1200000, await dueOf('2027-07', R.id));
check('연장 후 8월 청구 = 새 금액', (await dueOf('2027-08', RN.id)) === 1310000, await dueOf('2027-08', RN.id));
check('7월엔 새 계약 청구 없음', (await dueOf('2027-07', RN.id)) === undefined);
const taxOf = async (m, cid) => { const r = (await get(`/tax-invoices?month=${m}`)).list.find((x) => x.contract_id === cid); return r && r.supply_amount + r.vat_amount; };
check('연장 전 7월 세금계산서 = 옛 월세', (await taxOf('2027-07', R.id)) === 1100000);
check('연장 후 8월 세금계산서 = 새 월세', (await taxOf('2027-08', RN.id)) === 1210000);
check('끝난 계약은 연장 거절', (await post(`/contracts/${R.id}/renew`, { end_date: '2029-01-01' })).status === 400);
d = await get('/dashboard');
check('연장 시작 전에도 그 호실은 입주 중으로 계산', !d.vacant.some((u) => u.id === uc1), JSON.stringify(d.vacant));

// --- 미리 퇴실 처리해도 퇴실일까지는 입주 중
await put(`/moveouts/${M.id}`, { moveout_date: '2027-07-31', checklist: {}, deduction: 0, refund_amount: 0 });
d = await get('/dashboard');
check('퇴실일 전이면 아직 입주 중 (공실 아님)', !d.vacant.some((u) => u.id === uc2), JSON.stringify(d.vacant));
const units = (await get('/units')).list;
check('호실 목록에 퇴실 예정일 표시', units.find((u) => u.id === uc2)?.moveout_date === '2027-07-31');
check('보증금 반환 할 일은 퇴실일이 지나야', !hasTodo(d, /보증금 반환.*튼튼/));

// --- 은행: 잘린 입금자명, 대표자 이름, 입금/출금 한 칸 양식
const one = '﻿거래일시,구분,거래금액,잔액,보낸분/받는분\n' +
  '2027-07-05 10:00,입금,1200000,1,연장씨\n' +
  '2027-07-10 10:00,입금,3300000,2,튼튼내과의\n' +
  '2027-07-11 10:00,출금,50000,3,관리업체\n';
bank = await upload('/bank/parse', [['one.csv', one]]);
check('한 칸 양식: 출금 빼고 입금 2건', bank.rows.length === 2, bank.rows.length);
check('대표자 이름 입금 → 연결', bank.rows.find((r) => r.amount === 1200000)?.contract_id === R.id);
check('잘린 입금자명 "튼튼내과의" → 튼튼내과의원', bank.rows.find((r) => r.amount === 3300000)?.contract_id === M.id, JSON.stringify(bank.rows.map((r) => r.description)));

// --- 홈택스 수정세금계산서: 원본만 보관, 발행 기록은 그대로, 표시만
const mod = '﻿작성일자,승인번호,공급자사업자등록번호,공급받는자사업자등록번호,상호,합계금액,공급가액,세액,전자세금계산서분류\n' +
  '2027-06-30,20270630-00000002-00000001,300-00-00003,600-00-00006,연장상회,1100000,1000000,100000,세금계산서\n' +
  '2027-06-30,20270630-00000002-00000002,300-00-00003,600-00-00006,연장상회,-1100000,-1000000,-100000,수정세금계산서\n';
hp = await upload('/tax-invoices/parse', [['m.csv', mod]]);
const modRow = hp.rows.find((r) => r.supply < 0);
check('수정세금계산서는 "modified" 상태', modRow?.status === 'modified', modRow?.status);
await post('/tax-invoices/import', { rows: hp.rows.map((r) => ({ ...r, use: ['new', 'update'].includes(r.status) })) });
const jun = (await get('/tax-invoices?month=2027-06')).list.find((r) => r.contract_id === R.id);
check('원래 발행 기록은 남고 "수정 있음" 표시', jun?.issued && jun?.corrections === 1, JSON.stringify(jun));

// --- 월세 직접 입력 (은행 파일 없이)
const paidOf = async (m, cid) => (await get(`/payments?month=${m}`)).list.find((r) => r.contract_id === cid)?.amount_paid ?? 0;
const beforeManual = await paidOf('2027-06', R.id);
check('직접 입력: 임차인 없으면 거절', (await post('/payments/manual', { month: '2027-06', amount: 1000, paid_date: '2027-06-05' })).status === 400);
check('직접 입력: 금액 0 거절', (await post('/payments/manual', { contract_id: R.id, month: '2027-06', amount: 0, paid_date: '2027-06-05' })).status === 400);
check('직접 입력: 날짜 없으면 거절', (await post('/payments/manual', { contract_id: R.id, month: '2027-06', amount: 1000 })).status === 400);
await post('/payments/manual', { contract_id: R.id, month: '2027-06', amount: 700000, paid_date: '2027-06-05', memo: '현금' });
await post('/payments/manual', { contract_id: R.id, month: '2027-06', amount: 500000, paid_date: '2027-06-07' });
check('직접 입력 두 번 → 합쳐서 반영', (await paidOf('2027-06', R.id)) === beforeManual + 1200000, await paidOf('2027-06', R.id));
const logs = (await get('/bank/transactions?month=2027-06')).list.filter((t) => t.contract_id === R.id && t.bank === '직접 입력');
check('직접 입력이 입금 기록에 남음', logs.length === 2 && logs.some((t) => t.description === '현금'), JSON.stringify(logs));
await del(`/bank/transactions/${logs[0].id}`);
check('직접 입력 취소하면 그만큼 빠짐', (await paidOf('2027-06', R.id)) === beforeManual + 1200000 - logs[0].amount);
await post('/payments/manual', { contract_id: R.id, month: '2027-05', amount: 1200000, paid_date: '2027-06-10' });
check('늦게 낸 지난달 월세는 지난달에 반영', (await paidOf('2027-05', R.id)) === 1200000);

// --- 받은 금액을 직접 고치면 입금 기록(합계)도 같이 맞아야 함
const logOf = async (month, id) => (await get(`/bank/transactions?month=${month}`)).list.filter((t) => t.contract_id === id);
const logSum = async (month, id) => (await logOf(month, id)).reduce((s, t) => s + t.amount, 0);
const SM = '2027-07';
const bankCsv = '﻿거래일시,출금금액,입금금액,잔액,거래내용,거래기록사항\n2027-07-03 10:00,0,"1,200,000",9,인터넷,연장상회\n';
let sb = await upload('/bank/parse', [['s.csv', bankCsv]]);
await post('/bank/import', { bank: '농협', rows: sb.rows.map((r) => ({ ...r, contract_id: R.id, month: SM })) });
check('은행 입금 1건 반영', (await paidOf(SM, R.id)) === 1200000 && (await logSum(SM, R.id)) === 1200000, `${await paidOf(SM, R.id)} / ${await logSum(SM, R.id)}`);
await put('/payments', { contract_id: R.id, month: SM, amount_due: 1200000, amount_paid: 1000000, paid_date: '2027-07-03' });
check('받은 금액을 줄이면 입금 기록 합계도 같이 줄어듦', (await logSum(SM, R.id)) === 1000000, await logSum(SM, R.id));
check('줄인 차액은 "직접 입력" 음수 한 줄로 남음', (await logOf(SM, R.id)).some((t) => t.bank === '직접 입력' && t.amount === -200000));
await put('/payments', { contract_id: R.id, month: SM, amount_due: 1200000, amount_paid: 0, paid_date: null });
check('0원으로 되돌리면 그 달 입금 기록도 지워짐', (await paidOf(SM, R.id)) === 0 && (await logOf(SM, R.id)).length === 0, JSON.stringify(await logOf(SM, R.id)));
sb = await upload('/bank/parse', [['s.csv', bankCsv]]);
check('되돌린 뒤 같은 엑셀은 중복으로 걸러지지 않음', sb.rows.length === 1 && sb.rows[0].duplicate === false, JSON.stringify(sb.rows.map((r) => r.duplicate)));
await post('/bank/import', { bank: '농협', rows: sb.rows.map((r) => ({ ...r, contract_id: R.id, month: SM })) });
check('같은 엑셀을 다시 올리면 입금이 다시 들어옴', (await paidOf(SM, R.id)) === 1200000 && (await logSum(SM, R.id)) === 1200000);
await put('/payments', { contract_id: R.id, month: '2027-08', amount_due: 1200000, amount_paid: 1200000, paid_date: '2027-08-05' });
const quick = await logOf('2027-08', R.id);
check('전액 완납 처리는 "직접 입력" 기록으로 남음', quick.length === 1 && quick[0].bank === '직접 입력' && quick[0].amount === 1200000, JSON.stringify(quick));
await del(`/bank/transactions/${quick[0].id}`);
check('그 기록을 취소하면 다시 미납', (await paidOf('2027-08', R.id)) === 0);
await put('/payments', { contract_id: R.id, month: '2027-08', amount_due: 1300000, amount_paid: 0, paid_date: null, memo: '청구액만 변경' });
check('청구액만 바꾸면 입금 기록은 그대로', (await logOf('2027-08', R.id)).length === 0);
check('수납 수정: 없는 계약 404', (await put('/payments', { contract_id: 99999, month: SM, amount_due: 1, amount_paid: 1 })).status === 404);
check('수납 수정: 월 형식 틀리면 400', (await put('/payments', { contract_id: R.id, month: '2027-13', amount_due: 1, amount_paid: 1 })).status === 400);
check('수납 수정: 음수 금액 400', (await put('/payments', { contract_id: R.id, month: SM, amount_due: 1200000, amount_paid: -5 })).status === 400);
check('거절된 수정은 아무것도 바꾸지 않음', (await paidOf(SM, R.id)) === 1200000 && (await logSum(SM, R.id)) === 1200000);

// --- 계약 연장: 같은 달이 이전 계약과 새 계약에 두 번 잡히면 안 됨
const bR = await post('/buildings', { name: '연장검사빌딩' });
const ur1 = (await post('/units', { building_id: bR.id, name: '1호' })).id;
const ur2 = (await post('/units', { building_id: bR.id, name: '2호' })).id;
const rowsOf = async (m, ids) => (await get(`/payments?month=${m}`)).list.filter((r) => ids.includes(r.contract_id));
// (1) 종료일이 지난 뒤에도 수납하다가 뒤늦게 연장
const LA = await post('/leases', { tenant: { name: '늦은연장' }, contract: { unit_id: ur1, start_date: '2026-01-01', end_date: '2026-12-31', rent: 1000000, pay_day: 5 } });
for (const m of ['2027-01', '2027-02']) await post('/payments/manual', { contract_id: LA.id, month: m, amount: 1000000, paid_date: m + '-05' });
const LAN = await post(`/contracts/${LA.id}/renew`, { end_date: '2027-12-31', rent: 1100000 });
let lr = await rowsOf('2027-01', [LA.id, LAN.id]);
check('늦게 연장해도 지난 달은 한 번만 청구', lr.length === 1 && lr[0].contract_id === LAN.id && lr[0].amount_paid === 1000000, JSON.stringify(lr.map((r) => [r.contract_id, r.amount_due, r.amount_paid])));
check('그 달 입금 기록도 새 계약으로 옮겨짐', (await logOf('2027-02', LAN.id)).length === 1 && (await logOf('2027-02', LA.id)).length === 0);
lr = await rowsOf('2026-12', [LA.id, LAN.id]);
check('종료 달까지는 이전 계약에 그대로', lr.length === 1 && lr[0].contract_id === LA.id, JSON.stringify(lr.map((r) => r.contract_id)));
// (2) 종료일이 월 중간: 종료 달은 이전 계약만, 다음 달부터 새 계약
const LB = await post('/leases', { tenant: { name: '월중연장' }, contract: { unit_id: ur2, start_date: '2026-03-21', end_date: '2027-03-20', rent: 500000, pay_day: 25 } });
const LBN = await post(`/contracts/${LB.id}/renew`, { end_date: '2028-03-20', rent: 550000 });
lr = await rowsOf('2027-03', [LB.id, LBN.id]);
check('월 중간 연장: 종료 달은 이전 계약만 청구', lr.length === 1 && lr[0].contract_id === LB.id && lr[0].amount_due === 500000, JSON.stringify(lr.map((r) => [r.contract_id, r.amount_due])));
lr = await rowsOf('2027-04', [LB.id, LBN.id]);
check('월 중간 연장: 다음 달부터 새 계약, 새 금액', lr.length === 1 && lr[0].contract_id === LBN.id && lr[0].amount_due === 550000, JSON.stringify(lr.map((r) => [r.contract_id, r.amount_due])));

// --- 입력 검증과 상태 코드
let bad = await post('/buildings', {});
check('건물 이름 없으면 400과 안내 문구', bad.status === 400 && /건물 이름/.test(bad.error), JSON.stringify(bad));
bad = await post('/units', { building_id: 99999, name: 'x' });
check('없는 건물에 호실 등록은 400 "건물을 선택하세요"', bad.status === 400 && /건물을 선택/.test(bad.error), JSON.stringify(bad));
check('호실 이름 없으면 400', (await post('/units', { building_id: bR.id, name: ' ' })).status === 400);
check('임차인 이름 없으면 400', (await post('/tenants', { phone: '010' })).status === 400);
check('없는 건물 수정은 404', (await put('/buildings/99999', { name: 'x' })).status === 404);
check('없는 임차인 삭제는 404', (await del('/tenants/99999')).status === 404);
bad = await del(`/tenants/${LAN.tenant_id}`);
check('계약이 있는 임차인 삭제는 400 "삭제할 수 없습니다"', bad.status === 400 && /삭제할 수 없습니다/.test(bad.error), JSON.stringify(bad));
check('세금계산서 수정: 없는 계약 404', (await put('/tax-invoices', { contract_id: 99999, month: '2027-06', supply_amount: 1, vat_amount: 1 })).status === 404);
check('세금계산서 수정: 월 형식 틀리면 400', (await put('/tax-invoices', { contract_id: LAN.id, month: '2027/06', supply_amount: 1, vat_amount: 1 })).status === 400);

// --- 홈택스 매칭: 계약 중이면 종료일이 지난 달도 계약기간 안으로 본다 (은행 매칭과 같은 기준)
const LC = await post('/leases', { tenant: { name: '묵시갱신', biz_name: '묵시상회', biz_no: '900-00-00009', email: 'm@x.com' },
  contract: { unit_id: (await post('/units', { building_id: bR.id, name: '3호' })).id, start_date: '2025-01-01', end_date: '2025-12-31', rent: 1100000, pay_day: 5, vat_included: 1, tax_invoice: 1 } });
const lateInv = '﻿작성일자,승인번호,공급자사업자등록번호,공급받는자사업자등록번호,상호,합계금액,공급가액,세액,전자세금계산서분류\n' +
  '2026-03-31,20260331-00000009-00000001,,900-00-00009,묵시상회,1100000,1000000,100000,세금계산서\n';
const lateRow = (await upload('/tax-invoices/parse', [['late.csv', lateInv]])).rows[0];
check('종료일이 지난 계약 중 계약에 연결', lateRow?.contract_id === LC.id, JSON.stringify(lateRow));
check('"계약기간 밖의 달" 경고가 붙지 않음', !lateRow?.warnings.some((w) => /계약기간 밖/.test(w)), JSON.stringify(lateRow?.warnings));

// --- 잔액·시간 칸이 없는 은행 양식: 같은 날 같은 금액 두 건은 서로 다른 입금
const twin = '﻿거래일자,입금액,적요\n2027-09-05,"600,000",쌍둥이입금\n2027-09-05,"600,000",쌍둥이입금\n2027-09-06,"100,000",다른입금\n';
let tw = await upload('/bank/parse', [['twin.csv', twin]]);
check('완전히 같은 두 줄을 두 건으로 읽음', tw.rows.length === 3 && new Set(tw.rows.map((r) => r.hash)).size === 3, JSON.stringify(tw.rows.map((r) => r.hash.slice(-6))));
await post('/bank/import', { bank: '기타', rows: tw.rows.map((r) => ({ ...r, contract_id: LAN.id, month: '2027-09' })) });
check('두 건 모두 수납에 반영', (await paidOf('2027-09', LAN.id)) === 1300000, await paidOf('2027-09', LAN.id));
tw = await upload('/bank/parse', [['twin.csv', twin]]);
check('같은 파일을 다시 올리면 세 줄 모두 중복', tw.rows.every((r) => r.duplicate), JSON.stringify(tw.rows.map((r) => r.duplicate)));

// --- 올린 파일 열기: 사진·PDF만 브라우저에서 바로 열고, 나머지는 내려받기
const docUp = await upload('/documents', [['주의.html', '<script>alert(1)</script>'], ['계약서.pdf', '%PDF-1.4']], { category: '계약서' });
const dispo = async (id) => (await fetch(`${B}/documents/${id}/download?inline=1`)).headers;
const htmlHead = await dispo(docUp.ids[0]);
const pdfHead = await dispo(docUp.ids[1]);
check('html 파일은 inline으로 열리지 않음', /^attachment/.test(htmlHead.get('content-disposition') || ''), htmlHead.get('content-disposition'));
check('pdf 파일은 inline으로 열림', /^inline/.test(pdfHead.get('content-disposition') || ''), pdfHead.get('content-disposition'));
check('응답에 nosniff 헤더', htmlHead.get('x-content-type-options') === 'nosniff');

server.kill();
console.log(`\n통과 ${pass} / 실패 ${fail}`);
failures.forEach((f) => console.log(f));
if (errLog.length) console.log('\n서버 오류 로그:\n' + errLog.join('').slice(0, 2000));
// 서버가 DB 파일을 놓을 때까지 기다렸다가 임시 폴더 정리
await new Promise((r) => (server.exitCode !== null ? r() : server.once('exit', r)));
try { fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
process.exit(fail ? 1 : 0);
