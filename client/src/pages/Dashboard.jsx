import React from 'react';
import { Link } from 'react-router-dom';
import { useFetch, PageHead, Empty, dday, Badge } from '../ui.jsx';
import { won, man } from '../api.js';

export default function Dashboard() {
  const [d] = useFetch('/dashboard');
  if (!d) return null;
  const rate = d.due ? Math.round((d.paid / d.due) * 100) : 0;
  const [y, m] = d.month.split('-');

  return (
    <>
      <PageHead title="대시보드" />
      <div className="stats">
        <div className="stat">
          <div className="stat-label">호실 현황</div>
          <div className="stat-value">{d.occupied} / {d.units}</div>
          <div className="stat-sub">공실 {d.units - d.occupied}실</div>
        </div>
        <div className="stat">
          <div className="stat-label">{Number(m)}월 수납</div>
          <div className="stat-value">{won(d.paid)}</div>
          <div className="stat-sub">청구 {won(d.due)} · {rate}%</div>
          <div className="bar"><div style={{ width: rate + '%' }} /></div>
        </div>
        <div className="stat">
          <div className="stat-label">{Number(m)}월 미수금</div>
          <div className="stat-value danger">{won(d.due - d.paid)}</div>
          <div className="stat-sub">{d.unpaid.length}건</div>
        </div>
        <Link to="/tax-invoices" className="stat stat-link">
          <div className="stat-label">{Number(m)}월 세금계산서 미발행</div>
          <div className={'stat-value' + (d.taxPending ? ' danger' : '')}>{d.taxPending}건</div>
          <div className="stat-sub">{d.taxPending ? '발행하러 가기 →' : '모두 발행 완료'}</div>
        </Link>
        <div className="stat">
          <div className="stat-label">보유 보증금 합계</div>
          <div className="stat-value">{man(d.deposits)}</div>
          <div className="stat-sub">진행 중 계약 기준</div>
        </div>
      </div>

      <div className="grid2">
        <section className="card">
          <div className="card-head">
            <h2>{y}년 {Number(m)}월 미납</h2>
            <Link to="/payments">수납 관리 →</Link>
          </div>
          {d.unpaid.length === 0 ? (
            <Empty>이번 달 미납이 없습니다</Empty>
          ) : (
            <table>
              <thead><tr><th>호실</th><th>임차인</th><th>납부일</th><th className="r">미수</th></tr></thead>
              <tbody>
                {d.unpaid.map((r) => (
                  <tr key={r.contract_id}>
                    <td>{r.building_name} {r.unit_name}</td>
                    <td>{r.tenant_name}<div className="muted small">{r.tenant_phone}</div></td>
                    <td>매월 {r.pay_day}일</td>
                    <td className="r danger">{won(r.due - r.paid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>계약 만료 임박 (60일 이내)</h2>
            <Link to="/contracts">계약 →</Link>
          </div>
          {d.expiring.length === 0 ? (
            <Empty>60일 이내 만료 예정 계약이 없습니다</Empty>
          ) : (
            <table>
              <thead><tr><th>호실</th><th>임차인</th><th>만료일</th><th></th></tr></thead>
              <tbody>
                {d.expiring.map((c) => (
                  <tr key={c.id}>
                    <td><Link to={`/contracts/${c.id}`}>{c.building_name} {c.unit_name}</Link></td>
                    <td>{c.tenant_name}</td>
                    <td>{c.end_date}</td>
                    <td>{dday(c.days_left)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>공실</h2>
            <Link to="/buildings">건물·호실 →</Link>
          </div>
          {d.vacant.length === 0 ? (
            <Empty>공실이 없습니다</Empty>
          ) : (
            <div className="chips">
              {d.vacant.map((u) => <Badge key={u.id}>{u.building_name} {u.unit_name}</Badge>)}
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>보증금 반환 대기</h2>
            <Link to="/moveouts">퇴실 →</Link>
          </div>
          {d.pendingRefunds.length === 0 ? (
            <Empty>반환 대기 중인 보증금이 없습니다</Empty>
          ) : (
            <table>
              <thead><tr><th>호실</th><th>임차인</th><th>퇴실일</th><th className="r">반환액</th></tr></thead>
              <tbody>
                {d.pendingRefunds.map((m) => (
                  <tr key={m.id}>
                    <td>{m.building_name} {m.unit_name}</td>
                    <td>{m.tenant_name}</td>
                    <td>{m.moveout_date}</td>
                    <td className="r">{won(m.refund_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </>
  );
}
