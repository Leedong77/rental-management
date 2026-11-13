import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useFetch, PageHead, Modal, Form, Empty, Badge, dday } from '../ui.jsx';
import { api, man } from '../api.js';

export function splitVat(rent, vatIncluded) {
  rent = Number(rent) || 0;
  if (Number(vatIncluded) !== 0) {
    const supply = Math.round(rent / 1.1);
    return { supply, vat: rent - supply };
  }
  return { supply: rent, vat: Math.round(rent * 0.1) };
}
function vatHint(v) {
  if (!v.rent) return null;
  const { supply, vat } = splitVat(v.rent, v.vat_included);
  return `공급가액 ${supply.toLocaleString()} + 세액 ${vat.toLocaleString()} = ${(supply + vat).toLocaleString()}원`;
}

export function contractFields(units, tenants, current) {
  return [
    {
      name: 'unit_id', label: '호실', type: 'select', required: true,
      options: units
        .filter((u) => !u.contract_id || u.contract_id === current?.id)
        .map((u) => ({ value: u.id, label: `${u.building_name} ${u.name}` })),
    },
    {
      name: 'tenant_id', label: '임차인', type: 'select', required: true,
      options: tenants.map((t) => ({ value: t.id, label: `${t.name}${t.phone ? ' (' + t.phone + ')' : ''}` })),
    },
    { name: 'start_date', label: '계약 시작일', type: 'date', required: true },
    { name: 'end_date', label: '계약 종료일', type: 'date', required: true },
    { name: 'deposit', label: '보증금', type: 'money' },
    { name: 'rent', label: '월세', type: 'money', hint: (v) => vatHint(v) },
    { name: 'mgmt_fee', label: '관리비', type: 'money' },
    { name: 'pay_day', label: '납부일 (매월)', type: 'number', default: 1 },
    { name: 'vat_included', label: '월세 부가세', type: 'yesno', yes: '포함', no: '별도', default: 1 },
    { name: 'tax_invoice', label: '세금계산서 발행', type: 'yesno', yes: '매월 발행', no: '발행 안 함', default: 1 },
    {
      name: 'payer_name', label: '통장 입금자명', full: true,
      placeholder: '통장에 찍히는 이름 (여러 개면 쉼표로). 비우면 임차인 이름·상호로 찾음',
    },
    { name: 'memo', label: '특약·메모', type: 'textarea', full: true },
  ];
}

export function ContractModal({ contract, onClose, onSaved }) {
  const [units] = useFetch('/units');
  const [tenants] = useFetch('/tenants');
  if (!units || !tenants) return null;
  async function save(v) {
    const saved = contract?.id ? await api.put(`/contracts/${contract.id}`, v) : await api.post('/contracts', v);
    onSaved(saved);
  }
  return (
    <Modal title={contract?.id ? '계약 수정' : '새 계약'} onClose={onClose} wide>
      {tenants.length === 0 && <p className="muted">임차인을 먼저 등록하세요 (임차인 메뉴).</p>}
      <Form fields={contractFields(units, tenants, contract)} initial={contract || {}} onSubmit={save} onCancel={onClose} />
    </Modal>
  );
}

export default function Contracts() {
  const [status, setStatus] = useState('active');
  const [list, reload] = useFetch(`/contracts${status ? '?status=' + status : ''}`);
  const [modal, setModal] = useState(false);
  const nav = useNavigate();

  return (
    <>
      <PageHead title="계약">
        <div className="seg">
          {[['active', '진행 중'], ['ended', '종료'], ['', '전체']].map(([v, l]) => (
            <button key={v} className={status === v ? 'on' : ''} onClick={() => setStatus(v)}>{l}</button>
          ))}
        </div>
        <button className="btn primary" onClick={() => setModal(true)}>+ 새 계약</button>
      </PageHead>
      <section className="card">
        {!list ? null : list.length === 0 ? (
          <Empty>계약이 없습니다</Empty>
        ) : (
          <table className="hover">
            <thead>
              <tr><th>호실</th><th>임차인</th><th>기간</th><th className="r">보증금</th><th className="r">월세</th><th className="r">관리비</th><th>납부일</th><th>상태</th></tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} onClick={() => nav(`/contracts/${c.id}`)}>
                  <td><Link to={`/contracts/${c.id}`}>{c.building_name} {c.unit_name}</Link></td>
                  <td>{c.tenant_name}</td>
                  <td>{c.start_date} ~ {c.end_date}</td>
                  <td className="r">{man(c.deposit)}</td>
                  <td className="r">{man(c.rent)}</td>
                  <td className="r">{man(c.mgmt_fee)}</td>
                  <td>{c.pay_day}일</td>
                  <td>{c.status === 'active' ? dday(c.days_left) : <Badge>종료</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {modal && (
        <ContractModal
          onClose={() => setModal(false)}
          onSaved={(c) => { setModal(false); nav(`/contracts/${c.id}`); }}
        />
      )}
    </>
  );
}
