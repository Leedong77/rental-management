// 퇴실
import { Router } from 'express';
import { all, get, run, nn, num, tx, isDate } from '../sql.js';
import { overlapProblem } from './contracts.js';

export const router = Router();

// ---------- moveouts (퇴실) ----------
router.get('/api/moveouts', (req, res) => {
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
router.put('/api/moveouts/:contractId', (req, res) => {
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
router.delete('/api/moveouts/:contractId', (req, res) => {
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
