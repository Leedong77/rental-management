import React, { useRef, useState } from 'react';
import { api, won } from '../api.js';
import { Modal, Badge } from '../ui.jsx';

export default function BankImport({ onClose, onDone }) {
  const fileRef = useRef();
  const [bank, setBank] = useState('');
  const [data, setData] = useState(null); // {rows, contracts}
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('all');

  async function parse(file) {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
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
    <Modal title="은행 입금내역 가져오기" onClose={onClose} wide>
      {!data ? (
        <>
          <ol className="steps">
            <li>인터넷뱅킹에서 <b>거래내역조회</b> → 기간 선택 → <b>엑셀 저장</b></li>
            <li>저장한 파일을 아래에 올리면 입금자명과 금액으로 어느 호실 월세인지 자동으로 찾아요</li>
            <li>확인 후 "수납 처리"를 누르면 월별 수납에 기록됩니다 (같은 거래는 두 번 들어가지 않아요)</li>
          </ol>
          <div
            className="uploader"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); parse(e.dataTransfer.files[0]); }}
          >
            <select value={bank} onChange={(e) => setBank(e.target.value)}>
              <option value="">은행 (선택)</option>
              {['농협', '신한', '국민', '우리', '하나', '기업', '기타'].map((b) => <option key={b}>{b}</option>)}
            </select>
            <input ref={fileRef} type="file" accept=".xls,.xlsx,.csv" hidden onChange={(e) => parse(e.target.files[0])} />
            <button className="btn primary" disabled={busy} onClick={() => fileRef.current.click()}>{busy ? '읽는 중…' : '엑셀 파일 선택'}</button>
            <span className="muted small">또는 파일을 여기로 끌어다 놓기</span>
          </div>
        </>
      ) : (
        <>
          <div className="actions" style={{ marginBottom: 10 }}>
            <span>입금 {rows.length}건 중 <b>{matched}건 자동 연결</b></span>
            <div className="seg">
              {[['all', '전체'], ['matched', '연결됨'], ['unmatched', '못 찾음']].map(([v, l]) => (
                <button key={v} className={filter === v ? 'on' : ''} onClick={() => setFilter(v)}>{l}</button>
              ))}
            </div>
            <button className="btn ghost" onClick={() => setData(null)}>다른 파일</button>
          </div>
          <div className="scroll-box">
            <table>
              <thead><tr><th></th><th>입금일</th><th>내용</th><th className="r">금액</th><th>호실 / 임차인</th><th>귀속 월</th></tr></thead>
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
                    <td className="r nowrap">{won(r.amount)}</td>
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
                            {c.building_name} {c.unit_name} · {c.biz_name || c.tenant_name} ({won(c.rent + c.mgmt_fee)})
                          </option>
                        ))}
                      </select>
                      {r.contract_id && cmap[r.contract_id] && r.amount !== cmap[r.contract_id].rent + cmap[r.contract_id].mgmt_fee && (
                        <div className="small" style={{ color: 'var(--amber)' }}>청구액 {won(cmap[r.contract_id].rent + cmap[r.contract_id].mgmt_fee)}과 다름</div>
                      )}
                      {r.already_paid && !r.duplicate && (
                        <div className="small" style={{ color: 'var(--amber)' }}>이 달은 이미 완납으로 기록돼 있어요 (중복 주의)</div>
                      )}
                    </td>
                    <td><input type="month" value={r.month} disabled={r.duplicate} onChange={(e) => upd(i, { month: e.target.value })} /></td>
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
