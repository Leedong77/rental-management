import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useFetch, PageHead, Section, Tabs, Empty, Badge, Won, dday, RowMenu, payDayLabel } from '../ui.jsx';
import { api, todayStr } from '../api.js';
import { NewLeaseModal, TenantModal, tenantLabel } from '../lease.jsx';

const dot = (s) => (s || '').replaceAll('-', '.');

export default function Leases() {
  const [data, reload] = useFetch('/leases');
  const [tab, setTab] = useState('active');
  const [q, setQ] = useState('');
  const [modal, setModal] = useState(null); // {kind:'new'|'tenant', ...}
  const nav = useNavigate();

  if (!data) return null;
  const match = (r) =>
    !q || [r.tenant_name, r.biz_name, r.tenant_phone, r.biz_no, r.unit_name, r.building_name].some((x) => (x || '').includes(q));
  const t = todayStr();
  const isCurrent = (c) => c.status === 'active' || (c.moveout_date && c.moveout_date >= t);
  const active = data.contracts.filter(isCurrent);
  const ended = data.contracts.filter((c) => !isCurrent(c));
  const state = (c) => {
    if (c.moveout_date && c.moveout_date >= t) return <Badge tone="amber">{dot(c.moveout_date)} 퇴실 예정</Badge>;
    if (c.status !== 'active') return <Badge>종료</Badge>;
    if (c.start_date > t) {
      // 같은 임차인이 같은 호실에서 이어서 하는 계약이면 "연장"
      const renewal = data.contracts.some((o) => o.id !== c.id && o.tenant_id === c.tenant_id && o.unit_id === c.unit_id && o.end_date < c.start_date);
      return <Badge tone={renewal ? 'green' : 'gray'}>{renewal ? '연장 · ' : ''}{dot(c.start_date)}{renewal ? '부터' : ' 시작'}</Badge>;
    }
    return dday(c.days_left);
  };
  const rows = (tab === 'active' ? active : tab === 'ended' ? ended : data.loose).filter(match);

  async function removeTenant(t) {
    if (!confirm(`임차인 "${t.tenant_name}"을(를) 삭제할까요?`)) return;
    await api.del(`/tenants/${t.tenant_id}`);
    reload();
  }

  return (
    <div className="page">
      <PageHead title="임차인·계약" sub={`계약 중 ${active.length}명`}>
        <input className="search" placeholder="이름, 상호, 호실 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn primary" onClick={() => setModal({ kind: 'new' })}>새 계약</button>
      </PageHead>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          ['active', '계약 중', active.length],
          ['ended', '종료', ended.length],
          ...(data.loose.length ? [['loose', '계약 없는 임차인', data.loose.length]] : []),
        ]}
      />

      <div className="section scroll-x">
        {rows.length === 0 ? (
          <Empty>{q ? '검색 결과가 없습니다' : tab === 'active' ? '진행 중인 계약이 없습니다. 오른쪽 위 "새 계약"으로 시작하세요.' : '없습니다'}</Empty>
        ) : tab === 'loose' ? (
          <table>
            <thead><tr><th>임차인</th><th>연락처</th><th>사업자번호</th><th></th></tr></thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.tenant_id}>
                  <td><span className="strong">{tenantLabel(t)}</span>{t.biz_name && <span className="sub">{t.tenant_name}</span>}</td>
                  <td>{t.tenant_phone}</td>
                  <td>{t.biz_no}</td>
                  <td className="act">
                    <button className="btn sm" onClick={() => setModal({ kind: 'new', tenantId: t.tenant_id })}>계약 추가</button>
                    <RowMenu items={[['임차인 삭제', () => removeTenant(t), { danger: true }]]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table>
            <thead>
              <tr>
                <th>임차인</th><th>호실</th><th>계약기간</th><th>납부일</th><th>{tab === 'active' ? '만료' : '상태'}</th>
                <th className="r">보증금</th><th className="r">월세</th><th className="r">관리비</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="clickable" onClick={() => nav(`/contracts/${c.id}`)}>
                  <td>
                    <Link to={`/contracts/${c.id}`} className="strong" onClick={(e) => e.stopPropagation()}>{tenantLabel(c)}</Link>
                    <span className="sub">{c.biz_name ? c.tenant_name + ' · ' : ''}{c.tenant_phone}</span>
                  </td>
                  <td className="nowrap">{c.building_name} {c.unit_name}</td>
                  <td className="nowrap">{c.start_date.replaceAll('-', '.')} – {c.end_date.replaceAll('-', '.')}</td>
                  <td className="nowrap">{payDayLabel(c.pay_day)}</td>
                  <td>{state(c)}</td>
                  <td className="r"><Won v={c.deposit} man /></td>
                  <td className="r"><Won v={c.rent} /></td>
                  <td className="r"><Won v={c.mgmt_fee} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {modal?.kind === 'new' && (
        <NewLeaseModal
          presetTenantId={modal.tenantId}
          onClose={() => setModal(null)}
          onSaved={(r) => { setModal(null); nav(`/contracts/${r.id}`); }}
        />
      )}
      {modal?.kind === 'tenant' && (
        <TenantModal tenant={modal.tenant} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />
      )}
    </div>
  );
}
