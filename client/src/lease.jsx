// 임차인 + 계약 공통: 입력 항목, 부가세 계산, 입력 패널
import React, { useRef, useState } from 'react';
import { useFetch, Modal, Form, Field, FormActions } from './ui.jsx';
import { api } from './api.js';

export function splitVat(rent, vatIncluded) {
  rent = Number(rent) || 0;
  if (Number(vatIncluded) !== 0) {
    const supply = Math.round(rent / 1.1);
    return { supply, vat: rent - supply };
  }
  return { supply: rent, vat: Math.round(rent * 0.1) };
}
const vatHint = (v) => {
  if (!v.rent) return null;
  const { supply, vat } = splitVat(v.rent, v.vat_included);
  return `공급가액 ${supply.toLocaleString()} + 세액 ${vat.toLocaleString()}`;
};
export const tenantLabel = (t) => t.biz_name || t.tenant_name || t.name;

export const TENANT_FIELDS = [
  { name: 'name', label: '이름 (담당자)', required: true },
  { name: 'phone', label: '연락처', placeholder: '010-0000-0000' },
  { name: 'birth', label: '생년월일', type: 'date' },
  { name: 'emergency_contact', label: '비상연락처' },
  { name: 's_biz', type: 'section', label: '사업자 정보', desc: '세금계산서 받는 쪽' },
  { name: 'tenant_type', label: '구분', type: 'select', default: 'business', options: [{ value: 'business', label: '사업자' }, { value: 'personal', label: '개인' }] },
  { name: 'biz_no', label: '사업자등록번호', placeholder: '000-00-00000' },
  { name: 'biz_name', label: '상호' },
  { name: 'ceo_name', label: '대표자' },
  { name: 'email', label: '세금계산서 이메일', type: 'email', full: true },
  { name: 'biz_address', label: '사업장 주소', full: true },
  { name: 'biz_type', label: '업태' },
  { name: 'biz_item', label: '종목' },
  { name: 'memo', label: '메모', type: 'textarea', full: true },
];

export function contractFields(units, current) {
  return [
    { name: 's_unit', type: 'section', label: '호실과 기간' },
    {
      name: 'unit_id', label: '호실', type: 'select', required: true, full: true,
      options: units.map((u) => ({
        value: u.id,
        label: `${u.building_name} ${u.name}` + (u.contract_id && u.contract_id !== current?.id
          ? ` · ${u.biz_name || u.tenant_name}${u.moveout_date ? ` (${u.moveout_date.slice(5).replace('-', '/')} 퇴실 예정)` : u.occupied_now ? ' 입주 중' : ' 입주 예정'}`
          : ' · 비어 있음'),
      })),
    },
    { name: 'start_date', label: '시작일', type: 'date', required: true },
    { name: 'end_date', label: '종료일', type: 'date', required: true },
    { name: 's_money', type: 'section', label: '금액' },
    { name: 'deposit', label: '보증금', type: 'money' },
    { name: 'rent', label: '월세', type: 'money', hint: vatHint },
    { name: 'mgmt_fee', label: '관리비', type: 'money' },
    {
      name: 'pay_day', label: '납부일 (매월)', type: 'payday', default: 1,
      hint: (v) => {
        const d = Number(v.pay_day);
        if (d >= 31) return '달마다 마지막 날 (2월 28·29일, 4월 30일 …)';
        if (d >= 29) return `${d}일이 없는 달(2월 등)은 그달 말일로 계산`;
        return null;
      },
    },
    { name: 'vat_included', label: '월세 부가세', type: 'yesno', yes: '포함', no: '별도', default: 1 },
    { name: 'tax_invoice', label: '세금계산서', type: 'yesno', yes: '매월 발행', no: '안 함', default: 1 },
    { name: 'payer_name', label: '통장 입금자명', full: true, placeholder: '통장에 찍히는 이름이 다를 때만 (여러 개면 쉼표)' },
    { name: 'memo', label: '특약·메모', type: 'textarea', full: true },
  ];
}

export function ContractModal({ contract, onClose, onSaved }) {
  const [units] = useFetch('/units');
  if (!units) return null;
  async function save(v) {
    const saved = await api.put(`/contracts/${contract.id}`, { ...v, tenant_id: contract.tenant_id });
    onSaved(saved);
  }
  return (
    <Modal title="계약 수정" sub={`${contract.building_name} ${contract.unit_name}`} onClose={onClose} wide>
      <Form fields={contractFields(units, contract)} initial={contract} onSubmit={save} onCancel={onClose} />
    </Modal>
  );
}

export function TenantModal({ tenant, onClose, onSaved }) {
  async function save(v) {
    const saved = tenant?.id ? await api.put(`/tenants/${tenant.id}`, v) : await api.post('/tenants', v);
    onSaved(saved);
  }
  return (
    <Modal title={tenant?.id ? '임차인 정보 수정' : '임차인 추가'} onClose={onClose} wide>
      <Form fields={TENANT_FIELDS} initial={tenant || {}} onSubmit={save} onCancel={onClose} />
    </Modal>
  );
}

export const DOC_ACCEPT = '.pdf,.hwp,.hwpx,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.heic,.zip';
const ext = (name) => (name.split('.').pop() || '').toUpperCase().slice(0, 4);
const size = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + 'MB' : Math.ceil(b / 1024) + 'KB');

/** 저장 전에 고르는 첨부파일 목록 (끌어다 놓기 가능) */
export function FilePicker({ files, onChange, hint = '계약서, 신분증 사본, 사업자등록증 등' }) {
  const ref = useRef();
  const [drag, setDrag] = useState(false);
  const add = (list) => onChange([...files, ...[...list].filter((f) => !files.some((x) => x.name === f.name && x.size === f.size))]);
  return (
    <div>
      <div
        className={'dropzone' + (drag ? ' drag' : '')}
        onClick={() => ref.current.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
        <span><b>파일을 끌어다 놓거나 눌러서 선택</b><small>{hint}</small></span>
        <input ref={ref} type="file" multiple hidden accept={DOC_ACCEPT} onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      </div>
      {files.length > 0 && (
        <ul className="file-list">
          {files.map((f, i) => (
            <li key={f.name + f.size}>
              <span className="file-ext">{ext(f.name)}</span>
              <span className="file-name">{f.name}</span>
              <span className="muted small">{size(f.size)}</span>
              <button type="button" className="icon-btn" aria-label="빼기" onClick={() => onChange(files.filter((_, j) => j !== i))}>
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 새 계약: 새 임차인을 함께 등록하거나, 기존 임차인을 고른다 */
export function NewLeaseModal({ presetTenantId, onClose, onSaved }) {
  const [units] = useFetch('/units');
  const [tenants] = useFetch('/tenants');
  const [mode, setMode] = useState(presetTenantId ? 'existing' : 'new');
  const [tenantId, setTenantId] = useState(presetTenantId || '');
  const [v, setV] = useState(() => {
    const o = {};
    [...TENANT_FIELDS, ...contractFields([])].forEach((f) => f.type !== 'section' && (o[f.name] = f.default ?? ''));
    return o;
  });
  const set = (k, x) => setV((p) => ({ ...p, [k]: x }));
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [past, setPast] = useState(false); // 이미 끝난 지난 계약 등록
  if (!units || !tenants) return null;

  async function submit(e) {
    e.preventDefault();
    const pick = (fields) => Object.fromEntries(fields.filter((f) => f.type !== 'section').map((f) => [f.name, v[f.name]]));
    setBusy(true);
    try {
      const res = await api.post('/leases', {
        tenant_id: mode === 'existing' ? Number(tenantId) : null,
        tenant: mode === 'new' ? pick(TENANT_FIELDS) : null,
        contract: { ...pick(contractFields([])), status: past ? 'ended' : 'active' },
      });
      if (files.length) {
        const unit = units.find((u) => String(u.id) === String(v.unit_id));
        // 파일 이름으로 분류를 짐작해서 종류별로 나눠 올림
        const guess = (n) => (/사업자/.test(n) ? '사업자등록증' : /신분증|주민|면허/.test(n) ? '신분증 사본' : /등기/.test(n) ? '등기부등본' : /사진|.(jpe?g|png|heic)$/i.test(n) ? '입주 사진' : '계약서');
        const groups = {};
        files.forEach((f) => (groups[guess(f.name)] ||= []).push(f));
        for (const [category, list] of Object.entries(groups)) {
        const fd = new FormData();
        list.forEach((f) => fd.append('files', f));
        fd.append('category', category);
        fd.append('contract_id', res.id);
        fd.append('tenant_id', res.tenant_id);
        fd.append('unit_id', v.unit_id);
        if (unit) fd.append('building_id', unit.building_id);
        await api.post('/documents', fd);
        }
      }
      onSaved(res);
    } finally {
      setBusy(false);
    }
  }

  const vacant = units.filter((u) => !u.contract_id || u.moveout_date);
  return (
    <Modal title="새 계약" sub="임차인과 계약을 한 번에 등록합니다" onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <div className="picker">
          <span className="field-label">임차인</span>
          <div className="toggle">
            <button type="button" className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>새 임차인</button>
            <button type="button" className={mode === 'existing' ? 'on' : ''} onClick={() => setMode('existing')}>이미 등록된 임차인</button>
          </div>
        </div>
        <div className="picker">
          <span className="field-label">계약 상태</span>
          <div className="toggle">
            <button type="button" className={!past ? 'on' : ''} onClick={() => setPast(false)}>지금 계약 중</button>
            <button type="button" className={past ? 'on' : ''} onClick={() => setPast(true)}>지난 계약 (이미 끝남)</button>
          </div>
          {past && <small className="field-hint">지난 자료를 정리할 때 써요. 지금 다른 임차인이 있는 호실도 고를 수 있고, 기간만 겹치지 않으면 됩니다.</small>}
        </div>
        <div className="form-grid">
          {mode === 'existing' ? (
            <label className="field full">
              <span className="field-label">임차인 선택<b className="req">*</b></span>
              <select required value={tenantId} onChange={(e) => setTenantId(e.target.value)}>
                <option value="">선택</option>
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>{t.biz_name ? `${t.biz_name} · ${t.name}` : t.name}{t.current_unit ? ` (현재 ${t.current_unit})` : ''}</option>
                ))}
              </select>
            </label>
          ) : (
            TENANT_FIELDS.filter((f) => f.name !== 'memo').map((f) => <Field key={f.name} f={f} v={v} set={set} />)
          )}
          {!past && vacant.length === 0 && <div className="callout full">빈 호실이 없습니다. 건물·호실에서 호실을 먼저 추가하세요.</div>}
          {contractFields(units, null).map((f) => <Field key={f.name} f={f} v={v} set={set} />)}
          <div className="form-section full">계약서 첨부<span>PDF, 한글(hwp), 워드, 사진 등 · 여러 개 가능</span></div>
          <div className="full"><FilePicker files={files} onChange={setFiles} /></div>
        </div>
        <FormActions onCancel={onClose} submitLabel={busy ? '저장 중…' : '계약 등록'} />
      </form>
    </Modal>
  );
}
