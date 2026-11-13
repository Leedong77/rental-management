import React, { useRef, useState } from 'react';
import { api, won } from '../api.js';
import { Modal, Badge, MonthInput } from '../ui.jsx';

export default function BankImport({ onClose, onDone }) {
  const fileRef = useRef();
  const [bank, setBank] = useState('');
  const [data, setData] = useState(null); // {rows, contracts}
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('all');

  async function parse(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return;
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    setBusy(true);
    try {
      const d = await api.post('/bank/parse', fd);
      setData(d);
      setRows(d.rows.map((r) => ({ ...r, use: !!r.contract_id && !r.duplicate && !r.already_paid })));
    } finally {
      setBusy(false);
    }
  }
  const upd = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function doImport() {
    const sel = rows.filter((r) => r.use && r.contract_id && !r.duplicate);
    if (!sel.length) return;
    const total = sel.reduce((s, r) => s + r.amount, 0);
    if (!confirm(`${sel.length}건 (${won(total)})을 수납 처리할까요?`)) return;
    const res = await api.post('/bank/import', { bank, rows: sel });
    alert(`${res.imported}건을 수납 처리했습니다.`);
    onDone();
  }

  const cmap = Object.fromEntries((data?.contracts || []).map((c) => [c.contract_id, c]));
  const matched = rows.filter((r) => r.contract_id && !r.duplicate).length;
  const shown = rows
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => filter === 'all' || (filter === 'matched' ? r.contract_id && !r.duplicate : !r.contract_id && !r.duplicate));
  const selCount = rows.filter((r) => r.use && r.contract_id && !r.duplicate).length;

  return (
    <Modal title="은행 입금내역 가져오기" onClose={onClose} xl>
      {!data ? (
        <>
          <ol className="steps">
            <li>인터넷뱅킹에서 <b>거래내역조회</b> → 기간 선택 → <b>엑셀 저장</b></li>
            <li>저장한 파일을 올리면 입금자명과 금액으로 어느 호실 월세인지 자동으로 찾아요. <b>지난 자료 여러 개도 한꺼번에</b> 올려도 돼요</li>
            <li>확인하고 "수납 처리"를 누르면 월세 수납에 기록됩니다. 같은 거래는 두 번 들어가지 않아요</li>
          </ol>
          <label className="field" style={{ marginBottom: 12, maxWidth: 240 }}>
            <span className="field-label">은행</span>
            <select value={bank} onChange={(e) => setBank(e.target.value)}>
              <option value="">선택 안 함</option>
              {['농협', '신한', '국민', '우리', '하나', '기업', '기타'].map((b) => <option key={b}>{b}</option>)}
            </select>
          </label>
          <div
            className={'dropzone' + (busy ? ' drag' : '')}
            onClick={() => fileRef.current.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); parse(e.dataTransfer.files); }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
            <span><b>{busy ? '읽는 중…' : '거래내역 엑셀을 끌어다 놓거나 눌러서 선택'}</b><small>여러 파일 한 번에 가능 · .xls, .xlsx, .csv</small></span>
            <input ref={fileRef} type="file" multiple accept=".xls,.xlsx,.csv" hidden onChange={(e) => { parse(e.target.files); e.target.value = ''; }} />
          </div>
        </>
      ) : (
        <>
          {data.errors?.length > 0 && <div className="callout warn">{data.errors.map((e) => <div key={e}>{e}</div>)}</div>}
          <div className="actions" style={{ marginBottom: 14, justifyContent: 'space-between' }}>
            <span>파일 {data.files}개 · 입금 {rows.length}건 중 <b>{matched}건</b>을 자동으로 찾았어요</span>
            <div className="seg">
              {[['all', '전체'], ['matched', '연결됨'], ['unmatched', '못 찾음']].map(([v, l]) => (
                <button key={v} className={filter === v ? 'on' : ''} onClick={() => setFilter(v)}>{l}</button>
              ))}
            </div>
            <button className="btn ghost" onClick={() => setData(null)}>다른 파일</button>
          </div>
          <div className="scroll-box">
            <table>
              <thead><tr><th></th><th>입금일</th><th>통장 내용</th><th>연결할 계약</th><th>귀속 월</th><th className="r">금액</th></tr></thead>
              <tbody>
                {shown.map(({ r, i }) => (
                  <tr key={r.hash} className={r.duplicate ? 'dim' : ''}>
                    <td>
                      {r.duplicate ? <Badge>이미 가져옴</Badge> : (
                        <input type="checkbox" checked={r.use} disabled={!r.contract_id} onChange={(e) => upd(i, { use: e.target.checked })} />
                      )}
                    </td>
                    <td className="nowrap">{r.tx_date}</td>
                    <td className="small">{r.description}</td>
                    <td>
                      <select
                        value={r.contract_id || ''}
                        disabled={r.duplicate}
                        onChange={(e) => upd(i, { contract_id: Number(e.target.value) || null, use: !!e.target.value })}
                        className={!r.contract_id ? 'warn' : ''}
                      >
                        <option value="">— 월세 아님 / 선택 —</option>
                        {data.contracts.map((c) => (
                          <option key={c.contract_id} value={c.contract_id}>
                            {r.candidates?.includes(c.contract_id) ? '★ ' : ''}{c.building_name} {c.unit_name} · {c.biz_name || c.tenant_name} ({won(c.rent + c.mgmt_fee)}){c.status !== 'active' ? ' · 종료' : ''}
                          </option>
                        ))}
                      </select>
                      {!r.contract_id && r.candidates?.length > 1 && !r.duplicate && (
                        <div className="hint-warn">이름이 비슷한 계약이 {r.candidates.length}곳 있어요. ★ 표시 중에서 골라주세요</div>
                      )}
                      {r.contract_id && cmap[r.contract_id] && r.amount !== cmap[r.contract_id].rent + cmap[r.contract_id].mgmt_fee && (
                        <div className="hint-warn">청구액 {won(cmap[r.contract_id].rent + cmap[r.contract_id].mgmt_fee)}과 다름</div>
                      )}
                      {r.already_paid && !r.duplicate && (
                        <div className="hint-warn">이 달은 이미 완납으로 기록돼 있어요 (중복 주의)</div>
                      )}
                    </td>
                    <td>{r.duplicate ? <span className="muted nowrap">{r.month.replace('-', '.')}</span> : <MonthInput value={r.month} onChange={(x) => upd(i, { month: x })} />}</td>
                    <td className="r nowrap strong">{won(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">자동으로 못 찾은 입금은 호실을 직접 고르세요. 한 번 고르면 다음부터 찾을 수 있도록 계약의 "통장 입금자명"에 그 이름을 넣어두면 좋아요.</p>
          <div className="form-actions">
            <button className="btn ghost" onClick={onClose}>닫기</button>
            <button className="btn primary" disabled={!selCount} onClick={doImport}>선택 {selCount}건 수납 처리</button>
          </div>
        </>
      )}
    </Modal>
  );
}
