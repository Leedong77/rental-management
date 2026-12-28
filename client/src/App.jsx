import React, { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api.js';
import Dashboard from './pages/Dashboard.jsx';
import Buildings from './pages/Buildings.jsx';
import Leases from './pages/Leases.jsx';
import ContractDetail from './pages/ContractDetail.jsx';
import Payments from './pages/Payments.jsx';
import TaxInvoices from './pages/TaxInvoices.jsx';
import Moveouts from './pages/Moveouts.jsx';
import Documents from './pages/Documents.jsx';
import { NotFound } from './ui.jsx';

// 1.5px 선 아이콘 (24 그리드)
const I = {
  home: 'M4 10.5 12 4l8 6.5V20h-5v-6h-6v6H4z',
  won: 'M4 9h16M4 13h16M6 5l3 14 3-10 3 10 3-14',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 4.5a3.3 3.3 0 0 1 0 6.4M18 14.8c1.8.7 3 2.6 3 5.2',
  building: 'M5 21V5h9v16M14 9h5v12M8 8h3M8 12h3M8 16h3M3 21h18',
  door: 'M6 21V3h9v18M3 21h18M12 12h.01M15 7h5M18 5l2 2-2 2',
  folder: 'M3 6.5V19h18V8.5h-9L10 6.5z',
};
const Icon = ({ d }) => (
  <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

export function Logo({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="15" fill="#181816" />
      <path d="M17.5 30.5 32 19l14.5 11.5" fill="none" stroke="#fff" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M22 38.5h20M22 46.5h12" fill="none" stroke="#fff" strokeWidth="4.2" strokeLinecap="round" />
      <circle cx="42.2" cy="46.5" r="2.9" fill="#7fbf9f" />
    </svg>
  );
}

// 웹앱 설치: 이미 앱으로 열려 있으면 숨김
function InstallButton() {
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches;
  const [can, setCan] = useState(!!window.__installPrompt);
  const [hidden, setHidden] = useState(standalone());
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const on = () => setCan(true);
    const done = () => setHidden(true);
    window.addEventListener('installable', on);
    window.addEventListener('appinstalled', done);
    return () => { window.removeEventListener('installable', on); window.removeEventListener('appinstalled', done); };
  }, []);
  if (hidden) return null;

  async function install() {
    const p = window.__installPrompt;
    if (!p) return setHelp((h) => !h);
    p.prompt();
    const { outcome } = await p.userChoice;
    window.__installPrompt = null;
    setCan(false);
    if (outcome === 'accepted') setHidden(true);
  }
  return (
    <div className="install">
      <button className="install-btn" onClick={install}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 7.5v6M9.5 11l2.5 2.5 2.5-2.5" /></svg>
        <span>
          <b>웹앱 설치하기</b>
          <small>바탕화면에서 바로 열기</small>
        </span>
      </button>
      {help && !can && (
        <p className="install-help">
          크롬·엣지 주소창 오른쪽의 <b>설치 아이콘</b>을 누르거나, 메뉴(⋮) → <b>앱 설치</b>를 선택하세요.
          이미 설치했다면 바탕화면이나 시작 메뉴의 "임대장부"로 여세요.
        </p>
      )}
    </div>
  );
}

export default function App() {
  const loc = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [counts, setCounts] = useState({});
  useEffect(() => {
    let revision = 0;
    const refresh = async () => {
      const current = ++revision;
      const data = await api.getQuiet('/dashboard').catch(() => null);
      if (data && current === revision) setCounts(data.badges);
    };
    refresh();
    window.addEventListener('ledger:changed', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      revision++;
      window.removeEventListener('ledger:changed', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);

  const now = new Date();
  const NAV = [
    { items: [['/', '홈', I.home]] },
    { group: `${now.getMonth() + 1}월에 할 일`, items: [['/payments', '월세 수납', I.won, counts.unpaid, '월세 미납'], ['/tax-invoices', '세금계산서', I.receipt, counts.tax, '발행 대상']] },
    {
      group: '관리',
      items: [
        ['/tenants', '임차인·계약', I.people, counts.contracts, '만료 또는 30일 이내 만료'],
        ['/buildings', '건물·호실', I.building],
        ['/moveouts', '퇴실', I.door, counts.refunds, '퇴실일이 된 미반환 보증금'],
        ['/documents', '서류함', I.folder],
      ],
    },
  ];

  return (
    <div className="layout">
      <aside className={menuOpen ? 'sidebar open' : 'sidebar'}>
        <div className="brand">
          <Logo />
          <div>
            <div className="brand-name">임대장부</div>
            <div className="brand-sub">{now.getFullYear()}년 {now.getMonth() + 1}월</div>
          </div>
        </div>
        <button className="btn menu-toggle" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? '메뉴 닫기' : '메뉴'}
        </button>
        <InstallButton />
        {NAV.map((g, i) => (
          <div className="nav-block" key={i}>
            {g.group && <div className="nav-group">{g.group}</div>}
            <nav>
              {g.items.map(([to, label, icon, n, badgeLabel]) => (
                <NavLink onClick={() => setMenuOpen(false)} key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive || (to === '/tenants' && loc.pathname.startsWith('/contracts')) ? 'active' : '')}>
                  <Icon d={icon} />
                  {label}
                  {n > 0 && <span className="nav-badge" title={`${n}건 · ${badgeLabel}`}>{n}</span>}
                </NavLink>
              ))}
            </nav>
          </div>
        ))}
        <div className="sidebar-foot">데이터는 이 컴퓨터에만<br />저장됩니다</div>
      </aside>
      <main className="content">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/tenants" element={<Leases />} />
          <Route path="/contracts" element={<Navigate to="/tenants" replace />} />
          <Route path="/contracts/:id" element={<ContractDetail />} />
          <Route path="/buildings" element={<Buildings />} />
          <Route path="/payments" element={<Payments />} />
          <Route path="/tax-invoices" element={<TaxInvoices />} />
          <Route path="/moveouts" element={<Moveouts />} />
          <Route path="/documents" element={<Documents />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </div>
  );
}
