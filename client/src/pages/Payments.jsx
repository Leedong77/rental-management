import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useFetch, PageHead, Section, Stats, Stat, Tabs, Empty, Badge, MoneyInput, MonthPicker, DateInput, Won, Modal, FormActions, RowMenu } from '../ui.jsx';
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
        <div className="callout">이번 달만 청구액이 다르거나, 입금 내용을 바로잡을 때 써요. 새로 받은 돈은 "입금 입력"이 편해요.</div>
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
  const unpay = () => confirm(`${tenantLabel(r)} ${Number(month.slice(5))}월 입금 기록을 0원으로 되돌릴까요?`) && save({ amount_due: r.amount_due, amount_paid: 0, paid_date: null, memo: r.memo });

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
        매월 {r.pay_day}일
        {dueHint && <small className={late ? 'neg' : ''}>{dueHint}</small>}
      </td>
      <td className="r"><Won v={r.amount_due} /></td>
      <td className="r">
        <div className="pay-amt">
          {r.amount_paid ? <Won v={r.amount_paid} /> : <span className="muted">–</span>}
          <div className={'mini-bar' + (part ? ' part' : '')}><div style={{ width: pct + '%' }} /></div>
          {(r.paid_date || r.memo) && <small>{[r.paid_date && `${dot(r.paid_date).slice(5)} 입금`, r.memo].filter(Boolean).join(' · ')}</small>}
        </div>
      </td>
      <td>
        {status}
        {part && <span className="sub" style={{ marginTop: 4 }}>남은 <Won v={left} /></span>}
      </td>
      <td className="act">
        {!paid && <button className="btn sm" onClick={() => onManual(r)}>입금 입력</button>}
        <RowMenu items={[
          !paid && ['전액 완납 처리', quickPay],
          paid && ['입금 더 넣기', () => onManual(r)],
          ['수정', () => onEdit(r)],
          r.amount_paid > 0 && ['0원으로 되돌리기', unpay, { danger: true }],
        ]} />
      </td>
    </tr>
  );
}

export default function Payments() {
  const [params] = useSearchParams();
  const [month, setMonth] = useState(params.get('month') || monthStr());
  const [rows, reload] = useFetch(`/payments?month=${month}`);
  const [filter, setFilter] = useState('all');
  const [importOpen, setImportOpen] = useState(false);
  const [manual, setManual] = useState(null); // {preset?}
  const [editing, setEditing] = useState(null);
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
        <MonthPicker value={month} onChange={setMonth} />
        <button className="btn" onClick={() => setManual({})}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
          직접 입력
        </button>
        <button className="btn primary" onClick={() => setImportOpen(true)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
          은행 입금내역 가져오기
        </button>
      </PageHead>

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
              <tr><th>임차인</th><th>납부일</th><th className="r">청구</th><th className="r">받은 금액</th><th>상태</th><th></th></tr>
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
            <thead><tr><th>입금일</th><th>방법</th><th>내용</th><th>임차인</th><th className="r">금액</th><th></th></tr></thead>
            <tbody>
              {txs.map((t) => (
                <tr key={t.id}>
                  <td className="nowrap">{dot(t.tx_date)}</td>
                  <td>{t.bank === '직접 입력' ? <span className="tag">직접 입력</span> : <span className="muted">{t.bank || '은행'}</span>}</td>
                  <td className="muted">{t.description}</td>
                  <td className="nowrap"><span className="strong">{t.biz_name || t.tenant_name}</span> <span className="muted">· {t.building_name} {t.unit_name}</span></td>
                  <td className="r"><Won v={t.amount} /></td>
                  <td className="act"><RowMenu items={[['이 입금 취소', () => undoTx(t), { danger: true }]]} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {editing && (
        <PayEdit r={editing} month={month} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />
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
        <BankImport onClose={() => setImportOpen(false)} onDone={() => { setImportOpen(false); reload(); reloadTx(); }} />
      )}
    </div>
  );
}
