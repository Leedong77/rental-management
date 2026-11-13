import React, { useState } from 'react';
import { useFetch, PageHead, Modal, Form, Empty, Badge } from '../ui.jsx';
import { api } from '../api.js';

export const TENANT_FIELDS = [
  { name: 'name', label: '이름 (담당자)', required: true },
  { name: 'phone', label: '연락처', placeholder: '010-0000-0000' },
  { name: 'birth', label: '생년월일', type: 'date' },
  { name: 'emergency_contact', label: '비상연락처' },
  { name: 'section_biz', type: 'section', label: '사업자 정보', desc: '세금계산서 공급받는자' },
  {
    name: 'tenant_type', label: '구분', type: 'select', default: 'business',
    options: [{ value: 'business', label: '사업자' }, { value: 'personal', label: '개인' }],
  },
  { name: 'biz_no', label: '사업자등록번호', placeholder: '000-00-00000' },
  { name: 'biz_name', label: '상호' },
  { name: 'ceo_name', label: '대표자' },
  { name: 'email', label: '세금계산서 이메일', type: 'email', full: true },
  { name: 'biz_address', label: '사업장 주소', full: true },
  { name: 'biz_type', label: '업태' },
  { name: 'biz_item', label: '종목' },
  { name: 'memo', label: '메모', type: 'textarea', full: true },
];

export default function Tenants() {
  const [list, reload] = useFetch('/tenants');
  const [modal, setModal] = useState(null);
  const [q, setQ] = useState('');

  async function save(v) {
    if (modal.id) await api.put(`/tenants/${modal.id}`, v);
    else await api.post('/tenants', v);
    setModal(null);
    reload();
  }
  async function remove(t) {
    if (!confirm(`임차인 "${t.name}"을(를) 삭제할까요?`)) return;
    await api.del(`/tenants/${t.id}`);
    reload();
  }

  if (!list) return null;
  const shown = list.filter((t) => !q || [t.name, t.phone, t.biz_name, t.biz_no].some((x) => (x || '').includes(q)));
  return (
    <>
      <PageHead title="임차인">
        <input className="search" placeholder="이름·연락처 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn primary" onClick={() => setModal({})}>+ 임차인 추가</button>
      </PageHead>
      <section className="card">
        {shown.length === 0 ? (
          <Empty>임차인이 없습니다</Empty>
        ) : (
          <table>
            <thead><tr><th>이름</th><th>연락처</th><th>상호 / 사업자번호</th><th>세금계산서 이메일</th><th>현재 호실</th><th>메모</th><th></th></tr></thead>
            <tbody>
              {shown.map((t) => (
                <tr key={t.id}>
                  <td><b>{t.name}</b></td>
                  <td>{t.phone}</td>
                  <td>
                    {t.tenant_type === 'personal' ? <span className="muted">개인</span> : (
                      <>{t.biz_name || <span className="danger small">상호 없음</span>}
                        <div className="muted small">{t.biz_no || <span className="danger">사업자번호 없음</span>}</div></>
                    )}
                  </td>
                  <td className="small">{t.email || (t.tenant_type !== 'personal' && <span className="danger">없음</span>)}</td>
                  <td>{t.current_unit ? <Badge tone="green">{t.current_unit}</Badge> : <span className="muted">-</span>}</td>
                  <td className="muted small clip">{t.memo}</td>
                  <td className="r nowrap">
                    <button className="btn sm ghost" onClick={() => setModal(t)}>수정</button>
                    <button className="btn sm ghost danger" onClick={() => remove(t)}>삭제</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {modal && (
        <Modal title={modal.id ? '임차인 수정' : '임차인 추가'} onClose={() => setModal(null)} wide>
          <Form fields={TENANT_FIELDS} initial={modal} onSubmit={save} onCancel={() => setModal(null)} />
        </Modal>
      )}
    </>
  );
}
