import React, { useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { useFetch, PageHead, Modal, Form, Empty, Badge, dday } from '../ui.jsx';
import { api, won, man } from '../api.js';
import { ContractModal, splitVat } from './Contracts.jsx';
import MoveoutForm from '../components/MoveoutForm.jsx';
import { Uploader, DocList } from '../components/Docs.jsx';

export default function ContractDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const [c, reload] = useFetch(`/contracts/${id}`);
  const [modal, setModal] = useState(null); // edit | renew | moveout

  if (!c) return null;
  const active = c.status === 'active';

  async function remove() {
    if (!confirm('이 계약을 삭제할까요? 수납 기록과 퇴실 기록도 함께 삭제됩니다.')) return;
    await api.del(`/contracts/${c.id}`);
    nav('/contracts');
  }
  async function renew(v) {
    await api.post(`/contracts/${c.id}/renew`, v);
    setModal(null);
    reload();
  }
  async function cancelMoveout() {
    if (!confirm('퇴실 기록을 지우고 계약을 다시 "진행 중"으로 돌릴까요?')) return;
    await api.del(`/moveouts/${c.id}`);
    reload();
  }

  const nextEnd = (() => {
    const d = new Date(c.end_date);
    d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().slice(0, 10);
  })();

  return (
    <>
      <PageHead title={`${c.building_name} ${c.unit_name} · ${c.tenant_name}`}>
        <Link to="/contracts" className="btn ghost">← 목록</Link>
        <button className="btn" onClick={() => setModal('edit')}>수정</button>
        {active && <button className="btn" onClick={() => setModal('renew')}>계약 연장</button>}
        {active && <button className="btn primary" onClick={() => setModal('moveout')}>퇴실 처리</button>}
        <button className="btn ghost danger" onClick={remove}>삭제</button>
      </PageHead>

      <div className="grid2">
        <section className="card">
          <div className="card-head">
            <h2>계약 정보</h2>
            {active ? dday(c.days_left) : <Badge>종료</Badge>}
          </div>
          <dl className="info">
            <dt>호실</dt><dd>{c.building_name} {c.unit_name}</dd>
            <dt>임차인</dt><dd>{c.tenant_name} <span className="muted">{c.tenant_phone}</span></dd>
            <dt>계약기간</dt><dd>{c.start_date} ~ {c.end_date}</dd>
            <dt>보증금</dt><dd>{won(c.deposit)}</dd>
            <dt>월세</dt>
            <dd>
              {won(c.rent)}{' '}
              <span className="muted small">
                (부가세 {c.vat_included ? '포함' : '별도'} · 공급가액 {won(splitVat(c.rent, c.vat_included).supply)} + 세액 {won(splitVat(c.rent, c.vat_included).vat)})
              </span>
            </dd>
            <dt>세금계산서</dt><dd>{c.tax_invoice ? '매월 발행' : '발행 안 함'}</dd>
            <dt>입금자명</dt><dd>{c.payer_name || <span className="muted">임차인 이름·상호로 찾음</span>}</dd>
            <dt>관리비</dt><dd>{won(c.mgmt_fee)}</dd>
            <dt>납부일</dt><dd>매월 {c.pay_day}일</dd>
            {c.memo && <><dt>특약·메모</dt><dd className="pre">{c.memo}</dd></>}
          </dl>
        </section>

        <section className="card">
          <div className="card-head"><h2>수납 기록</h2><Link to="/payments">월별 수납 →</Link></div>
          {c.payments.length === 0 ? (
            <Empty>수납 기록이 없습니다</Empty>
          ) : (
            <table>
              <thead><tr><th>월</th><th className="r">청구</th><th className="r">입금</th><th>입금일</th><th></th></tr></thead>
              <tbody>
                {c.payments.map((p) => (
                  <tr key={p.id}>
                    <td>{p.month}</td>
                    <td className="r">{won(p.amount_due)}</td>
                    <td className="r">{won(p.amount_paid)}</td>
                    <td>{p.paid_date}</td>
                    <td>{p.amount_paid >= p.amount_due ? <Badge tone="green">완납</Badge> : p.amount_paid > 0 ? <Badge tone="amber">일부</Badge> : <Badge tone="red">미납</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {c.tax_invoices.length > 0 && (
        <section className="card">
          <div className="card-head"><h2>세금계산서 발행 기록</h2><Link to="/tax-invoices">세금계산서 →</Link></div>
          <table>
            <thead><tr><th>귀속 월</th><th>작성일자</th><th className="r">공급가액</th><th className="r">세액</th><th>승인번호</th><th>PDF</th></tr></thead>
            <tbody>
              {c.tax_invoices.map((i) => (
                <tr key={i.id}>
                  <td>{i.month}</td>
                  <td>{i.issue_date}</td>
                  <td className="r">{won(i.supply_amount)}</td>
                  <td className="r">{won(i.vat_amount)}</td>
                  <td className="small">{i.approval_no}</td>
                  <td>{i.document_id ? <a href={`/api/documents/${i.document_id}/download?inline=1`} target="_blank" rel="noreferrer">보기</a> : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {c.moveout && (
        <section className="card">
          <div className="card-head">
            <h2>퇴실 정보</h2>
            <div className="actions">
              <button className="btn sm" onClick={() => setModal('moveout')}>수정</button>
              <button className="btn sm ghost danger" onClick={cancelMoveout}>퇴실 취소</button>
            </div>
          </div>
          <dl className="info">
            <dt>퇴실일</dt><dd>{c.moveout.moveout_date}</dd>
            <dt>공제액</dt><dd>{won(c.moveout.deduction)} {c.moveout.deduction_detail && <span className="muted">({c.moveout.deduction_detail})</span>}</dd>
            <dt>반환 보증금</dt><dd>{won(c.moveout.refund_amount)}</dd>
            <dt>반환일</dt><dd>{c.moveout.refunded_date || <Badge tone="amber">반환 대기</Badge>}</dd>
          </dl>
        </section>
      )}

      <section className="card">
        <div className="card-head"><h2>서류</h2></div>
        <Uploader
          link={{ contract_id: c.id, tenant_id: c.tenant_id, unit_id: c.unit_id, building_id: c.building_id }}
          onDone={reload}
        />
        <DocList docs={c.documents} onChange={reload} />
      </section>

      {modal === 'edit' && (
        <ContractModal contract={c} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />
      )}
      {modal === 'renew' && (
        <Modal title="계약 연장" onClose={() => setModal(null)}>
          <p className="muted small">종료일과 금액을 새 조건으로 바꿉니다. (기존: {c.end_date}, {man(c.deposit)} / {man(c.rent)})</p>
          <Form
            fields={[
              { name: 'end_date', label: '새 종료일', type: 'date', required: true },
              { name: 'deposit', label: '보증금', type: 'money' },
              { name: 'rent', label: '월세', type: 'money' },
              { name: 'mgmt_fee', label: '관리비', type: 'money' },
            ]}
            initial={{ end_date: nextEnd, deposit: c.deposit, rent: c.rent, mgmt_fee: c.mgmt_fee }}
            onSubmit={renew}
            onCancel={() => setModal(null)}
            submitLabel="연장"
          />
        </Modal>
      )}
      {modal === 'moveout' && (
        <Modal title="퇴실 처리" onClose={() => setModal(null)} wide>
          <MoveoutForm contract={c} existing={c.moveout} onSaved={() => { setModal(null); reload(); }} onCancel={() => setModal(null)} />
        </Modal>
      )}
    </>
  );
}
