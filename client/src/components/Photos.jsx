// 사진 미리보기(썸네일) + 크게 보기 + 내려받기
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { isImage } from './MoveoutForm.jsx';
import { fileSize } from '../api.js';

const src = (d) => `/api/documents/${d.id}/download?inline=1`;
const dl = (d) => `/api/documents/${d.id}/download`;
const ext = (n) => (String(n).split('.').pop() || '').toUpperCase().slice(0, 4);

const DownIcon = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
);

/** 크게 보기 (화면 전체, ← → 로 넘기기, Esc 닫기) */
function Viewer({ items, index, onClose }) {
  const [i, setI] = useState(index);
  const d = items[i];
  useEffect(() => {
    const h = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key === 'ArrowRight') { e.stopPropagation(); setI((x) => (x + 1) % items.length); }
      if (e.key === 'ArrowLeft') { e.stopPropagation(); setI((x) => (x - 1 + items.length) % items.length); }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [items.length, onClose]);
  return createPortal(
    <div className="viewer" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="viewer-top">
        <span className="viewer-name">{d.original_name} <small>{i + 1} / {items.length}</small></span>
        <span className="viewer-actions">
          <a className="viewer-btn" href={dl(d)}><DownIcon /> 내려받기</a>
          <button className="viewer-btn" onClick={onClose} aria-label="닫기">✕</button>
        </span>
      </div>
      <img src={src(d)} alt={d.original_name} onMouseDown={(e) => e.stopPropagation()} />
      {items.length > 1 && (
        <>
          <button className="viewer-nav l" onClick={() => setI((i - 1 + items.length) % items.length)} aria-label="이전">‹</button>
          <button className="viewer-nav r" onClick={() => setI((i + 1) % items.length)} aria-label="다음">›</button>
        </>
      )}
    </div>,
    document.body
  );
}

/** 사진은 썸네일, 나머지 파일은 작은 파일 타일 */
export function Gallery({ docs, empty = '첨부된 사진이 없어요' }) {
  const [open, setOpen] = useState(null);
  if (!docs) return null;
  const photos = docs.filter((d) => isImage(d.original_name));
  const others = docs.filter((d) => !isImage(d.original_name));
  if (!docs.length) return <div className="gallery-empty">{empty}</div>;
  return (
    <div className="gallery">
      {photos.length > 0 && (
        <div className="thumbs">
          {photos.map((d, i) => (
            <figure key={d.id} className="thumb">
              <button type="button" className="thumb-img" onClick={() => setOpen(i)} title="크게 보기">
                <img src={src(d)} alt={d.original_name} loading="lazy" />
              </button>
              <a className="thumb-dl" href={dl(d)} title="내려받기" onClick={(e) => e.stopPropagation()}><DownIcon /></a>
            </figure>
          ))}
        </div>
      )}
      {others.length > 0 && (
        <ul className="file-list">
          {others.map((d) => (
            <li key={d.id}>
              <span className="file-ext">{ext(d.original_name)}</span>
              <a className="file-name" href={src(d)} target="_blank" rel="noreferrer">{d.original_name}</a>
              <span className="muted small">{fileSize(d.size)}</span>
              <a className="btn sm" href={dl(d)}>내려받기</a>
            </li>
          ))}
        </ul>
      )}
      {open !== null && <Viewer items={photos} index={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
