import React, { useEffect, useState, useCallback } from 'react';
import { api } from './api.js';

export function useFetch(url, deps = []) {
  const [data, setData] = useState(null);
  const reload = useCallback(() => {
    if (!url) return;
    api.get(url).then(setData).catch(() => {});
  }, [url]);
  useEffect(reload, [reload, ...deps]);
  return [data, reload];
}

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="닫기">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** fields: [{name, label, type, options:[{value,label}], required, full, placeholder}] */
export function Form({ fields, initial = {}, onSubmit, onCancel, submitLabel = '저장' }) {
  const [v, setV] = useState(() => {
    const o = {};
    fields.forEach((f) => f.type !== 'section' && (o[f.name] = initial[f.name] ?? f.default ?? ''));
    return o;
  });
  const set = (k, val) => setV((p) => ({ ...p, [k]: val }));
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(v);
      }}
    >
      <div className="form-grid">
        {fields.map((f) => f.type === 'section' ? (
          <div key={f.name} className="form-section full">{f.label}{f.desc && <small className="muted"> {f.desc}</small>}</div>
        ) : f.type === 'yesno' ? (
          <label key={f.name} className={f.full ? 'full' : ''}>
            <span>{f.label}</span>
            <select value={String(v[f.name])} onChange={(e) => set(f.name, Number(e.target.value))}>
              <option value="1">{f.yes || '예'}</option>
              <option value="0">{f.no || '아니오'}</option>
            </select>
            {f.hint && <small className="muted">{f.hint(v)}</small>}
          </label>
        ) : (
          <label key={f.name} className={f.full ? 'full' : ''}>
            <span>
              {f.label}
              {f.required && <b className="req">*</b>}
            </span>
            {f.type === 'select' ? (
              <select value={v[f.name]} required={f.required} onChange={(e) => set(f.name, e.target.value)}>
                <option value="">선택</option>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            ) : f.type === 'textarea' ? (
              <textarea rows={3} value={v[f.name]} placeholder={f.placeholder} onChange={(e) => set(f.name, e.target.value)} />
            ) : f.type === 'money' ? (
              <MoneyInput value={v[f.name]} onChange={(x) => set(f.name, x)} />
            ) : (
              <input
                type={f.type || 'text'}
                value={v[f.name]}
                required={f.required}
                placeholder={f.placeholder}
                onChange={(e) => set(f.name, e.target.value)}
              />
            )}
            {f.hint && <small className="muted">{f.hint(v)}</small>}
          </label>
        ))}
      </div>
      <div className="form-actions">
        {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>취소</button>}
        <button className="btn primary">{submitLabel}</button>
      </div>
    </form>
  );
}

export function MoneyInput({ value, onChange }) {
  const display = value === '' || value === null || value === undefined ? '' : Number(value).toLocaleString('ko-KR');
  return (
    <div className="money-input">
      <input
        inputMode="numeric"
        value={display}
        onChange={(e) => {
          const raw = e.target.value.replace(/[^0-9]/g, '');
          onChange(raw === '' ? '' : Number(raw));
        }}
      />
      <span>원</span>
    </div>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function Badge({ tone = 'gray', children }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function PageHead({ title, children }) {
  return (
    <div className="page-head">
      <h1>{title}</h1>
      <div className="actions">{children}</div>
    </div>
  );
}

export function dday(days) {
  if (days === null || days === undefined) return null;
  if (days < 0) return <Badge tone="red">만료 {Math.abs(days)}일 지남</Badge>;
  if (days <= 30) return <Badge tone="red">D-{days}</Badge>;
  if (days <= 60) return <Badge tone="amber">D-{days}</Badge>;
  return <Badge>D-{days}</Badge>;
}
