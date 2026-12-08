import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, UPLOAD_DIR, today, getSetting } from './db.js';
import { parseBankFile } from './bank.js';
import { parseHometaxFile } from './hometax.js';

const bankUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 4000;
const app = express();

// ---------- 내 컴퓨터에서 연 화면만 허용 ----------
// 다른 웹사이트가 내 브라우저를 통해 몰래 장부를 읽거나 바꾸지 못하게 막는다
// (Host 검사: DNS 리바인딩 차단 / Origin 검사: 다른 사이트에서 보낸 요청 차단)
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const hostOf = (h) => String(h || '').toLowerCase().replace(/:\d+$/, '');
app.use((req, res, next) => {
  if (!LOCAL_HOSTS.has(hostOf(req.headers.host))) return res.status(403).send('Forbidden');
  const origin = req.headers.origin;
  if (origin && origin !== 'null') {
    let ok = false;
    try { ok = LOCAL_HOSTS.has(new URL(origin).hostname.toLowerCase().replace(/^\[?(::1)\]?$/, '[::1]')); } catch {}
    if (!ok) return res.status(403).json({ error: '허용되지 않은 요청입니다' });
  } else if (origin === 'null' && req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(403).json({ error: '허용되지 않은 요청입니다' });
  }
  next();
});

app.use(express.json());

// ---------- helpers ----------
// 빈 값(undefined)이 들어와도 오류 대신 "없음"(null)으로 처리
const safe = (p) => p.map((v) => (v === undefined ? null : v));
const all = (sql, ...p) => db.prepare(sql).all(...safe(p));
const get = (sql, ...p) => db.prepare(sql).get(...safe(p));
const run = (sql, ...p) => db.prepare(sql).run(...safe(p));
const nn = (v) => (v === undefined || v === '' ? null : v);
const num = (v) => (v === undefined || v === null || v === '' ? 0 : Number(v));
const pick = (body, keys) => keys.map((k) => nn(body[k]));
// 여러 번 쓰는 작업을 한 트랜잭션으로 묶는다. 중간에 실패하면 전부 되돌리고 오류를 다시 던진다
function tx(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// 건물·호실·임차인이 같이 쓰는 등록/수정/삭제
//  - validate(body): 문제가 있으면 오류 문장, 없으면 null
//  - label: "찾을 수 없습니다" 안내에 쓰는 이름
function crud(table, fields, { numeric = [], validate = () => null, label = '자료' } = {}) {
  const r = express.Router();
  const vals = (b) => fields.map((f) => (numeric.includes(f) ? num(b[f]) : nn(b[f])));
  const exists = (id) => !!get(`SELECT 1 FROM ${table} WHERE id=?`, id);
  const notFound = (res) => res.status(404).json({ error: `${label}을(를) 찾을 수 없습니다` });
  r.post('/', (req, res) => {
    const problem = validate(req.body || {});
    if (problem) return res.status(400).json({ error: problem });
    const info = run(
      `INSERT INTO ${table} (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`,
      ...vals(req.body)
    );
    res.json(get(`SELECT * FROM ${table} WHERE id=?`, info.lastInsertRowid));
  });
  r.put('/:id', (req, res) => {
    if (!exists(req.params.id)) return notFound(res);
    const problem = validate(req.body || {});
    if (problem) return res.status(400).json({ error: problem });
    run(`UPDATE ${table} SET ${fields.map((f) => `${f}=?`).join(',')} WHERE id=?`, ...vals(req.body), req.params.id);
    res.json(get(`SELECT * FROM ${table} WHERE id=?`, req.params.id));
  });
  r.delete('/:id', (req, res) => {
    if (!exists(req.params.id)) return notFound(res);
    run(`DELETE FROM ${table} WHERE id=?`, req.params.id);
    res.json({ ok: true });
  });
  return r;
}
const blank = (v) => !String(v ?? '').trim();

const thisMonth = () => today().slice(0, 7);

// 계약이 그 달에 걸쳐 있는가 (? 두 개 = 같은 YYYY-MM)
// - 시작한 달부터
// - 계약 중이면 끝나는 날이 지나도 계속 (묵시적 갱신, 퇴실 처리 전까지)
// - 종료된 계약은 퇴실일(없으면 종료일)이 있는 달까지
// 퇴실일(없으면 종료일). 계약 중이면 끝이 정해지지 않은 것으로 본다
const EFF_END = (a) => `CASE WHEN ${a}.status='active' THEN '9999-12-31' ELSE COALESCE((SELECT mo.moveout_date FROM moveouts mo WHERE mo.contract_id=${a}.id), ${a}.end_date) END`;
// 오늘 그 호실에 실제로 들어와 있는 계약
const OCCUPYING = (a) => `(${a}.start_date <= app_today() AND ${EFF_END(a)} >= app_today())`;

// - 연장으로 이어받은 계약은 이전 계약이 끝나는 달을 다시 세지 않는다 (? 세 개 = 같은 YYYY-MM)
//   예: 3/20 종료, 3/21부터 연장 → 3월은 이전 계약만, 4월부터 새 계약
const COVERS = `(substr(c.start_date,1,7) <= ? AND (c.status='active' OR
  substr(COALESCE((SELECT mo.moveout_date FROM moveouts mo WHERE mo.contract_id=c.id), c.end_date),1,7) >= ?)
  AND NOT EXISTS (SELECT 1 FROM contracts pc WHERE pc.id=c.renewed_from AND substr(pc.end_date,1,7) = ?))`;

// ---------- buildings ----------
app.get('/api/buildings', (req, res) => {
  res.json(
    all(`SELECT b.*,
      (SELECT COUNT(*) FROM units u WHERE u.building_id=b.id) unit_count,
      (SELECT COUNT(*) FROM units u WHERE u.building_id=b.id AND EXISTS (SELECT 1 FROM contracts c WHERE c.unit_id=u.id AND ${OCCUPYING('c')})) occupied
      FROM buildings b ORDER BY b.name`)
  );
});
app.use('/api/buildings', crud('buildings', [
  'name', 'address', 'memo',
  'owner_biz_name', 'owner_biz_no', 'owner_ceo', 'owner_address', 'owner_biz_type', 'owner_biz_item', 'owner_email',
  'bank_name', 'bank_account',
], { label: '건물', validate: (b) => (blank(b.name) ? '건물 이름을 입력하세요' : null) }));

// ---------- units ----------
app.get('/api/units', (req, res) => {
  res.json(
    all(`SELECT u.*, b.name building_name,
      c.id contract_id, c.start_date, c.end_date, c.rent, c.deposit, c.status contract_status, t.name tenant_name, t.biz_name,
      CAST(julianday(c.end_date) - julianday(app_today()) AS INTEGER) days_left,
      (SELECT mo.moveout_date FROM moveouts mo WHERE mo.contract_id=c.id) moveout_date,
      CASE WHEN c.id IS NOT NULL AND ${OCCUPYING('c')} THEN 1 ELSE 0 END occupied_now
      FROM units u JOIN buildings b ON b.id=u.building_id
      LEFT JOIN contracts c ON c.id = (SELECT c2.id FROM contracts c2 WHERE c2.unit_id=u.id AND ${EFF_END('c2')} >= app_today()
                                       ORDER BY c2.start_date LIMIT 1)
      LEFT JOIN tenants t ON t.id=c.tenant_id
      ORDER BY b.name, u.name`)
  );
});
app.use('/api/units', crud('units', ['building_id', 'name', 'floor', 'area', 'memo'], {
  label: '호실',
  validate: (b) => {
    if (!b.building_id || !get('SELECT 1 FROM buildings WHERE id=?', b.building_id)) return '건물을 선택하세요';
    return blank(b.name) ? '호실 이름을 입력하세요' : null;
  },
}));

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
], { label: '임차인', validate: (b) => (blank(b.name) ? '임차인 이름을 입력하세요' : null) }));

// ---------- contracts ----------
const CONTRACT_SELECT = `SELECT c.*, u.name unit_name, b.name building_name, b.id building_id,
  t.name tenant_name, t.phone tenant_phone, t.biz_name, t.biz_no, t.email, t.tenant_type,
  (SELECT mo.moveout_date FROM moveouts mo WHERE mo.contract_id=c.id) moveout_date,
  CAST(julianday(c.end_date) - julianday(app_today()) AS INTEGER) days_left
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
const isDate = (s) => /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(s || ''));
const isMonth = (s) => /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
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
function overlapProblem(unitId, start, end, exceptId = 0) {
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
app.post('/api/contracts', (req, res) => {
  const p = contractProblem(req.body);
  if (p) return res.status(400).json({ error: p });
  const v = C_FIELDS.map((f) => (C_NUM.includes(f) ? num(req.body[f]) : nn(req.body[f])));
  const info = run(`INSERT INTO contracts (${C_FIELDS.join(',')}) VALUES (${C_FIELDS.map(() => '?').join(',')})`, ...v);
  res.json(get('SELECT * FROM contracts WHERE id=?', info.lastInsertRowid));
});
app.put('/api/contracts/:id', (req, res) => {
  const cur = get('SELECT * FROM contracts WHERE id=?', req.params.id);
  if (!cur) return res.status(404).json({ error: '계약을 찾을 수 없습니다' });
  const p = contractProblem(req.body, { exceptId: cur.id, status: cur.status });
  if (p) return res.status(400).json({ error: p });
  const v = C_FIELDS.map((f) => (C_NUM.includes(f) ? num(req.body[f]) : nn(req.body[f])));
  run(`UPDATE contracts SET ${C_FIELDS.map((f) => `${f}=?`).join(',')} WHERE id=?`, ...v, req.params.id);
  res.json(get('SELECT * FROM contracts WHERE id=?', req.params.id));
});
app.delete('/api/contracts/:id', (req, res) => {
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
app.post('/api/contracts/:id/renew', (req, res) => {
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

// ---------- payments (월별 수납) ----------
function monthRows(month) {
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
app.get('/api/payments', (req, res) => res.json(monthRows(req.query.month || thisMonth())));

// 전체 기간 합계: ?year=2026 또는 ?year=all
// - 이번 달까지만 (앞으로 올 달은 아직 청구 전이라 뺀다)
// - 장부를 쓰기 시작한 달(track_from) 이전은 실제 기록(은행 엑셀·직접 입력)이 있는 것만 센다
const nextMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
app.get('/api/payments/summary', (req, res) => {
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
app.put('/api/payments', (req, res) => {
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

// ---------- moveouts (퇴실) ----------
app.get('/api/moveouts', (req, res) => {
  res.json(
    all(`SELECT m.*, c.deposit, c.start_date, c.end_date, c.rent, c.mgmt_fee, c.unit_id, c.tenant_id,
        u.name unit_name, b.id building_id, b.name building_name, t.name tenant_name, t.biz_name, t.phone tenant_phone,
        (SELECT COALESCE(SUM(MAX(p.amount_due - p.amount_paid, 0)), 0) FROM payments p WHERE p.contract_id=c.id) unpaid_total,
        (SELECT COUNT(*) FROM documents d WHERE d.contract_id=c.id AND d.category IN ('퇴실 사진','퇴실 서류')) photo_count
      FROM moveouts m JOIN contracts c ON c.id=m.contract_id JOIN units u ON u.id=c.unit_id
      JOIN buildings b ON b.id=u.building_id JOIN tenants t ON t.id=c.tenant_id
      ORDER BY m.moveout_date DESC`).map((m) => ({ ...m, checklist: JSON.parse(m.checklist || '{}') }))
  );
});
app.put('/api/moveouts/:contractId', (req, res) => {
  const cid = req.params.contractId;
  const b = req.body;
  const c = get('SELECT * FROM contracts WHERE id=?', cid);
  if (!c) return res.status(404).json({ error: '계약을 찾을 수 없습니다' });
  if (!isDate(b.moveout_date)) return res.status(400).json({ error: '퇴실일을 입력하세요' });
  if (b.moveout_date < c.start_date) return res.status(400).json({ error: '퇴실일이 계약 시작일보다 빠릅니다' });
  // 퇴실 기록과 계약 종료는 함께 저장되거나 함께 취소되어야 한다
  tx(() => {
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
  });
  res.json({ ok: true });
});
app.delete('/api/moveouts/:contractId', (req, res) => {
  // 퇴실 취소 → 계약 다시 진행 중으로 (호실이 비어있을 때만)
  const c = get('SELECT * FROM contracts WHERE id=?', req.params.contractId);
  if (!c) return res.status(404).json({ error: '계약을 찾을 수 없습니다' });
  if (overlapProblem(c.unit_id, c.start_date, '9999-12-31', c.id)) return res.status(400).json({ error: '이 호실에 이후 계약이 있어 퇴실을 취소할 수 없습니다' });
  tx(() => {
    run('DELETE FROM moveouts WHERE contract_id=?', req.params.contractId);
    run(`UPDATE contracts SET status='active' WHERE id=?`, req.params.contractId);
  });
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
  const rows = all(
    `SELECT c.id contract_id, c.rent, c.vat_included, c.status,
      u.name unit_name, b.id building_id, b.name building_name, b.owner_biz_no,
      t.id tenant_id, t.name tenant_name, t.tenant_type, t.biz_name, t.biz_no, t.ceo_name, t.email,
      i.id invoice_id, i.issue_date, i.supply_amount, i.vat_amount, i.approval_no, i.document_id, i.memo,
      (SELECT COUNT(*) FROM hometax_records h WHERE h.contract_id=c.id AND h.month=? AND h.supply < 0) corrections
     FROM contracts c JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id
     JOIN tenants t ON t.id=c.tenant_id
     LEFT JOIN tax_invoices i ON i.contract_id=c.id AND i.month=?
     WHERE i.id IS NOT NULL OR (c.tax_invoice=1 AND ${COVERS})
     ORDER BY b.name, u.name`,
    month, month, month, month, month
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
  const { contract_id, month, issue_date } = req.body;
  if (!get('SELECT 1 FROM contracts WHERE id=?', contract_id)) return res.status(404).json({ error: '계약을 찾을 수 없습니다' });
  if (!isMonth(month)) return res.status(400).json({ error: '몇 월분인지 선택하세요' });
  if (issue_date && !isDate(issue_date)) return res.status(400).json({ error: '작성일자를 다시 선택하세요' });
  upsertInvoice(req.body);
  res.json(get('SELECT * FROM tax_invoices WHERE contract_id=? AND month=?', req.body.contract_id, req.body.month));
});
app.post('/api/tax-invoices/bulk', (req, res) => {
  const { month, issue_date, contract_ids = [] } = req.body;
  const rows = taxRows(month).filter((r) => contract_ids.includes(r.contract_id) && !r.issued);
  tx(() => {
    for (const r of rows) upsertInvoice({ ...r, month, issue_date });
  });
  res.json({ ok: true, count: rows.length });
});
// ---------- 홈택스 발급목록 엑셀 ----------
// 사업자번호 + 작성월로 계약을 찾고, 승인번호로 중복을 거른다.
// 가져온 줄은 연결 여부와 상관없이 모두 hometax_records에 원본으로 보관한다.
const digitsOnly = (v) => String(v ?? '').replace(/\D/g, '');

function contractIndex() {
  return all(
    `SELECT c.id contract_id, c.rent, c.vat_included, c.start_date, c.end_date, c.status,
       u.name unit_name, b.name building_name, b.owner_biz_no, t.name tenant_name, t.biz_name, t.biz_no
     FROM contracts c JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id JOIN tenants t ON t.id=c.tenant_id`
  ).map((c) => ({ ...c, biz: digitsOnly(c.biz_no), owner: digitsOnly(c.owner_biz_no), ...splitVat(c.rent, c.vat_included) }));
}

/** 홈택스 한 줄 → 어느 계약의 몇 월 것인지 */
function matchInvoice(it, contracts) {
  const month = it.issue_date.slice(0, 7);
  const r = { month, contract_id: null, status: 'unmatched', warnings: [], candidates: [] };
  if (it.supply < 0 || /수정/.test(it.kind || '')) r.warnings.push('수정(마이너스) 세금계산서');
  if (!it.buyer_biz_no) return r;

  let hits = contracts.filter((c) => c.biz && c.biz === it.buyer_biz_no);
  const narrow = (f) => { const x = hits.filter(f); if (x.length) hits = x; };
  if (hits.length > 1) narrow((c) => c.start_date.slice(0, 7) <= month && c.end_date.slice(0, 7) >= month);
  if (hits.length > 1 && it.supplier_biz_no) narrow((c) => c.owner === it.supplier_biz_no);
  if (hits.length > 1) narrow((c) => c.supply === it.supply);
  if (hits.length !== 1) return { ...r, status: hits.length ? 'ambiguous' : 'unmatched', candidates: hits.map((c) => c.contract_id) };

  const c = hits[0];
  // 수정(마이너스) 세금계산서: 원본만 보관하고 계약에 표시만 한다 (발행 기록을 덮어쓰지 않음)
  if (r.warnings.some((w) => w.startsWith('수정'))) return { ...r, contract_id: c.contract_id, status: 'modified' };
  if (c.supply !== it.supply || c.vat !== it.vat) r.warnings.push(`계약 금액(공급가액 ${c.supply.toLocaleString()})과 다름`);
  if (c.start_date.slice(0, 7) > month || c.end_date.slice(0, 7) < month) r.warnings.push('계약기간 밖의 달');
  const existing = get('SELECT * FROM tax_invoices WHERE contract_id=? AND month=?', c.contract_id, month);
  let status = 'new';
  if (existing) status = existing.approval_no && existing.approval_no !== it.approval_no ? 'conflict' : 'update';
  if (status === 'conflict') r.warnings.push(`이 달에 다른 승인번호(${existing.approval_no})가 이미 있음`);
  return { ...r, contract_id: c.contract_id, status };
}

/** 계산서 기록에 연결 (같은 달에 다른 승인번호가 있으면 덮어쓰지 않음) */
function linkInvoice(r) {
  const existing = get('SELECT * FROM tax_invoices WHERE contract_id=? AND month=?', r.contract_id, r.month);
  if (existing?.approval_no && existing.approval_no !== r.approval_no) return false;
  upsertInvoice({
    contract_id: r.contract_id, month: r.month, issue_date: r.issue_date,
    supply_amount: r.supply, vat_amount: r.vat, approval_no: r.approval_no,
    memo: existing?.memo ?? (r.note || null),
  });
  run('UPDATE hometax_records SET contract_id=? WHERE approval_no=?', r.contract_id, r.approval_no);
  return true;
}

// 여러 파일을 한 번에 받는다 (과거 자료 일괄 등록)
app.post('/api/tax-invoices/parse', bankUpload.array('files', 200), (req, res) => {
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: '파일이 없습니다' });
  const seen = new Map();
  const errors = [];
  for (const f of files) {
    try {
      for (const it of parseHometaxFile(f.buffer)) if (!seen.has(it.approval_no)) seen.set(it.approval_no, it);
    } catch (e) {
      errors.push(`${fixName(f.originalname)}: ${e.message}`);
    }
  }
  const contracts = contractIndex();
  const inRecords = db.prepare('SELECT * FROM hometax_records WHERE approval_no=?');
  const inInvoices = db.prepare('SELECT * FROM tax_invoices WHERE approval_no=?');
  const rows = [...seen.values()]
    .sort((a, b) => b.issue_date.localeCompare(a.issue_date))
    .map((it) => {
      const rec = inRecords.get(it.approval_no);
      const inv = inInvoices.get(it.approval_no);
      if (rec || inv) {
        return { ...it, month: it.issue_date.slice(0, 7), contract_id: inv?.contract_id ?? rec?.contract_id ?? null, status: 'duplicate', warnings: [], candidates: [] };
      }
      return { ...it, ...matchInvoice(it, contracts) };
    });
  res.json({ rows, errors, files: files.length, contracts: contracts.map(({ biz, owner, ...c }) => c) });
});

app.post('/api/tax-invoices/import', (req, res) => {
  const { rows = [] } = req.body;
  const inRecords = db.prepare('SELECT 1 FROM hometax_records WHERE approval_no=?');
  const inInvoices = db.prepare('SELECT contract_id FROM tax_invoices WHERE approval_no=?');
  let imported = 0, archived = 0;
  const skipped = [];
  tx(() => {
    for (const r of rows) {
      if (!r.approval_no || !r.issue_date) continue;
      const already = inInvoices.get(r.approval_no); // 이미 계산서 기록에 있는 승인번호
      if (!inRecords.get(r.approval_no)) {
        run(
          `INSERT INTO hometax_records (approval_no, issue_date, month, supplier_biz_no, buyer_biz_no, buyer_name, buyer_ceo, buyer_email, supply, vat, total, kind, note, contract_id)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          r.approval_no, r.issue_date, r.issue_date.slice(0, 7), nn(r.supplier_biz_no), nn(r.buyer_biz_no), nn(r.buyer_name),
          nn(r.buyer_ceo), nn(r.buyer_email), num(r.supply), num(r.vat), num(r.total), nn(r.kind), nn(r.note),
          already?.contract_id ?? (r.status === 'modified' ? r.contract_id ?? null : null)
        );
        archived++;
      }
      if (already) continue;
      if (r.use && r.contract_id && r.month && r.status !== 'duplicate') {
        if (linkInvoice(r)) imported++;
        else skipped.push(r.approval_no);
      }
    }
  });
  res.json({ ok: true, imported, archived, skipped });
});

// 원본 내역 (월별)
app.get('/api/hometax-records', (req, res) => {
  const month = req.query.month;
  res.json(
    all(`SELECT h.*, u.name unit_name, b.name building_name, t.name tenant_name, t.biz_name
      FROM hometax_records h LEFT JOIN contracts c ON c.id=h.contract_id LEFT JOIN units u ON u.id=c.unit_id
      LEFT JOIN buildings b ON b.id=u.building_id LEFT JOIN tenants t ON t.id=c.tenant_id
      ${month ? 'WHERE h.month=?' : ''} ORDER BY h.issue_date DESC, h.id DESC`, ...(month ? [month] : []))
  );
});
app.get('/api/hometax-records/summary', (req, res) => {
  res.json(get(`SELECT COUNT(*) total, SUM(contract_id IS NULL) unlinked, MIN(month) first, MAX(month) last FROM hometax_records`));
});

// 연결 안 된 원본을 다시 맞춰본다 (임차인 사업자번호를 나중에 넣었을 때)
app.post('/api/hometax-records/relink', (req, res) => {
  const contracts = contractIndex();
  const recs = all('SELECT * FROM hometax_records WHERE contract_id IS NULL');
  let linked = 0;
  tx(() => {
    for (const rec of recs) {
      const m = matchInvoice(rec, contracts);
      if (!m.contract_id || m.status === 'conflict' || m.warnings.some((w) => w.startsWith('수정'))) continue;
      if (linkInvoice({ ...rec, ...m })) linked++;
    }
  });
  res.json({ ok: true, checked: recs.length, linked });
});

// 원본 한 줄을 직접 계약에 연결
app.post('/api/hometax-records/:id/link', (req, res) => {
  const rec = get('SELECT * FROM hometax_records WHERE id=?', req.params.id);
  if (!rec) return res.status(404).json({ error: '없음' });
  const month = req.body.month || rec.month;
  const linked = tx(() => linkInvoice({ ...rec, contract_id: Number(req.body.contract_id), month }));
  if (!linked) return res.status(400).json({ error: '그 달에 이미 다른 승인번호의 발행 기록이 있습니다' });
  res.json({ ok: true });
});

// 발행한 세금계산서 PDF 첨부 → 서류(분류: 세금계산서)로 저장하고 연결
app.post('/api/tax-invoices/:id/file', upload.single('file'), (req, res) => {
  const inv = get(
    `SELECT i.*, c.tenant_id, c.unit_id, u.building_id FROM tax_invoices i JOIN contracts c ON c.id=i.contract_id
     JOIN units u ON u.id=c.unit_id WHERE i.id=?`, req.params.id);
  if (!inv || !req.file) return res.status(400).json({ error: '세금계산서 또는 파일이 없습니다' });
  const original = fixName(req.file.originalname);
  tx(() => {
    const info = run(
      `INSERT INTO documents (title, category, building_id, unit_id, tenant_id, contract_id, original_name, stored_name, mime, size)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      `${inv.month} 세금계산서`, '세금계산서', inv.building_id, inv.unit_id, inv.tenant_id, inv.contract_id,
      original, req.file.filename, req.file.mimetype, req.file.size
    );
    run('UPDATE tax_invoices SET document_id=? WHERE id=?', info.lastInsertRowid, inv.id);
  });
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
    `SELECT c.id contract_id, c.rent, c.mgmt_fee, c.payer_name, c.status, c.start_date, u.name unit_name, b.name building_name,
       t.name tenant_name, t.biz_name, t.ceo_name,
       CASE WHEN c.status='active' THEN '9999-12-31' ELSE COALESCE((SELECT moveout_date FROM moveouts m WHERE m.contract_id=c.id), c.end_date) END eff_end
     FROM contracts c JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id JOIN tenants t ON t.id=c.tenant_id
     ORDER BY c.status, b.name, u.name`
  ).map((c) => ({
    ...c,
    keys: [...String(c.payer_name || '').split(','), c.tenant_name, c.biz_name, c.ceo_name]
      .map(norm)
      .filter((k) => k.length >= 2),
  }));
}

app.post('/api/bank/parse', bankUpload.array('files', 200), (req, res) => {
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

app.post('/api/bank/import', (req, res) => {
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
app.post('/api/payments/manual', (req, res) => {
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

app.get('/api/bank/transactions', (req, res) => {
  const month = req.query.month || thisMonth();
  res.json(
    all(`SELECT bt.*, u.name unit_name, b.name building_name, t.name tenant_name, t.biz_name
      FROM bank_transactions bt LEFT JOIN contracts c ON c.id=bt.contract_id LEFT JOIN units u ON u.id=c.unit_id
      LEFT JOIN buildings b ON b.id=u.building_id LEFT JOIN tenants t ON t.id=c.tenant_id
      WHERE bt.month=? ORDER BY bt.tx_date`, month)
  );
});
app.delete('/api/bank/transactions/:id', (req, res) => {
  const bt = get('SELECT * FROM bank_transactions WHERE id=?', req.params.id);
  if (bt) {
    tx(() => {
      if (bt.contract_id) applyPayment(bt.contract_id, bt.month, -bt.amount, bt.tx_date);
      run('DELETE FROM bank_transactions WHERE id=?', bt.id);
    });
  }
  res.json({ ok: true });
});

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
  if (taxPrev.length) todos.push({ tone: 'neg', to: `/tax-invoices?month=${prev}`, title: `${pm}월 세금계산서 ${taxPrev.length}건 미발행`, desc: '지난달 말일까지였어요' });
  if (taxWindow && taxThis.length) {
    todos.push({ tone: toEom <= 1 ? 'neg' : 'warn', to: '/tax-invoices', title: `${M}월 세금계산서 ${taxThis.length}건 발행`, desc: `말일(${M}/${eom})까지`, right: toEom === 0 ? '오늘' : `D-${toEom}` });
  }
  if (upcoming.length) {
    todos.push({ tone: 'plan', to: '/payments', title: `곧 받을 월세 ${upcoming.length}건`, desc: upcoming.slice(0, 3).map((r) => `${label(r)} ${dueDay(r)}일`).join(', '), amount: sum(upcoming) });
  }
  const expiring = all(`${CONTRACT_SELECT} WHERE c.status='active' AND julianday(c.end_date) - julianday(app_today()) <= 60 ORDER BY c.end_date`);
  const soon = expiring.filter((c) => c.days_left <= 30);
  if (soon.length) todos.push({ tone: 'warn', to: '/tenants', title: `계약 만료 ${soon.filter((c) => c.days_left >= 0).length ? '임박' : '지남'} ${soon.length}건`, desc: names(soon), right: '연장 또는 퇴실' });
  const pendingRefunds = all(`SELECT m.*, u.name unit_name, b.name building_name, t.name tenant_name, t.biz_name
    FROM moveouts m JOIN contracts c ON c.id=m.contract_id JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id
    JOIN tenants t ON t.id=c.tenant_id WHERE m.refunded_date IS NULL ORDER BY m.moveout_date`);
  const dueRefunds = pendingRefunds.filter((x) => x.moveout_date <= t);
  if (dueRefunds.length) todos.push({ tone: 'warn', to: '/moveouts', title: `보증금 반환 ${dueRefunds.length}건`, desc: names(dueRefunds), amount: dueRefunds.reduce((s, x) => s + x.refund_amount, 0) });

  return {
    today: t, month, eom, toEom, rows, todos, expiring, pendingRefunds,
    unpaid: [...prevUnpaid, ...overdue].map((r) => ({ ...r, due: r.amount_due, paid: r.amount_paid })),
    upcoming, taxPending: taxThis.length, taxPrevPending: taxPrev.length, taxWindow,
    badges: { unpaid: prevUnpaid.length + overdue.length, tax: taxPrev.length + (taxWindow ? taxThis.length : 0) },
  };
}

app.get('/api/dashboard', (req, res) => {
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

// ---------- error / static ----------
app.use('/api', (err, req, res, next) => {
  const msg = String(err.message || err);
  // 제약 조건에 걸린 것은 입력 문제라 400으로 답하고 오류로 기록하지 않는다
  if (msg.includes('FOREIGN KEY')) {
    // 삭제가 막힌 경우와, 없는 대상을 가리킨 경우를 구분해서 안내한다
    return res.status(400).json({
      error: req.method === 'DELETE'
        ? '연결된 계약이 있어 삭제할 수 없습니다. 먼저 계약을 정리하세요.'
        : '연결할 대상을 찾을 수 없습니다. 화면을 새로 고친 뒤 다시 시도하세요.',
    });
  }
  if (/constraint failed/i.test(msg)) return res.status(400).json({ error: '입력값을 확인하세요.' });
  // 그 밖의 오류는 내용을 서버 로그에만 남기고, 응답에는 싣지 않는다
  console.error(err);
  res.status(500).json({ error: '서버 오류가 발생했습니다. 잠시 뒤 다시 시도하세요.' });
});

const DIST = path.resolve(__dirname, '..', 'dist');
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(DIST, 'index.html')));
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`임대장부 서버 실행 중: http://localhost:${PORT}`);
});
