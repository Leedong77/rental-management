import React, { useRef, useState } from 'react';
import { api, fileSize } from '../api.js';
import { Empty, RowMenu } from '../ui.jsx';

export const DOC_CATEGORIES = ['계약서', '사업자등록증', '신분증 사본', '등기부등본', '입주 사진', '퇴실 사진', '퇴실 서류', '영수증', '기타'];

export function Uploader({ link = {}, onDone, compact }) {
  const ref = useRef();
  const [category, setCategory] = useState('계약서');
  const [title, setTitle] = useState('');
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);

  async function send(files) {
    if (!files?.length) return;
    const fd = new FormData();
    [...files].forEach((f) => fd.append('files', f));
    fd.append('category', category);
    if (title) fd.append('title', title);
    Object.entries(link).forEach(([k, v]) => v && fd.append(k, v));
    setBusy(true);
    try { await api.post('/documents', fd); } finally { setBusy(false); }
    setTitle('');
    if (ref.current) ref.current.value = '';
    onDone?.();
  }

  return (
    <div
      className={'uploader' + (drag ? ' drag' : '') + (compact ? ' compact' : '')}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); send(e.dataTransfer.files); }}
    >
      <select value={category} onChange={(e) => setCategory(e.target.value)}>
        {DOC_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
      </select>
      <input placeholder="제목 (비우면 파일명)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <input ref={ref} type="file" multiple hidden onChange={(e) => send(e.target.files)} />
      <button className="btn" disabled={busy} onClick={() => ref.current.click()}>
        {busy ? '올리는 중…' : '파일 올리기'}
      </button>
      <span className="muted small">파일을 여기로 끌어다 놓아도 됩니다</span>
    </div>
  );
}

export function DocList({ docs, onChange, showLinks }) {
  if (!docs?.length) return <Empty>등록된 서류가 없습니다</Empty>;
  async function remove(d) {
    if (!confirm(`"${d.title}" 서류를 삭제할까요? 파일도 함께 삭제됩니다.`)) return;
    await api.del(`/documents/${d.id}`);
    onChange?.();
  }
  return (
    <table>
      <thead>
        <tr><th>분류</th><th>제목</th>{showLinks && <th>연결</th>}<th>크기</th><th>등록일</th><th></th></tr>
      </thead>
      <tbody>
        {docs.map((d) => (
          <tr key={d.id}>
            <td><span className="tag">{d.category || '기타'}</span></td>
            <td>
              <a className="strong" href={`/api/documents/${d.id}/download?inline=1`} target="_blank" rel="noreferrer">{d.title}</a>
              {d.title !== d.original_name && <span className="sub">{d.original_name}</span>}
            </td>
            {showLinks && (
              <td className="nowrap">{[d.building_name && `${d.building_name} ${d.unit_name || ''}`, d.tenant_name].filter(Boolean).join(' · ') || <span className="muted">-</span>}</td>
            )}
            <td className="muted nowrap">{fileSize(d.size)}</td>
            <td className="muted nowrap">{d.uploaded_at?.slice(0, 10).replaceAll('-', '.')}</td>
            <td className="act">
              <a className="btn sm" href={`/api/documents/${d.id}/download`}>내려받기</a>
              <RowMenu items={[
                ['새 창에서 보기', () => window.open(`/api/documents/${d.id}/download?inline=1`, '_blank')],
                ['삭제', () => remove(d), { danger: true }],
              ]} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
