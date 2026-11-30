import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import IC, { StatCard, Empty, ErrBox } from '../../components.jsx';
import { fmtD, fmtDT, pendingApprovals } from '../../format.js';
import { useStore } from '../../store.jsx';
import { roleServices } from '../../services/roles.service.js';

/**
 * MANAGER workspace — team management, assignments, department operations,
 * workflow & SLA monitoring, approvals and reports. Data: `/users`,
 * `/service-requests`, `/sla/compliance`, `/workbench/queue`, store data.
 */
export default function ManagerWorkspace() {
  const { state, actions, refreshAll } = useStore();
  const navigate = useNavigate();
  const [tab, setTab] = useState('overview');
  const [sla, setSla] = useState(null);
  const [slaErr, setSlaErr] = useState('');
  const [queue, setQueue] = useState([]);

  useEffect(() => {
    refreshAll();
    actions.loadNotifications();
    roleServices
      .slaCompliance()
      .then(setSla)
      .catch((e) => setSlaErr(e.message || 'SLA compliance unavailable'));
    roleServices
      .employeeQueue('AWAITING_EXPERT')
      .then(setQueue)
      .catch(() => {});
  }, []);

  const users = state.users || [];
  const requests = state.serviceRequests || [];
  const pending = pendingApprovals(state.approvals || []);
  const executions = state.executions || [];
  const activeExecs = executions.filter((e) => ['queued', 'running', 'waiting_for_input'].includes(e.status));

  const TABS = [
    ['overview', 'Overview'],
    ['team', 'Team'],
    ['assignments', 'Assignments'],
    ['operations', 'Department ops'],
    ['workflow', 'Workflow monitor'],
    ['sla', 'SLA'],
    ['approvals', 'Approvals'],
    ['reports', 'Reports'],
  ];

  return (
    <div className="view active">
      <div className="view-body" style={{ display: 'grid', gap: 18 }}>
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0 }}>Manager workspace</h2>
            <p className="sub" style={{ margin: '4px 0 0' }}>
              {users.length} team members · {requests.length} engagements · {activeExecs.length} live workflows · {pending.length} approvals pending
            </p>
          </div>
          <div className="tabs" style={{ flexWrap: 'wrap' }}>
            {TABS.map(([k, label]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>
        </div>

        {tab === 'overview' && (
          <>
            <div className="grid g-stats">
              <StatCard icon={IC.users} icBg="var(--primary-soft)" icColor="var(--primary)" val={users.length} label="Team members" />
              <StatCard icon={IC.inbox} icBg="var(--warning-soft)" icColor="var(--warning)" val={pending.length} label="Pending approvals" />
              <StatCard icon={IC.activity} icBg="var(--primary-soft)" icColor="var(--primary)" val={activeExecs.length} label="Live workflows" />
              <StatCard icon={IC.checkSquare} icBg="var(--warning-soft)" icColor="var(--warning)" val={queue.length} label="Awaiting expert sign-off" />
              <StatCard icon={IC.shield} icBg="var(--success-soft)" icColor="var(--success)" val={sla ? (sla.slaCompliancePercent ?? '—') + '%' : '—'} label="SLA compliance" />
            </div>
            <div className="grid g-2">
              <div className="card">
                <div className="card-h"><h2>Team</h2>
                  <span className="right"><button className="btn sm ghost" onClick={() => setTab('team')}>Manage →</button></span>
                </div>
                <div className="card-b">
                  {users.length ? users.slice(0, 6).map((u) => (
                    <div key={u.id} className="flex" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
                      <span><b style={{ fontSize: 13 }}>{u.name}</b><span className="cellsub"> · {u.email}</span></span>
                      <span className="badge b-neutral">{u.role}</span>
                    </div>
                  )) : <Empty>No team members loaded.</Empty>}
                </div>
              </div>
              <div className="card">
                <div className="card-h"><h2>Live executions</h2>
                  <span className="right"><button className="btn sm ghost" onClick={() => navigate('/manager/operations')}>Monitor →</button></span>
                </div>
                <div className="card-b">
                  {activeExecs.length ? activeExecs.slice(0, 5).map((e) => (
                    <div key={e.executionId} className="flex" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
                      <code style={{ fontSize: 12 }}>{e.executionId?.slice(0, 14)}…</code>
                      <span className={`badge ${e.status === 'waiting_for_input' ? 'b-pending_approval' : 'b-processing'}`}>{e.status}</span>
                    </div>
                  )) : <Empty>No workflows running.</Empty>}
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'team' && (
          <div className="card">
            <div className="card-h"><h2>Team management</h2>
              <span className="sub">role changes &amp; status (admin-level edits require the admin role)</span>
              <span className="right"><button className="btn sm primary" onClick={() => navigate('/manager/team')}>Open team manager →</button></span>
            </div>
            <div className="card-b">
              {users.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Member</th><th>Role</th><th>Status</th><th>Joined</th></tr></thead>
                    <tbody>
                      {users.map((u) => (
                        <tr key={u.id}>
                          <td><span className="cellmain">{u.name}</span><span className="cellsub" style={{ display: 'block' }}>{u.email}</span></td>
                          <td><span className="badge b-neutral">{u.role}</span></td>
                          <td>{u.isActive ? <span className="badge b-approved">Active</span> : <span className="badge b-invalid">Disabled</span>}</td>
                          <td>{fmtD(u.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Empty>No team members visible for your role.</Empty>}
            </div>
          </div>
        )}

        {tab === 'assignments' && (
          <div className="card">
            <div className="card-h"><h2>Employee assignments</h2>
              <span className="right"><button className="btn sm ghost" onClick={() => navigate('/employee/tasks')}>Workbench →</button></span>
            </div>
            <div className="card-b">
              {queue.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Engagement</th><th>Client</th><th>Domain</th><th>SLA due</th><th>Status</th></tr></thead>
                    <tbody>
                      {queue.map((item) => {
                        const sr = item.serviceRequest || item;
                        return (
                          <tr key={sr.id}>
                            <td><span className="cellmain">{sr.title}</span></td>
                            <td>{item.clientCompany?.name || '—'}</td>
                            <td><span className="chip">{sr.requestedDomain}</span></td>
                            <td>{fmtDT(sr.slaDueAt)}</td>
                            <td><span className="badge b-pending_approval">{sr.processingStatus}</span></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : <Empty>No assignments in the expert queue.</Empty>}
            </div>
          </div>
        )}

        {tab === 'operations' && (
          <div className="card">
            <div className="card-h"><h2>Department operations</h2>
              <span className="right"><button className="btn sm ghost" onClick={() => navigate('/manager/departments')}>Departments board →</button></span>
            </div>
            <div className="card-b">
              <div className="flex" style={{ gap: 8, flexWrap: 'wrap' }}>
                {Object.entries(
                  requests.reduce((acc, r) => {
                    const d = r.requestedDomain || 'GENERAL';
                    acc[d] = (acc[d] || 0) + 1;
                    return acc;
                  }, {}),
                ).map(([d, n]) => <span className="tag" key={d}>{d} · {n}</span>)}
              </div>
              {!requests.length && <Empty>No department engagements yet.</Empty>}
            </div>
          </div>
        )}

        {tab === 'workflow' && (
          <div className="card">
            <div className="card-h"><h2>Workflow monitoring</h2>
              <span className="right"><button className="btn sm ghost" onClick={() => navigate('/manager/operations')}>Workflow monitor →</button></span>
            </div>
            <div className="card-b">
              {executions.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Execution</th><th>Status</th><th>Updated</th></tr></thead>
                    <tbody>
                      {executions.slice(0, 8).map((e) => (
                        <tr key={e.executionId} className="rowlink" onClick={() => navigate('/manager/operations')}>
                          <td><code>{e.executionId?.slice(0, 18)}…</code></td>
                          <td><span className={`badge ${e.status === 'completed' ? 'b-completed' : e.status === 'waiting_for_input' ? 'b-pending_approval' : 'b-processing'}`}>{e.status}</span></td>
                          <td>{fmtDT(e.updatedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Empty>No executions recorded.</Empty>}
            </div>
          </div>
        )}

        {tab === 'sla' && (
          <div className="card">
            <div className="card-h"><h2>SLA compliance</h2>
              <span className="sub">from /sla/compliance</span>
              <span className="right"><button className="btn sm ghost" onClick={() => navigate('/manager/sla')}>Phase 3 SLA tools →</button></span>
            </div>
            <div className="card-b">
              {slaErr ? (
                <ErrBox e={{ code: 'SLA', message: slaErr }} />
              ) : sla ? (
                <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 10 }}>
                  <div><b>{sla.slaCompliancePercent ?? '—'}%</b><div className="cellsub">compliance</div></div>
                  <div><b>{sla.breachedCount ?? 0}</b><div className="cellsub">breached</div></div>
                  <div><b>{sla.atRiskCount ?? 0}</b><div className="cellsub">at risk</div></div>
                  <div><b>{sla.totalRequests ?? '—'}</b><div className="cellsub">total requests</div></div>
                </div>
              ) : (
                <Empty>Loading SLA data…</Empty>
              )}
            </div>
          </div>
        )}

        {tab === 'approvals' && (
          <div className="card">
            <div className="card-h"><h2>Approval queue</h2>
              <span className="right"><button className="btn sm primary" onClick={() => navigate('/manager/approvals')}>Approval workspace →</button></span>
            </div>
            <div className="card-b">
              {pending.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Invoice</th><th>Vendor</th><th>Waiting since</th></tr></thead>
                    <tbody>
                      {pending.map((a) => (
                        <tr key={a.approvalId}>
                          <td><span className="cellmain">{a.invoiceNumber || a.invoiceId}</span></td>
                          <td>{a.vendorName || '—'}</td>
                          <td>{(a.createdAt || '').slice(0, 10)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Empty>No approvals pending.</Empty>}
            </div>
          </div>
        )}

        {tab === 'reports' && (
          <div className="card">
            <div className="card-h"><h2>Reports</h2></div>
            <div className="card-b" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => actions.exportCsv()}>Export invoice CSV</button>
              <button className="btn" onClick={() => navigate('/manager/reports')}>Financial analytics →</button>
              <button className="btn" onClick={() => navigate('/manager/notifications')}>Audit timeline →</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
