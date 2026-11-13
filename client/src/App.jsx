import React from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import Dashboard from './pages/Dashboard.jsx';
import Buildings from './pages/Buildings.jsx';
import Tenants from './pages/Tenants.jsx';
import Contracts from './pages/Contracts.jsx';
import ContractDetail from './pages/ContractDetail.jsx';
import Payments from './pages/Payments.jsx';
import TaxInvoices from './pages/TaxInvoices.jsx';
import Moveouts from './pages/Moveouts.jsx';
import Documents from './pages/Documents.jsx';

const NAV = [
  ['/', '대시보드', '◧'],
  ['/buildings', '건물·호실', '▦'],
  ['/tenants', '임차인', '☺'],
  ['/contracts', '계약', '✎'],
  ['/payments', '월별 수납', '₩'],
  ['/tax-invoices', '세금계산서', '⎙'],
  ['/moveouts', '퇴실', '⇥'],
  ['/documents', '서류', '▤'],
];

export default function App() {
  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">임대관리</div>
        <nav>
          {NAV.map(([to, label, icon]) => (
            <NavLink key={to} to={to} end={to === '/'}>
              <span className="nav-icon">{icon}</span>
              {label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <main className="content">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/buildings" element={<Buildings />} />
          <Route path="/tenants" element={<Tenants />} />
          <Route path="/contracts" element={<Contracts />} />
          <Route path="/contracts/:id" element={<ContractDetail />} />
          <Route path="/payments" element={<Payments />} />
          <Route path="/tax-invoices" element={<TaxInvoices />} />
          <Route path="/moveouts" element={<Moveouts />} />
          <Route path="/documents" element={<Documents />} />
        </Routes>
      </main>
    </div>
  );
}
