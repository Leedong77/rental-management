import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useFetch, PageHead, Empty, Badge, MoneyInput } from '../ui.jsx';
import { api, won, monthStr, addMonths, todayStr } from '../api.js';
import BankImport from '../components/BankImport.jsx';

function Row({ r, month, onSaved }) {
  const [edit, setEdit] = useState(null);
  const paid = r.amount_paid >= r.amount_due && r.amount_due > 0;
  const status = paid ? <Badge tone="green">완납</Badge> : r.amount_paid > 0 ? <Badge tone="amber">일부</Badge> : <Badge tone="red">미납</Badge>;

  async function save(data) {
    await api.put('/payments', { contract_id: r.contract_id, month, ...data });
    setEdit(null);
    onSaved();
  }
  const quickPay = () => save({ amount_due: r.amount_due, amount_paid: r.amount_due, paid_date: todayStr(), memo: r.memo });
  const unpay = () => save({ amount_due: r.amount_due, amount_paid: 0, paid_date: null, memo: r.memo });

  if (edit) {
    return (
      <tr className="editing">
        <td>{r.building_name} {r.unit_name}</td>
        <td>{r.tenant_name}</td>
        <td>{r.pay_day}일</td>
        <td><MoneyInput value={edit.amount_due} onChange={(x) => setEdit({ ...edit, amount_due: x })} /></td>
        <td><MoneyInput value={edit.amount_paid} onChange={(x) => setEdit({ ...edit, amount_paid: x })} /></td>
        <td><input type="date" value={edit.paid_date || ''} onChange={(e) => setEdit({ ...edit, paid_date: e.target.value })} /></td>
        <td><input value={edit.memo || ''} placeholder="메모" onChange={(e) => setEdit({ ...edit, memo: e.target.value })} /></td>
        <td></td>
        <td className="r nowrap">
          <button className="btn sm primary" onClick={() => save(edit)}>저장</button>
          <button className="btn sm ghost" onClick={() => setEdit(null)}>취소</button>
        </td>
      </tr>
    );
  }
  return (
    <tr>
      <td><Link to={`/contracts/${r.contract_id}`}>{r.building_name} {r.unit_name}</Link></td>
      <td>{r.tenant_name}<div className="muted small">{r.tenant_phone}</div></td>
      <td>{r.pay_day}일</td>
      <td className="r">{won(r.amount_due)}</td>
      <td className="r">{won(r.amount_paid)}</td>
      <td>{r.paid_date}</td>
      <td className="muted small">{r.memo}</td>
      <td>{status}</td>
      <td className="r nowrap">
        {paid ? (
          <button className="btn sm ghost" onClick={unpay}>취소</button>
        ) : (
          <button className="btn sm primary" onClick={quickPay}>완납 처리</button>
        )}
        <button className="btn sm ghost" onClick={() => setEdit({ amount_due: r.amount_due, amount_paid: r.amount_paid, paid_date: r.paid_date || todayStr(), memo: r.memo })}>
          수정
        </button>
      </td>
    </tr>
  );
}

export default function Payments() {
  const [month, setMonth] = useState(monthStr());
  const [rows, reload] = useFetch(`/payments?month=${month}`);
  const [filter, setFilter] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [txs, reloadTx] = useFetch(`/bank/transactions?month=${month}`);
  async function undoTx(t) {
    if (!confirm(`${t.tx_date} ${won(t.amount)} 입금 기록을 취소할까요? 수납액에서도 빠집니다.`)) return;
    await api.del(`/bank/transactions/${t.id}`);
    reload();
    reloadTx();
  }

  const due = rows?.reduce((s, r) => s + r.amount_due, 0) || 0;
  const paid = rows?.reduce((s, r) => s + r.amount_paid, 0) || 0;
  const shown = (rows || []).filter((r) => (filter === 'unpaid' ? r.amount_paid < r.amount_due : true));
  const [y, m] = month.split('-');

  return (
    <>
      <PageHead title="월별 수납">
        <div className="month-nav">
          <button className="btn ghost" onClick={() => setMonth(addMonths(month, -1))}>‹</button>
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          <button className="btn ghost" onClick={() => setMonth(addMonths(month, 1))}>›</button>
        </div>
        <div className="seg">
          <button className={filter === '' ? 'on' : ''} onClick={() => setFilter('')}>전체</button>
          <button className={filter === 'unpaid' ? 'on' : ''} onClick={() => setFilter('unpaid')}>미납만</button>
        </div>
        <button className="btn primary" onClick={() => setImportOpen(true)}>은행 입금내역 가져오기</button>
      </PageHead>

      <div className="stats">
        <div className="stat"><div className="stat-label">{y}년 {Number(m)}월 청구</div><div className="stat-value">{won(due)}</div></div>
        <div className="stat"><div className="stat-label">입금</div><div className="stat-value">{won(paid)}</div></div>
        <div className="stat"><div className="stat-label">미수</div><div className="stat-value danger">{won(due - paid)}</div></div>
      </div>

      <section className="card">
        {!rows ? null : shown.length === 0 ? (
          <Empty>{rows.length ? '미납이 없습니다' : '이 달에 해당하는 계약이 없습니다'}</Empty>
        ) : (
          <table>
            <thead>
              <tr><th>호실</th><th>임차인</th><th>납부일</th><th className="r">청구액</th><th className="r">입금액</th><th>입금일</th><th>메모</th><th>상태</th><th></th></tr>
            </thead>
            <tbody>
              {shown.map((r) => <Row key={r.contract_id} r={r} month={month} onSaved={reload} />)}
            </tbody>
          </table>
        )}
      </section>
      <p className="muted small">청구액은 기본으로 계약의 "월세 + 관리비"이며, 수정 버튼으로 이번 달만 바꿀 수 있습니다.</p>

      {txs?.length > 0 && (
        <section className="card">
          <div className="card-head"><h2>{Number(m)}월 은행에서 가져온 입금</h2></div>
          <table>
            <thead><tr><th>입금일</th><th>은행</th><th>내용</th><th className="r">금액</th><th>호실</th><th></th></tr></thead>
            <tbody>
              {txs.map((t) => (
                <tr key={t.id}>
                  <td>{t.tx_date}</td>
                  <td>{t.bank}</td>
                  <td className="small">{t.description}</td>
                  <td className="r">{won(t.amount)}</td>
                  <td>{t.building_name} {t.unit_name} · {t.tenant_name}</td>
                  <td className="r"><button className="btn sm ghost danger" onClick={() => undoTx(t)}>취소</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {importOpen && (
        <BankImport onClose={() => setImportOpen(false)} onDone={() => { setImportOpen(false); reload(); reloadTx(); }} />
      )}
    </>
  );
}
