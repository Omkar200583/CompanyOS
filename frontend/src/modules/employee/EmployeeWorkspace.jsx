import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import IC, { StatCard, Empty, ErrBox } from '../../components.jsx';
import { fmtDT } from '../../format.js';
import { useStore } from '../../store.jsx';
import { roleServices } from '../../services/roles.service.js';
import { isInFlight, isOpenStatus } from '../../shared/utilities/jobStatus.js';

/**
 * EMPLOYEE workspace — assigned work: expert queue, department cases,
 * deadlines, documents and notifications. Data: `/workbench/queue`,
 * `/service-requests`, `/departments`, `/notifications`.
 */
const REQ_BADGE = {
  DRAFT: 'b-uploaded',
  DOCS_PENDING: 'b-pending_approval',
  IN_PROGRESS: 'b-processing',
  AWAITING_EXPERT: 'b-pending_approval',
  COMPLETED: 'b-completed',
  REJECTED: 'b-invalid', FAILED: 'b-invalid',
};

export default function EmployeeWorkspace() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const [tab, setTab] = useState('overview');
  const [queue, setQueue] = useState([]);
  const [queueErr, setQueueErr] = useState('');
  const [cases, setCases] = useState([]);
  const [casesErr, setCasesErr] = useState('');

  useEffect(() => {
    actions.loadNotifications();
    roleServices
      .employeeQueue('AWAITING_EXPERT')
      .then(setQueue)
      .catch((e) => setQueueErr(e.message || 'Workbench queue unavailable'));
    roleServices
      .employeeCases()
      .then(setCases)
      .catch((e) => setCasesErr(e.message || 'Department cases unavailable'));
  }, []);

  const requests = state.serviceRequests || [];
  const notifications = (state.notifications || []).slice(0, 8);
  const myOpen = requests.filter((r) => isInFlight(r.processingStatus));
  const done = requests.filter((r) => r.processingStatus === 'COMPLETED');
  const now = Date.now();
  const deadlines = [...requests]
    .filter((r) => r.slaDueAt && isOpenStatus(r.processingStatus))
    .sort((a, b) => new Date(a.slaDueAt) - new Date(b.slaDueAt));
  const overdue = deadlines.filter((r) => new Date(r.slaDueAt).getTime() < now);

  const TABS = [
    ['overview', 'Overview'],
    ['assigned', 'Assigned tasks'],
    ['pending', 'Pending'],
    ['completed', 'Completed'],
    ['deadlines', 'Deadlines'],
    ['documents', 'Documents'],
    ['notifications', 'Notifications'],
  ];

  return (
    <div className="view active">
      <div className="view-body" style={{ display: 'grid', gap: 18 }}>
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0 }}>Employee workspace</h2>
            <p className="sub" style={{ margin: '4px 0 0' }}>
              {state.user?.name} · {myOpen.length} open · {overdue.length} overdue · {done.length} completed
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
              <StatCard icon={IC.inbox} icBg="var(--warning-soft)" icColor="var(--warning)" val={myOpen.length} label="Open engagements" />
              <StatCard icon={IC.checkSquare} icBg="var(--warning-soft)" icColor="var(--warning)" val={queue.length} label="Awaiting my sign-off" />
              <StatCard icon={IC.check} icBg="var(--success-soft)" icColor="var(--success)" val={done.length} label="Completed" />
              <StatCard icon={IC.clock} icBg="var(--danger-soft, var(--secondary-soft))" icColor="var(--danger, var(--secondary))" val={overdue.length} label="Overdue SLA" />
            </div>
            <div className="grid g-2">
              <div className="card">
                <div className="card-h"><h2>Next deadlines</h2>
                  <span className="right"><button className="btn sm ghost" onClick={() => setTab('deadlines')}>All →</button></span>
                </div>
                <div className="card-b">
                  {deadlines.length ? deadlines.slice(0, 5).map((r) => {
                    const late = new Date(r.slaDueAt).getTime() < now;
                    return (
                      <div key={r.id} className="flex" style={{ justifyContent: 'space-between', padding: '6px 0', gap: 8 }}>
                        <span style={{ minWidth: 0 }}><b style={{ fontSize: 13 }}>{r.title}</b><span className="cellsub" style={{ display: 'block' }}>{r.requestedDomain}</span></span>
                        <span className={`badge ${late ? 'b-invalid' : 'b-uploaded'}`}>{fmtDT(r.slaDueAt)}</span>
                      </div>
                    );
                  }) : <Empty>No deadlines on the horizon.</Empty>}
                </div>
              </div>
              <div className="card">
                <div className="card-h"><h2>AI assistance</h2></div>
                <div className="card-b">
                  <p style={{ marginTop: 0, fontSize: 13.5 }}>
                    Ask the assistant about your assigned work, a deliverable's status or department processes. It is
                    connected to the backend AI workflow and scoped to your permissions.
                  </p>
                  <div className="flex" style={{ gap: 8 }}>
                    <button className="btn" onClick={() => navigate('/employee/tasks')}>Open workbench</button>
                    <button className="btn" onClick={() => navigate('/employee/submissions')}>Ask the assistant</button>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}

        {(tab === 'assigned' || tab === 'pending') && (
          <div className="card">
            <div className="card-h">
              <h2>{tab === 'assigned' ? 'Assigned tasks — expert queue' : 'Pending work'}</h2>
              <span className="sub">live from /workbench/queue</span>
              <span className="right"><button className="btn sm primary" onClick={() => navigate('/employee/tasks')}>Open workbench →</button></span>
            </div>
            <div className="card-b">
              {queueErr ? (
                <ErrBox e={{ code: 'WORKBENCH', message: queueErr }} />
              ) : queue.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Engagement</th><th>Client</th><th>Domain</th><th>SLA due</th><th>Sign-off</th></tr></thead>
                    <tbody>
                      {queue.map((item) => {
                        const sr = item.serviceRequest || item;
                        return (
                          <tr key={sr.id} className="rowlink" onClick={() => navigate('/employee/tasks')}>
                            <td><span className="cellmain">{sr.title}</span></td>
                            <td>{item.clientCompany?.name || sr.clientCompanyId || '—'}</td>
                            <td><span className="chip">{sr.requestedDomain}</span></td>
                            <td>{fmtDT(sr.slaDueAt)}</td>
                            <td><span className="badge b-pending_approval">{item.deliverable?.expertSignOff?.status || 'pending'}</span></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>No items in the expert queue right now.</Empty>
              )}
            </div>
          </div>
        )}

        {tab === 'completed' && (
          <div className="card">
            <div className="card-h"><h2>Completed engagements</h2></div>
            <div className="card-b">
              {done.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Title</th><th>Domain</th><th>Status</th><th>SLA due</th></tr></thead>
                    <tbody>
                      {done.map((r) => (
                        <tr key={r.id}>
                          <td><span className="cellmain">{r.title}</span></td>
                          <td><span className="chip">{r.requestedDomain}</span></td>
                          <td><span className="badge b-completed">COMPLETED</span></td>
                          <td>{fmtDT(r.slaDueAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Empty>Nothing completed yet.</Empty>}
            </div>
          </div>
        )}

        {tab === 'deadlines' && (
          <div className="card">
            <div className="card-h"><h2>Deadlines & SLA</h2></div>
            <div className="card-b">
              {deadlines.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Title</th><th>Domain</th><th>Due</th><th>Status</th></tr></thead>
                    <tbody>
                      {deadlines.map((r) => {
                        const late = new Date(r.slaDueAt).getTime() < now;
                        return (
                          <tr key={r.id}>
                            <td><span className="cellmain">{r.title}</span></td>
                            <td><span className="chip">{r.requestedDomain}</span></td>
                            <td>{fmtDT(r.slaDueAt)}</td>
                            <td><span className={`badge ${late ? 'b-invalid' : REQ_BADGE[r.processingStatus] || 'b-uploaded'}`}>{late ? 'OVERDUE' : r.processingStatus}</span></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : <Empty>No open deadlines.</Empty>}
            </div>
          </div>
        )}

        {tab === 'documents' && (
          <div className="card">
            <div className="card-h"><h2>Engagement documents</h2></div>
            <div className="card-b" style={{ display: 'grid', gap: 8 }}>
              {requests.flatMap((sr) => (sr.inputDocuments || []).map((d) => (
                <div key={d.documentId} className="flex" style={{ justifyContent: 'space-between', gap: 10 }}>
                  <span><b style={{ fontSize: 13 }}>{d.originalName}</b><span className="cellsub"> · {sr.title}</span></span>
                  <span className="chip">{d.documentType || 'client-doc'}</span>
                </div>
              )))}
              {!requests.some((r) => (r.inputDocuments || []).length) && <Empty>No documents attached to current engagements.</Empty>}
            </div>
          </div>
        )}

        {tab === 'notifications' && (
          <div className="card">
            <div className="card-h"><h2>Notifications</h2>
              <span className="right"><button className="btn sm ghost" onClick={() => navigate('/employee/notifications')}>Notification center →</button></span>
            </div>
            <div className="card-b" style={{ display: 'grid', gap: 8 }}>
              {notifications.length ? notifications.map((n) => (
                <div key={n.id} style={{ display: 'grid', gap: 2 }}>
                  <span><b style={{ fontSize: 13 }}>{n.title}</b> <span className={`badge ${n.severity === 'critical' ? 'b-invalid' : n.severity === 'warning' ? 'b-pending_approval' : 'b-approved'}`}>{n.severity}</span></span>
                  <span className="cellsub">{n.message}</span>
                </div>
              )) : <Empty>No notifications.</Empty>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
