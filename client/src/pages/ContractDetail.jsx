import React, { useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { useFetch, NotFound, PageHead, Section, Stats, Stat, Modal, Form, Empty, PaymentStatus, paymentDueDate, Badge, Won, dday, Confirm, RowMenu, payDayLabel } from '../ui.jsx';
import { api, man, todayStr } from '../api.js';
import { ContractModal, TenantModal, splitVat, tenantLabel } from '../lease.jsx';
import MoveoutForm from '../components/MoveoutForm.jsx';
import { Uploader, DocList } from '../components/Docs.jsx';
import { Gallery } from '../components/Photos.jsx';

const dot = (s) => (s || '').replaceAll('-', '.');

export default function ContractDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const [c, reload, error] = useFetch(`/contracts/${id}`);
  const [modal, setModal] = useState(null); // edit | tenant | renew | moveout

  if (error) {
    return error.status === 404
      ? <NotFound title="계약을 찾을 수 없습니다">삭제된 계약이거나 잘못된 주소입니다.</NotFound>
      : <NotFound title="계약을 불러오지 못했습니다">서버가 켜져 있는지 확인한 뒤 새로 고쳐 주세요.</NotFound>;
  }
  if (!c) return null;
  const t = c.tenant;
  const active = c.status === 'active';
  const { supply, vat } = splitVat(c.rent, c.vat_included);

  async function remove() {
    if (!confirm('이 계약을 삭제할까요? 수납·세금계산서·퇴실 기록도 함께 삭제됩니다.')) return;
    await api.del(`/contracts/${c.id}`);
    nav('/tenants');
  }
  async function renew(v) {
    const next = await api.post(`/contracts/${c.id}/renew`, v);
    setModal(null);
    nav(`/contracts/${next.id}`);
  }
  async function cancelMoveout() {
    if (!confirm('퇴실 기록을 지우고 계약을 다시 "계약 중"으로 돌릴까요?')) return;
    await api.del(`/moveouts/${c.id}`);
    reload();
  }
  // 연장: 기존 종료일 다음 날부터 1년
  const nextStart = (() => {
    const d = new Date(c.end_date + 'T00:00:00');
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  const nextEnd = `${Number(c.end_date.slice(0, 4)) + 1}${c.end_date.slice(4)}`.replace(/-02-29$/, '-02-28');
  const close = () => setModal(null);
  const saved = () => { setModal(null); reload(); };

  return (
    <div className="page">
      <PageHead
        title={tenantLabel(t)}
        sub={<><Link to="/tenants" className="back">임차인·계약</Link> <span className="muted">/</span> {c.building_name} {c.unit_name}</>}
      >
        {active ? dday(c.days_left) : c.moveout && c.moveout.moveout_date >= todayStr() ? <Badge tone="amber">{dot(c.moveout.moveout_date)} 퇴실 예정</Badge> : <Badge>종료</Badge>}
        <span style={{ width: 8 }} />
        {active && <button className="btn" onClick={() => setModal('renew')}>계약 연장</button>}
        {active && <button className="btn primary" onClick={() => setModal('askMoveout')}>퇴실 처리</button>}
      </PageHead>

      <Stats>
        <Stat label="보증금"><Won v={c.deposit} /></Stat>
        <Stat label={`월세 · 부가세 ${c.vat_included ? '포함' : '별도'}`} sub={<>공급가액 <Won v={supply} /> · 세액 <Won v={vat} /></>}>
          <Won v={c.rent} />
        </Stat>
        <Stat label="관리비" sub={`${payDayLabel(c.pay_day)} 납부`}><Won v={c.mgmt_fee} /></Stat>
        <Stat label="계약 종료일" sub={`${dot(c.start_date)} 시작`}>{dot(c.end_date)}</Stat>
      </Stats>

      <div className="grid2">
        <Section title="계약" actions={<button className="link-btn" onClick={() => setModal('edit')}>수정</button>}>
          <dl className="info">
            <dt>호실</dt><dd>{c.building_name} {c.unit_name}</dd>
            <dt>기간</dt><dd>{dot(c.start_date)} – {dot(c.end_date)}</dd>
            <dt>납부일</dt><dd>{payDayLabel(c.pay_day)}</dd>
            <dt>세금계산서</dt><dd>{c.tax_invoice ? '매월 발행' : '발행 안 함'}</dd>
            <dt>통장 입금자명</dt><dd>{c.payer_name || <span className="muted">임차인 이름·상호로 자동 인식</span>}</dd>
            <dt>특약·메모</dt><dd className="pre">{c.memo || <span className="muted">없음</span>}</dd>
          </dl>
        </Section>

        <Section title="임차인" actions={<button className="link-btn" onClick={() => setModal('tenant')}>수정</button>}>
          <dl className="info">
            <dt>이름</dt><dd>{t.name}{t.birth && <span className="muted"> · {dot(t.birth)}</span>}</dd>
            <dt>연락처</dt><dd>{t.phone || <span className="muted">없음</span>}{t.emergency_contact && <span className="muted"> · 비상 {t.emergency_contact}</span>}</dd>
            {t.tenant_type === 'personal' ? (
              <><dt>구분</dt><dd>개인</dd></>
            ) : (
              <>
                <dt>상호</dt><dd>{t.biz_name || <span className="neg">없음</span>}{t.ceo_name && <span className="muted"> · 대표 {t.ceo_name}</span>}</dd>
                <dt>사업자번호</dt><dd>{t.biz_no || <span className="neg">없음</span>}</dd>
                <dt>계산서 이메일</dt><dd>{t.email || <span className="neg">없음</span>}</dd>
                <dt>업태·종목</dt><dd>{[t.biz_type, t.biz_item].filter(Boolean).join(' / ') || <span className="muted">없음</span>}</dd>
              </>
            )}
            {t.memo && <><dt>메모</dt><dd className="pre">{t.memo}</dd></>}
          </dl>
        </Section>
      </div>

      {c.moveout && (
        <Section
          title="퇴실"
          actions={<RowMenu items={[['퇴실 정보 수정', () => setModal('moveout')], ['퇴실 취소', cancelMoveout, { danger: true }]]} />}
        >
          <dl className="info">
            <dt>퇴실일</dt><dd>{dot(c.moveout.moveout_date)}</dd>
            <dt>공제</dt><dd><Won v={c.moveout.deduction} />{c.moveout.deduction_detail && <span className="muted"> · {c.moveout.deduction_detail}</span>}</dd>
            <dt>반환 보증금</dt><dd><Won v={c.moveout.refund_amount} /></dd>
            <dt>반환일</dt><dd>{c.moveout.refunded_date ? dot(c.moveout.refunded_date) : <Badge tone={c.moveout.moveout_date <= todayStr() ? 'red' : 'amber'}>반환 대기</Badge>}</dd>
          </dl>
          {c.moveout.memo && <div className="note-box"><b>퇴실 특이사항</b>{c.moveout.memo}</div>}
          {c.documents.some((d) => ['퇴실 사진', '퇴실 서류'].includes(d.category)) && (
            <div style={{ marginTop: 14 }}><Gallery docs={c.documents.filter((d) => ['퇴실 사진', '퇴실 서류'].includes(d.category))} /></div>
          )}
        </Section>
      )}

      <div className="grid2">
        <Section title="수납 기록" count={c.payments.length || undefined} actions={<Link to="/payments">월세 수납 →</Link>}>
          {c.payments.length === 0 ? <Empty>아직 수납 기록이 없습니다</Empty> : (
            <table>
              <thead><tr><th>월</th><th>입금일</th><th>상태</th><th className="r">청구</th><th className="r">입금</th></tr></thead>
              <tbody>
                {c.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="nowrap">{dot(p.month)}</td>
                    <td className="nowrap">{dot(p.paid_date) || <span className="muted">–</span>}</td>
                    <td><PaymentStatus payment={p} dueDate={paymentDueDate(p.month, c.pay_day)} /></td>
                    <td className="r"><Won v={p.amount_due} /></td>
                    <td className="r"><Won v={p.amount_paid} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <Section title="세금계산서" count={c.tax_invoices.length || undefined} actions={<Link to="/tax-invoices">세금계산서 →</Link>}>
          {c.tax_invoices.length === 0 ? <Empty>발행 기록이 없습니다</Empty> : (
            <table>
              <thead><tr><th>귀속 월</th><th>작성일자</th><th className="r">합계</th><th>PDF</th></tr></thead>
              <tbody>
                {c.tax_invoices.map((i) => (
                  <tr key={i.id}>
                    <td className="nowrap">{dot(i.month)}</td>
                    <td className="nowrap">{dot(i.issue_date)}</td>
                    <td className="r"><Won v={i.supply_amount + i.vat_amount} /></td>
                    <td>{i.document_id ? <a className="strong" href={`/api/documents/${i.document_id}/download?inline=1`} target="_blank" rel="noreferrer">보기</a> : <span className="muted">-</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      </div>

      <Section title="서류" count={c.documents.length || undefined}>
        <Uploader link={{ contract_id: c.id, tenant_id: c.tenant_id, unit_id: c.unit_id, building_id: c.building_id }} onDone={reload} />
        <DocList docs={c.documents} onChange={reload} />
      </Section>

      {c.history.length > 0 && (
        <Section title="이 임차인의 다른 계약">
          <table>
            <tbody>
              {c.history.map((h) => (
                <tr key={h.id} className="clickable" onClick={() => nav(`/contracts/${h.id}`)}>
                  <td className="strong">{h.building_name} {h.unit_name}</td>
                  <td>{dot(h.start_date)} – {dot(h.end_date)}</td>
                  <td>{h.status === 'active' ? <Badge tone="green">계약 중</Badge> : <Badge>종료</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <div style={{ padding: '6px 4px' }}>
        <button className="link-btn danger" onClick={remove}>이 계약 삭제</button>
      </div>

      {modal === 'edit' && <ContractModal contract={c} onClose={close} onSaved={saved} />}
      {modal === 'tenant' && <TenantModal tenant={t} onClose={close} onSaved={saved} />}
      {modal === 'renew' && (
        <Modal title="계약 연장" sub={`지금: ${dot(c.end_date)}까지 · ${man(c.deposit)} / ${man(c.rent)}`} onClose={close}>
          <div className="callout">
            새 계약이 <b>{dot(nextStart)}</b>부터 시작돼요. 그 전 달까지는 지금 금액, 그 뒤로는 새 금액으로 계산됩니다.
          </div>
          <Form
            fields={[
              { name: 'end_date', label: '새 종료일', type: 'date', required: true, full: true },
              { name: 'deposit', label: '보증금', type: 'money' },
              { name: 'rent', label: '월세', type: 'money' },
              { name: 'mgmt_fee', label: '관리비', type: 'money' },
            ]}
            initial={{ end_date: nextEnd, deposit: c.deposit, rent: c.rent, mgmt_fee: c.mgmt_fee }}
            onSubmit={renew}
            onCancel={close}
            submitLabel="연장"
          />
        </Modal>
      )}
      {modal === 'askMoveout' && (
        <Confirm
          title={`${tenantLabel(t)} 퇴실 처리할까요?`}
          tone="warn"
          confirmLabel="퇴실 처리"
          onCancel={close}
          onConfirm={() => setModal('moveout')}
        >
          퇴실일과 보증금 정산, 특이사항을 입력하는 창이 열려요.
          <div className="box">
            <div><span>호실</span><b>{c.building_name} {c.unit_name}</b></div>
            <div><span>계약 종료일</span><b>{dot(c.end_date)}</b></div>
            <div><span>보증금</span><b><Won v={c.deposit} /></b></div>
          </div>
        </Confirm>
      )}
      {modal === 'moveout' && (
        <Modal title="퇴실 처리" sub={`${c.building_name} ${c.unit_name} · ${tenantLabel(t)}`} onClose={close} wide>
          <MoveoutForm contract={c} existing={c.moveout} onSaved={saved} onCancel={close} />
        </Modal>
      )}
    </div>
  );
}
