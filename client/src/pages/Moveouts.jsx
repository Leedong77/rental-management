import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useFetch, PageHead, Section, Modal, Empty, Badge, Won, dday } from '../ui.jsx';
import { tenantLabel } from '../lease.jsx';
import MoveoutForm, { CHECKLIST } from '../components/MoveoutForm.jsx';

const dot = (s) => (s || '').replaceAll('-', '.');

export default function Moveouts() {
  const [list, reload] = useFetch('/moveouts');
  const [active, reloadActive] = useFetch('/contracts?status=active');
  const [target, setTarget] = useState(null); // {contract, existing}

  if (!list || !active) return null;
  const upcoming = active.filter((c) => c.days_left <= 60);
  const waiting = list.filter((m) => !m.refunded_date);

  return (
    <div className="page">
      <PageHead title="퇴실" sub={waiting.length ? `보증금 반환 대기 ${waiting.length}건` : '반환 대기 없음'} />

      <Section title="퇴실 예정" count={upcoming.length} actions={<span className="muted small">계약 만료 60일 이내</span>}>
        {upcoming.length === 0 ? <Empty>곧 만료되는 계약이 없습니다</Empty> : (
          <table>
            <thead><tr><th>임차인</th><th>만료일</th><th></th><th className="r">보증금</th><th></th></tr></thead>
            <tbody>
              {upcoming.map((c) => (
                <tr key={c.id}>
                  <td><Link className="strong" to={`/contracts/${c.id}`}>{tenantLabel(c)}</Link><span className="sub">{c.building_name} {c.unit_name}</span></td>
                  <td className="nowrap">{dot(c.end_date)}</td>
                  <td>{dday(c.days_left)}</td>
                  <td className="r"><Won v={c.deposit} /></td>
                  <td className="r"><button className="btn sm" onClick={() => setTarget({ contract: c })}>퇴실 처리</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="퇴실 기록" count={list.length}>
        {list.length === 0 ? <Empty>퇴실 기록이 없습니다</Empty> : (
          <div className="scroll-x">
            <table>
              <thead><tr><th>임차인</th><th>퇴실일</th><th>점검</th><th className="r">보증금</th><th className="r">공제</th><th className="r">돌려줄 금액</th><th>반환</th><th></th></tr></thead>
              <tbody>
                {list.map((m) => {
                  const done = CHECKLIST.filter(([k]) => m.checklist[k]).length;
                  return (
                    <tr key={m.id}>
                      <td><Link className="strong" to={`/contracts/${m.contract_id}`}>{m.tenant_name}</Link><span className="sub">{m.building_name} {m.unit_name}</span></td>
                      <td className="nowrap">{dot(m.moveout_date)}</td>
                      <td>{done === CHECKLIST.length ? <Badge tone="green">완료</Badge> : <Badge tone="amber">{done} / {CHECKLIST.length}</Badge>}</td>
                      <td className="r"><Won v={m.deposit} /></td>
                      <td className="r">{m.deduction ? <Won v={m.deduction} /> : <span className="muted">–</span>}</td>
                      <td className="r strong"><Won v={m.refund_amount} /></td>
                      <td>{m.refunded_date ? <span className="muted nowrap">{dot(m.refunded_date)}</span> : <Badge tone="red">대기</Badge>}</td>
                      <td className="row-actions">
                        <button className="link-btn" onClick={() => setTarget({ contract: { id: m.contract_id, deposit: m.deposit, end_date: m.end_date }, existing: m, name: m.tenant_name })}>수정</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {target && (
        <Modal title="퇴실 처리" sub={target.contract.building_name ? `${target.contract.building_name} ${target.contract.unit_name} · ${tenantLabel(target.contract)}` : target.name} onClose={() => setTarget(null)} wide>
          <MoveoutForm
            contract={target.contract}
            existing={target.existing}
            onCancel={() => setTarget(null)}
            onSaved={() => { setTarget(null); reload(); reloadActive(); }}
          />
        </Modal>
      )}
    </div>
  );
}
