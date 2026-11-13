import React, { useState } from 'react';
import { useFetch, PageHead, Tabs, Modal } from '../ui.jsx';
import { Uploader, DocList, DOC_CATEGORIES } from '../components/Docs.jsx';

export default function Documents() {
  const [buildings] = useFetch('/buildings');
  const [units] = useFetch('/units');
  const [tenants] = useFetch('/tenants');
  const [f, setF] = useState({ category: '', building_id: '', tenant_id: '', q: '' });
  const [link, setLink] = useState({ building_id: '', unit_id: '', tenant_id: '' });
  const [open, setOpen] = useState(false);

  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const [docs, reload] = useFetch(`/documents${qs ? '?' + qs : ''}`);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const unitOpts = (units || []).filter((u) => !link.building_id || String(u.building_id) === String(link.building_id));
  const cats = ['', ...DOC_CATEGORIES.slice(0, 4), '세금계산서'];

  return (
    <div className="page">
      <PageHead title="서류함" sub={docs ? `${docs.length}개` : ''}>
        <input className="search" placeholder="제목, 파일명 검색" value={f.q} onChange={(e) => set('q', e.target.value)} />
        <button className="btn primary" onClick={() => setOpen(true)}>서류 올리기</button>
      </PageHead>

      <Tabs value={f.category} onChange={(v) => set('category', v)} items={cats.map((c) => [c, c || '전체'])} />
      <div className="inline-filters">
        <select value={f.building_id} onChange={(e) => set('building_id', e.target.value)}>
          <option value="">모든 건물</option>
          {(buildings || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <select value={f.tenant_id} onChange={(e) => set('tenant_id', e.target.value)}>
          <option value="">모든 임차인</option>
          {(tenants || []).map((t) => <option key={t.id} value={t.id}>{t.biz_name || t.name}</option>)}
        </select>
        <select value={cats.includes(f.category) ? '' : f.category} onChange={(e) => set('category', e.target.value)}>
          <option value="">그 밖의 분류</option>
          {DOC_CATEGORIES.slice(4).map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>
      <div className="section scroll-x"><DocList docs={docs} onChange={reload} showLinks /></div>

      {open && (
        <Modal title="서류 올리기" sub="계약에 묶을 서류는 계약 화면에서 올리면 자동으로 연결됩니다" onClose={() => setOpen(false)}>
          <div className="form-grid">
            <div className="form-section full">어디에 연결할까요<span>선택 안 해도 됩니다</span></div>
            <label className="field">
              <span className="field-label">건물</span>
              <select value={link.building_id} onChange={(e) => setLink({ ...link, building_id: e.target.value, unit_id: '' })}>
                <option value="">선택 안 함</option>
                {(buildings || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-label">호실</span>
              <select value={link.unit_id} onChange={(e) => setLink({ ...link, unit_id: e.target.value })}>
                <option value="">선택 안 함</option>
                {unitOpts.map((u) => <option key={u.id} value={u.id}>{u.building_name} {u.name}</option>)}
              </select>
            </label>
            <label className="field full">
              <span className="field-label">임차인</span>
              <select value={link.tenant_id} onChange={(e) => setLink({ ...link, tenant_id: e.target.value })}>
                <option value="">선택 안 함</option>
                {(tenants || []).map((t) => <option key={t.id} value={t.id}>{t.biz_name ? `${t.biz_name} · ${t.name}` : t.name}</option>)}
              </select>
            </label>
            <div className="form-section full">파일</div>
          </div>
          <Uploader link={link} onDone={() => { reload(); setOpen(false); }} />
        </Modal>
      )}
    </div>
  );
}
