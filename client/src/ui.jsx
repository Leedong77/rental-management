import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api, todayStr } from './api.js';
import { DateInput, Popover as PopoverBox } from './components/Pickers.jsx';

// [데이터, 다시 읽기, 오류]를 돌려준다. 조회 실패는 alert 대신 오류로 넘겨서 화면이 안내하게 한다
export function useFetch(url, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const reload = useCallback(() => {
    if (!url) return;
    api.getQuiet(url).then((d) => { setData(d); setError(null); }).catch(setError);
  }, [url]);
  useEffect(reload, [reload, ...deps]);
  return [data, reload, error];
}

/** 없는 주소이거나 찾는 자료가 없을 때 */
export function NotFound({ title = '페이지를 찾을 수 없습니다', children = '주소가 바뀌었거나 지워진 자료일 수 있어요.' }) {
  return (
    <div className="page">
      <div className="section">
        <Empty>
          <b className="notfound-title">{title}</b>
          {children}
          <Link className="notfound-link" to="/">홈으로 가기</Link>
        </Empty>
      </div>
    </div>
  );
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
export function Modal({ title, sub, onClose, children, wide, xl }) {
  useEffect(() => {
    // 위에 사진 보기·확인 팝업·달력이 떠 있으면 Esc는 그것만 닫는다
    const h = (e) => e.key === 'Escape' && !document.querySelector('.viewer, .confirm-bg, .pop') && onClose();
    window.addEventListener('keydown', h);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', h);
      document.body.style.overflow = '';
    };
  }, [onClose]);
  return (
    <div className="sheet-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className={'sheet' + (xl ? ' xl' : wide ? ' wide' : '')} role="dialog" aria-label={title}>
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

/* ---------- 확인 팝업 (가운데 작은 창) ---------- */
export function Confirm({ title, children, confirmLabel = '확인', cancelLabel = '취소', tone, onConfirm, onCancel }) {
  const okRef = useRef();
  useEffect(() => {
    okRef.current?.focus();
    const h = (e) => e.key === 'Escape' && (e.stopPropagation(), onCancel());
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [onCancel]);
  return (
    <div className="confirm-bg" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="confirm" role="alertdialog" aria-label={title}>
        <div className={'confirm-icon' + (tone ? ' ' + tone : '')}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 21V3h9v18M3 21h18M12 12h.01M15 7h5M18 5l2 2-2 2" />
          </svg>
        </div>
        <h3>{title}</h3>
        {children && <div className="confirm-body">{children}</div>}
        <div className="confirm-actions">
          <button className="btn ghost" onClick={onCancel}>{cancelLabel}</button>
          <button ref={okRef} className="btn primary" onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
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
  } else if (f.type === 'date') {
    input = <DateInput value={v[f.name]} required={f.required} onChange={(x) => set(f.name, x)} />;
  } else if (f.type === 'payday') {
    // 1~30일은 그날, 31(=매월 말일)은 달마다 마지막 날(2월 28·29일, 4월 30일 …)
    const eom = Number(v[f.name]) >= 31;
    input = (
      <div className="payday-row">
        {eom ? (
          <input type="text" value="매월 말일" readOnly onClick={() => set(f.name, '')} title="눌러서 날짜 직접 입력" />
        ) : (
          <input
            type="number" min={1} max={31} value={v[f.name]} required={f.required} placeholder="일"
            onChange={(e) => set(f.name, e.target.value)}
          />
        )}
        <div className="toggle">
          <button type="button" className={eom ? 'on' : ''} onClick={() => set(f.name, eom ? 1 : 31)}>매월 말일</button>
        </div>
      </div>
    );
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

/** 납부일 표시: 31(말일)은 "매월 말일", 나머지는 "매월 N일" */
export const payDayLabel = (d) => (Number(d) >= 31 ? '매월 말일' : `매월 ${d || 1}일`);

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

export { MonthSwitcher as MonthPicker, DateInput, MonthInput } from './components/Pickers.jsx';

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function paymentDueDate(month, payDay) {
  const [year, m] = month.split('-').map(Number);
  const day = Math.min(payDay || 1, new Date(year, m, 0).getDate());
  return `${month}-${String(day).padStart(2, '0')}`;
}

export function PaymentStatus({ payment, dueDate }) {
  if (!payment.amount_due && !payment.amount_paid) return <Badge>청구 없음</Badge>;
  if (payment.amount_paid >= payment.amount_due) return <Badge tone="green">완납</Badge>;
  const due = dueDate <= todayStr();
  if (payment.amount_paid > 0) return <Badge tone={due ? 'red' : 'amber'}>일부 입금</Badge>;
  return due ? <Badge tone="red">미납</Badge> : <Badge>예정</Badge>;
}

export function Badge({ tone = 'gray', children }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

/** ⋯ 버튼을 누르면 나오는 작은 메뉴. items: [[글자, 할 일, {danger}]] */
export function RowMenu({ items }) {
  const ref = useRef();
  const [open, setOpen] = useState(false);
  const list = items.filter(Boolean);
  if (!list.length) return null;
  return (
    <>
      <button
        type="button" ref={ref} className={'more-btn' + (open ? ' open' : '')} aria-label="더 보기"
        onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><circle cx="5.5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="18.5" cy="12" r="1.6" /></svg>
      </button>
      {open && (
        <PopoverBox anchor={ref} onClose={() => setOpen(false)} width={168} align="right">
          <div className="menu" onClick={(e) => e.stopPropagation()}>
            {list.map(([label, fn, opt = {}]) => (
              <button key={label} type="button" className={opt.danger ? 'danger' : ''} onClick={() => { setOpen(false); fn(); }}>
                {label}
              </button>
            ))}
          </div>
        </PopoverBox>
      )}
    </>
  );
}

export function dday(days) {
  if (days === null || days === undefined) return null;
  if (days < 0) return <Badge tone="red">만료 {Math.abs(days)}일 경과</Badge>;
  if (days === 0) return <Badge tone="red">오늘 만료</Badge>;
  if (days <= 30) return <Badge tone="red">D-{days}</Badge>;
  if (days <= 60) return <Badge tone="amber">D-{days}</Badge>;
  return <span className="muted small">D-{days}</span>;
}
