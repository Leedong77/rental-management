// SQL 실행 헬퍼, 트랜잭션, 공용 등록·수정·삭제, 계약 기간 조건
import express from 'express';
import { db, today } from './db.js';

// 빈 값(undefined)이 들어와도 오류 대신 "없음"(null)으로 처리
const safe = (p) => p.map((v) => (v === undefined ? null : v));
export const all = (sql, ...p) => db.prepare(sql).all(...safe(p));
export const get = (sql, ...p) => db.prepare(sql).get(...safe(p));
export const run = (sql, ...p) => db.prepare(sql).run(...safe(p));
export const nn = (v) => (v === undefined || v === '' ? null : v);
export const num = (v) => (v === undefined || v === null || v === '' ? 0 : Number(v));
export const pick = (body, keys) => keys.map((k) => nn(body[k]));
// 여러 번 쓰는 작업을 한 트랜잭션으로 묶는다. 중간에 실패하면 전부 되돌리고 오류를 다시 던진다
export function tx(fn) {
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
export function crud(table, fields, { numeric = [], validate = () => null, label = '자료' } = {}) {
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
export const blank = (v) => !String(v ?? '').trim();

export const thisMonth = () => today().slice(0, 7);

// 계약이 그 달에 걸쳐 있는가 (? 두 개 = 같은 YYYY-MM)
// - 시작한 달부터
// - 계약 중이면 끝나는 날이 지나도 계속 (묵시적 갱신, 퇴실 처리 전까지)
// - 종료된 계약은 퇴실일(없으면 종료일)이 있는 달까지
// 퇴실일(없으면 종료일). 계약 중이면 끝이 정해지지 않은 것으로 본다
export const EFF_END = (a) => `CASE WHEN ${a}.status='active' THEN '9999-12-31' ELSE COALESCE((SELECT mo.moveout_date FROM moveouts mo WHERE mo.contract_id=${a}.id), ${a}.end_date) END`;
// 오늘 그 호실에 실제로 들어와 있는 계약
export const OCCUPYING = (a) => `(${a}.start_date <= app_today() AND ${EFF_END(a)} >= app_today())`;

// - 연장으로 이어받은 계약은 이전 계약이 끝나는 달을 다시 세지 않는다 (? 세 개 = 같은 YYYY-MM)
//   예: 3/20 종료, 3/21부터 연장 → 3월은 이전 계약만, 4월부터 새 계약
export const COVERS = `(substr(c.start_date,1,7) <= ? AND (c.status='active' OR
  substr(COALESCE((SELECT mo.moveout_date FROM moveouts mo WHERE mo.contract_id=c.id), c.end_date),1,7) >= ?)
  AND NOT EXISTS (SELECT 1 FROM contracts pc WHERE pc.id=c.renewed_from AND substr(pc.end_date,1,7) = ?))`;
export const isDate = (s) => /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(s || ''));
export const isMonth = (s) => /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
