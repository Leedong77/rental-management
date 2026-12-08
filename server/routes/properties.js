// 건물 · 호실 · 임차인
import { Router } from 'express';
import { all, get, crud, blank, EFF_END, OCCUPYING } from '../sql.js';

export const router = Router();

// ---------- buildings ----------
router.get('/api/buildings', (req, res) => {
  res.json(
    all(`SELECT b.*,
      (SELECT COUNT(*) FROM units u WHERE u.building_id=b.id) unit_count,
      (SELECT COUNT(*) FROM units u WHERE u.building_id=b.id AND EXISTS (SELECT 1 FROM contracts c WHERE c.unit_id=u.id AND ${OCCUPYING('c')})) occupied
      FROM buildings b ORDER BY b.name`)
  );
});
router.use('/api/buildings', crud('buildings', [
  'name', 'address', 'memo',
  'owner_biz_name', 'owner_biz_no', 'owner_ceo', 'owner_address', 'owner_biz_type', 'owner_biz_item', 'owner_email',
  'bank_name', 'bank_account',
], { label: '건물', validate: (b) => (blank(b.name) ? '건물 이름을 입력하세요' : null) }));

// ---------- units ----------
router.get('/api/units', (req, res) => {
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
router.use('/api/units', crud('units', ['building_id', 'name', 'floor', 'area', 'memo'], {
  label: '호실',
  validate: (b) => {
    if (!b.building_id || !get('SELECT 1 FROM buildings WHERE id=?', b.building_id)) return '건물을 선택하세요';
    return blank(b.name) ? '호실 이름을 입력하세요' : null;
  },
}));

// ---------- tenants ----------
router.get('/api/tenants', (req, res) => {
  res.json(
    all(`SELECT t.*,
      (SELECT b.name || ' ' || u.name FROM contracts c JOIN units u ON u.id=c.unit_id JOIN buildings b ON b.id=u.building_id
        WHERE c.tenant_id=t.id AND c.status='active' LIMIT 1) current_unit
      FROM tenants t ORDER BY t.name`)
  );
});
router.use('/api/tenants', crud('tenants', [
  'name', 'phone', 'birth', 'emergency_contact', 'memo',
  'tenant_type', 'biz_name', 'biz_no', 'ceo_name', 'email', 'biz_address', 'biz_type', 'biz_item',
], { label: '임차인', validate: (b) => (blank(b.name) ? '임차인 이름을 입력하세요' : null) }));
