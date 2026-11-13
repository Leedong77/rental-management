import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useFetch, PageHead, Modal, Empty, Badge, dday } from '../ui.jsx';
import { won } from '../api.js';
import MoveoutForm, { CHECKLIST } from '../components/MoveoutForm.jsx';

export default function Moveouts() {
  const [list, reload] = useFetch('/moveouts');
  const [active, reloadActive] = useFetch('/contracts?status=active');
  const [target, setTarget] = useState(null); // {contract, existing}

  if (!list || !active) return null;
  const upcoming = active.filter((c) => c.days_left <= 60);

  return (
    <>
      <PageHead title="퇴실" />

      <section className="card">
        <div className="card-head"><h2>퇴실 예정 (만료 60일 이내)</h2></div>
        {upcoming.length === 0 ? (
          <Empty>퇴실 예정인 계약이 없습니다</Empty>
        ) : (
          <table>
            <thead><tr><th>호실</th><th>임차인</th><th>만료일</th><th></th><th className="r">보증금</th><th></th></tr></thead>
            <tbody>
              {upcoming.map((c) => (
                <tr key={c.id}>
                  <td><Link to={`/contracts/${c.id}`}>{c.building_name} {c.unit_name}</Link></td>
                  <td>{c.tenant_name}</td>
                  <td>{c.end_date}</td>
                  <td>{dday(c.days_left)}</td>
                  <td className="r">{won(c.deposit)}</td>
                  <td className="r"><button className="btn sm primary" onClick={() => setTarget({ contract: c })}>퇴실 처리</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <div className="card-head"><h2>퇴실 기록</h2></div>
        {list.length === 0 ? (
          <Empty>퇴실 기록이 없습니다</Empty>
        ) : (
          <table>
            <thead><tr><th>퇴실일</th><th>호실</th><th>임차인</th><th>체크리스트</th><th className="r">보증금</th><th className="r">공제</th><th className="r">반환액</th><th>반환</th><th></th></tr></thead>
            <tbody>
              {list.map((m) => {
                const done = CHECKLIST.filter(([k]) => m.checklist[k]).length;
                return (
                  <tr key={m.id}>
                    <td>{m.moveout_date}</td>
                    <td><Link to={`/contracts/${m.contract_id}`}>{m.building_name} {m.unit_name}</Link></td>
                    <td>{m.tenant_name}</td>
                    <td>{done === CHECKLIST.length ? <Badge tone="green">완료</Badge> : <Badge tone="amber">{done}/{CHECKLIST.length}</Badge>}</td>
                    <td className="r">{won(m.deposit)}</td>
                    <td className="r">{won(m.deduction)}</td>
                    <td className="r">{won(m.refund_amount)}</td>
                    <td>{m.refunded_date ? <Badge tone="green">{m.refunded_date}</Badge> : <Badge tone="red">대기</Badge>}</td>
                    <td className="r">
                      <button className="btn sm ghost" onClick={() => setTarget({ contract: { id: m.contract_id, deposit: m.deposit, end_date: m.end_date }, existing: m })}>수정</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {target && (
        <Modal title="퇴실 처리" onClose={() => setTarget(null)} wide>
          <MoveoutForm
            contract={target.contract}
            existing={target.existing}
            onCancel={() => setTarget(null)}
            onSaved={() => { setTarget(null); reload(); reloadActive(); }}
          />
        </Modal>
      )}
    </>
  );
}
