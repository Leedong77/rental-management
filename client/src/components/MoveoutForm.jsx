import React, { useState } from 'react';
import { api, won, todayStr } from '../api.js';
import { MoneyInput, FormActions, DateInput } from '../ui.jsx';
import { FilePicker } from '../lease.jsx';

export const isImage = (name) => /\.(jpe?g|png|gif|webp|bmp)$/i.test(name || '');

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
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const refund = (contract.deposit || 0) - (Number(v.deduction) || 0);
  const done = CHECKLIST.filter(([k]) => v.checklist[k]).length;

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put(`/moveouts/${contract.id}`, { ...v, refund_amount: refund });
      // 퇴실 사진·서류: 사진은 "퇴실 사진", 나머지는 "퇴실 서류"로
      const groups = {};
      files.forEach((f) => (groups[isImage(f.name) || f.type.startsWith('image/') ? '퇴실 사진' : '퇴실 서류'] ||= []).push(f));
      for (const [category, list] of Object.entries(groups)) {
        const fd = new FormData();
        list.forEach((f) => fd.append('files', f));
        fd.append('category', category);
        fd.append('contract_id', contract.id);
        if (contract.tenant_id) fd.append('tenant_id', contract.tenant_id);
        if (contract.unit_id) fd.append('unit_id', contract.unit_id);
        if (contract.building_id) fd.append('building_id', contract.building_id);
        await api.post('/documents', fd);
      }
      onSaved?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={save}>
      <div className="form-grid">
        <label className="field">
          <span className="field-label">퇴실일<b className="req">*</b></span>
          <DateInput required value={v.moveout_date} onChange={(x) => set('moveout_date', x)} />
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
          <DateInput value={v.refunded_date} placeholder="아직 안 돌려줌" onChange={(x) => set('refunded_date', x)} />
          <small className="field-hint">돌려준 뒤에 입력하세요</small>
        </label>
        <div className="form-section full">퇴실 특이사항<span>상세보기에서 맨 위에 보여요</span></div>
        <label className="field full">
          <textarea
            rows={4}
            value={v.memo}
            placeholder="예) 벽지 일부 찢어짐, 에어컨 리모컨 없음, 주차 카드 미반납, 우편물 전달 주소 등"
            onChange={(e) => set('memo', e.target.value)}
          />
        </label>
      </div>
      <div className="form-grid">
        <div className="form-section full">퇴실 사진·서류<span>{existing?.photo_count ? `이미 ${existing.photo_count}개 있음 · ` : ''}여러 개 한 번에 가능</span></div>
        <div className="full"><FilePicker files={files} onChange={setFiles} hint="방 사진, 파손 부위, 계량기 사진, 정산서 등" /></div>
      </div>
      <FormActions onCancel={onCancel} submitLabel={busy ? '저장 중…' : existing ? '저장' : '퇴실 처리'} />
    </form>
  );
}
