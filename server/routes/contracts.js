// 계약 · 연장 · 임차인과 계약 한 번에 등록
import { Router } from 'express';
import { all, get, run, nn, num, tx, isDate } from '../sql.js';

export const router = Router();

// ---------- contracts ----------
export const CONTRACT_SELECT = `SELECT c.*, u.name unit_name, b.name building_name, b.id building_id,
  t.name tenant_name, t.phone tenant_phone, t.biz_name, t.biz_no, t.email, t.tenant_type,
  (SELECT mo.moveout_date FROM moveouts mo WHERE mo.contract_id=c.id) moveout_date,
  CAST(julianday(c.end_date) - julianday(app_today()) AS INTEGER) days_left
  FROM contracts c JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id
  JOIN tenants t ON t.id=c.tenant_id`;

router.get('/api/contracts', (req, res) => {
  const { status } = req.query;
  const where = status ? `WHERE c.status=?` : '';
  res.json(all(`${CONTRACT_SELECT} ${where} ORDER BY c.status, c.end_date`, ...(status ? [status] : [])));
});
router.get('/api/contracts/:id', (req, res) => {
  const c = get(`${CONTRACT_SELECT} WHERE c.id=?`, req.params.id);
  if (!c) return res.status(404).json({ error: '계약을 찾을 수 없습니다' });
  c.payments = all('SELECT * FROM payments WHERE contract_id=? ORDER BY month DESC', c.id);
  c.moveout = get('SELECT * FROM moveouts WHERE contract_id=?', c.id) || null;
  c.documents = all('SELECT * FROM documents WHERE contract_id=? ORDER BY uploaded_at DESC', c.id);
  c.tax_invoices = all('SELECT * FROM tax_invoices WHERE contract_id=? ORDER BY month DESC', c.id);
  c.tenant = get('SELECT * FROM tenants WHERE id=?', c.tenant_id);
  c.history = all(`SELECT c2.id, c2.start_date, c2.end_date, c2.status, u.name unit_name, b.name building_name
    FROM contracts c2 JOIN units u ON u.id=c2.unit_id JOIN buildings b ON b.id=u.building_id
    WHERE c2.tenant_id=? AND c2.id<>? ORDER BY c2.start_date DESC`, c.tenant_id, c.id);
  res.json(c);
});
const C_FIELDS = ['unit_id', 'tenant_id', 'start_date', 'end_date', 'deposit', 'rent', 'mgmt_fee', 'pay_day', 'memo',
  'vat_included', 'tax_invoice', 'payer_name'];
const C_NUM = ['deposit', 'rent', 'mgmt_fee', 'pay_day', 'vat_included', 'tax_invoice'];
/** 계약 입력값 검사. 문제가 있으면 오류 문장, 없으면 null */
function contractProblem(c, { exceptId = 0, status = 'active' } = {}) {
  if (!c.unit_id || !get('SELECT 1 FROM units WHERE id=?', c.unit_id)) return '호실을 선택하세요';
  if (!isDate(c.start_date) || !isDate(c.end_date)) return '계약 시작일과 종료일을 입력하세요';
  if (c.start_date > c.end_date) return '종료일이 시작일보다 빠릅니다';
  const pd = num(c.pay_day);
  if (pd && (pd < 1 || pd > 31)) return '납부일은 1~31일 사이로 입력하세요';
  if (['deposit', 'rent', 'mgmt_fee'].some((k) => num(c[k]) < 0)) return '금액은 0 이상이어야 합니다';
  return overlapProblem(c.unit_id, c.start_date, status === 'active' ? '9999-12-31' : c.end_date, exceptId);
}
/** 같은 호실에서 기간이 겹치는 계약이 있는가
 *  - 계약 중인 계약은 퇴실 전까지 계속 이어진다고 본다
 *  - 종료된 계약은 퇴실일(없으면 종료일)까지 */
export function overlapProblem(unitId, start, end, exceptId = 0) {
  const o = get(
    `SELECT c.id, c.start_date, t.name tenant_name, t.biz_name, c.status,
       CASE WHEN c.status='active' THEN '9999-12-31' ELSE COALESCE(m.moveout_date, c.end_date) END eff_end
     FROM contracts c JOIN tenants t ON t.id=c.tenant_id LEFT JOIN moveouts m ON m.contract_id=c.id
     WHERE c.unit_id=? AND c.id<>? AND c.start_date <= ? AND
       (CASE WHEN c.status='active' THEN '9999-12-31' ELSE COALESCE(m.moveout_date, c.end_date) END) >= ?`,
    unitId, exceptId, end, start
  );
  if (!o) return null;
  const who = o.biz_name || o.tenant_name;
  return o.status === 'active'
    ? `이 호실에는 계약 중인 임차인(${who})이 있습니다. 먼저 퇴실 처리하거나, 지난 계약이면 "지난 계약"으로 등록하세요`
    : `이 호실의 다른 계약(${who}, ${o.start_date} ~ ${o.eff_end})과 기간이 겹칩니다`;
}
router.post('/api/contracts', (req, res) => {
  const p = contractProblem(req.body);
  if (p) return res.status(400).json({ error: p });
  const v = C_FIELDS.map((f) => (C_NUM.includes(f) ? num(req.body[f]) : nn(req.body[f])));
  const info = run(`INSERT INTO contracts (${C_FIELDS.join(',')}) VALUES (${C_FIELDS.map(() => '?').join(',')})`, ...v);
  res.json(get('SELECT * FROM contracts WHERE id=?', info.lastInsertRowid));
});
router.put('/api/contracts/:id', (req, res) => {
  const cur = get('SELECT * FROM contracts WHERE id=?', req.params.id);
  if (!cur) return res.status(404).json({ error: '계약을 찾을 수 없습니다' });
  const p = contractProblem(req.body, { exceptId: cur.id, status: cur.status });
  if (p) return res.status(400).json({ error: p });
  const v = C_FIELDS.map((f) => (C_NUM.includes(f) ? num(req.body[f]) : nn(req.body[f])));
  run(`UPDATE contracts SET ${C_FIELDS.map((f) => `${f}=?`).join(',')} WHERE id=?`, ...v, req.params.id);
  res.json(get('SELECT * FROM contracts WHERE id=?', req.params.id));
});
router.delete('/api/contracts/:id', (req, res) => {
  run('DELETE FROM contracts WHERE id=?', req.params.id);
  res.json({ ok: true });
});
// 계약 연장(갱신): 새 기간을 새 계약으로 만든다
//  - 기존 계약은 원래 종료일까지 그대로 끝남 → 연장 전 달은 옛 금액, 연장 후 달은 새 금액으로 계산됨
//  - 새 계약은 기존 종료일 다음 날부터
//  - 종료일이 지난 뒤에도 계속 수납하다가 뒤늦게 연장하면, 종료 달 이후의 수납·입금·세금계산서 기록이
//    이전 계약에 남아 같은 달이 두 계약에 잡힌다. 그 기록을 새 계약으로 옮긴다
const nextDay = (ymd) => {
  const d = new Date(ymd + 'T00:00:00');
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
router.post('/api/contracts/:id/renew', (req, res) => {
  const { end_date, deposit, rent, mgmt_fee } = req.body;
  const cur = get('SELECT * FROM contracts WHERE id=?', req.params.id);
  if (!cur) return res.status(404).json({ error: '계약을 찾을 수 없습니다' });
  if (cur.status !== 'active') return res.status(400).json({ error: '계약 중인 계약만 연장할 수 있습니다' });
  const start = nextDay(cur.end_date);
  if (!isDate(end_date) || end_date < start) return res.status(400).json({ error: `새 종료일은 ${start} 이후여야 합니다` });
  const id = tx(() => {
    run(`UPDATE contracts SET status='ended' WHERE id=?`, cur.id);
    const newId = run(
      `INSERT INTO contracts (${C_FIELDS.join(',')}, status, renewed_from) VALUES (${C_FIELDS.map(() => '?').join(',')}, 'active', ?)`,
      ...C_FIELDS.map((f) => ({ start_date: start, end_date, deposit: num(deposit), rent: num(rent), mgmt_fee: num(mgmt_fee) }[f] ?? cur[f])),
      cur.id
    ).lastInsertRowid;
    const endMonth = cur.end_date.slice(0, 7);
    for (const table of ['payments', 'tax_invoices', 'bank_transactions', 'hometax_records']) {
      run(`UPDATE ${table} SET contract_id=? WHERE contract_id=? AND month > ?`, newId, cur.id, endMonth);
    }
    return newId;
  });
  res.json(get('SELECT * FROM contracts WHERE id=?', id));
});

// ---------- leases (임차인 + 계약 묶음) ----------
const T_FIELDS = ['name', 'phone', 'birth', 'emergency_contact', 'memo',
  'tenant_type', 'biz_name', 'biz_no', 'ceo_name', 'email', 'biz_address', 'biz_type', 'biz_item'];

router.get('/api/leases', (req, res) => {
  const contracts = all(`${CONTRACT_SELECT} ORDER BY c.status, b.name, u.name`);
  // 계약이 하나도 없는 임차인
  const loose = all(`SELECT t.id tenant_id, t.name tenant_name, t.phone tenant_phone, t.biz_name, t.biz_no, t.email, t.tenant_type
    FROM tenants t WHERE NOT EXISTS (SELECT 1 FROM contracts c WHERE c.tenant_id=t.id) ORDER BY t.name`);
  res.json({ contracts, loose });
});

// 새 임차인 + 계약을 한 번에 (기존 임차인 선택도 가능)
router.post('/api/leases', (req, res) => {
  const { tenant = {}, contract = {}, tenant_id } = req.body;
  const status = contract.status === 'ended' ? 'ended' : 'active';
  const p = contractProblem(contract, { status });
  if (p) return res.status(400).json({ error: p });
  if (tenant_id && !get('SELECT 1 FROM tenants WHERE id=?', tenant_id)) return res.status(400).json({ error: '임차인을 찾을 수 없습니다' });
  try {
    const created = tx(() => {
      let tid = tenant_id;
      if (!tid) {
        if (!String(tenant.name || '').trim()) throw new Error('임차인 이름을 입력하세요');
        tid = run(`INSERT INTO tenants (${T_FIELDS.join(',')}) VALUES (${T_FIELDS.map(() => '?').join(',')})`,
          ...T_FIELDS.map((f) => nn(tenant[f]))).lastInsertRowid;
      }
      const v = C_FIELDS.map((f) => (f === 'tenant_id' ? tid : C_NUM.includes(f) ? num(contract[f]) : nn(contract[f])));
      const cid = run(`INSERT INTO contracts (${C_FIELDS.join(',')}, status) VALUES (${C_FIELDS.map(() => '?').join(',')}, ?)`, ...v, status).lastInsertRowid;
      return { id: cid, tenant_id: tid };
    });
    res.json(created);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
