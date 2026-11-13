import React, { useMemo, useRef, useState, useEffect } from 'react';
import { api, todayStr } from '../api.js';
import { Modal, MoneyInput, DateInput, MonthInput, FormActions, Won, useFetch } from '../ui.jsx';
import { tenantLabel } from '../lease.jsx';

const norm = (s) => String(s || '').replace(/\(주\)|㈜|주식회사|\s/g, '').toLowerCase();

/** 월세 직접 입력: 이름 → 금액 → 입금일 (몇 월분인지는 기본으로 보고 있는 달) */
export default function ManualPayment({ month: initialMonth, preset, onClose, onSaved }) {
  const [month, setMonth] = useState(initialMonth);
  const [rows] = useFetch(`/payments?month=${month}`);
  const [q, setQ] = useState(preset ? tenantLabel(preset) : '');
  const [picked, setPicked] = useState(preset?.contract_id || null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayStr());
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const nameRef = useRef();
  useEffect(() => { if (!preset) nameRef.current?.focus(); }, [preset]);

  const owe = (r) => Math.max(0, r.amount_due - r.amount_paid);
  const list = rows || [];
  const matches = useMemo(() => {
    const k = norm(q);
    if (!k) return list;
    return list.filter((r) => [r.tenant_name, r.biz_name, r.unit_name, `${r.building_name}${r.unit_name}`].some((x) => norm(x).includes(k)));
  }, [q, list]);
  const sel = list.find((r) => r.contract_id === picked);

  function choose(r) {
    setPicked(r.contract_id);
    setQ(tenantLabel(r));
    if (!amount) setAmount(owe(r) || r.amount_due);
  }
  // 달을 바꾸면 그 달 남은 금액으로 다시 채움
  useEffect(() => {
    if (sel && amount === '') setAmount(owe(sel) || sel.amount_due);
  }, [rows]); // eslint-disable-line

  async function submit(e) {
    e.preventDefault();
    if (!picked) return alert('임차인을 목록에서 골라주세요');
    setBusy(true);
    try {
      await api.post('/payments/manual', { contract_id: picked, month, amount, paid_date: date, memo });
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="월세 직접 입력" sub="은행 파일 없이 받은 월세를 기록합니다" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="form-grid">
          <div className="field full">
            <span className="field-label">이름<b className="req">*</b></span>
            {sel ? (
              <div className="picked">
                <span>
                  <b>{tenantLabel(sel)}</b>
                  <small>{sel.building_name} {sel.unit_name} · 이번 달 청구 <Won v={sel.amount_due} /> · 남은 금액 <Won v={owe(sel)} /></small>
                </span>
                <button type="button" className="link-btn" onClick={() => { setPicked(null); setQ(''); setAmount(''); setTimeout(() => nameRef.current?.focus()); }}>바꾸기</button>
              </div>
            ) : (
              <>
                <input
                  ref={nameRef}
                  value={q}
                  placeholder="임차인 이름, 상호, 호실"
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && matches.length) { e.preventDefault(); choose(matches[0]); } }}
                />
                {rows && (
                  matches.length ? (
                    <ul className="suggest">
                      {matches.map((r, i) => (
                        <li key={r.contract_id}>
                          <button type="button" className={i === 0 && q ? 'on' : ''} onClick={() => choose(r)}>
                            <span className="who"><b>{tenantLabel(r)}</b><small>{r.building_name} {r.unit_name}{r.biz_name ? ` · ${r.tenant_name}` : ''}</small></span>
                            <span className="owe">{owe(r) ? <>남은 <Won v={owe(r)} /></> : '완납'}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : <small className="field-hint">{Number(month.slice(5))}월에 계약 중인 임차인 중에 "{q}"가 없어요</small>
                )}
              </>
            )}
          </div>
          <label className="field">
            <span className="field-label">금액<b className="req">*</b></span>
            <MoneyInput value={amount} onChange={setAmount} />
          </label>
          <label className="field">
            <span className="field-label">입금일<b className="req">*</b></span>
            <DateInput value={date} onChange={setDate} required />
          </label>
          <label className="field">
            <span className="field-label">몇 월분</span>
            <MonthInput value={month} onChange={(m) => { setMonth(m); setAmount(''); }} />
          </label>
          <label className="field">
            <span className="field-label">메모</span>
            <input value={memo} placeholder="예: 현금, 다른 계좌" onChange={(e) => setMemo(e.target.value)} />
          </label>
        </div>
        <FormActions onCancel={onClose} submitLabel={busy ? '저장 중…' : '입금 기록'} />
      </form>
    </Modal>
  );
}
