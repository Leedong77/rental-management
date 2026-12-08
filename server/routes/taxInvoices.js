// 세금계산서 · 홈택스 발급목록
import { Router } from 'express';
import { all, get, run, nn, num, tx, thisMonth, EFF_END, COVERS, isDate, isMonth } from '../sql.js';
import { db } from '../db.js';
import { upload, bankUpload, fixName } from '../uploads.js';
import { parseHometaxFile } from '../hometax.js';

export const router = Router();

// ---------- tax invoices (세금계산서) ----------
function splitVat(rent, vatIncluded) {
  rent = Number(rent) || 0;
  if (vatIncluded) {
    const supply = Math.round(rent / 1.1);
    return { supply, vat: rent - supply };
  }
  return { supply: rent, vat: Math.round(rent * 0.1) };
}

export function taxRows(month) {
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

router.get('/api/tax-invoices', (req, res) => res.json(taxRows(req.query.month || thisMonth())));

const upsertInvoice = (b) =>
  run(
    `INSERT INTO tax_invoices (contract_id, month, issue_date, supply_amount, vat_amount, approval_no, memo)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(contract_id, month) DO UPDATE SET issue_date=excluded.issue_date, supply_amount=excluded.supply_amount,
       vat_amount=excluded.vat_amount, approval_no=excluded.approval_no, memo=excluded.memo`,
    b.contract_id, b.month, nn(b.issue_date), num(b.supply_amount), num(b.vat_amount), nn(b.approval_no), nn(b.memo)
  );

router.put('/api/tax-invoices', (req, res) => {
  const { contract_id, month, issue_date } = req.body;
  if (!get('SELECT 1 FROM contracts WHERE id=?', contract_id)) return res.status(404).json({ error: '계약을 찾을 수 없습니다' });
  if (!isMonth(month)) return res.status(400).json({ error: '몇 월분인지 선택하세요' });
  if (issue_date && !isDate(issue_date)) return res.status(400).json({ error: '작성일자를 다시 선택하세요' });
  upsertInvoice(req.body);
  res.json(get('SELECT * FROM tax_invoices WHERE contract_id=? AND month=?', req.body.contract_id, req.body.month));
});
router.post('/api/tax-invoices/bulk', (req, res) => {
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
       u.name unit_name, b.name building_name, b.owner_biz_no, t.name tenant_name, t.biz_name, t.biz_no,
       ${EFF_END('c')} eff_end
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
  // 계약 중이면 종료일이 지나도 이어지는 것으로 본다 (은행 매칭, 수납 대상과 같은 기준)
  if (hits.length > 1) narrow((c) => c.start_date.slice(0, 7) <= month && c.eff_end.slice(0, 7) >= month);
  if (hits.length > 1 && it.supplier_biz_no) narrow((c) => c.owner === it.supplier_biz_no);
  if (hits.length > 1) narrow((c) => c.supply === it.supply);
  if (hits.length !== 1) return { ...r, status: hits.length ? 'ambiguous' : 'unmatched', candidates: hits.map((c) => c.contract_id) };

  const c = hits[0];
  // 수정(마이너스) 세금계산서: 원본만 보관하고 계약에 표시만 한다 (발행 기록을 덮어쓰지 않음)
  if (r.warnings.some((w) => w.startsWith('수정'))) return { ...r, contract_id: c.contract_id, status: 'modified' };
  if (c.supply !== it.supply || c.vat !== it.vat) r.warnings.push(`계약 금액(공급가액 ${c.supply.toLocaleString()})과 다름`);
  if (c.start_date.slice(0, 7) > month || c.eff_end.slice(0, 7) < month) r.warnings.push('계약기간 밖의 달');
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
router.post('/api/tax-invoices/parse', bankUpload.array('files', 200), (req, res) => {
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

router.post('/api/tax-invoices/import', (req, res) => {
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
router.get('/api/hometax-records', (req, res) => {
  const month = req.query.month;
  res.json(
    all(`SELECT h.*, u.name unit_name, b.name building_name, t.name tenant_name, t.biz_name
      FROM hometax_records h LEFT JOIN contracts c ON c.id=h.contract_id LEFT JOIN units u ON u.id=c.unit_id
      LEFT JOIN buildings b ON b.id=u.building_id LEFT JOIN tenants t ON t.id=c.tenant_id
      ${month ? 'WHERE h.month=?' : ''} ORDER BY h.issue_date DESC, h.id DESC`, ...(month ? [month] : []))
  );
});
router.get('/api/hometax-records/summary', (req, res) => {
  res.json(get(`SELECT COUNT(*) total, SUM(contract_id IS NULL) unlinked, MIN(month) first, MAX(month) last FROM hometax_records`));
});

// 연결 안 된 원본을 다시 맞춰본다 (임차인 사업자번호를 나중에 넣었을 때)
router.post('/api/hometax-records/relink', (req, res) => {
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
router.post('/api/hometax-records/:id/link', (req, res) => {
  const rec = get('SELECT * FROM hometax_records WHERE id=?', req.params.id);
  if (!rec) return res.status(404).json({ error: '없음' });
  const month = req.body.month || rec.month;
  const linked = tx(() => linkInvoice({ ...rec, contract_id: Number(req.body.contract_id), month }));
  if (!linked) return res.status(400).json({ error: '그 달에 이미 다른 승인번호의 발행 기록이 있습니다' });
  res.json({ ok: true });
});

// 발행한 세금계산서 PDF 첨부 → 서류(분류: 세금계산서)로 저장하고 연결
router.post('/api/tax-invoices/:id/file', upload.single('file'), (req, res) => {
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
router.delete('/api/tax-invoices/:id', (req, res) => {
  run('DELETE FROM tax_invoices WHERE id=?', req.params.id);
  res.json({ ok: true });
});
