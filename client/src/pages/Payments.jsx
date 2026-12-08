import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useFetch, PageHead, Section, Stats, Stat, Tabs, Empty, Badge, MoneyInput, MonthPicker, DateInput, Won, Modal, FormActions, RowMenu, payDayLabel } from '../ui.jsx';
import { api, won, monthStr, todayStr } from '../api.js';
import { tenantLabel } from '../lease.jsx';
import BankImport from '../components/BankImport.jsx';
import ManualPayment from '../components/ManualPayment.jsx';

const dot = (s) => (s || '').replaceAll('-', '.');

// 납부일이 아직 안 왔으면 "예정", 지났으면 "미납"
function dueState(r, month) {
  const t = todayStr();
  const [y, m] = month.split('-').map(Number);
  const day = String(Math.min(r.pay_day || 1, new Date(y, m, 0).getDate())).padStart(2, '0');
  return `${month}-${day}` > t ? 'plan' : 'late';
}

function PayEdit({ r, month, onClose, onSaved }) {
  const [v, setV] = useState({ amount_due: r.amount_due, amount_paid: r.amount_paid, paid_date: r.paid_date || todayStr(), memo: r.memo || '' });
  const set = (k, x) => setV((p) => ({ ...p, [k]: x }));
  async function submit(e) {
    e.preventDefault();
    await api.put('/payments', { contract_id: r.contract_id, month, ...v, paid_date: v.amount_paid ? v.paid_date : null });
    onSaved();
  }
  return (
    <Modal title="수납 수정" sub={`${tenantLabel(r)} · ${Number(month.slice(5))}월분`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="callout">이번 달만 청구액이 다르거나, 입금 내용을 바로잡을 때 써요. 받은 금액을 바꾸면 차액이 입금 기록에 "직접 입력"으로 남아요. 새로 받은 돈은 "입금 입력"이 편해요.</div>
        <div className="form-grid">
          <label className="field"><span className="field-label">청구액</span><MoneyInput value={v.amount_due} onChange={(x) => set('amount_due', x)} /></label>
          <label className="field"><span className="field-label">받은 금액</span><MoneyInput value={v.amount_paid} onChange={(x) => set('amount_paid', x)} /></label>
          <label className="field"><span className="field-label">입금일</span><DateInput value={v.paid_date} onChange={(x) => set('paid_date', x)} /></label>
          <label className="field"><span className="field-label">메모</span><input value={v.memo} placeholder="예: 2회 나눠 입금" onChange={(e) => set('memo', e.target.value)} /></label>
        </div>
        <FormActions onCancel={onClose} />
      </form>
    </Modal>
  );
}

function Row({ r, month, onSaved, onManual, onEdit }) {
  const paid = r.amount_paid >= r.amount_due && r.amount_due > 0;
  const part = !paid && r.amount_paid > 0;
  const late = dueState(r, month) === 'late';
  const left = Math.max(0, r.amount_due - r.amount_paid);
  const pct = r.amount_due ? Math.min(100, Math.round((r.amount_paid / r.amount_due) * 100)) : 0;
  const status = paid ? <Badge tone="green">완납</Badge>
    : part ? <Badge tone="amber">일부 입금</Badge>
    : late ? <Badge tone="red">미납</Badge> : <Badge>예정</Badge>;

  async function save(data) {
    await api.put('/payments', { contract_id: r.contract_id, month, ...data });
    onSaved();
  }
  const quickPay = () => save({ amount_due: r.amount_due, amount_paid: r.amount_due, paid_date: todayStr(), memo: r.memo });
  const unpay = () => confirm(`${tenantLabel(r)} ${Number(month.slice(5))}월 입금을 0원으로 되돌릴까요?
이 달 입금 기록도 함께 지워집니다. 은행 엑셀로 넣은 입금은 같은 파일을 다시 올리면 다시 들어옵니다.`) && save({ amount_due: r.amount_due, amount_paid: 0, paid_date: null, memo: r.memo });

  // 납부일 아래 작은 안내: 며칠 남았는지 / 며칠 지났는지
  const [y, mm] = month.split('-').map(Number);
  const dueYmd = `${month}-${String(Math.min(r.pay_day || 1, new Date(y, mm, 0).getDate())).padStart(2, '0')}`;
  const diff = Math.round((new Date(dueYmd + 'T00:00:00') - new Date(todayStr() + 'T00:00:00')) / 86400000);
  const dueHint = paid ? null : diff > 0 ? `${diff}일 남음` : diff === 0 ? '오늘' : `${-diff}일 지남`;

  return (
    <tr>
      <td>
        <Link className="strong" to={`/contracts/${r.contract_id}`}>{tenantLabel(r)}</Link>
        <span className="sub">{r.building_name} {r.unit_name}</span>
      </td>
      <td className="pay-day nowrap">
        {payDayLabel(r.pay_day)}
        {dueHint && <small className={late ? 'neg' : ''}>{dueHint}</small>}
      </td>
      <td>
        {status}
        {part && <span className="sub" style={{ marginTop: 4 }}>남은 <Won v={left} /></span>}
      </td>
      <td className="r"><Won v={r.amount_due} /></td>
      <td className="r">
        <div className="pay-amt">
          {r.amount_paid ? <Won v={r.amount_paid} /> : <span className="muted">–</span>}
          <div className={'mini-bar' + (part ? ' part' : '')}><div style={{ width: pct + '%' }} /></div>
          {(r.paid_date || r.memo) && <small>{[r.paid_date && `${dot(r.paid_date).slice(5)} 입금`, r.memo].filter(Boolean).join(' · ')}</small>}
        </div>
      </td>
      <td className="act">
        <RowMenu items={[
          [paid ? '입금 더 넣기' : '입금 입력', () => onManual(r)],
          !paid && ['전액 완납 처리', quickPay],
          ['수정', () => onEdit(r)],
          r.amount_paid > 0 && ['0원으로 되돌리기', unpay, { danger: true }],
        ]} />
      </td>
    </tr>
  );
}

const ymLabel = (ym) => `${ym.slice(0, 4)}년 ${Number(ym.slice(5))}월`;

/** 전체 기간 보기: 연도별 / 처음부터 지금까지 합계 */
function PaymentSummary({ year, setYear, onPickMonth }) {
  const [d] = useFetch(`/payments/summary?year=${year}`);
  const [by, setBy] = useState('month');
  if (!d) return null;
  const { total } = d;
  const rate = total.due ? Math.round((total.paid / total.due) * 100) : 0;
  const owedTenants = d.tenants.filter((t) => t.owed > 0).length;
  const period = d.from === d.to ? ymLabel(d.from) : `${ymLabel(d.from)} ~ ${ymLabel(d.to)}`;
  const pct = (p, q) => (q ? Math.min(100, Math.round((p / q) * 100)) : 0);

  return (
    <>
      <div className="seg year-seg">
        <button type="button" className={year === 'all' ? 'on' : ''} onClick={() => setYear('all')}>전체</button>
        {d.years.map((y) => (
          <button type="button" key={y} className={year === y ? 'on' : ''} onClick={() => setYear(y)}>{y}년</button>
        ))}
      </div>

      <Stats>
        <Stat label="총 청구" sub={period}><Won v={total.due} /></Stat>
        <Stat label="총 입금" bar={rate} sub={`${rate}% 수납`}><Won v={total.paid} /></Stat>
        <Stat label="안 들어온 돈" tone={total.owed ? 'neg' : ''} sub={owedTenants ? `임차인 ${owedTenants}명` : '미수 없음'}><Won v={total.owed} /></Stat>
      </Stats>

      <Tabs value={by} onChange={setBy} items={[['month', '달별', d.months.length], ['tenant', '임차인별', d.tenants.length]]} />
      <div className="section scroll-x">
        {by === 'month' ? (
          d.months.length === 0 ? <Empty>이 기간에 수납 기록이 없습니다</Empty> : (
            <table className="pay-table">
              <thead><tr><th>달</th><th>계약</th><th className="r">청구</th><th className="r">입금</th><th className="r">안 들어온 돈</th></tr></thead>
              <tbody>
                {d.months.map((x) => (
                  <tr key={x.month}>
                    <td><button type="button" className="month-link" onClick={() => onPickMonth(x.month)}>{ymLabel(x.month)}</button></td>
                    <td className="muted nowrap">{x.count}건{x.unpaid > 0 && <span className="neg"> · 미납 {x.unpaid}</span>}</td>
                    <td className="r"><Won v={x.due} /></td>
                    <td className="r">
                      <div className="pay-amt">
                        <Won v={x.paid} />
                        <div className={'mini-bar' + (x.paid < x.due ? ' part' : '')}><div style={{ width: pct(x.paid, x.due) + '%' }} /></div>
                      </div>
                    </td>
                    <td className={'r' + (x.owed ? ' neg' : ' muted')}>{x.owed ? <Won v={x.owed} /> : '–'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td>합계</td><td></td><td className="r"><Won v={total.due} /></td><td className="r"><Won v={total.paid} /></td><td className={"r" + (total.owed ? " neg" : "")}><Won v={total.owed} /></td></tr>
              </tfoot>
            </table>
          )
        ) : (
          d.tenants.length === 0 ? <Empty>이 기간에 수납 기록이 없습니다</Empty> : (
            <table className="pay-table">
              <thead><tr><th>임차인</th><th>기간</th><th className="r">청구</th><th className="r">입금</th><th className="r">안 들어온 돈</th></tr></thead>
              <tbody>
                {d.tenants.map((t) => (
                  <tr key={t.contract_id}>
                    <td>
                      <Link className="strong" to={`/contracts/${t.contract_id}`}>{tenantLabel(t)}</Link>
                      <span className="sub">{t.building_name} {t.unit_name}{t.status === 'ended' ? ' · 종료' : ''}</span>
                    </td>
                    <td className="muted nowrap">{t.months}개월</td>
                    <td className="r"><Won v={t.due} /></td>
                    <td className="r"><Won v={t.paid} /></td>
                    <td className={'r' + (t.owed ? ' neg' : ' muted')}>
                      {t.owed ? <Won v={t.owed} /> : '–'}
                      {t.unpaid_months.length > 0 && (
                        <span className="sub">{t.unpaid_months.slice(-4).map((m) => `${Number(m.slice(5))}월`).join(', ')}{t.unpaid_months.length > 4 ? ` 외 ${t.unpaid_months.length - 4}` : ''}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td>합계</td><td></td><td className="r"><Won v={total.due} /></td><td className="r"><Won v={total.paid} /></td><td className={"r" + (total.owed ? " neg" : "")}><Won v={total.owed} /></td></tr>
              </tfoot>
            </table>
          )
        )}
        <p className="note">
          이번 달까지 합계입니다. 장부를 쓰기 시작한 {ymLabel(d.track_from)} 이전은 은행 엑셀·직접 입력으로 기록된 것만 셉니다.
          달 이름을 누르면 그 달 수납으로 갑니다.
        </p>
      </div>
    </>
  );
}

export default function Payments() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'total' ? 'total' : 'month';
  const [year, setYear] = useState('all');
  const setView = (v) => setParams(v === 'total' ? { view: 'total' } : {}, { replace: true });
  const [month, setMonth] = useState(params.get('month') || monthStr());
  const [rows, reload] = useFetch(`/payments?month=${month}`);
  const [filter, setFilter] = useState('all');
  const [importOpen, setImportOpen] = useState(false);
  const [manual, setManual] = useState(null); // {preset?}
  const [editing, setEditing] = useState(null);
  const [summaryKey, setSummaryKey] = useState(0); // 엑셀 가져온 뒤 전체 합계 다시 읽기
  const [txs, reloadTx] = useFetch(`/bank/transactions?month=${month}`);
  async function undoTx(t) {
    if (!confirm(`${t.tx_date} ${won(t.amount)} 입금 기록을 취소할까요? 수납액에서도 빠집니다.`)) return;
    await api.del(`/bank/transactions/${t.id}`);
    reload();
    reloadTx();
  }

  const list = rows || [];
  const due = list.reduce((s, r) => s + r.amount_due, 0);
  const paid = list.reduce((s, r) => s + r.amount_paid, 0);
  const owed = list.reduce((s, r) => s + Math.max(0, r.amount_due - r.amount_paid), 0);
  const unpaid = list.filter((r) => r.amount_paid < r.amount_due);
  const lateCount = unpaid.filter((r) => dueState(r, month) === 'late').length;
  const shown = filter === 'unpaid' ? unpaid : list;
  const rate = due ? Math.round((paid / due) * 100) : 0;
  const m = Number(month.split('-')[1]);

  return (
    <div className="page">
      <PageHead title="월세 수납" sub="매달 할 일">
        <div className="seg">
          <button type="button" className={view === 'month' ? 'on' : ''} onClick={() => setView('month')}>월별</button>
          <button type="button" className={view === 'total' ? 'on' : ''} onClick={() => setView('total')}>전체 기간</button>
        </div>
        {view === 'month' && <MonthPicker value={month} onChange={setMonth} />}
        <button className="btn primary" onClick={() => setImportOpen(true)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
          은행 입금내역 가져오기
        </button>
      </PageHead>

      {view === 'total' ? (
        <PaymentSummary key={summaryKey} year={year} setYear={setYear} onPickMonth={(m) => { setMonth(m); setView('month'); }} />
      ) : (<>
      <Stats>
        <Stat label={`${m}월 청구`}><Won v={due} /></Stat>
        <Stat label="입금" bar={rate} sub={`${rate}% 수납`}><Won v={paid} /></Stat>
        <Stat label="아직 안 들어온 돈" tone={lateCount ? 'neg' : ''} sub={`납부일 지난 것 ${lateCount}건 · 예정 ${unpaid.length - lateCount}건`}><Won v={owed} /></Stat>
      </Stats>

      <Tabs value={filter} onChange={setFilter} items={[['all', '전체', list.length], ['unpaid', '안 들어온 것', unpaid.length]]} />
      <div className="section scroll-x">
        {!rows ? null : shown.length === 0 ? (
          <Empty>{list.length ? `${m}월 미납이 없습니다` : '이 달에 해당하는 계약이 없습니다'}</Empty>
        ) : (
          <table className="pay-table">
            <thead>
              <tr><th>임차인</th><th>납부일</th><th>상태</th><th className="r">청구</th><th className="r">받은 금액</th><th></th></tr>
            </thead>
            <tbody>
              {shown.map((r) => <Row key={r.contract_id} r={r} month={month} onSaved={() => { reload(); reloadTx(); }} onManual={(x) => setManual({ preset: x })} onEdit={setEditing} />)}
            </tbody>
          </table>
        )}
        <p className="note">청구액은 계약의 월세 + 관리비입니다. 이번 달만 다르면 "수정"에서 바꾸세요.</p>
      </div>

      {txs?.length > 0 && (
        <Section title={`${m}월분 입금 기록`} count={txs.length}>
          <table>
            <thead><tr><th>임차인</th><th>입금일</th><th>방법</th><th>내용</th><th className="r">금액</th><th></th></tr></thead>
            <tbody>
              {txs.map((t) => (
                <tr key={t.id}>
                  <td><span className="strong">{t.biz_name || t.tenant_name}</span><span className="sub">{t.building_name} {t.unit_name}</span></td>
                  <td className="nowrap">{dot(t.tx_date)}</td>
                  <td>{t.bank === '직접 입력' ? <span className="tag">직접 입력</span> : <span className="muted">{t.bank || '은행'}</span>}</td>
                  <td className="muted">{t.description}</td>
                  <td className="r"><Won v={t.amount} /></td>
                  <td className="act"><RowMenu items={[['이 입금 취소', () => undoTx(t), { danger: true }]]} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
      </>)}

      {editing && (
        <PayEdit r={editing} month={month} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); reloadTx(); }} />
      )}
      {manual && (
        <ManualPayment
          month={month}
          preset={manual.preset}
          onClose={() => setManual(null)}
          onSaved={() => { setManual(null); reload(); reloadTx(); }}
        />
      )}
      {importOpen && (
        <BankImport onClose={() => setImportOpen(false)} onDone={() => { setImportOpen(false); reload(); reloadTx(); setSummaryKey((k) => k + 1); }} />
      )}
    </div>
  );
}
