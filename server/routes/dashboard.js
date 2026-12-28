// 홈 화면: 이번 달 할 일과 요약
import { Router } from 'express';
import { all, get, OCCUPYING } from '../sql.js';
import { today, getSetting } from '../db.js';
import { CONTRACT_SELECT } from './contracts.js';
import { monthRows } from './payments.js';
import { taxRows } from './taxInvoices.js';

export const router = Router();

// ---------- dashboard ----------
const pad2 = (n) => String(n).padStart(2, '0');
const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; };
const label = (r) => r.biz_name || r.tenant_name;
const names = (list) => list.slice(0, 3).map(label).join(', ') + (list.length > 3 ? ` 외 ${list.length - 3}` : '');

/** 오늘 기준 할 일 계산 (월세 연체·예정, 말일 세금계산서, 지난달 남은 일) */
function computeTodos() {
  const t = today();
  const month = t.slice(0, 7);
  const day = Number(t.slice(8));
  const [Y, M] = month.split('-').map(Number);
  const eom = new Date(Y, M, 0).getDate();
  const toEom = eom - day;
  const prev = shiftMonth(month, -1);
  const pm = Number(prev.slice(5));
  const owe = (r) => Math.max(0, r.amount_due - r.amount_paid);
  const dueDay = (r) => Math.min(r.pay_day || 1, eom);

  const rows = monthRows(month);
  const overdue = rows.filter((r) => owe(r) > 0 && dueDay(r) <= day).map((r) => ({ ...r, month }));
  const upcoming = rows.filter((r) => owe(r) > 0 && dueDay(r) > day && dueDay(r) - day <= 5);
  // 장부를 쓰기 시작한 달보다 이전이면 지난달 남은 일은 보지 않음
  const trackPrev = prev >= (getSetting('track_from') || month);
  const prevUnpaid = trackPrev ? monthRows(prev).filter((r) => owe(r) > 0).map((r) => ({ ...r, month: prev })) : [];
  const taxThis = taxRows(month).filter((r) => !r.issued);
  const taxPrev = trackPrev ? taxRows(prev).filter((r) => !r.issued) : [];
  const taxWindow = toEom <= 5; // 말일 5일 전부터

  const sum = (list) => list.reduce((s, r) => s + owe(r), 0);
  const todos = [];
  if (prevUnpaid.length) todos.push({ tone: 'neg', to: `/payments?month=${prev}`, title: `${pm}월 월세 미납 ${prevUnpaid.length}건`, desc: names(prevUnpaid), amount: sum(prevUnpaid) });
  if (overdue.length) todos.push({ tone: 'neg', to: '/payments', title: `${M}월 월세 미납 ${overdue.length}건`, desc: names(overdue), amount: sum(overdue) });
  if (taxPrev.length) todos.push({ tone: 'neg', to: `/tax-invoices?month=${prev}`, title: `${pm}월 세금계산서 ${taxPrev.length}건 미발행`, desc: '지난달 발행 기한 경과' });
  if (taxWindow && taxThis.length) {
    todos.push({ tone: toEom <= 1 ? 'neg' : 'warn', to: '/tax-invoices', title: `${M}월 세금계산서 ${taxThis.length}건 발행`, desc: `말일(${M}/${eom})까지`, right: toEom === 0 ? '오늘' : `D-${toEom}` });
  }
  if (upcoming.length) {
    todos.push({ tone: 'plan', to: '/payments', title: `월세 납부 예정 ${upcoming.length}건`, desc: upcoming.slice(0, 3).map((r) => `${label(r)} ${dueDay(r)}일`).join(', '), amount: sum(upcoming) });
  }
  const expiring = all(`${CONTRACT_SELECT} WHERE c.status='active' AND julianday(c.end_date) - julianday(app_today()) <= 60 ORDER BY c.end_date`);
  const expired = expiring.filter((c) => c.days_left < 0);
  const soon = expiring.filter((c) => c.days_left >= 0 && c.days_left <= 30);
  if (expired.length) todos.push({ tone: 'neg', to: '/tenants', title: `계약 만료 ${expired.length}건`, desc: names(expired), right: '연장 또는 퇴실' });
  if (soon.length) todos.push({ tone: 'warn', to: '/tenants', title: `계약 만료 임박 ${soon.length}건`, desc: names(soon), right: '연장 여부 확인' });
  const pendingRefunds = all(`SELECT m.*, u.name unit_name, b.name building_name, t.name tenant_name, t.biz_name
    FROM moveouts m JOIN contracts c ON c.id=m.contract_id JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id
    JOIN tenants t ON t.id=c.tenant_id WHERE m.refunded_date IS NULL ORDER BY m.moveout_date`);
  const dueRefunds = pendingRefunds.filter((x) => x.moveout_date <= t);
  if (dueRefunds.length) todos.push({ tone: 'warn', to: '/moveouts', title: `보증금 반환 ${dueRefunds.length}건`, desc: names(dueRefunds), amount: dueRefunds.reduce((s, x) => s + x.refund_amount, 0) });

  return {
    today: t, month, eom, toEom, rows, todos, expiring, pendingRefunds,
    unpaid: [...prevUnpaid, ...overdue].map((r) => ({ ...r, due: r.amount_due, paid: r.amount_paid })),
    upcoming, taxPending: taxThis.length, taxPrevPending: taxPrev.length, taxWindow,
    badges: { contracts: expired.length + soon.length, refunds: dueRefunds.length, unpaid: prevUnpaid.length + overdue.length, tax: taxPrev.length + (taxWindow ? taxThis.length : 0) },
  };
}

router.get('/api/dashboard', (req, res) => {
  const x = computeTodos();
  const units = get('SELECT COUNT(*) n FROM units').n;
  const occupied = get(`SELECT COUNT(DISTINCT c.unit_id) n FROM contracts c WHERE ${OCCUPYING('c')}`).n;
  // 맡고 있는 보증금 = 지금 들어와 있는 계약 + 퇴실했지만 아직 안 돌려준 것
  const deposits = get(`SELECT COALESCE(SUM(c.deposit),0) s FROM contracts c WHERE ${OCCUPYING('c')}
    OR c.id IN (SELECT contract_id FROM moveouts WHERE refunded_date IS NULL AND moveout_date < app_today())`).s;
  const vacant = all(`SELECT u.id, u.name unit_name, b.name building_name FROM units u JOIN buildings b ON b.id=u.building_id
    WHERE u.id NOT IN (SELECT c.unit_id FROM contracts c WHERE ${OCCUPYING('c')}) ORDER BY b.name, u.name`);
  res.json({
    ...x, rows: undefined,
    units, occupied, deposits, vacant,
    due: x.rows.reduce((s, r) => s + r.amount_due, 0),
    paid: x.rows.reduce((s, r) => s + r.amount_paid, 0),
  });
});
