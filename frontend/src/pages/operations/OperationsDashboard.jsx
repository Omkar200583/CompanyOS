import React, { useEffect, useState } from 'react';
import { useStore } from '../../store.jsx';
import { fmtDT } from '../../format.js';
import { workflowsService } from '../../services/workflows.service.js';
import { DomainHeader, KpiGrid, StatusPill } from '../../components/common/DomainPrimitives.jsx';

export const OPS_TABS = [
  { key: 'overview', label: 'Control Center', to: '/app/domain/operations' },
  { key: 'jobs', label: 'Active Jobs', to: '/app/domain/operations/jobs' },
  { key: 'workflows', label: 'Workflow Monitor', to: '/app/domain/operations/workflows' },
  { key: 'tasks', label: 'Task Management', to: '/app/domain/operations/tasks' },
  { key: 'review', label: 'Human Review', to: '/app/domain/operations/review' },
];

const AGENT_FOR_DOMAIN = {
  ACCOUNTING: 'Finance Agent',
  TAX: 'Tax Agent',
  TAX_GST: 'Tax Agent',
  GST_COMPLIANCE: 'Compliance Agent',
  INSURANCE: 'Insurance Agent',
  RECRUITMENT: 'Recruitment Agent',
  CUSTOMER_SUPPORT: 'Support Agent',
};

const SAMPLE_JOBS = [
  { id: 'job-1', job: 'Client A Bookkeeping', agent: 'Finance Agent', status: 'Processing', duration: '3m 42s' },
  { id: 'job-2', job: 'Client B Tax Preparation', agent: 'Tax Agent', status: 'Human Review', duration: '6m 15s' },
  { id: 'job-3', job: 'Client C Insurance Claim', agent: 'Insurance Agent', status: 'Completed', duration: '2m 10s' },
  { id: 'job-4', job: 'Client D Recruitment', agent: 'Recruitment Agent', status: 'Processing', duration: '4m 55s' },
];

export default function OperationsControlDashboard() {
  const { state } = useStore();
  const [filter, setFilter] = useState('ALL');
  const [localOverrides, setLocalOverrides] = useState({});
  const [controlJobs, setControlJobs] = useState([]);

  useEffect(() => {
    let active = true;
    workflowsService.getControlCenter()
      .then((res) => { if (active && Array.isArray(res?.jobs)) setControlJobs(res.jobs); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const sourceList = controlJobs.length ? controlJobs : (state.serviceRequests || []);
  const liveJobs = sourceList.map((r, idx) => {
    const rawStatus = r.status || r.processingStatus;
    const dom = r.domain || r.requestedDomain;
    return {
      id: r.id || `req-${idx}`,
      job: r.title,
      agent: AGENT_FOR_DOMAIN[dom] || 'Manager Agent',
      status:
        rawStatus === 'COMPLETED'
          ? 'Completed'
          : rawStatus === 'NEEDS_REVIEW' || rawStatus === 'WAITING_APPROVAL' || rawStatus === 'AWAITING_EXPERT'
            ? 'Human Review'
            : rawStatus === 'FAILED'
              ? 'Failed'
              : 'Processing',
      duration: fmtDT(r.updatedAt || r.createdAt),
    };
  });

  const rows = (liveJobs.length ? liveJobs : SAMPLE_JOBS).map((row) => ({
    ...row,
    status: localOverrides[row.id] || row.status,
  }));

  const filtered = filter === 'ALL' ? rows : rows.filter((r) => r.status === filter);
  const humanReviewCount = rows.filter((r) => r.status === 'Human Review').length;
  const failedCount = rows.filter((r) => r.status === 'Failed').length;
  const completedCount = rows.filter((r) => r.status === 'Completed').length;

  return (
    <div className="view active"><div className="view-body">
      <DomainHeader
        title="Operations Control Center"
        subtitle="Real-time AI workflows, agent execution status, failed tasks and human-in-the-loop decisions"
        tabs={OPS_TABS}
        activeTab="overview"
      />
      <KpiGrid items={[
        { label: 'Active Jobs', value: rows.filter((r) => r.status === 'Processing').length },
        { label: 'Pending Human Decisions', value: humanReviewCount },
        { label: 'Failed Tasks', value: failedCount },
        { label: 'Completed Deliverables', value: completedCount },
      ]} />
      <div style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
        {['ALL', 'Processing', 'Human Review', 'Completed', 'Failed'].map((st) => (
          <button key={st} className={`btn sm ${filter === st ? 'primary' : ''}`} onClick={() => setFilter(st)}>{st}</button>
        ))}
      </div>
      <div className="card">
        <div className="card-h"><h2>Live Job Execution Matrix</h2></div>
        <div className="card-b" style={{ padding: 0 }}>
          <table className="tbl">
            <thead><tr><th>Job</th><th>AI Agent</th><th>Status</th><th>Processing Time</th><th>Human Gate</th></tr></thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.id}>
                  <td><b>{row.job}</b></td>
                  <td>{row.agent}</td>
                  <td><StatusPill status={row.status} /></td>
                  <td>{row.duration}</td>
                  <td>
                    {row.status === 'Human Review' ? (
                      <button className="btn sm primary" onClick={() => setLocalOverrides((prev) => ({ ...prev, [row.id]: 'Completed' }))}>Approve & Release</button>
                    ) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div></div>
  );
}
