// 서류함
import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { all, get, run, nn, pick } from '../sql.js';
import { UPLOAD_DIR } from '../db.js';
import { upload, fixName } from '../uploads.js';

export const router = Router();

// ---------- documents (서류) ----------

router.get('/api/documents', (req, res) => {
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
router.post('/api/documents', upload.array('files'), (req, res) => {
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
const INLINE_OK = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);

router.get('/api/documents/:id/download', (req, res) => {
  const d = get('SELECT * FROM documents WHERE id=?', req.params.id);
  if (!d) return res.status(404).send('Not found');
  const p = path.join(UPLOAD_DIR, d.stored_name);
  // 브라우저에서 바로 여는 것은 사진과 PDF만 허용한다.
  // .html·.svg 같은 파일을 같은 주소에서 열면 그 안의 스크립트가 장부 API를 부를 수 있어서, 나머지는 내려받기로 보낸다
  if (req.query.inline && INLINE_OK.has(path.extname(d.stored_name).toLowerCase())) {
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(d.original_name)}`);
    return res.sendFile(p);
  }
  res.download(p, d.original_name);
});
router.delete('/api/documents/:id', (req, res) => {
  const d = get('SELECT * FROM documents WHERE id=?', req.params.id);
  if (d) {
    fs.rmSync(path.join(UPLOAD_DIR, d.stored_name), { force: true });
    run('DELETE FROM documents WHERE id=?', d.id);
  }
  res.json({ ok: true });
});
