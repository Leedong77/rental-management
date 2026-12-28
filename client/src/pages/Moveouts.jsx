import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useFetch, PageHead, Section, Modal, Empty, Badge, Won, dday, Tabs, Confirm } from '../ui.jsx';
import { api, todayStr } from '../api.js';
import { tenantLabel } from '../lease.jsx';
import MoveoutForm, { CHECKLIST } from '../components/MoveoutForm.jsx';
import { Gallery } from '../components/Photos.jsx';

const MOVEOUT_CATS = ['퇴실 사진', '퇴실 서류'];

const dot = (s) => (s || '').replaceAll('-', '.');
const CamIcon = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: '-2px' }}>
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" />
  </svg>
);
const firstLine = (s) => String(s || '').split(/\r?\n/)[0];
const daysUntil = (ymd) => Math.round((new Date(ymd + 'T00:00:00') - new Date(todayStr() + 'T00:00:00')) / 86400000);

/** 퇴실 한 건 상세 (오른쪽 패널) */
function MoveoutDetail({ m, onClose, onEdit, onChanged }) {
  const done = CHECKLIST.filter(([k]) => m.checklist[k]).length;
  const [docs] = useFetch(`/documents?contract_id=${m.contract_id}`, [m.photo_count]);
  const files = docs?.filter((d) => MOVEOUT_CATS.includes(d.category));
  async function markRefunded() {
    await api.put(`/moveouts/${m.contract_id}`, { ...m, refunded_date: todayStr() });
    onChanged();
  }
  return (
    <Modal title={tenantLabel(m)} sub={`${m.building_name} ${m.unit_name} · 퇴실 ${dot(m.moveout_date)}`} onClose={onClose} wide>
      <div className="detail">
        {m.memo && <div className="note-box" style={{ marginTop: 0, marginBottom: 14 }}><b>퇴실 특이사항</b>{m.memo}</div>}
        <div className="detail-stats">
          <div><span>보증금</span><b><Won v={m.deposit} /></b></div>
          <div><span>공제</span><b className={m.deduction ? 'neg' : ''}><Won v={m.deduction} /></b></div>
          <div className="em"><span>반환액</span><b><Won v={m.refund_amount} /></b></div>
        </div>

        <div className="form-section">퇴실 사진·서류<span>{files ? `${files.length}개` : ''}</span></div>
        <Gallery docs={files} empty="첨부된 사진이나 서류가 없습니다." />

        <div className="form-section">계약</div>
        <dl className="info">
          <dt>임차인</dt><dd>{m.tenant_name}{m.biz_name && <span className="muted"> · {m.biz_name}</span>}{m.tenant_phone && <span className="muted"> · {m.tenant_phone}</span>}</dd>
          <dt>호실</dt><dd>{m.building_name} {m.unit_name}</dd>
          <dt>계약 기간</dt><dd>{dot(m.start_date)} – {dot(m.end_date)}</dd>
          <dt>월세·관리비</dt><dd><Won v={m.rent} /> · <Won v={m.mgmt_fee} /></dd>
          <dt>밀린 월세</dt><dd>{m.unpaid_total ? <span className="neg"><Won v={m.unpaid_total} /> (공제에 넣었는지 확인)</span> : <span className="muted">없음</span>}</dd>
        </dl>

        <div className="form-section">퇴실<span>{done} / {CHECKLIST.length} 확인</span></div>
        <dl className="info">
          <dt>퇴실일</dt><dd>{dot(m.moveout_date)} {m.moveout_date >= todayStr() && <Badge tone="amber">예정</Badge>}</dd>
          <dt>공제 내역</dt><dd className="pre">{m.deduction_detail || <span className="muted">없음</span>}</dd>
          <dt>보증금 반환</dt>
          <dd>{m.refunded_date ? <Badge tone="green">{dot(m.refunded_date)} 반환 완료</Badge> : <Badge tone={m.moveout_date <= todayStr() ? 'red' : 'amber'}>반환 대기</Badge>}</dd>
        </dl>
        <ul className="checklist-view">
          {CHECKLIST.map(([k, label]) => (
            <li key={k} className={m.checklist[k] ? 'on' : ''}>
              <span className="tick">{m.checklist[k] ? '✓' : ''}</span>{label}
            </li>
          ))}
        </ul>
      </div>
      <div className="form-actions">
        <Link className="btn ghost" to={`/contracts/${m.contract_id}`}>계약 화면</Link>
        <span style={{ flex: 1 }} />
        {!m.refunded_date && m.moveout_date <= todayStr() && <button className="btn" onClick={markRefunded}>오늘 반환 완료로</button>}
        <button className="btn primary" onClick={onEdit}>수정</button>
      </div>
    </Modal>
  );
}

export default function Moveouts() {
  const [list, reload] = useFetch('/moveouts');
  const [active, reloadActive] = useFetch('/contracts?status=active');
  const [view, setView] = useState(null); // 상세보기 중인 퇴실
  const [form, setForm] = useState(null); // {contract, existing} 입력/수정
  const [tab, setTab] = useState('all');
  const [ask, setAsk] = useState(null); // 퇴실 처리 확인할 계약

  if (!list || !active) return null;
  const t = todayStr();
  const planned = list.filter((m) => m.moveout_date >= t).sort((a, b) => a.moveout_date.localeCompare(b.moveout_date));
  const past = list.filter((m) => m.moveout_date < t);
  const shownPast = tab === 'waiting' ? past.filter((m) => !m.refunded_date) : past;
  // 아직 퇴실 처리 안 했지만 곧 만료되는 계약
  const expiring = active.filter((c) => c.days_left <= 60);
  const waiting = list.filter((m) => !m.refunded_date && m.moveout_date < t);
  const dueCount = waiting.length + planned.filter((m) => m.moveout_date === t && !m.refunded_date).length;
  const reloadAll = () => { reload(); reloadActive(); };
  const openDetail = (m) => setView(m);
  const fresh = (m) => list.find((x) => x.id === m?.id) || m;

  return (
    <div className="page">
      <PageHead title="퇴실" sub={dueCount ? `보증금 반환 대기 ${dueCount}건` : '반환 대기 없음'} />

      <Section title="퇴실 및 계약 만료" count={planned.length + expiring.length}>
        {planned.length + expiring.length === 0 ? <Empty>예정된 퇴실이 없습니다</Empty> : (
          <div className="scroll-x">
            <table>
              <thead><tr><th>임차인</th><th>퇴실일 / 만료일</th><th>상태</th><th className="r">보증금</th><th className="r">반환액</th><th></th></tr></thead>
              <tbody>
                {planned.map((m) => (
                  <tr key={'m' + m.id} className="clickable" onClick={() => openDetail(m)}>
                    <td><span className="strong">{tenantLabel(m)}</span><span className="sub">{m.building_name} {m.unit_name}</span>{m.memo && <span className="sub note-line">특이사항 · {firstLine(m.memo)}</span>}</td>
                    <td className="nowrap">{dot(m.moveout_date)} <span className="muted small">{m.moveout_date === t ? '오늘' : `D-${daysUntil(m.moveout_date)}`}</span>{m.photo_count > 0 && <span className="sub"><CamIcon /> {m.photo_count}</span>}</td>
                    <td><Badge tone={m.moveout_date === t && !m.refunded_date ? 'red' : 'amber'}>{m.moveout_date === t && !m.refunded_date ? '반환 대기' : '퇴실 확정'}</Badge></td>
                    <td className="r"><Won v={m.deposit} /></td>
                    <td className="r strong"><Won v={m.refund_amount} /></td>
                    <td className="r"><button className="btn sm" onClick={(e) => { e.stopPropagation(); openDetail(m); }}>상세보기</button></td>
                  </tr>
                ))}
                {expiring.map((c) => (
                  <tr key={'c' + c.id}>
                    <td><Link className="strong" to={`/contracts/${c.id}`}>{tenantLabel(c)}</Link><span className="sub">{c.building_name} {c.unit_name}</span></td>
                    <td className="nowrap">{dot(c.end_date)} <span style={{ marginLeft: 4 }}>{dday(c.days_left)}</span></td>
                    <td>{c.days_left < 0 ? '계약 만료' : c.days_left === 0 ? '오늘 만료' : '만료 예정'}</td>
                    <td className="r"><Won v={c.deposit} /></td>
                    <td className="r muted">–</td>
                    <td className="r"><button className="btn sm" onClick={() => setAsk(c)}>퇴실 처리</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section
        title="퇴실 기록"
        count={past.length}
        actions={<Tabs value={tab} onChange={setTab} items={[['all', '전체', past.length], ['waiting', '반환 대기', waiting.length]]} />}
      >
        {shownPast.length === 0 ? <Empty>{tab === 'waiting' ? '반환 대기 중인 보증금이 없습니다' : '퇴실 기록이 없습니다'}</Empty> : (
          <div className="scroll-x">
            <table>
              <thead><tr><th>임차인</th><th>퇴실일</th><th>점검</th><th>보증금 반환</th><th className="r">보증금</th><th className="r">공제</th><th className="r">반환액</th><th></th></tr></thead>
              <tbody>
                {shownPast.map((m) => {
                  const done = CHECKLIST.filter(([k]) => m.checklist[k]).length;
                  return (
                    <tr key={m.id} className="clickable" onClick={() => openDetail(m)}>
                      <td><span className="strong">{tenantLabel(m)}</span><span className="sub">{m.building_name} {m.unit_name}</span>{m.memo && <span className="sub note-line">특이사항 · {firstLine(m.memo)}</span>}</td>
                      <td className="nowrap">{dot(m.moveout_date)}{m.photo_count > 0 && <span className="sub"><CamIcon /> {m.photo_count}</span>}</td>
                      <td>{done === CHECKLIST.length ? <Badge tone="green">완료</Badge> : <Badge tone="amber">{done} / {CHECKLIST.length}</Badge>}</td>
                      <td>{m.refunded_date ? <Badge tone="green">{dot(m.refunded_date)} 완료</Badge> : <Badge tone="red">반환 대기</Badge>}</td>
                      <td className="r"><Won v={m.deposit} /></td>
                      <td className="r">{m.deduction ? <Won v={m.deduction} /> : <span className="muted">–</span>}</td>
                      <td className="r strong"><Won v={m.refund_amount} /></td>
                      <td className="r"><button className="btn sm" onClick={(e) => { e.stopPropagation(); openDetail(m); }}>상세보기</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {ask && (
        <Confirm
          title={`${tenantLabel(ask)} 퇴실 처리할까요?`}
          tone="warn"
          confirmLabel="퇴실 처리"
          onCancel={() => setAsk(null)}
          onConfirm={() => { setForm({ contract: ask }); setAsk(null); }}
        >
          퇴실일과 보증금 정산, 특이사항을 입력하는 창이 열려요.
          <div className="box">
            <div><span>호실</span><b>{ask.building_name} {ask.unit_name}</b></div>
            <div><span>계약 종료일</span><b>{dot(ask.end_date)}</b></div>
            <div><span>보증금</span><b><Won v={ask.deposit} /></b></div>
          </div>
        </Confirm>
      )}
      {view && !form && (
        <MoveoutDetail
          m={fresh(view)}
          onClose={() => setView(null)}
          onEdit={() => setForm({ contract: { ...fresh(view), id: view.contract_id }, existing: fresh(view) })}
          onChanged={reloadAll}
        />
      )}
      {form && (
        <Modal
          title={form.existing ? '퇴실 정보 수정' : '퇴실 처리'}
          sub={`${form.contract.building_name} ${form.contract.unit_name} · ${tenantLabel(form.contract)}`}
          onClose={() => setForm(null)}
          wide
        >
          <MoveoutForm
            contract={form.contract}
            existing={form.existing}
            onCancel={() => setForm(null)}
            onSaved={() => { setForm(null); reloadAll(); }}
          />
        </Modal>
      )}
    </div>
  );
}
