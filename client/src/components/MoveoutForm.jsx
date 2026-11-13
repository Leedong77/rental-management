import React, { useState } from 'react';
import { api, won, todayStr } from '../api.js';
import { MoneyInput, FormActions } from '../ui.jsx';

export const CHECKLIST = [
  ['keys', '열쇠·카드키·도어락 비밀번호 회수'],
  ['facility', '시설물 파손 점검'],
  ['clean', '청소 상태 확인'],
  ['options', '옵션 가전·가구 확인'],
  ['electric', '전기요금 정산'],
  ['gas', '가스요금 정산'],
  ['water', '수도요금 정산'],
  ['mgmt', '관리비 정산'],
  ['rent', '미납 월세 정산'],
  ['photos', '퇴실 사진 촬영'],
  ['address', '전입 해제 확인'],
];

export default function MoveoutForm({ contract, existing, onSaved, onCancel }) {
  const [v, setV] = useState(() => ({
    moveout_date: existing?.moveout_date || contract.end_date || todayStr(),
    checklist: existing?.checklist ? (typeof existing.checklist === 'string' ? JSON.parse(existing.checklist) : existing.checklist) : {},
    deduction: existing?.deduction ?? 0,
    deduction_detail: existing?.deduction_detail || '',
    refunded_date: existing?.refunded_date || '',
    memo: existing?.memo || '',
  }));
  const set = (k, x) => setV((p) => ({ ...p, [k]: x }));
  const refund = (contract.deposit || 0) - (Number(v.deduction) || 0);
  const done = CHECKLIST.filter(([k]) => v.checklist[k]).length;

  async function save(e) {
    e.preventDefault();
    if (!existing && !confirm('퇴실 처리하면 계약이 "종료"로 바뀌고 호실이 공실이 됩니다. 진행할까요?')) return;
    await api.put(`/moveouts/${contract.id}`, { ...v, refund_amount: refund });
    onSaved?.();
  }

  return (
    <form className="form" onSubmit={save}>
      <div className="form-grid">
        <label className="field">
          <span className="field-label">퇴실일<b className="req">*</b></span>
          <input type="date" required value={v.moveout_date} onChange={(e) => set('moveout_date', e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">보증금</span>
          <input disabled value={won(contract.deposit)} />
        </label>
        <div className="form-section full">체크리스트<span>{done} / {CHECKLIST.length}</span></div>
      </div>

      <div className="checklist">
        {CHECKLIST.map(([k, label]) => (
          <label key={k} className={'check' + (v.checklist[k] ? ' done' : '')}>
            <input
              type="checkbox"
              checked={!!v.checklist[k]}
              onChange={(e) => set('checklist', { ...v.checklist, [k]: e.target.checked })}
            />
            {label}
          </label>
        ))}
      </div>

      <div className="form-grid">
        <div className="form-section full">보증금 정산</div>
        <label className="field">
          <span className="field-label">공제액 (미납·수리비 등)</span>
          <MoneyInput value={v.deduction} onChange={(x) => set('deduction', x)} />
        </label>
        <label className="field">
          <span className="field-label">돌려줄 보증금</span>
          <input disabled value={won(refund)} className={refund < 0 ? 'neg' : ''} />
        </label>
        <label className="field full">
          <span className="field-label">공제 내역</span>
          <textarea rows={2} value={v.deduction_detail} placeholder="예: 3월 월세 미납 50만원, 도배 20만원" onChange={(e) => set('deduction_detail', e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">보증금 반환일</span>
          <input type="date" value={v.refunded_date} onChange={(e) => set('refunded_date', e.target.value)} />
          <small className="field-hint">돌려준 뒤에 입력하세요</small>
        </label>
        <label className="field full">
          <span className="field-label">메모</span>
          <textarea rows={2} value={v.memo} onChange={(e) => set('memo', e.target.value)} />
        </label>
      </div>
      <FormActions onCancel={onCancel} submitLabel={existing ? '저장' : '퇴실 처리'} />
    </form>
  );
}
