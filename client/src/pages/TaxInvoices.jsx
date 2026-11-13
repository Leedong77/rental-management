import React, { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useFetch, PageHead, Section, Stats, Stat, Empty, Modal, MoneyInput, MonthPicker, DateInput, FormActions, Won, RowMenu } from '../ui.jsx';
import { api, monthStr, todayStr } from '../api.js';
import { tenantLabel } from '../lease.jsx';
import HometaxImport from '../components/HometaxImport.jsx';

const dot = (s) => (s || '').replaceAll('-', '.');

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
    <Modal
      title={row.issued ? '발행 기록 수정' : '발행 기록'}
      sub={`${tenantLabel(row)} · ${row.building_name} ${row.unit_name}`}
      onClose={onClose}
    >
      <form className="form" onSubmit={save}>
        <div className="callout">
          {row.biz_no ? `사업자번호 ${row.biz_no}` : '사업자번호 없음'} · {row.email || '이메일 없음'}
        </div>
        <div className="form-grid">
          <label className="field"><span className="field-label">작성일자</span><DateInput required value={v.issue_date} onChange={(x) => set('issue_date', x)} /></label>
          <label className="field"><span className="field-label">승인번호</span><input value={v.approval_no} placeholder="선택" onChange={(e) => set('approval_no', e.target.value)} /></label>
          <label className="field"><span className="field-label">공급가액</span><MoneyInput value={v.supply_amount} onChange={(x) => set('supply_amount', x)} /></label>
          <label className="field"><span className="field-label">세액</span><MoneyInput value={v.vat_amount} onChange={(x) => set('vat_amount', x)} /></label>
          <label className="field full">
            <span className="field-label">
              홈택스에서 받은 PDF{' '}
              {row.document_id && <a className="muted" href={`/api/documents/${row.document_id}/download?inline=1`} target="_blank" rel="noreferrer">· 지금 파일 보기</a>}
            </span>
            <input ref={fileRef} type="file" accept=".pdf,image/*" />
          </label>
          <label className="field full"><span className="field-label">메모</span><input value={v.memo} onChange={(e) => set('memo', e.target.value)} /></label>
        </div>
        <FormActions onCancel={onClose} />
      </form>
    </Modal>
  );
}

const fmtBiz = (d) => (d && d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : d || '–');

/** 홈택스 엑셀에서 가져온 원본 그대로 (그 달 작성분) */
function HometaxRecords({ month, records, summary, onRelink, onChange }) {
  const [leases] = useFetch('/leases');
  const m = Number(month.split('-')[1]);
  const list = records || [];
  const unlinked = list.filter((r) => !r.contract_id).length;
  async function link(r, contractId) {
    if (!contractId) return;
    await api.post(`/hometax-records/${r.id}/link`, { contract_id: contractId });
    onChange();
  }
  return (
    <Section
      title={`홈택스 발급 내역 · ${m}월 작성분`}
      count={list.length}
      actions={
        <>
          {summary?.total > 0 && (
            <span className="muted small">
              전체 보관 {summary.total}건{summary.first && ` (${summary.first.replace('-', '.')}–${summary.last.replace('-', '.')})`}
              {summary.unlinked > 0 && ` · 연결 안 됨 ${summary.unlinked}건`}
            </span>
          )}
          {summary?.unlinked > 0 && <button className="btn sm" onClick={onRelink}>다시 연결</button>}
        </>
      }
    >
      {list.length === 0 ? (
        <div className="empty">이 달에 가져온 홈택스 내역이 없습니다</div>
      ) : (
        <div className="scroll-x">
          <table className="ledger">
            <thead>
              <tr>
                <th>공급받는자</th><th>작성일자</th><th>승인번호</th><th>연결된 계약</th>
                <th className="r">공급가액</th><th className="r">세액</th><th className="r">합계</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <td>
                    <span className="strong">{r.buyer_name || '–'}</span>
                    <span className="sub">{fmtBiz(r.buyer_biz_no)}{/수정/.test(r.kind || '') && <span className="warn-text"> · 수정 계산서</span>}</span>
                  </td>
                  <td className="nowrap">{dot(r.issue_date)}</td>
                  <td className="nowrap mono">{r.approval_no}</td>
                  <td>
                    {r.contract_id ? (
                      <Link className="strong" to={`/contracts/${r.contract_id}`}>{r.biz_name || r.tenant_name}<span className="sub">{r.building_name} {r.unit_name}</span></Link>
                    ) : (
                      <select className="warn" value="" onChange={(e) => link(r, e.target.value)} style={{ minWidth: 180 }}>
                        <option value="">연결 안 됨 — 계약 선택</option>
                        {(leases?.contracts || []).map((c) => (
                          <option key={c.id} value={c.id}>{c.biz_name || c.tenant_name} · {c.building_name} {c.unit_name}</option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td className="r"><Won v={r.supply} /></td>
                  <td className="r"><Won v={r.vat} /></td>
                  <td className="r strong"><Won v={r.total} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={4}>합계 {list.length}건{unlinked > 0 && <span className="muted"> · 연결 안 됨 {unlinked}건</span>}</td>
                <td className="r"><Won v={list.reduce((s, r) => s + r.supply, 0)} /></td>
                <td className="r"><Won v={list.reduce((s, r) => s + r.vat, 0)} /></td>
                <td className="r"><Won v={list.reduce((s, r) => s + r.total, 0)} /></td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Section>
  );
}

// 그 달 말일 (세금계산서는 매달 말일에 발행)
export const lastDay = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
};

export default function TaxInvoices() {
  const [params] = useSearchParams();
  const [month, setMonth] = useState(params.get('month') || monthStr());
  const [rows, reload] = useFetch(`/tax-invoices?month=${month}`);
  const [records, reloadRecords] = useFetch(`/hometax-records?month=${month}`);
  const [summary, reloadSummary] = useFetch('/hometax-records/summary');
  const [checked, setChecked] = useState(new Set());
  const [bulkDate, setBulkDate] = useState(lastDay(params.get('month') || monthStr()));
  const [edit, setEdit] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const m = Number(month.split('-')[1]);

  const pending = (rows || []).filter((r) => !r.issued);
  const issued = (rows || []).filter((r) => r.issued);
  const sum = (arr) => arr.reduce((s, r) => s + r.supply_amount + r.vat_amount, 0);

  function toggle(id) {
    const n = new Set(checked);
    n.has(id) ? n.delete(id) : n.add(id);
    setChecked(n);
  }
  function changeMonth(mm) {
    setMonth(mm);
    setChecked(new Set());
    setBulkDate(lastDay(mm));
  }
  const reloadAll = () => { reload(); reloadRecords(); reloadSummary(); };
  async function relink() {
    const r = await api.post('/hometax-records/relink', {});
    alert(r.linked ? `${r.linked}건을 새로 연결했습니다.` : `연결할 수 있는 건이 없습니다. (연결 안 된 원본 ${r.checked}건)\n임차인 정보에 사업자등록번호를 넣었는지 확인하세요.`);
    reloadAll();
  }
  async function bulkIssue() {
    if (!checked.size) return;
    if (!confirm(`${checked.size}건을 작성일자 ${bulkDate}로 "발행 완료" 처리할까요?\n홈택스에서 실제 발행을 마친 뒤에 눌러주세요.`)) return;
    await api.post('/tax-invoices/bulk', { month, issue_date: bulkDate, contract_ids: [...checked] });
    setChecked(new Set());
    reload();
  }
  async function cancel(r) {
    if (!confirm(`${tenantLabel(r)} ${m}월 발행 기록을 지울까요? 첨부 PDF는 서류함에 남습니다.`)) return;
    await api.del(`/tax-invoices/${r.invoice_id}`);
    reload();
  }

  return (
    <div className="page">
      <PageHead title="세금계산서" sub="매달 할 일">
        <MonthPicker value={month} onChange={changeMonth} />
        <button className="btn primary" onClick={() => setImportOpen(true)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
          홈택스 엑셀 가져오기
        </button>
        <a className="btn" href="https://www.hometax.go.kr" target="_blank" rel="noreferrer">
          홈택스
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17 17 7M9 7h8v8" /></svg>
        </a>
      </PageHead>

      <Stats>
        <Stat label={`${m}월 발행 대상`}>{rows?.length ?? 0}<span className="unit">건</span></Stat>
        <Stat label="발행 완료">{issued.length}<span className="unit">건</span></Stat>
        <Stat label="남은 것" tone={pending.length ? 'neg' : ''}>{pending.length}<span className="unit">건</span></Stat>
        <Stat label="발행일 (말일)">{m}<span className="unit">월</span> {Number(lastDay(month).slice(8))}<span className="unit">일</span></Stat>
      </Stats>

      <Section
        title="발행할 것"
        count={pending.length}
        actions={pending.length > 0 && (
          <>
            <span className="muted small">작성일자</span>
            <DateInput compact required value={bulkDate} onChange={setBulkDate} />
            <button className="btn primary sm" disabled={!checked.size} onClick={bulkIssue}>
              {checked.size ? `${checked.size}건 발행 완료로` : '선택해서 발행 완료로'}
            </button>
          </>
        )}
      >
        {!rows ? null : pending.length === 0 ? (
          <Empty>{rows.length ? `${m}월 세금계산서를 모두 발행했습니다` : '이 달에 발행할 대상이 없습니다'}</Empty>
        ) : (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th className="c"><input type="checkbox" checked={checked.size === pending.length} onChange={(e) => setChecked(new Set(e.target.checked ? pending.map((r) => r.contract_id) : []))} /></th>
                  <th>공급받는자</th><th>사업자번호</th><th>이메일</th>
                  <th className="r">공급가액</th><th className="r">세액</th><th className="r">합계</th><th></th>
                </tr>
              </thead>
              <tbody>
                {pending.map((r) => (
                  <tr key={r.contract_id} className="clickable" onClick={() => toggle(r.contract_id)}>
                    <td className="c"><input type="checkbox" checked={checked.has(r.contract_id)} onChange={() => toggle(r.contract_id)} onClick={(e) => e.stopPropagation()} /></td>
                    <td>
                      <Link className="strong" to={`/contracts/${r.contract_id}`} onClick={(e) => e.stopPropagation()}>{tenantLabel(r)}</Link>
                      {r.missing.length > 0
                        ? <span className="sub warn-text">{r.missing.join(', ')} 없음</span>
                        : <span className="sub">{r.building_name} {r.unit_name}</span>}
                    </td>
                    <td className="nowrap">{r.biz_no || <span className="muted">–</span>}</td>
                    <td className="muted">{r.email || '–'}</td>
                    <td className="r"><Won v={r.supply_amount} /></td>
                    <td className="r"><Won v={r.vat_amount} /></td>
                    <td className="r strong"><Won v={r.supply_amount + r.vat_amount} /></td>
                    <td className="act" onClick={(e) => e.stopPropagation()}><RowMenu items={[['발행 내용 직접 입력', () => setEdit(r)]]} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="발행 완료" count={issued.length}>
        {issued.length === 0 ? (
          <Empty>아직 발행 기록이 없습니다</Empty>
        ) : (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>공급받는자</th><th>작성일자</th><th>승인번호</th>
                  <th className="r">공급가액</th><th className="r">세액</th><th className="r">합계</th><th></th>
                </tr>
              </thead>
              <tbody>
                {issued.map((r) => (
                  <tr key={r.contract_id}>
                    <td>
                      <Link className="strong" to={`/contracts/${r.contract_id}`}>{tenantLabel(r)}</Link>
                      {r.corrections > 0
                        ? <span className="sub warn-text">수정 계산서 있음 · 다시 발행했는지 확인</span>
                        : <span className="sub">{r.building_name} {r.unit_name}</span>}
                    </td>
                    <td className="nowrap">{dot(r.issue_date)}</td>
                    <td className="mono">{r.approval_no || <span className="muted">–</span>}</td>
                    <td className="r"><Won v={r.supply_amount} /></td>
                    <td className="r"><Won v={r.vat_amount} /></td>
                    <td className="r strong"><Won v={r.supply_amount + r.vat_amount} /></td>
                    <td className="act">
                      {r.document_id
                        ? <a className="btn sm" href={`/api/documents/${r.document_id}/download`}>PDF 받기</a>
                        : <button className="btn sm ghost" onClick={() => setEdit(r)}>PDF 첨부</button>}
                      <RowMenu items={[
                        ['수정', () => setEdit(r)],
                        ['발행 기록 취소', () => cancel(r), { danger: true }],
                      ]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="note">홈택스에서 발행 → 홈택스 발급목록 엑셀을 "홈택스 엑셀 가져오기"로 올리면 자동으로 발행 완료가 됩니다. 직접 체크해도 됩니다. 입금 여부와 상관없이 계약 중인 모든 대상이 나옵니다.</p>
      </Section>

      <HometaxRecords
        month={month}
        records={records}
        summary={summary}
        onRelink={relink}
        onChange={reloadAll}
      />

      {importOpen && <HometaxImport onClose={() => setImportOpen(false)} onDone={() => { setImportOpen(false); reloadAll(); }} />}
      {edit && <IssueModal row={edit} month={month} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}
