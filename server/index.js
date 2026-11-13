import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, UPLOAD_DIR } from './db.js';
import { parseBankFile } from './bank.js';

const bankUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 4000;
const app = express();
app.use(express.json());

// ---------- helpers ----------
const all = (sql, ...p) => db.prepare(sql).all(...p);
const get = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
const nn = (v) => (v === undefined || v === '' ? null : v);
const num = (v) => (v === undefined || v === null || v === '' ? 0 : Number(v));
const pick = (body, keys) => keys.map((k) => nn(body[k]));

function crud(table, fields, { numeric = [] } = {}) {
  const r = express.Router();
  const vals = (b) => fields.map((f) => (numeric.includes(f) ? num(b[f]) : nn(b[f])));
  r.post('/', (req, res) => {
    const info = run(
      `INSERT INTO ${table} (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`,
      ...vals(req.body)
    );
    res.json(get(`SELECT * FROM ${table} WHERE id=?`, info.lastInsertRowid));
  });
  r.put('/:id', (req, res) => {
    run(`UPDATE ${table} SET ${fields.map((f) => `${f}=?`).join(',')} WHERE id=?`, ...vals(req.body), req.params.id);
    res.json(get(`SELECT * FROM ${table} WHERE id=?`, req.params.id));
  });
  r.delete('/:id', (req, res) => {
    run(`DELETE FROM ${table} WHERE id=?`, req.params.id);
    res.json({ ok: true });
  });
  return r;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const thisMonth = () => today().slice(0, 7);

// ---------- buildings ----------
app.get('/api/buildings', (req, res) => {
  res.json(
    all(`SELECT b.*,
      (SELECT COUNT(*) FROM units u WHERE u.building_id=b.id) unit_count,
      (SELECT COUNT(*) FROM units u JOIN contracts c ON c.unit_id=u.id AND c.status='active' WHERE u.building_id=b.id) occupied
      FROM buildings b ORDER BY b.name`)
  );
});
app.use('/api/buildings', crud('buildings', [
  'name', 'address', 'memo',
  'owner_biz_name', 'owner_biz_no', 'owner_ceo', 'owner_address', 'owner_biz_type', 'owner_biz_item', 'owner_email',
  'bank_name', 'bank_account',
]));

// ---------- units ----------
app.get('/api/units', (req, res) => {
  res.json(
    all(`SELECT u.*, b.name building_name,
      c.id contract_id, c.end_date, c.rent, c.deposit, t.name tenant_name, t.biz_name,
      CAST(julianday(c.end_date) - julianday('now','localtime') AS INTEGER) days_left
      FROM units u JOIN buildings b ON b.id=u.building_id
      LEFT JOIN contracts c ON c.unit_id=u.id AND c.status='active'
      LEFT JOIN tenants t ON t.id=c.tenant_id
      ORDER BY b.name, u.name`)
  );
});
app.use('/api/units', crud('units', ['building_id', 'name', 'floor', 'area', 'memo']));

// ---------- tenants ----------
app.get('/api/tenants', (req, res) => {
  res.json(
    all(`SELECT t.*,
      (SELECT b.name || ' ' || u.name FROM contracts c JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id
        WHERE c.tenant_id=t.id AND c.status='active' LIMIT 1) current_unit
      FROM tenants t ORDER BY t.name`)
  );
});
app.use('/api/tenants', crud('tenants', [
  'name', 'phone', 'birth', 'emergency_contact', 'memo',
  'tenant_type', 'biz_name', 'biz_no', 'ceo_name', 'email', 'biz_address', 'biz_type', 'biz_item',
]));

// ---------- contracts ----------
const CONTRACT_SELECT = `SELECT c.*, u.name unit_name, b.name building_name, b.id building_id,
  t.name tenant_name, t.phone tenant_phone, t.biz_name, t.biz_no, t.email, t.tenant_type,
  CAST(julianday(c.end_date) - julianday('now','localtime') AS INTEGER) days_left
  FROM contracts c JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id
  JOIN tenants t ON t.id=c.tenant_id`;

app.get('/api/contracts', (req, res) => {
  const { status } = req.query;
  const where = status ? `WHERE c.status=?` : '';
  res.json(all(`${CONTRACT_SELECT} ${where} ORDER BY c.status, c.end_date`, ...(status ? [status] : [])));
});
app.get('/api/contracts/:id', (req, res) => {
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
function checkUnitFree(unitId, exceptId = 0) {
  return !get(`SELECT id FROM contracts WHERE unit_id=? AND status='active' AND id<>?`, unitId, exceptId);
}
app.post('/api/contracts', (req, res) => {
  if (!checkUnitFree(req.body.unit_id)) return res.status(400).json({ error: '해당 호실에 이미 진행 중인 계약이 있습니다' });
  const v = C_FIELDS.map((f) => (C_NUM.includes(f) ? num(req.body[f]) : nn(req.body[f])));
  const info = run(`INSERT INTO contracts (${C_FIELDS.join(',')}) VALUES (${C_FIELDS.map(() => '?').join(',')})`, ...v);
  res.json(get('SELECT * FROM contracts WHERE id=?', info.lastInsertRowid));
});
app.put('/api/contracts/:id', (req, res) => {
  if (!checkUnitFree(req.body.unit_id, Number(req.params.id)))
    return res.status(400).json({ error: '해당 호실에 이미 진행 중인 계약이 있습니다' });
  const v = C_FIELDS.map((f) => (C_NUM.includes(f) ? num(req.body[f]) : nn(req.body[f])));
  run(`UPDATE contracts SET ${C_FIELDS.map((f) => `${f}=?`).join(',')} WHERE id=?`, ...v, req.params.id);
  res.json(get('SELECT * FROM contracts WHERE id=?', req.params.id));
});
app.delete('/api/contracts/:id', (req, res) => {
  run('DELETE FROM contracts WHERE id=?', req.params.id);
  res.json({ ok: true });
});
// 계약 연장(갱신): 기존 계약 종료일/금액 수정
app.post('/api/contracts/:id/renew', (req, res) => {
  const { end_date, deposit, rent, mgmt_fee } = req.body;
  run('UPDATE contracts SET end_date=?, deposit=?, rent=?, mgmt_fee=? WHERE id=?', end_date, num(deposit), num(rent), num(mgmt_fee), req.params.id);
  res.json(get('SELECT * FROM contracts WHERE id=?', req.params.id));
});

// ---------- leases (임차인 + 계약 묶음) ----------
const T_FIELDS = ['name', 'phone', 'birth', 'emergency_contact', 'memo',
  'tenant_type', 'biz_name', 'biz_no', 'ceo_name', 'email', 'biz_address', 'biz_type', 'biz_item'];

app.get('/api/leases', (req, res) => {
  const contracts = all(`${CONTRACT_SELECT} ORDER BY c.status, b.name, u.name`);
  // 계약이 하나도 없는 임차인
  const loose = all(`SELECT t.id tenant_id, t.name tenant_name, t.phone tenant_phone, t.biz_name, t.biz_no, t.email, t.tenant_type
    FROM tenants t WHERE NOT EXISTS (SELECT 1 FROM contracts c WHERE c.tenant_id=t.id) ORDER BY t.name`);
  res.json({ contracts, loose });
});

// 새 임차인 + 계약을 한 번에 (기존 임차인 선택도 가능)
app.post('/api/leases', (req, res) => {
  const { tenant = {}, contract = {}, tenant_id } = req.body;
  if (!checkUnitFree(contract.unit_id)) return res.status(400).json({ error: '해당 호실에 이미 진행 중인 계약이 있습니다' });
  db.exec('BEGIN');
  try {
    let tid = tenant_id;
    if (!tid) {
      if (!tenant.name) throw new Error('임차인 이름을 입력하세요');
      tid = run(`INSERT INTO tenants (${T_FIELDS.join(',')}) VALUES (${T_FIELDS.map(() => '?').join(',')})`,
        ...T_FIELDS.map((f) => nn(tenant[f]))).lastInsertRowid;
    }
    const v = C_FIELDS.map((f) => (f === 'tenant_id' ? tid : C_NUM.includes(f) ? num(contract[f]) : nn(contract[f])));
    const cid = run(`INSERT INTO contracts (${C_FIELDS.join(',')}) VALUES (${C_FIELDS.map(() => '?').join(',')})`, ...v).lastInsertRowid;
    db.exec('COMMIT');
    res.json({ id: cid, tenant_id: tid });
  } catch (e) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: e.message });
  }
});

// ---------- payments (월별 수납) ----------
function monthRows(month) {
  const first = `${month}-01`;
  // 해당 월에 계약기간이 걸쳐 있는 계약 + 이미 기록된 수납
  const rows = all(
    `SELECT c.id contract_id, c.rent, c.mgmt_fee, c.pay_day, c.status, c.start_date, c.end_date,
      u.name unit_name, b.name building_name, t.name tenant_name, t.phone tenant_phone, t.biz_name,
      p.id payment_id, p.amount_due, p.amount_paid, p.paid_date, p.memo
     FROM contracts c JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id
     JOIN tenants t ON t.id=c.tenant_id
     LEFT JOIN payments p ON p.contract_id=c.id AND p.month=?
     WHERE (substr(c.start_date,1,7) <= ? AND substr(c.end_date,1,7) >= ? AND
            (c.status='active' OR p.id IS NOT NULL OR
             c.id IN (SELECT contract_id FROM moveouts WHERE moveout_date >= ?)))
     ORDER BY b.name, u.name`,
    month, month, month, first
  );
  return rows.map((r) => ({
    ...r,
    amount_due: r.amount_due ?? r.rent + r.mgmt_fee,
    amount_paid: r.amount_paid ?? 0,
  }));
}
app.get('/api/payments', (req, res) => res.json(monthRows(req.query.month || thisMonth())));
app.put('/api/payments', (req, res) => {
  const { contract_id, month, amount_due, amount_paid, paid_date, memo } = req.body;
  run(
    `INSERT INTO payments (contract_id, month, amount_due, amount_paid, paid_date, memo) VALUES (?,?,?,?,?,?)
     ON CONFLICT(contract_id, month) DO UPDATE SET amount_due=excluded.amount_due, amount_paid=excluded.amount_paid,
       paid_date=excluded.paid_date, memo=excluded.memo`,
    contract_id, month, num(amount_due), num(amount_paid), nn(paid_date), nn(memo)
  );
  res.json(get('SELECT * FROM payments WHERE contract_id=? AND month=?', contract_id, month));
});

// ---------- moveouts (퇴실) ----------
app.get('/api/moveouts', (req, res) => {
  res.json(
    all(`SELECT m.*, c.deposit, c.end_date, u.name unit_name, b.name building_name, t.name tenant_name
      FROM moveouts m JOIN contracts c ON c.id=m.contract_id JOIN units u ON u.id=c.unit_id
      JOIN buildings b ON b.id=u.building_id JOIN tenants t ON t.id=c.tenant_id
      ORDER BY m.moveout_date DESC`).map((m) => ({ ...m, checklist: JSON.parse(m.checklist || '{}') }))
  );
});
app.put('/api/moveouts/:contractId', (req, res) => {
  const cid = req.params.contractId;
  const b = req.body;
  run(
    `INSERT INTO moveouts (contract_id, moveout_date, checklist, deduction, deduction_detail, refund_amount, refunded_date, memo)
     VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(contract_id) DO UPDATE SET moveout_date=excluded.moveout_date, checklist=excluded.checklist,
       deduction=excluded.deduction, deduction_detail=excluded.deduction_detail, refund_amount=excluded.refund_amount,
       refunded_date=excluded.refunded_date, memo=excluded.memo`,
    cid, b.moveout_date, JSON.stringify(b.checklist || {}), num(b.deduction), nn(b.deduction_detail),
    num(b.refund_amount), nn(b.refunded_date), nn(b.memo)
  );
  run(`UPDATE contracts SET status='ended' WHERE id=?`, cid);
  res.json({ ok: true });
});
app.delete('/api/moveouts/:contractId', (req, res) => {
  // 퇴실 취소 → 계약 다시 진행 중으로 (호실이 비어있을 때만)
  const c = get('SELECT * FROM contracts WHERE id=?', req.params.contractId);
  if (c && !checkUnitFree(c.unit_id, c.id)) return res.status(400).json({ error: '해당 호실에 이미 새 계약이 있어 취소할 수 없습니다' });
  run('DELETE FROM moveouts WHERE contract_id=?', req.params.contractId);
  run(`UPDATE contracts SET status='active' WHERE id=?`, req.params.contractId);
  res.json({ ok: true });
});

// ---------- documents (서류) ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname)),
  }),
  limits: { fileSize: 100 * 1024 * 1024 },
});
const fixName = (n) => Buffer.from(n, 'latin1').toString('utf8'); // 한글 파일명 깨짐 방지

app.get('/api/documents', (req, res) => {
  const conds = [];
  const params = [];
  for (const k of ['building_id', 'unit_id', 'tenant_id', 'contract_id', 'category']) {
    if (req.query[k]) { conds.push(`d.${k}=?`); params.push(req.query[k]); }
  }
  if (req.query.q) { conds.push(`(d.title LIKE ? OR d.original_name LIKE ?)`); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  res.json(
    all(`SELECT d.*, b.name building_name, u.name unit_name, t.name tenant_name
      FROM documents d LEFT JOIN buildings b ON b.id=d.building_id LEFT JOIN units u ON u.id=d.unit_id
      LEFT JOIN tenants t ON t.id=d.tenant_id
      ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''} ORDER BY d.uploaded_at DESC`, ...params)
  );
});
app.post('/api/documents', upload.array('files'), (req, res) => {
  const b = req.body;
  const out = [];
  for (const f of req.files || []) {
    const original = fixName(f.originalname);
    const info = run(
      `INSERT INTO documents (title, category, building_id, unit_id, tenant_id, contract_id, original_name, stored_name, mime, size)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      nn(b.title) || original, nn(b.category), ...pick(b, ['building_id', 'unit_id', 'tenant_id', 'contract_id']),
      original, f.filename, f.mimetype, f.size
    );
    out.push(info.lastInsertRowid);
  }
  res.json({ ok: true, ids: out });
});
app.get('/api/documents/:id/download', (req, res) => {
  const d = get('SELECT * FROM documents WHERE id=?', req.params.id);
  if (!d) return res.status(404).send('Not found');
  const p = path.join(UPLOAD_DIR, d.stored_name);
  if (req.query.inline) {
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(d.original_name)}`);
    return res.sendFile(p);
  }
  res.download(p, d.original_name);
});
app.delete('/api/documents/:id', (req, res) => {
  const d = get('SELECT * FROM documents WHERE id=?', req.params.id);
  if (d) {
    fs.rmSync(path.join(UPLOAD_DIR, d.stored_name), { force: true });
    run('DELETE FROM documents WHERE id=?', d.id);
  }
  res.json({ ok: true });
});

// ---------- tax invoices (세금계산서) ----------
export function splitVat(rent, vatIncluded) {
  rent = Number(rent) || 0;
  if (vatIncluded) {
    const supply = Math.round(rent / 1.1);
    return { supply, vat: rent - supply };
  }
  return { supply: rent, vat: Math.round(rent * 0.1) };
}

function taxRows(month) {
  const first = `${month}-01`;
  const rows = all(
    `SELECT c.id contract_id, c.rent, c.vat_included, c.status,
      u.name unit_name, b.id building_id, b.name building_name, b.owner_biz_no,
      t.id tenant_id, t.name tenant_name, t.tenant_type, t.biz_name, t.biz_no, t.ceo_name, t.email,
      i.id invoice_id, i.issue_date, i.supply_amount, i.vat_amount, i.approval_no, i.document_id, i.memo
     FROM contracts c JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id
     JOIN tenants t ON t.id=c.tenant_id
     LEFT JOIN tax_invoices i ON i.contract_id=c.id AND i.month=?
     WHERE i.id IS NOT NULL OR (c.tax_invoice=1 AND substr(c.start_date,1,7) <= ? AND substr(c.end_date,1,7) >= ? AND
            (c.status='active' OR c.id IN (SELECT contract_id FROM moveouts WHERE moveout_date >= ?)))
     ORDER BY b.name, u.name`,
    month, month, month, first
  );
  return rows.map((r) => {
    const calc = splitVat(r.rent, r.vat_included);
    const missing = [];
    if (!r.biz_no) missing.push('사업자번호');
    if (!r.email) missing.push('이메일');
    if (!r.owner_biz_no) missing.push('공급자(건물) 사업자번호');
    return {
      ...r,
      supply_amount: r.supply_amount ?? calc.supply,
      vat_amount: r.vat_amount ?? calc.vat,
      issued: !!r.invoice_id,
      missing,
    };
  });
}

app.get('/api/tax-invoices', (req, res) => res.json(taxRows(req.query.month || thisMonth())));

const upsertInvoice = (b) =>
  run(
    `INSERT INTO tax_invoices (contract_id, month, issue_date, supply_amount, vat_amount, approval_no, memo)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(contract_id, month) DO UPDATE SET issue_date=excluded.issue_date, supply_amount=excluded.supply_amount,
       vat_amount=excluded.vat_amount, approval_no=excluded.approval_no, memo=excluded.memo`,
    b.contract_id, b.month, nn(b.issue_date), num(b.supply_amount), num(b.vat_amount), nn(b.approval_no), nn(b.memo)
  );

app.put('/api/tax-invoices', (req, res) => {
  upsertInvoice(req.body);
  res.json(get('SELECT * FROM tax_invoices WHERE contract_id=? AND month=?', req.body.contract_id, req.body.month));
});
app.post('/api/tax-invoices/bulk', (req, res) => {
  const { month, issue_date, contract_ids = [] } = req.body;
  const rows = taxRows(month).filter((r) => contract_ids.includes(r.contract_id) && !r.issued);
  for (const r of rows) upsertInvoice({ ...r, month, issue_date });
  res.json({ ok: true, count: rows.length });
});
// 발행한 세금계산서 PDF 첨부 → 서류(분류: 세금계산서)로 저장하고 연결
app.post('/api/tax-invoices/:id/file', upload.single('file'), (req, res) => {
  const inv = get(
    `SELECT i.*, c.tenant_id, c.unit_id, u.building_id FROM tax_invoices i JOIN contracts c ON c.id=i.contract_id
     JOIN units u ON u.id=c.unit_id WHERE i.id=?`, req.params.id);
  if (!inv || !req.file) return res.status(400).json({ error: '세금계산서 또는 파일이 없습니다' });
  const original = fixName(req.file.originalname);
  const info = run(
    `INSERT INTO documents (title, category, building_id, unit_id, tenant_id, contract_id, original_name, stored_name, mime, size)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    `${inv.month} 세금계산서`, '세금계산서', inv.building_id, inv.unit_id, inv.tenant_id, inv.contract_id,
    original, req.file.filename, req.file.mimetype, req.file.size
  );
  run('UPDATE tax_invoices SET document_id=? WHERE id=?', info.lastInsertRowid, inv.id);
  res.json({ ok: true });
});
app.delete('/api/tax-invoices/:id', (req, res) => {
  run('DELETE FROM tax_invoices WHERE id=?', req.params.id);
  res.json({ ok: true });
});

// ---------- bank import (은행 입금내역) ----------
const norm = (s) =>
  String(s || '')
    .replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, '')
    .replace(/[\s()\[\]·.,-]/g, '')
    .toLowerCase();

function payerCandidates() {
  return all(
    `SELECT c.id contract_id, c.rent, c.mgmt_fee, c.payer_name, c.status, u.name unit_name, b.name building_name,
       t.name tenant_name, t.biz_name, t.ceo_name
     FROM contracts c JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id JOIN tenants t ON t.id=c.tenant_id
     WHERE c.status='active' OR c.id IN (SELECT contract_id FROM moveouts WHERE moveout_date >= date('now','localtime','-6 months'))`
  ).map((c) => ({
    ...c,
    keys: [...String(c.payer_name || '').split(','), c.tenant_name, c.biz_name, c.ceo_name]
      .map(norm)
      .filter((k) => k.length >= 2),
  }));
}

app.post('/api/bank/parse', bankUpload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '파일이 없습니다' });
  let txs;
  try {
    txs = parseBankFile(req.file.buffer);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  const cands = payerCandidates();
  const exists = db.prepare('SELECT 1 FROM bank_transactions WHERE hash=?');
  const payQ = db.prepare('SELECT amount_due, amount_paid FROM payments WHERE contract_id=? AND month=?');
  const out = txs.map((t) => {
    const d = norm(t.description);
    const hits = cands.filter((c) => c.keys.some((k) => d.includes(k)));
    let match = hits.length === 1 ? hits[0] : hits.find((c) => c.rent + c.mgmt_fee === t.amount) || null;
    const month = t.tx_date.slice(0, 7);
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
    contracts: cands.map(({ keys, ...c }) => c),
  });
});

app.post('/api/bank/import', (req, res) => {
  const { rows = [], bank } = req.body;
  let imported = 0;
  const exists = db.prepare('SELECT 1 FROM bank_transactions WHERE hash=?');
  db.exec('BEGIN');
  try {
    for (const r of rows) {
      if (!r.contract_id || !r.month || exists.get(r.hash)) continue;
      run(
        `INSERT INTO bank_transactions (tx_date, amount, description, balance, bank, hash, contract_id, month) VALUES (?,?,?,?,?,?,?,?)`,
        r.tx_date, num(r.amount), nn(r.description), r.balance ?? null, nn(bank), r.hash, r.contract_id, r.month
      );
      applyPayment(r.contract_id, r.month, num(r.amount), r.tx_date);
      imported++;
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  res.json({ ok: true, imported });
});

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

app.get('/api/bank/transactions', (req, res) => {
  const month = req.query.month || thisMonth();
  res.json(
    all(`SELECT bt.*, u.name unit_name, b.name building_name, t.name tenant_name
      FROM bank_transactions bt LEFT JOIN contracts c ON c.id=bt.contract_id LEFT JOIN units u ON u.id=c.unit_id
      LEFT JOIN buildings b ON b.id=u.building_id LEFT JOIN tenants t ON t.id=c.tenant_id
      WHERE bt.month=? ORDER BY bt.tx_date`, month)
  );
});
app.delete('/api/bank/transactions/:id', (req, res) => {
  const bt = get('SELECT * FROM bank_transactions WHERE id=?', req.params.id);
  if (bt) {
    if (bt.contract_id) applyPayment(bt.contract_id, bt.month, -bt.amount, bt.tx_date);
    run('DELETE FROM bank_transactions WHERE id=?', bt.id);
  }
  res.json({ ok: true });
});

// ---------- dashboard ----------
app.get('/api/dashboard', (req, res) => {
  const month = thisMonth();
  const units = get('SELECT COUNT(*) n FROM units').n;
  const occupied = get(`SELECT COUNT(DISTINCT unit_id) n FROM contracts WHERE status='active'`).n;
  const rows = monthRows(month);
  const exp = {
    due: rows.reduce((s, r) => s + r.amount_due, 0),
    paid: rows.reduce((s, r) => s + r.amount_paid, 0),
  };
  const deposits = get(`SELECT COALESCE(SUM(deposit),0) s FROM contracts WHERE status='active'`).s;
  const expiring = all(`${CONTRACT_SELECT} WHERE c.status='active' AND julianday(c.end_date) - julianday('now','localtime') <= 60 ORDER BY c.end_date`);
  const unpaid = rows
    .filter((r) => r.amount_paid < r.amount_due)
    .map((r) => ({ ...r, due: r.amount_due, paid: r.amount_paid }))
    .sort((a, b) => a.pay_day - b.pay_day);
  const vacant = all(`SELECT u.id, u.name unit_name, b.name building_name FROM units u JOIN buildings b ON b.id=u.building_id
    WHERE u.id NOT IN (SELECT unit_id FROM contracts WHERE status='active') ORDER BY b.name, u.name`);
  const pendingRefunds = all(`SELECT m.*, u.name unit_name, b.name building_name, t.name tenant_name
    FROM moveouts m JOIN contracts c ON c.id=m.contract_id JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id
    JOIN tenants t ON t.id=c.tenant_id WHERE m.refunded_date IS NULL ORDER BY m.moveout_date`);
  const taxPending = taxRows(month).filter((r) => !r.issued).length;
  res.json({ month, units, occupied, due: exp.due, paid: exp.paid, deposits, expiring, unpaid, vacant, pendingRefunds, taxPending });
});

// ---------- error / static ----------
app.use('/api', (err, req, res, next) => {
  console.error(err);
  const msg = String(err.message || err);
  if (msg.includes('FOREIGN KEY')) return res.status(400).json({ error: '연결된 계약이 있어 삭제할 수 없습니다. 먼저 계약을 정리하세요.' });
  res.status(500).json({ error: msg });
});

const DIST = path.resolve(__dirname, '..', 'dist');
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(DIST, 'index.html')));
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`임대관리 서버 실행 중: http://localhost:${PORT}`);
});
