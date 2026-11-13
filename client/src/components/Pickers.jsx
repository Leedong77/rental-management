// 날짜·월 선택 달력 (브라우저 기본 달력 대신)
// 토요일 파랑, 일요일·공휴일 빨강, 공휴일 이름 표시
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { holidaysOf } from '../holidays.js';

const pad = (n) => String(n).padStart(2, '0');
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const todayYmd = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const fmtDate = (ymd) => {
  if (!ymd) return '';
  const d = new Date(ymd + 'T00:00:00');
  return `${ymd.replaceAll('-', '.')} (${WEEK[d.getDay()]})`;
};

const Chevron = ({ dir }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d={dir === 'l' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
  </svg>
);
const CalIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" />
  </svg>
);

/** 버튼 아래(공간 없으면 위)에 화면 기준으로 띄우는 상자. 패널 안에서도 잘리지 않음 */
export function Popover({ anchor, onClose, children, width, align = 'left' }) {
  const ref = useRef();
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current.getBoundingClientRect();
      const h = ref.current?.offsetHeight || 360;
      const below = window.innerHeight - r.bottom;
      let top = below < h + 12 && r.top > h + 12 ? r.top - h - 6 : r.bottom + 6;
      top = Math.min(Math.max(8, top), window.innerHeight - h - 8); // 항상 화면 안에
      const want = align === 'right' ? r.right - width : r.left;
      const left = Math.min(Math.max(8, want), window.innerWidth - width - 8);
      setPos({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [anchor, width, align]);
  useEffect(() => {
    const down = (e) => !ref.current?.contains(e.target) && !anchor.current?.contains(e.target) && onClose();
    const key = (e) => e.key === 'Escape' && (e.stopPropagation(), onClose());
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key, true); };
  }, [anchor, onClose]);
  return createPortal(
    <div ref={ref} className="pop" style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width }} onMouseDown={(e) => e.stopPropagation()}>
      {children}
    </div>,
    document.body
  );
}

const DoubleChevron = ({ dir }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d={dir === 'l' ? 'M12 6l-6 6 6 6M18 6l-6 6 6 6' : 'M6 6l6 6-6 6M12 6l6 6-6 6'} />
  </svg>
);

/** 년도 고르기 (12년씩) */
function YearGrid({ year, onPick }) {
  const [start, setStart] = useState(year - (year % 12));
  const now = new Date().getFullYear();
  return (
    <div className="pk">
      <div className="pk-head">
        <button type="button" className="pk-nav" onClick={() => setStart(start - 12)} aria-label="이전 12년"><DoubleChevron dir="l" /></button>
        <div className="pk-title">{start} – {start + 11}</div>
        <button type="button" className="pk-nav" onClick={() => setStart(start + 12)} aria-label="다음 12년"><DoubleChevron dir="r" /></button>
      </div>
      <div className="pk-months">
        {Array.from({ length: 12 }, (_, i) => start + i).map((yy) => (
          <button type="button" key={yy} className={'pk-m' + (yy === year ? ' on' : '') + (yy === now ? ' now' : '')} onClick={() => onPick(yy)}>
            {yy}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 월 고르기 (연도 넘기기 + 12달). 년도 글자를 누르면 년도표로 */
function MonthGrid({ value, onPick, onToday }) {
  const [y, setY] = useState(Number((value || todayYmd()).slice(0, 4)));
  const [years, setYears] = useState(false);
  const cur = value?.slice(0, 7);
  const now = todayYmd().slice(0, 7);
  if (years) return <YearGrid year={y} onPick={(yy) => { setY(yy); setYears(false); }} />;
  return (
    <div className="pk">
      <div className="pk-head">
        <button type="button" className="pk-nav" onClick={() => setY(y - 1)} aria-label="이전 해"><Chevron dir="l" /></button>
        <button type="button" className="pk-title clickable" onClick={() => setYears(true)} title="년도 고르기">{y}년</button>
        <button type="button" className="pk-nav" onClick={() => setY(y + 1)} aria-label="다음 해"><Chevron dir="r" /></button>
      </div>
      <div className="pk-months">
        {Array.from({ length: 12 }, (_, i) => {
          const ym = `${y}-${pad(i + 1)}`;
          return (
            <button type="button" key={ym} className={'pk-m' + (ym === cur ? ' on' : '') + (ym === now ? ' now' : '')} onClick={() => onPick(ym)}>
              {i + 1}월
            </button>
          );
        })}
      </div>
      {onToday && (
        <div className="pk-foot">
          <span />
          <button type="button" className="pk-link" onClick={onToday}>이번 달</button>
        </div>
      )}
    </div>
  );
}

/** 날짜 고르기 (대한민국 공휴일 표시)
 *  month 를 주면 "월 고르기" 모드: 선택된 달 전체를 옅게 칠하고, 날짜를 누르면 그 달을 고른다 */
function DayGrid({ value, onPick, onClear, month, onPickMonth }) {
  const [view, setView] = useState(month || (value || todayYmd()).slice(0, 7));
  const [mode, setMode] = useState('days');
  const [y, m] = view.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay();
  const days = new Date(y, m, 0).getDate();
  const hol = holidaysOf(y);
  const today = todayYmd();
  const shift = (n) => { const d = new Date(y, m - 1 + n, 1); setView(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); };

  if (mode === 'months') return <MonthGrid value={view + '-01'} onPick={(ym) => { setView(ym); setMode('days'); }} />;

  const cells = [];
  for (let i = 0; i < first; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(d);
  const monthHols = Object.entries(hol).filter(([k]) => k.startsWith(view)).sort();

  return (
    <div className="pk">
      <div className="pk-head">
        <span className="pk-navs">
          <button type="button" className="pk-nav" onClick={() => shift(-12)} aria-label="1년 전" title="1년 전"><DoubleChevron dir="l" /></button>
          <button type="button" className="pk-nav" onClick={() => shift(-1)} aria-label="이전 달" title="이전 달"><Chevron dir="l" /></button>
        </span>
        <button type="button" className="pk-title clickable" onClick={() => setMode('months')} title="달·년도 고르기">{y}년 {m}월</button>
        <span className="pk-navs">
          <button type="button" className="pk-nav" onClick={() => shift(1)} aria-label="다음 달" title="다음 달"><Chevron dir="r" /></button>
          <button type="button" className="pk-nav" onClick={() => shift(12)} aria-label="1년 뒤" title="1년 뒤"><DoubleChevron dir="r" /></button>
        </span>
      </div>
      <div className="pk-grid">
        {WEEK.map((w, i) => <div key={w} className={'pk-wd' + (i === 0 ? ' sun' : i === 6 ? ' sat' : '')}>{w}</div>)}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />;
          const ymd = `${view}-${pad(d)}`;
          const wd = i % 7;
          const h = hol[ymd];
          const cls = ['pk-d', h || wd === 0 ? 'red' : wd === 6 ? 'blue' : '', ymd === value ? 'on' : '', ymd === today ? 'today' : '',
            month && view === month ? 'in-month' : '']
            .filter(Boolean).join(' ');
          return (
            <button type="button" key={i} className={cls} title={h || ''} onClick={() => (onPickMonth ? onPickMonth(view) : onPick(ymd))}>
              {d}
              {h && <i />}
            </button>
          );
        })}
      </div>
      {monthHols.length > 0 && (
        <div className="pk-hols">
          {monthHols.map(([k, n]) => <span key={k}><b>{Number(k.slice(8))}일</b> {n}</span>)}
        </div>
      )}
      {onPickMonth ? (
        <div className="pk-foot">
          <button type="button" className="pk-link muted" onClick={() => onPickMonth(today.slice(0, 7))}>이번 달</button>
          <button type="button" className="pk-btn" onClick={() => onPickMonth(view)}>{m}월 보기</button>
        </div>
      ) : (
        <div className="pk-foot">
          {onClear ? <button type="button" className="pk-link muted" onClick={onClear}>지우기</button> : <span />}
          <button type="button" className="pk-link" onClick={() => onPick(today)}>오늘</button>
        </div>
      )}
    </div>
  );
}

/** <input type="date"> 대신 쓰는 입력칸 */
export function DateInput({ value, onChange, required, placeholder = '날짜 선택', compact, clearable = true }) {
  const ref = useRef();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button" ref={ref}
        className={'pick-input' + (open ? ' open' : '') + (compact ? ' compact' : '') + (!value ? ' is-empty' : '')}
        onClick={() => setOpen(!open)}
      >
        <span>{value ? fmtDate(value) : placeholder}</span>
        <CalIcon />
      </button>
      {/* 필수 입력 검사용 (보이지 않음) */}
      {required && <input tabIndex={-1} className="pick-required" required value={value || ''} onChange={() => {}} />}
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} width={296}>
          <DayGrid
            value={value}
            onPick={(d) => { onChange(d); setOpen(false); }}
            onClear={clearable && !required ? () => { onChange(''); setOpen(false); } : null}
          />
        </Popover>
      )}
    </>
  );
}

/** 월 입력칸 (표 안 등 좁은 곳) */
export function MonthInput({ value, onChange }) {
  const ref = useRef();
  const [open, setOpen] = useState(false);
  const [y, m] = (value || '').split('-');
  return (
    <>
      <button type="button" ref={ref} className={'pick-input compact' + (open ? ' open' : '')} onClick={() => setOpen(!open)}>
        <span>{value ? `${y}년 ${Number(m)}월` : '월 선택'}</span>
        <CalIcon />
      </button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} width={296}>
          <DayGrid month={value || todayYmd().slice(0, 7)} onPickMonth={(ym) => { onChange(ym); setOpen(false); }} />
        </Popover>
      )}
    </>
  );
}

/** 페이지 위쪽의 ‹ 2026년 11월 › */
export function MonthSwitcher({ value, onChange }) {
  const ref = useRef();
  const [open, setOpen] = useState(false);
  const [y, m] = value.split('-').map(Number);
  const shift = (n) => { const d = new Date(y, m - 1 + n, 1); onChange(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); };
  return (
    <div className="month-picker">
      <button type="button" onClick={() => shift(-1)} aria-label="이전 달"><Chevron dir="l" /></button>
      <button type="button" ref={ref} className={'month-label' + (open ? ' open' : '')} onClick={() => setOpen(!open)}>{y}년 {m}월</button>
      <button type="button" onClick={() => shift(1)} aria-label="다음 달"><Chevron dir="r" /></button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} width={296}>
          <DayGrid month={value} onPickMonth={(ym) => { onChange(ym); setOpen(false); }} />
        </Popover>
      )}
    </div>
  );
}
