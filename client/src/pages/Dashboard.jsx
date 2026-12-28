import React from 'react';
import { Link } from 'react-router-dom';
import { useFetch, PageHead, Section, Stats, Stat, Empty, Won, dday, payDayLabel } from '../ui.jsx';
import { tenantLabel } from '../lease.jsx';

const dot = (s) => (s || '').replaceAll('-', '.');

function Todo({ to, tone, title, desc, right, amount }) {
  return (
    <li>
      <Link to={to}>
        <span className={'todo-mark ' + tone} />
        <span className="todo-text">
          <span className="todo-title">{title}</span>
          {desc && <span className="todo-desc">{desc}</span>}
        </span>
        <span className="todo-right">{amount ? <Won v={amount} /> : right}</span>
        <span className="todo-arrow">›</span>
      </Link>
    </li>
  );
}

export default function Dashboard() {
  const [d] = useFetch('/dashboard');
  if (!d) return null;
  const m = Number(d.month.split('-')[1]);
  const rate = d.due ? Math.round((d.paid / d.due) * 100) : 0;
  const owed = d.unpaid.reduce((s, r) => s + (r.due - r.paid), 0);
  const today = new Date(d.today + 'T00:00:00').toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });
  const todos = d.todos;

  return (
    <div className="page">
      <PageHead title={`${m}월 장부`} sub={today} />

      <Stats>
        <Stat label={`${m}월 수납`} bar={rate} sub={<>청구 <Won v={d.due} /> 중 {rate}%</>} to="/payments"><Won v={d.paid} /></Stat>
        <Stat label="미수금" tone={owed ? 'neg' : ''} sub={`미납 ${d.unpaid.length}건`} to="/payments"><Won v={owed} /></Stat>
        <Stat label="입주" sub={`공실 ${d.units - d.occupied}실`} to="/buildings">{d.occupied}<span className="unit">/ {d.units}실</span></Stat>
        <Stat label="보증금 총액" sub="미반환 보증금 포함"><Won v={d.deposits} man /></Stat>
      </Stats>

      <Section title="할 일" count={todos.length || undefined}>
        {todos.length === 0 ? (
          <div className="todo-empty">
            <span className="todo-mark ok" />
            <span><b>처리할 업무가 없습니다</b><small>세금계산서는 매월 말일 5일 전부터 표시됩니다</small></span>
          </div>
        ) : (
          <ul className="todo">{todos.map((t, i) => <Todo key={i} {...t} />)}</ul>
        )}
      </Section>

      <div className="grid2">
        <Section title="미납" count={d.unpaid.length} actions={<Link to="/payments">월세 수납 →</Link>}>
          {d.unpaid.length === 0 ? <Empty>납부일이 지난 미납이 없습니다</Empty> : (
            <table>
              <tbody>
                {d.unpaid.map((r) => (
                  <tr key={r.contract_id + r.month}>
                    <td>
                      <Link className="strong" to={`/contracts/${r.contract_id}`}>{tenantLabel(r)}</Link>
                      <span className="sub">{r.building_name} {r.unit_name} · {Number(r.month.slice(5))}월분 · {payDayLabel(r.pay_day)}</span>
                    </td>
                    <td className="muted nowrap">{r.tenant_phone}</td>
                    <td className="r neg"><Won v={r.due - r.paid} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <Section title="계약 만료 현황" count={d.expiring.length} actions={<span className="muted small">만료 및 60일 이내 예정</span>}>
          {d.expiring.length === 0 ? <Empty>60일 안에 끝나는 계약이 없습니다</Empty> : (
            <table>
              <tbody>
                {d.expiring.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link className="strong" to={`/contracts/${c.id}`}>{tenantLabel(c)}</Link>
                      <span className="sub">{c.building_name} {c.unit_name}</span>
                    </td>
                    <td className="muted nowrap">{dot(c.end_date)}</td>
                    <td className="r">{dday(c.days_left)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      </div>

      <div className="grid2">
        <Section title="공실" count={d.vacant.length} actions={<Link to="/buildings">건물·호실 →</Link>}>
          {d.vacant.length === 0 ? <Empty>공실이 없습니다</Empty> : (
            <div className="chips">{d.vacant.map((u) => <span className="tag" key={u.id}>{u.building_name} {u.unit_name}</span>)}</div>
          )}
        </Section>

        <Section title="보증금 반환 대기" count={d.pendingRefunds.length} actions={<Link to="/moveouts">퇴실 →</Link>}>
          {d.pendingRefunds.length === 0 ? <Empty>반환 대기 중인 보증금이 없습니다</Empty> : (
            <table>
              <tbody>
                {d.pendingRefunds.map((x) => (
                  <tr key={x.id}>
                    <td><Link className="strong" to={`/contracts/${x.contract_id}`}>{x.tenant_name}</Link><span className="sub">{x.building_name} {x.unit_name}</span></td>
                    <td className="muted nowrap">{dot(x.moveout_date)} 퇴실</td>
                    <td className="r"><Won v={x.refund_amount} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      </div>
    </div>
  );
}
