import React, { useRef, useState } from 'react';
import { api, won } from '../api.js';
import { Modal, Badge, Tabs, Won, MonthInput } from '../ui.jsx';

const STATUS = {
  new: ['green', '새로 기록'],
  update: ['green', '발행 체크됨 → 승인번호 채움'],
  duplicate: ['gray', '이미 가져옴'],
  modified: ['amber', '수정 계산서 · 원본만 보관'],
  conflict: ['amber', '확인 필요'],
  ambiguous: ['amber', '계약 선택 필요'],
  unmatched: ['red', '임차인 못 찾음'],
};
const dot = (s) => (s || '').replaceAll('-', '.');
const fmtBiz = (d) => (d && d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : d);

export default function HometaxImport({ onClose, onDone }) {
  const fileRef = useRef();
  const [data, setData] = useState(null);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [tab, setTab] = useState('todo');

  async function parse(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return;
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    setBusy(true);
    try {
      const d = await api.post('/tax-invoices/parse', fd);
      setData(d);
      setRows(d.rows.map((r) => ({ ...r, use: ['new', 'update'].includes(r.status) })));
    } finally {
      setBusy(false);
    }
  }
  const upd = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function doImport() {
    if (!rows.length) return;
    // 전부 보내면 서버가 원본 보관은 빠짐없이, 계산서 연결은 체크한 것만 처리
    const res = await api.post('/tax-invoices/import', { rows });
    alert(
      `${res.imported}건을 발행 완료로 기록했습니다.` +
        (res.archived ? `\n원본 ${res.archived}건을 홈택스 내역에 보관했습니다.` : '') +
        (res.skipped?.length ? `\n${res.skipped.length}건은 같은 달에 이미 다른 승인번호가 있어서 건너뛰었습니다.` : '')
    );
    onDone();
  }

  const cmap = Object.fromEntries((data?.contracts || []).map((c) => [c.contract_id, c]));
  const count = (f) => rows.filter(f).length;
  const isTodo = (r) => r.status !== 'duplicate';
  const shown = rows.map((r, i) => ({ r, i })).filter(({ r }) => (tab === 'todo' ? isTodo(r) : tab === 'dup' ? !isTodo(r) : true));
  const selCount = count((r) => r.use && r.contract_id && r.status !== 'duplicate');

  return (
    <Modal title="홈택스 발급 목록 가져오기" sub="엑셀을 올리면 임차인과 달을 찾아 발행 완료로 기록합니다" onClose={onClose} xl>
      {!data ? (
        <div>
          <ol className="steps">
            <li>홈택스 → 전자세금계산서 → 목록조회 → <b>발급목록조회</b>(매출)에서 기간을 고르고 조회</li>
            <li>목록 위의 <b>엑셀 내려받기</b>로 파일 저장</li>
            <li>저장한 파일을 아래에 올리기. <b>지난 몇 년 치 파일도 여러 개 한꺼번에</b> 올려도 돼요</li>
            <li>공급받는자 사업자번호로 임차인을, 작성일자로 달을 찾아요. 같은 승인번호는 한 번만 들어가요</li>
            <li>임차인을 못 찾은 것도 원본은 모두 보관돼요. 나중에 임차인을 등록하고 "다시 연결"하면 돼요</li>
          </ol>
          <div
            className={'dropzone' + (drag ? ' drag' : '')}
            onClick={() => fileRef.current.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); parse(e.dataTransfer.files); }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
            <span><b>{busy ? '읽는 중…' : '홈택스 엑셀을 끌어다 놓거나 눌러서 선택'}</b><small>여러 파일 한 번에 가능 · .xls, .xlsx, .csv</small></span>
            <input ref={fileRef} type="file" multiple accept=".xls,.xlsx,.csv" hidden onChange={(e) => { parse(e.target.files); e.target.value = ''; }} />
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div className="import-summary">
            <span>파일 <b>{data.files}</b>개에서 <b>{rows.length}</b>건 읽음</span>
            <span><b className="pos">{count((r) => ['new', 'update'].includes(r.status))}</b>건 자동 연결</span>
            <span><b>{count((r) => r.status === 'duplicate')}</b>건 이미 가져옴</span>
            {count((r) => ['unmatched', 'ambiguous', 'conflict'].includes(r.status)) > 0 && (
              <span><b className="neg">{count((r) => ['unmatched', 'ambiguous', 'conflict'].includes(r.status))}</b>건 확인 필요</span>
            )}
            <button className="link-btn" style={{ marginLeft: 'auto' }} onClick={() => setData(null)}>다른 파일</button>
          </div>
          {data.errors?.length > 0 && <div className="callout warn">{data.errors.map((e) => <div key={e}>{e}</div>)}</div>}
          <Tabs
            value={tab}
            onChange={setTab}
            items={[['todo', '가져올 것', count(isTodo)], ['dup', '이미 가져옴', count((r) => !isTodo(r))], ['all', '전체', rows.length]]}
          />
          <div className="scroll-box">
            <table>
              <thead>
                <tr><th className="c"></th><th>작성일자</th><th>공급받는자</th><th>연결할 계약</th><th>귀속 월</th><th className="r">합계</th></tr>
              </thead>
              <tbody>
                {shown.map(({ r, i }) => {
                  const [tone, label] = STATUS[r.status];
                  const dup = r.status === 'duplicate';
                  return (
                    <tr key={r.approval_no} className={dup ? 'dim' : ''}>
                      <td className="c">
                        <input type="checkbox" checked={!!r.use && !dup} disabled={dup || !r.contract_id || r.status === 'modified'} onChange={(e) => upd(i, { use: e.target.checked })} />
                      </td>
                      <td className="nowrap">{dot(r.issue_date)}<span className="sub">{r.approval_no.slice(-8)}</span></td>
                      <td>
                        <span className="strong">{r.buyer_name || '–'}</span>
                        <span className="sub">{fmtBiz(r.buyer_biz_no)}</span>
                      </td>
                      <td>
                        <select
                          value={r.contract_id || ''}
                          disabled={dup}
                          className={!r.contract_id ? 'warn' : ''}
                          onChange={(e) => upd(i, { contract_id: Number(e.target.value) || null, use: !!e.target.value })}
                        >
                          <option value="">— 선택 —</option>
                          {data.contracts.map((c) => (
                            <option key={c.contract_id} value={c.contract_id}>
                              {c.biz_name || c.tenant_name} · {c.building_name} {c.unit_name}{c.status !== 'active' ? ' (종료)' : ''}
                            </option>
                          ))}
                        </select>
                        <div style={{ marginTop: 4 }}><Badge tone={tone}>{label}</Badge></div>
                        {r.warnings.map((w) => <div key={w} className="warn-text">{w}</div>)}
                        {r.status === 'unmatched' && r.buyer_biz_no && (
                          <div className="muted small">임차인 정보에 사업자번호 {fmtBiz(r.buyer_biz_no)}를 넣어두면 다음부터 자동으로 찾아요</div>
                        )}
                      </td>
                      <td>{dup ? <span className="muted nowrap">{r.month.replace('-', '.')}</span> : <MonthInput value={r.month} onChange={(x) => upd(i, { month: x })} />}</td>
                      <td className="r strong"><Won v={r.total} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="form-actions">
            <button className="btn ghost" onClick={onClose}>닫기</button>
            <span className="muted small" style={{ marginRight: 'auto' }}>체크 안 한 것도 원본은 보관됩니다</span>
            <button className="btn primary" disabled={!rows.length} onClick={doImport}>
              {selCount ? `${selCount}건 발행 완료로 기록` : '원본만 보관'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
