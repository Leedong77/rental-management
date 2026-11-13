import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useFetch, PageHead, Modal, Form, Empty, Badge, dday } from '../ui.jsx';
import { api, man } from '../api.js';

const B_FIELDS = [
  { name: 'name', label: '건물명', required: true },
  { name: 'address', label: '주소', full: true },
  { name: 'section_bank', type: 'section', label: '월세 입금 계좌' },
  { name: 'bank_name', label: '은행', placeholder: '예: 농협' },
  { name: 'bank_account', label: '계좌번호' },
  { name: 'section_owner', type: 'section', label: '공급자 정보', desc: '세금계산서 발행하는 쪽 (임대인)' },
  { name: 'owner_biz_no', label: '사업자등록번호', placeholder: '000-00-00000' },
  { name: 'owner_biz_name', label: '상호' },
  { name: 'owner_ceo', label: '대표자' },
  { name: 'owner_email', label: '이메일', type: 'email' },
  { name: 'owner_address', label: '사업장 주소', full: true },
  { name: 'owner_biz_type', label: '업태', placeholder: '예: 부동산업' },
  { name: 'owner_biz_item', label: '종목', placeholder: '예: 비주거용 건물 임대업' },
  { name: 'memo', label: '메모', type: 'textarea', full: true },
];

export default function Buildings() {
  const [buildings, reloadB] = useFetch('/buildings');
  const [units, reloadU] = useFetch('/units');
  const [modal, setModal] = useState(null); // {kind:'building'|'unit', item, buildingId}
  const reload = () => { reloadB(); reloadU(); };

  const unitFields = [
    {
      name: 'building_id', label: '건물', type: 'select', required: true,
      options: (buildings || []).map((b) => ({ value: b.id, label: b.name })),
    },
    { name: 'name', label: '호실', required: true, placeholder: '예: 201호' },
    { name: 'floor', label: '층' },
    { name: 'area', label: '면적', placeholder: '예: 33㎡' },
    { name: 'memo', label: '메모', type: 'textarea', full: true },
  ];

  async function save(v) {
    const { kind, item } = modal;
    const base = kind === 'building' ? '/buildings' : '/units';
    if (item?.id) await api.put(`${base}/${item.id}`, v);
    else await api.post(base, v);
    setModal(null);
    reload();
  }
  async function remove(kind, item) {
    const label = kind === 'building' ? `건물 "${item.name}"과 소속 호실 전체` : `호실 "${item.name}"`;
    if (!confirm(`${label}을(를) 삭제할까요?`)) return;
    await api.del(`/${kind === 'building' ? 'buildings' : 'units'}/${item.id}`);
    reload();
  }

  if (!buildings || !units) return null;
  return (
    <>
      <PageHead title="건물·호실">
        <button className="btn" onClick={() => setModal({ kind: 'building' })}>+ 건물 추가</button>
        <button className="btn primary" disabled={!buildings.length} onClick={() => setModal({ kind: 'unit' })}>+ 호실 추가</button>
      </PageHead>

      {buildings.length === 0 && <Empty>먼저 건물을 추가하세요</Empty>}

      {buildings.map((b) => {
        const us = units.filter((u) => u.building_id === b.id);
        return (
          <section className="card" key={b.id}>
            <div className="card-head">
              <div>
                <h2>{b.name} <span className="muted small">입주 {b.occupied}/{b.unit_count}</span></h2>
                <div className="muted small">
                  {[b.address, b.bank_name && `${b.bank_name} ${b.bank_account || ''}`, b.owner_biz_name && `공급자 ${b.owner_biz_name}`]
                    .filter(Boolean).join(' · ')}
                  {!b.owner_biz_no && <span className="danger"> · 공급자 사업자번호 없음</span>}
                </div>
              </div>
              <div className="actions">
                <button className="btn sm" onClick={() => setModal({ kind: 'unit', item: { building_id: b.id } })}>+ 호실</button>
                <button className="btn sm ghost" onClick={() => setModal({ kind: 'building', item: b })}>수정</button>
                <button className="btn sm ghost danger" onClick={() => remove('building', b)}>삭제</button>
              </div>
            </div>
            {us.length === 0 ? (
              <Empty>호실이 없습니다</Empty>
            ) : (
              <table>
                <thead>
                  <tr><th>호실</th><th>층</th><th>면적</th><th>상태</th><th>임차인</th><th>보증금/월세</th><th>만료</th><th></th></tr>
                </thead>
                <tbody>
                  {us.map((u) => (
                    <tr key={u.id}>
                      <td><b>{u.name}</b>{u.memo && <div className="muted small">{u.memo}</div>}</td>
                      <td>{u.floor}</td>
                      <td>{u.area}</td>
                      <td>{u.contract_id ? <Badge tone="green">입주</Badge> : <Badge>공실</Badge>}</td>
                      <td>{u.contract_id ? <Link to={`/contracts/${u.contract_id}`}>{u.tenant_name}</Link> : '-'}</td>
                      <td>{u.contract_id ? `${man(u.deposit)} / ${man(u.rent)}` : '-'}</td>
                      <td>{u.contract_id ? <>{u.end_date} {dday(Math.round((new Date(u.end_date) - new Date()) / 86400000))}</> : '-'}</td>
                      <td className="r nowrap">
                        <button className="btn sm ghost" onClick={() => setModal({ kind: 'unit', item: u })}>수정</button>
                        <button className="btn sm ghost danger" onClick={() => remove('unit', u)}>삭제</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        );
      })}

      {modal && (
        <Modal
          title={`${modal.kind === 'building' ? '건물' : '호실'} ${modal.item?.id ? '수정' : '추가'}`}
          onClose={() => setModal(null)}
          wide={modal.kind === 'building'}
        >
          <Form
            fields={modal.kind === 'building' ? B_FIELDS : unitFields}
            initial={modal.item}
            onSubmit={save}
            onCancel={() => setModal(null)}
          />
        </Modal>
      )}
    </>
  );
}
