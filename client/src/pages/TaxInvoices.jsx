import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useFetch, PageHead, Empty, Badge, Modal, MoneyInput } from '../ui.jsx';
import { api, won, monthStr, addMonths, todayStr } from '../api.js';

function IssueModal({ row, month, onClose, onSaved }) {
  const [v, setV] = useState({
    issue_date: row.issue_date || todayStr(),
    supply_amount: row.supply_amount,
    vat_amount: row.vat_amount,
    approval_no: row.approval_no || '',
    memo: row.memo || '',
  });
  const fileRef = useRef();
  const set = (k, x) => setV((p) => ({ ...p, [k]: x }));

  async function save(e) {
    e.preventDefault();
    const inv = await api.put('/tax-invoices', { contract_id: row.contract_id, month, ...v });
    const file = fileRef.current?.files?.[0];
    if (file) {
      const fd = new FormData();
      fd.append('file', file);
      await api.post(`/tax-invoices/${inv.id}/file`, fd);
    }
    onSaved();
  }

  return (
    <Modal title={`세금계산서 ${row.issued ? '수정' : '발행 기록'} · ${row.building_name} ${row.unit_name}`} onClose={onClose}>
      <p className="muted small">
        공급받는자: {row.biz_name || row.tenant_name} {row.biz_no && `(${row.biz_no})`} · {row.email || '이메일 없음'}
      </p>
      <form className="form" onSubmit={save}>
        <div className="form-grid">
          <label><span>작성일자</span><input type="date" required value={v.issue_date} onChange={(e) => set('issue_date', e.target.value)} /></label>
          <label><span>승인번호</span><input value={v.approval_no} placeholder="홈택스 승인번호 (선택)" onChange={(e) => set('approval_no', e.target.value)} /></label>
          <label><span>공급가액</span><MoneyInput value={v.supply_amount} onChange={(x) => set('supply_amount', x)} /></label>
          <label><span>세액</span><MoneyInput value={v.vat_amount} onChange={(x) => set('vat_amount', x)} /></label>
          <label className="full">
            <span>세금계산서 PDF {row.document_id && <a href={`/api/documents/${row.document_id}/download?inline=1`} target="_blank" rel="noreferrer">(현재 파일 보기)</a>}</span>
            <input ref={fileRef} type="file" accept=".pdf,image/*" />
          </label>
          <label className="full"><span>메모</span><input value={v.memo} onChange={(e) => set('memo', e.target.value)} /></label>
        </div>
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>취소</button>
          <button className="btn primary">저장</button>
        </div>
      </form>
    </Modal>
  );
}

export default function TaxInvoices() {
  const [month, setMonth] = useState(monthStr());
  const [rows, reload] = useFetch(`/tax-invoices?month=${month}`);
  const [checked, setChecked] = useState(new Set());
  const [bulkDate, setBulkDate] = useState(todayStr());
  const [edit, setEdit] = useState(null);
  const [y, m] = month.split('-');

  const pending = (rows || []).filter((r) => !r.issued);
  const issued = (rows || []).filter((r) => r.issued);
  const sum = (arr, k) => arr.reduce((s, r) => s + r[k], 0);

  function toggle(id) {
    const n = new Set(checked);
    n.has(id) ? n.delete(id) : n.add(id);
    setChecked(n);
  }
  function changeMonth(mm) {
    setMonth(mm);
    setChecked(new Set());
  }
  async function bulkIssue() {
    if (!checked.size) return;
    if (!confirm(`${checked.size}건을 작성일자 ${bulkDate}로 "발행 완료" 처리할까요?\n(홈택스에서 실제 발행을 마친 뒤에 눌러주세요)`)) return;
    await api.post('/tax-invoices/bulk', { month, issue_date: bulkDate, contract_ids: [...checked] });
    setChecked(new Set());
    reload();
  }
  async function cancel(r) {
    if (!confirm(`${r.building_name} ${r.unit_name} ${month} 세금계산서 발행 기록을 지울까요? (첨부 PDF는 서류에 남습니다)`)) return;
    await api.del(`/tax-invoices/${r.invoice_id}`);
    reload();
  }

  return (
    <>
      <PageHead title="세금계산서">
        <div className="month-nav">
          <button className="btn ghost" onClick={() => changeMonth(addMonths(month, -1))}>‹</button>
          <input type="month" value={month} onChange={(e) => e.target.value && changeMonth(e.target.value)} />
          <button className="btn ghost" onClick={() => changeMonth(addMonths(month, 1))}>›</button>
        </div>
        <a className="btn" href="https://www.hometax.go.kr" target="_blank" rel="noreferrer">홈택스 열기 ↗</a>
      </PageHead>

      <div className="stats">
        <div className="stat"><div className="stat-label">{y}년 {Number(m)}월 발행 대상</div><div className="stat-value">{rows?.length ?? 0}건</div></div>
        <div className="stat"><div className="stat-label">발행 완료</div><div className="stat-value">{issued.length}건</div><div className="stat-sub">합계 {won(sum(issued, 'supply_amount') + sum(issued, 'vat_amount'))}</div></div>
        <div className="stat"><div className="stat-label">미발행</div><div className={'stat-value' + (pending.length ? ' danger' : '')}>{pending.length}건</div></div>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>미발행</h2>
          {pending.length > 0 && (
            <div className="actions">
              <span className="muted small">작성일자</span>
              <input type="date" value={bulkDate} onChange={(e) => setBulkDate(e.target.value)} />
              <button className="btn primary" disabled={!checked.size} onClick={bulkIssue}>선택 {checked.size}건 발행 완료 처리</button>
            </div>
          )}
        </div>
        {!rows ? null : pending.length === 0 ? (
          <Empty>{rows.length ? '이번 달 세금계산서를 모두 발행했습니다 👍' : '이 달에 발행할 대상이 없습니다'}</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th><input type="checkbox" checked={checked.size === pending.length} onChange={(e) => setChecked(new Set(e.target.checked ? pending.map((r) => r.contract_id) : []))} /></th>
                <th>호실</th><th>공급받는자</th><th>사업자번호</th><th>이메일</th>
                <th className="r">공급가액</th><th className="r">세액</th><th className="r">합계</th><th></th>
              </tr>
            </thead>
            <tbody>
              {pending.map((r) => (
                <tr key={r.contract_id}>
                  <td><input type="checkbox" checked={checked.has(r.contract_id)} onChange={() => toggle(r.contract_id)} /></td>
                  <td><Link to={`/contracts/${r.contract_id}`}>{r.building_name} {r.unit_name}</Link></td>
                  <td>{r.biz_name || r.tenant_name}<div className="muted small">{r.ceo_name}</div></td>
                  <td className="small">{r.biz_no}</td>
                  <td className="small">{r.email}</td>
                  <td className="r">{won(r.supply_amount)}</td>
                  <td className="r">{won(r.vat_amount)}</td>
                  <td className="r"><b>{won(r.supply_amount + r.vat_amount)}</b></td>
                  <td className="r nowrap">
                    {r.missing.length > 0 && <Badge tone="amber">{r.missing.join(', ')} 없음</Badge>}{' '}
                    <button className="btn sm" onClick={() => setEdit(r)}>발행 기록</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <div className="card-head"><h2>발행 완료</h2></div>
        {issued.length === 0 ? (
          <Empty>발행 기록이 없습니다</Empty>
        ) : (
          <table>
            <thead>
              <tr><th>호실</th><th>공급받는자</th><th>작성일자</th><th className="r">공급가액</th><th className="r">세액</th><th>승인번호</th><th>PDF</th><th></th></tr>
            </thead>
            <tbody>
              {issued.map((r) => (
                <tr key={r.contract_id}>
                  <td><Link to={`/contracts/${r.contract_id}`}>{r.building_name} {r.unit_name}</Link></td>
                  <td>{r.biz_name || r.tenant_name}</td>
                  <td>{r.issue_date}</td>
                  <td className="r">{won(r.supply_amount)}</td>
                  <td className="r">{won(r.vat_amount)}</td>
                  <td className="small">{r.approval_no}</td>
                  <td>
                    {r.document_id
                      ? <a href={`/api/documents/${r.document_id}/download`}>다운로드</a>
                      : <span className="muted small">없음</span>}
                  </td>
                  <td className="r nowrap">
                    <button className="btn sm ghost" onClick={() => setEdit(r)}>{r.document_id ? '수정' : 'PDF 첨부'}</button>
                    <button className="btn sm ghost danger" onClick={() => cancel(r)}>취소</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <p className="muted small">
        순서: 홈택스에서 발행 → 여기서 "발행 완료 처리" → (선택) 홈택스에서 받은 PDF를 첨부하면 달마다 자동으로 보관됩니다.
        입금 여부와 상관없이 계약기간 중인 모든 대상이 표시됩니다.
      </p>

      {edit && <IssueModal row={edit} month={month} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </>
  );
}
