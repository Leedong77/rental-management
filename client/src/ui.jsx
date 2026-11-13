import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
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

/* ---------- 금액: 숫자는 진하게, 단위는 작고 옅게 ---------- */
export function Won({ v, man, sign }) {
  const n = Number(v) || 0;
  if (man && n >= 10000 && n % 10000 === 0) {
    return <span className="num">{(n / 10000).toLocaleString('ko-KR')}<span className="unit">만원</span></span>;
  }
  return <span className="num">{sign && n > 0 ? '+' : ''}{n.toLocaleString('ko-KR')}<span className="unit">원</span></span>;
}

/* ---------- 오른쪽에서 열리는 패널 (입력 폼용) ---------- */
export function Modal({ title, sub, onClose, children, wide }) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', h);
      document.body.style.overflow = '';
    };
  }, [onClose]);
  return (
    <div className="sheet-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className={'sheet' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <header className="sheet-head">
          <div>
            <h3>{title}</h3>
            {sub && <div className="sheet-sub">{sub}</div>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="닫기">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </aside>
    </div>
  );
}

/** fields: [{name, label, type, options, required, full, placeholder, hint, default}] */
export function Form({ fields, initial = {}, onSubmit, onCancel, submitLabel = '저장', children }) {
  const [v, setV] = useState(() => {
    const o = {};
    fields.forEach((f) => f.type !== 'section' && (o[f.name] = initial[f.name] ?? f.default ?? ''));
    return o;
  });
  const set = (k, val) => setV((p) => ({ ...p, [k]: val }));
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); onSubmit(v); }}>
      {children}
      <div className="form-grid">
        {fields.map((f) => <Field key={f.name} f={f} v={v} set={set} />)}
      </div>
      <FormActions onCancel={onCancel} submitLabel={submitLabel} />
    </form>
  );
}

export function FormActions({ onCancel, submitLabel = '저장' }) {
  return (
    <div className="form-actions">
      {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>취소</button>}
      <button className="btn primary">{submitLabel}</button>
    </div>
  );
}

export function Field({ f, v, set }) {
  if (f.type === 'section') {
    return (
      <div className="form-section full">
        {f.label}
        {f.desc && <span>{f.desc}</span>}
      </div>
    );
  }
  let input;
  if (f.type === 'yesno') {
    input = (
      <div className="toggle">
        {[[1, f.yes || '예'], [0, f.no || '아니오']].map(([val, lab]) => (
          <button type="button" key={val} className={Number(v[f.name]) === val ? 'on' : ''} onClick={() => set(f.name, val)}>{lab}</button>
        ))}
      </div>
    );
  } else if (f.type === 'select') {
    input = (
      <select value={v[f.name]} required={f.required} onChange={(e) => set(f.name, e.target.value)}>
        <option value="">선택</option>
        {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  } else if (f.type === 'textarea') {
    input = <textarea rows={3} value={v[f.name]} placeholder={f.placeholder} onChange={(e) => set(f.name, e.target.value)} />;
  } else if (f.type === 'money') {
    input = <MoneyInput value={v[f.name]} onChange={(x) => set(f.name, x)} />;
  } else {
    input = (
      <input
        type={f.type || 'text'} value={v[f.name]} required={f.required} placeholder={f.placeholder}
        onChange={(e) => set(f.name, e.target.value)}
      />
    );
  }
  const hint = f.hint && f.hint(v);
  return (
    <label className={'field' + (f.full ? ' full' : '')}>
      <span className="field-label">{f.label}{f.required && <b className="req">*</b>}</span>
      {input}
      {hint && <small className="field-hint">{hint}</small>}
    </label>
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

/* ---------- 레이아웃 조각 ---------- */
export function PageHead({ title, sub, children }) {
  return (
    <header className="page-head">
      <div>
        {sub && <div className="page-sub">{sub}</div>}
        <h1>{title}</h1>
      </div>
      <div className="actions">{children}</div>
    </header>
  );
}

export function Section({ title, count, actions, children, flush }) {
  return (
    <section className={'section' + (flush ? ' flush' : '')}>
      <header className="section-head">
        <h2>{title}{count !== undefined && <span className="count">{count}</span>}</h2>
        {actions && <div className="actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

export function Stats({ children }) {
  return <div className="stats">{children}</div>;
}
export function Stat({ label, children, sub, tone, to, bar }) {
  const inner = (
    <>
      <div className="stat-label">{label}</div>
      <div className={'stat-value' + (tone ? ' ' + tone : '')}>{children}</div>
      {sub && <div className="stat-sub">{sub}</div>}
      {bar !== undefined && <div className="bar"><div style={{ width: Math.min(100, bar) + '%' }} /></div>}
    </>
  );
  return to ? <Link className="stat link" to={to}>{inner}</Link> : <div className="stat">{inner}</div>;
}

export function Tabs({ value, onChange, items }) {
  return (
    <div className="tabs" role="tablist">
      {items.map(([v, label, n]) => (
        <button key={v} role="tab" className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {label}{n !== undefined && <span className="tab-n">{n}</span>}
        </button>
      ))}
    </div>
  );
}

export function MonthPicker({ value, onChange }) {
  const ref = useRef();
  const [y, m] = value.split('-').map(Number);
  const shift = (n) => {
    const d = new Date(y, m - 1 + n, 1);
    onChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  return (
    <div className="month-picker">
      <button type="button" onClick={() => shift(-1)} aria-label="이전 달">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
      </button>
      <label className="month-label" onClick={() => ref.current?.showPicker?.()}>
        {y}년 {m}월
        <input ref={ref} type="month" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} tabIndex={-1} />
      </label>
      <button type="button" onClick={() => shift(1)} aria-label="다음 달">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
      </button>
    </div>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function Badge({ tone = 'gray', children }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function dday(days) {
  if (days === null || days === undefined) return null;
  if (days < 0) return <Badge tone="red">만료 {Math.abs(days)}일 지남</Badge>;
  if (days <= 30) return <Badge tone="red">D-{days}</Badge>;
  if (days <= 60) return <Badge tone="amber">D-{days}</Badge>;
  return <span className="muted small">D-{days}</span>;
}
