import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useFetch, PageHead, Section, Stats, Stat, Tabs, Empty, Badge, MoneyInput, MonthPicker, DateInput, Won } from '../ui.jsx';
import { api, won, monthStr, todayStr } from '../api.js';
import { tenantLabel } from '../lease.jsx';
import BankImport from '../components/BankImport.jsx';

const dot = (s) => (s || '').replaceAll('-', '.');

// 납부일이 아직 안 왔으면 "예정", 지났으면 "미납"
function dueState(r, month) {
  const t = todayStr();
  const [y, m] = month.split('-').map(Number);
  const day = String(Math.min(r.pay_day || 1, new Date(y, m, 0).getDate())).padStart(2, '0');
  return `${month}-${day}` > t ? 'plan' : 'late';
}

function Row({ r, month, onSaved }) {
  const [edit, setEdit] = useState(null);
  const paid = r.amount_paid >= r.amount_due && r.amount_due > 0;
  const late = dueState(r, month) === 'late';
  const status = paid ? <Badge tone="green">완납</Badge>
    : r.amount_paid > 0 ? <Badge tone="amber">일부 입금</Badge>
    : late ? <Badge tone="red">미납</Badge> : <Badge>예정</Badge>;

  async function save(data) {
    await api.put('/payments', { contract_id: r.contract_id, month, ...data });
    setEdit(null);
    onSaved();
  }
  const quickPay = () => save({ amount_due: r.amount_due, amount_paid: r.amount_due, paid_date: todayStr(), memo: r.memo });
  const unpay = () => save({ amount_due: r.amount_due, amount_paid: 0, paid_date: null, memo: r.memo });
  const who = (
    <td>
      <Link className="strong" to={`/contracts/${r.contract_id}`}>{tenantLabel(r)}</Link>
      <span className="sub">{r.building_name} {r.unit_name}</span>
    </td>
  );

  if (edit) {
    return (
      <tr className="editing">
        {who}
        <td className="nowrap">{r.pay_day}일</td>
        <td><MoneyInput value={edit.amount_due} onChange={(x) => setEdit({ ...edit, amount_due: x })} /></td>
        <td><MoneyInput value={edit.amount_paid} onChange={(x) => setEdit({ ...edit, amount_paid: x })} /></td>
        <td><DateInput compact value={edit.paid_date || ''} onChange={(x) => setEdit({ ...edit, paid_date: x })} /></td>
        <td><input value={edit.memo || ''} placeholder="메모" onChange={(e) => setEdit({ ...edit, memo: e.target.value })} /></td>
        <td className="r nowrap" colSpan={2}>
          <button className="btn sm primary" onClick={() => save(edit)}>저장</button>{' '}
          <button className="btn sm ghost" onClick={() => setEdit(null)}>취소</button>
        </td>
      </tr>
    );
  }
  return (
    <tr>
      {who}
      <td className="nowrap">{r.pay_day}일</td>
      <td className="r"><Won v={r.amount_due} /></td>
      <td className="r">{r.amount_paid ? <Won v={r.amount_paid} /> : <span className="muted">–</span>}</td>
      <td className="nowrap muted">{dot(r.paid_date)}</td>
      <td className="muted small">{r.memo}</td>
      <td>{status}</td>
      <td className="r nowrap">
        {paid ? (
          <button className="link-btn" onClick={unpay}>되돌리기</button>
        ) : (
          <button className="btn sm" onClick={quickPay}>완납 처리</button>
        )}
        <button className="link-btn" style={{ marginLeft: 12 }} onClick={() => setEdit({ amount_due: r.amount_due, amount_paid: r.amount_paid, paid_date: r.paid_date || todayStr(), memo: r.memo })}>
          수정
        </button>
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
          <table>
            <thead>
              <tr><th>임차인</th><th>납부일</th><th className="r">청구</th><th className="r">입금</th><th>입금일</th><th>메모</th><th>상태</th><th></th></tr>
            </thead>
            <tbody>
              {shown.map((r) => <Row key={r.contract_id} r={r} month={month} onSaved={() => { reload(); }} />)}
            </tbody>
          </table>
        )}
        <p className="note">청구액은 계약의 월세 + 관리비입니다. 이번 달만 다르면 "수정"에서 바꾸세요.</p>
      </div>

      {txs?.length > 0 && (
        <Section title={`${m}월 은행에서 가져온 입금`} count={txs.length}>
          <table>
            <thead><tr><th>입금일</th><th>은행</th><th>통장 내용</th><th>연결된 호실</th><th className="r">금액</th><th></th></tr></thead>
            <tbody>
              {txs.map((t) => (
                <tr key={t.id}>
                  <td className="nowrap">{dot(t.tx_date)}</td>
                  <td className="muted">{t.bank}</td>
                  <td className="muted">{t.description}</td>
                  <td className="nowrap">{t.building_name} {t.unit_name} <span className="muted">· {t.tenant_name}</span></td>
                  <td className="r"><Won v={t.amount} /></td>
                  <td className="row-actions"><button className="link-btn danger" onClick={() => undoTx(t)}>취소</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {importOpen && (
        <BankImport onClose={() => setImportOpen(false)} onDone={() => { setImportOpen(false); reload(); reloadTx(); }} />
      )}
    </div>
  );
}
