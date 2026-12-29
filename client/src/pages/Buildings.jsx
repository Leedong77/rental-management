import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useFetch, PageHead, Section, Modal, Form, Empty, Won, dday, RowMenu } from '../ui.jsx';
import { api } from '../api.js';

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
  const occupied = units.filter((u) => u.occupied_now).length;
  return (
    <div className="page">
      <PageHead title="건물·호실" sub={`${buildings.length}개 건물 · ${units.length}실 중 ${occupied}실 입주`}>
        <button className="btn" onClick={() => setModal({ kind: 'building' })}>건물 추가</button>
        <button className="btn primary" disabled={!buildings.length} onClick={() => setModal({ kind: 'unit' })}>호실 추가</button>
      </PageHead>

      {buildings.length === 0 && <Empty>건물을 먼저 추가하세요</Empty>}

      {buildings.map((b) => {
        const us = units.filter((u) => u.building_id === b.id);
        return (
          <Section
            key={b.id}
            title={b.name}
            count={`${b.occupied} / ${b.unit_count}실`}
            actions={
              <>
                <button className="btn sm" onClick={() => setModal({ kind: 'unit', item: { building_id: b.id } })}>호실 추가</button>
                <RowMenu items={[
                  ['건물 정보 수정', () => setModal({ kind: 'building', item: b })],
                  ['건물 삭제', () => remove('building', b), { danger: true }],
                ]} />
              </>
            }
          >
            <div className="building-meta">
              {b.address && <span>{b.address}</span>}
              {b.bank_name && <span>{b.bank_name} {b.bank_account}</span>}
              {b.owner_biz_name && <span>공급자 {b.owner_biz_name}</span>}
              {!b.owner_biz_no && <span className="warn-text">공급자 사업자번호를 넣어야 세금계산서 정보가 완성됩니다</span>}
            </div>
            {us.length === 0 ? (
              <Empty>호실이 없습니다</Empty>
            ) : (
              <div className="scroll-x">
                <table className="unit-table">
                  <thead>
                    <tr><th>호실</th><th>상태</th><th>임차인</th><th>계약 만료</th><th className="r">보증금</th><th className="r">월세</th><th></th></tr>
                  </thead>
                  <tbody>
                    {us.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <span className="strong">{u.name}</span>
                          {(u.floor || u.area || u.memo) && <span className="sub">{[u.floor && `${u.floor}층`, u.area, u.memo].filter(Boolean).join(' · ')}</span>}
                        </td>
                        <td>
                          {!u.contract_id ? '공실'
                            : u.moveout_date ? '퇴실 예정'
                            : u.occupied_now ? '입주' : '입주 예정'}
                          {u.contract_id && (u.moveout_date || !u.occupied_now) ? (
                            <span className="sub">{(u.moveout_date || u.start_date).slice(5).replace('-', '.')}</span>
                          ) : null}
                        </td>
                        <td>{u.contract_id ? <Link className="strong" to={`/contracts/${u.contract_id}`}>{u.biz_name || u.tenant_name}</Link> : <span className="muted">–</span>}</td>
                        <td className="nowrap">{u.contract_id ? <span className="contract-end">{u.end_date.replaceAll('-', '.')}{dday(u.days_left)}</span> : <span className="muted">–</span>}</td>
                        <td className="r">{u.contract_id ? <Won v={u.deposit} man /> : <span className="muted">–</span>}</td>
                        <td className="r">{u.contract_id ? <Won v={u.rent} /> : <span className="muted">–</span>}</td>
                        <td className="act">
                          <RowMenu items={[
                            ['호실 수정', () => setModal({ kind: 'unit', item: u })],
                            ['호실 삭제', () => remove('unit', u), { danger: true }],
                          ]} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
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
    </div>
  );
}
