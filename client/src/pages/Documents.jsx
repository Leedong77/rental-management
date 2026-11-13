import React, { useState } from 'react';
import { useFetch, PageHead } from '../ui.jsx';
import { Uploader, DocList, DOC_CATEGORIES } from '../components/Docs.jsx';

export default function Documents() {
  const [buildings] = useFetch('/buildings');
  const [units] = useFetch('/units');
  const [tenants] = useFetch('/tenants');
  const [f, setF] = useState({ category: '', building_id: '', unit_id: '', tenant_id: '', q: '' });
  const [link, setLink] = useState({ building_id: '', unit_id: '', tenant_id: '' });

  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const [docs, reload] = useFetch(`/documents${qs ? '?' + qs : ''}`);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  const unitOpts = (units || []).filter((u) => !link.building_id || String(u.building_id) === String(link.building_id));

  return (
    <>
      <PageHead title="서류" />

      <section className="card">
        <div className="card-head"><h2>서류 올리기</h2></div>
        <div className="filters">
          <select value={link.building_id} onChange={(e) => setLink({ ...link, building_id: e.target.value, unit_id: '' })}>
            <option value="">건물 (선택)</option>
            {(buildings || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <select value={link.unit_id} onChange={(e) => setLink({ ...link, unit_id: e.target.value })}>
            <option value="">호실 (선택)</option>
            {unitOpts.map((u) => <option key={u.id} value={u.id}>{u.building_name} {u.name}</option>)}
          </select>
          <select value={link.tenant_id} onChange={(e) => setLink({ ...link, tenant_id: e.target.value })}>
            <option value="">임차인 (선택)</option>
            {(tenants || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        <Uploader link={link} onDone={reload} />
        <p className="muted small">계약서처럼 특정 계약에 묶을 서류는 계약 상세 화면에서 올리면 자동으로 연결됩니다.</p>
      </section>

      <section className="card">
        <div className="card-head"><h2>서류 목록</h2></div>
        <div className="filters">
          <input className="search" placeholder="제목·파일명 검색" value={f.q} onChange={(e) => set('q', e.target.value)} />
          <select value={f.category} onChange={(e) => set('category', e.target.value)}>
            <option value="">전체 분류</option>
            {DOC_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select value={f.building_id} onChange={(e) => set('building_id', e.target.value)}>
            <option value="">전체 건물</option>
            {(buildings || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <select value={f.tenant_id} onChange={(e) => set('tenant_id', e.target.value)}>
            <option value="">전체 임차인</option>
            {(tenants || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        <DocList docs={docs} onChange={reload} showLinks />
      </section>
    </>
  );
}
