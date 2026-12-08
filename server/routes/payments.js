// 월세 수납 · 은행 입금내역 · 직접 입력
import { Router } from 'express';
import crypto from 'node:crypto';
import { all, get, run, nn, num, tx, thisMonth, EFF_END, COVERS, isDate, isMonth } from '../sql.js';
import { db, today, getSetting } from '../db.js';
import { bankUpload, fixName } from '../uploads.js';
import { parseBankFile } from '../bank.js';

export const router = Router();

// ---------- payments (월별 수납) ----------
export function monthRows(month) {
  // 해당 월에 계약기간이 걸쳐 있는 계약 + 이미 기록된 수납
  const rows = all(
    `SELECT c.id contract_id, c.rent, c.mgmt_fee, c.pay_day, c.status, c.start_date, c.end_date,
      u.name unit_name, b.name building_name, t.name tenant_name, t.phone tenant_phone, t.biz_name,
      p.id payment_id, p.amount_due, p.amount_paid, p.paid_date, p.memo
     FROM contracts c JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id
     JOIN tenants t ON t.id=c.tenant_id
     LEFT JOIN payments p ON p.contract_id=c.id AND p.month=?
     WHERE p.id IS NOT NULL OR ${COVERS}
     ORDER BY b.name, u.name`,
    month, month, month, month
  );
  return rows.map((r) => ({
    ...r,
    amount_due: r.amount_due ?? r.rent + r.mgmt_fee,
    amount_paid: r.amount_paid ?? 0,
  }));
}
router.get('/api/payments', (req, res) => res.json(monthRows(req.query.month || thisMonth())));

// 전체 기간 합계: ?year=2026 또는 ?year=all
// - 이번 달까지만 (앞으로 올 달은 아직 청구 전이라 뺀다)
// - 장부를 쓰기 시작한 달(track_from) 이전은 실제 기록(은행 엑셀·직접 입력)이 있는 것만 센다
const nextMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
router.get('/api/payments/summary', (req, res) => {
  const now = thisMonth();
  const trackFrom = getSetting('track_from') || now;
  const found = get(
    `SELECT MIN(m) first FROM (
       SELECT MIN(month) m FROM payments
       UNION ALL SELECT MIN(substr(start_date,1,7)) FROM contracts WHERE substr(start_date,1,7) >= ?)`,
    trackFrom
  ).first;
  const first = [found, trackFrom, now].filter(Boolean).sort()[0];
  const years = [];
  for (let y = Number(now.slice(0, 4)); y >= Number(first.slice(0, 4)); y--) years.push(String(y));

  const year = /^\d{4}$/.test(req.query.year || '') ? req.query.year : 'all';
  let from = year === 'all' ? first : `${year}-01`;
  let to = year === 'all' ? now : `${year}-12`;
  if (to > now) to = now;
  if (from < first) from = first;

  const months = [];
  const byContract = new Map();
  for (let m = from; m <= to; m = nextMonth(m)) {
    const rows = monthRows(m).filter((r) => m >= trackFrom || r.payment_id);
    if (!rows.length) continue; // 셀 것이 없는 달은 표에서 뺀다
    const due = rows.reduce((s, r) => s + r.amount_due, 0);
    const paid = rows.reduce((s, r) => s + r.amount_paid, 0);
    const owed = rows.reduce((s, r) => s + Math.max(0, r.amount_due - r.amount_paid), 0);
    months.push({ month: m, count: rows.length, due, paid, owed, unpaid: rows.filter((r) => r.amount_paid < r.amount_due).length });
    for (const r of rows) {
      const c = byContract.get(r.contract_id) || {
        contract_id: r.contract_id, tenant_name: r.tenant_name, biz_name: r.biz_name,
        building_name: r.building_name, unit_name: r.unit_name, status: r.status, months: 0, due: 0, paid: 0, owed: 0, unpaid_months: [],
      };
      c.months++;
      c.due += r.amount_due;
      c.paid += r.amount_paid;
      const left = Math.max(0, r.amount_due - r.amount_paid);
      c.owed += left;
      if (left > 0) c.unpaid_months.push(m);
      byContract.set(r.contract_id, c);
    }
  }
  const sum = (k) => months.reduce((s, x) => s + x[k], 0);
  res.json({
    year, years, from, to, track_from: trackFrom,
    total: { due: sum('due'), paid: sum('paid'), owed: sum('owed') },
    months: months.reverse(),
    tenants: [...byContract.values()].sort((a, b) => b.owed - a.owed || a.building_name.localeCompare(b.building_name) || a.unit_name.localeCompare(b.unit_name)),
  });
});
// 청구액·받은 금액을 직접 고친다 (수정, 전액 완납 처리, 0원으로 되돌리기)
// 받은 금액은 입금 기록(bank_transactions)의 합계와 같아야 하므로, 같은 트랜잭션에서 입금 기록도 맞춘다
router.put('/api/payments', (req, res) => {
  const { contract_id, month, memo } = req.body;
  const due = num(req.body.amount_due);
  const paid = num(req.body.amount_paid);
  const paidDate = nn(req.body.paid_date);
  if (!get('SELECT 1 FROM contracts WHERE id=?', contract_id)) return res.status(404).json({ error: '계약을 찾을 수 없습니다' });
  if (!isMonth(month)) return res.status(400).json({ error: '몇 월분인지 선택하세요' });
  if (!(due >= 0) || !(paid >= 0)) return res.status(400).json({ error: '금액은 0 이상이어야 합니다' });
  if (paidDate && !isDate(paidDate)) return res.status(400).json({ error: '입금일을 다시 선택하세요' });
  tx(() => {
    run(
      `INSERT INTO payments (contract_id, month, amount_due, amount_paid, paid_date, memo) VALUES (?,?,?,?,?,?)
       ON CONFLICT(contract_id, month) DO UPDATE SET amount_due=excluded.amount_due, amount_paid=excluded.amount_paid,
         paid_date=excluded.paid_date, memo=excluded.memo`,
      contract_id, month, due, paid, paidDate, nn(memo)
    );
    syncPaymentLog(contract_id, month, paid, paidDate);
  });
  res.json(get('SELECT * FROM payments WHERE contract_id=? AND month=?', contract_id, month));
});

// ---------- bank import (은행 입금내역) ----------
const norm = (s) =>
  String(s || '')
    .replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, '')
    .replace(/[\s()\[\]·.,-]/g, '')
    .toLowerCase();

function payerCandidates() {
  return all(
    `SELECT c.id contract_id, c.rent, c.mgmt_fee, c.payer_name, c.status, c.start_date, u.name unit_name, b.name building_name,
       t.name tenant_name, t.biz_name, t.ceo_name,
       ${EFF_END('c')} eff_end
     FROM contracts c JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id JOIN tenants t ON t.id=c.tenant_id
     ORDER BY c.status, b.name, u.name`
  ).map((c) => ({
    ...c,
    keys: [...String(c.payer_name || '').split(','), c.tenant_name, c.biz_name, c.ceo_name]
      .map(norm)
      .filter((k) => k.length >= 2),
  }));
}

router.post('/api/bank/parse', bankUpload.array('files', 200), (req, res) => {
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: '파일이 없습니다' });
  const seen = new Map();
  const errors = [];
  for (const f of files) {
    try {
      for (const t of parseBankFile(f.buffer)) if (!seen.has(t.hash)) seen.set(t.hash, t);
    } catch (e) {
      errors.push(`${fixName(f.originalname)}: ${e.message}`);
    }
  }
  if (!seen.size && errors.length) return res.status(400).json({ error: errors.join('\n') });
  const txs = [...seen.values()].sort((a, b) => b.tx_date.localeCompare(a.tx_date));
  const cands = payerCandidates();
  const exists = db.prepare('SELECT 1 FROM bank_transactions WHERE hash=?');
  const payQ = db.prepare('SELECT amount_due, amount_paid FROM payments WHERE contract_id=? AND month=?');
  const out = txs.map((t) => {
    const d = norm(t.description);
    // 은행은 입금자명을 7~10자로 자르는 경우가 많다 ("바른정형외과의원" → "바른정형외과의")
    const tokens = String(t.description || '').split(/\s*\/\s*|,|\s{2,}/).map(norm).filter((x) => x.length >= 4);
    const month = t.tx_date.slice(0, 7);
    let hits = cands.filter((c) => c.keys.some((k) => d.includes(k) || tokens.some((tok) => k.startsWith(tok))));
    // 같은 사람이 계약을 여러 번 했으면: 입금한 달에 계약 중이던 것 → 금액이 맞는 것 순으로 좁힘
    const narrow = (f) => { const x = hits.filter(f); if (x.length) hits = x; };
    if (hits.length > 1) narrow((c) => c.start_date.slice(0, 7) <= month && c.eff_end.slice(0, 7) >= month);
    if (hits.length > 1) narrow((c) => c.rent + c.mgmt_fee === t.amount);
    const match = hits.length === 1 ? hits[0] : null;
    const p = match && payQ.get(match.contract_id, month);
    return {
      ...t,
      duplicate: !!exists.get(t.hash),
      contract_id: match?.contract_id || null,
      month,
      already_paid: !!(p && p.amount_paid >= p.amount_due),
      candidates: hits.map((c) => c.contract_id),
    };
  });
  res.json({
    rows: out,
    errors,
    files: files.length,
    contracts: cands.map(({ keys, ...c }) => c),
  });
});

router.post('/api/bank/import', (req, res) => {
  const { rows = [], bank } = req.body;
  let imported = 0;
  const exists = db.prepare('SELECT 1 FROM bank_transactions WHERE hash=?');
  tx(() => {
    for (const r of rows) {
      if (!r.contract_id || !r.month || exists.get(r.hash)) continue;
      run(
        `INSERT INTO bank_transactions (tx_date, amount, description, balance, bank, hash, contract_id, month) VALUES (?,?,?,?,?,?,?,?)`,
        r.tx_date, num(r.amount), nn(r.description), r.balance ?? null, nn(bank), r.hash, r.contract_id, r.month
      );
      applyPayment(r.contract_id, r.month, num(r.amount), r.tx_date);
      imported++;
    }
  });
  res.json({ ok: true, imported });
});

// "직접 입력" 입금 기록 한 줄. 은행 엑셀에서 온 것과 구분하려고 hash를 manual-로 시작하게 한다
function insertManualTx(contractId, month, amount, date, description) {
  run(
    `INSERT INTO bank_transactions (tx_date, amount, description, balance, bank, hash, contract_id, month) VALUES (?,?,?,?,?,?,?,?)`,
    date, amount, description, null, '직접 입력', 'manual-' + crypto.randomUUID(), contractId, month
  );
}

// 받은 금액을 직접 고쳤을 때 입금 기록의 합계를 그 금액에 맞춘다
//  - 0원으로 되돌리면 그 달 입금 기록을 모두 지운다. 은행 엑셀에서 온 기록도 지우므로 같은 파일을 다시 올리면 다시 들어온다
//    (기록을 남겨 두면 중복으로 걸러져서 되돌린 입금을 다시 넣을 방법이 없었다)
//  - 그 밖에는 차액만큼 "직접 입력" 한 줄을 남긴다. 줄였으면 음수로 남고, 그 줄을 취소하면 원래 금액으로 돌아간다
function syncPaymentLog(contractId, month, paid, date) {
  if (paid === 0) {
    run('DELETE FROM bank_transactions WHERE contract_id=? AND month=?', contractId, month);
    return;
  }
  const logged = get('SELECT COALESCE(SUM(amount), 0) total FROM bank_transactions WHERE contract_id=? AND month=?', contractId, month).total;
  const diff = paid - logged;
  if (diff !== 0) insertManualTx(contractId, month, diff, date || today(), '금액 직접 수정');
}

function applyPayment(contractId, month, delta, date) {
  const c = get('SELECT rent, mgmt_fee FROM contracts WHERE id=?', contractId);
  const p = get('SELECT * FROM payments WHERE contract_id=? AND month=?', contractId, month);
  if (p) {
    const paid = Math.max(0, p.amount_paid + delta);
    const paidDate = delta > 0 ? (p.paid_date && p.paid_date > date ? p.paid_date : date) : paid > 0 ? p.paid_date : null;
    run('UPDATE payments SET amount_paid=?, paid_date=? WHERE id=?', paid, paidDate, p.id);
  } else if (delta > 0) {
    run('INSERT INTO payments (contract_id, month, amount_due, amount_paid, paid_date) VALUES (?,?,?,?,?)',
      contractId, month, c.rent + c.mgmt_fee, delta, date);
  }
}

// 월세 직접 입력 (은행 파일 없이). 입금 기록에 "직접 입력"으로 남겨서 나중에 취소할 수 있게 한다
router.post('/api/payments/manual', (req, res) => {
  const { contract_id, month, amount, paid_date, memo } = req.body;
  const c = get('SELECT * FROM contracts WHERE id=?', contract_id);
  if (!c) return res.status(400).json({ error: '임차인을 선택하세요' });
  if (!isMonth(month)) return res.status(400).json({ error: '몇 월분인지 선택하세요' });
  if (!(num(amount) > 0)) return res.status(400).json({ error: '금액을 입력하세요' });
  if (!isDate(paid_date)) return res.status(400).json({ error: '입금일을 선택하세요' });
  tx(() => {
    insertManualTx(c.id, month, num(amount), paid_date, nn(memo) || '직접 입력');
    applyPayment(c.id, month, num(amount), paid_date);
  });
  res.json(get('SELECT * FROM payments WHERE contract_id=? AND month=?', c.id, month));
});

router.get('/api/bank/transactions', (req, res) => {
  const month = req.query.month || thisMonth();
  res.json(
    all(`SELECT bt.*, u.name unit_name, b.name building_name, t.name tenant_name, t.biz_name
      FROM bank_transactions bt LEFT JOIN contracts c ON c.id=bt.contract_id LEFT JOIN units u ON u.id=c.unit_id
      LEFT JOIN buildings b ON b.id=u.building_id LEFT JOIN tenants t ON t.id=c.tenant_id
      WHERE bt.month=? ORDER BY bt.tx_date`, month)
  );
});
router.delete('/api/bank/transactions/:id', (req, res) => {
  const bt = get('SELECT * FROM bank_transactions WHERE id=?', req.params.id);
  if (bt) {
    tx(() => {
      if (bt.contract_id) applyPayment(bt.contract_id, bt.month, -bt.amount, bt.tx_date);
      run('DELETE FROM bank_transactions WHERE id=?', bt.id);
    });
  }
  res.json({ ok: true });
});
