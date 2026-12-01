import React from 'react';
import { useStore } from '../../store.jsx';
import { fmtDT } from '../../format.js';
import { DomainHeader, StatusPill } from '../../components/common/DomainPrimitives.jsx';
import { OPS_TABS } from './OperationsDashboard.jsx';

export function ActiveJobsPage() {
  const { state } = useStore();
  const reqs = state.serviceRequests || [];
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="Active Jobs" subtitle="All client jobs currently orchestrated by Manager Agent" tabs={OPS_TABS} activeTab="jobs" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Job</th><th>Domain</th><th>Status</th><th>Updated</th></tr></thead>
          <tbody>
            {reqs.length ? reqs.map((r, i) => (
              <tr key={r.id || i}><td><b>{r.title}</b></td><td><code>{r.requestedDomain}</code></td><td><StatusPill status={r.processingStatus} /></td><td>{fmtDT(r.updatedAt)}</td></tr>
            )) : <tr><td colSpan={4} className="muted">All active jobs are visible on the Control Center tab.</td></tr>}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}

export function OpsWorkflowMonitorPage() {
  const { state } = useStore();
  const execs = state.executions || [];
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="LangGraph Workflow Monitor" subtitle="Node-by-node state transitions and execution latency" tabs={OPS_TABS} activeTab="workflows" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Execution ID</th><th>Current Node</th><th>Status</th><th>Started</th></tr></thead>
          <tbody>
            {execs.length ? execs.map((e, i) => (
              <tr key={e.id || e._id || i}><td><code>{String(e.id || e._id || i).slice(-8)}</code></td><td>{e.currentNode || 'manager'}</td><td><StatusPill status={e.status} /></td><td>{fmtDT(e.createdAt)}</td></tr>
            )) : <tr><td colSpan={4} className="muted">No active LangGraph executions in queue.</td></tr>}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}

export function TaskManagementPage() {
  const { state } = useStore();
  const queue = state.workbenchQueue || [];
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="Task Management" subtitle="Agent sub-tasks and specialist assignments" tabs={OPS_TABS} activeTab="tasks" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Task</th><th>Assigned Role</th><th>Priority</th><th>Status</th></tr></thead>
          <tbody>
            {queue.length ? queue.map((t, i) => (
              <tr key={t.id || i}><td><b>{t.title || t.taskName}</b></td><td>{t.assignedRole || 'Specialist'}</td><td>{t.priority || 'Normal'}</td><td><StatusPill status={t.status || 'Open'} /></td></tr>
            )) : <tr><td colSpan={4} className="muted">No unassigned specialist tasks pending.</td></tr>}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}

export function HumanReviewPage() {
  const { state, actions } = useStore();
  const pending = (state.approvals || []).filter((a) => a.status === 'pending' || a.status === 'pending_approval');
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="Human Review Queue" subtitle="Mandatory human decision checkpoints before external actions" tabs={OPS_TABS} activeTab="review" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Item</th><th>Trigger Rule</th><th>Status</th><th>Decision</th></tr></thead>
          <tbody>
            {pending.length ? pending.map((p) => (
              <tr key={p.id || p._id}>
                <td><b>{p.reason || 'Human Review Required'}</b></td>
                <td>Policy Gate</td>
                <td><StatusPill status="Human Review" /></td>
                <td style={{ display: 'flex', gap: 6 }}>
                  <button className="btn sm primary" onClick={() => actions.decideApproval?.(p.id || p._id, 'approve')}>Approve</button>
                  <button className="btn sm" onClick={() => actions.decideApproval?.(p.id || p._id, 'reject')}>Reject</button>
                </td>
              </tr>
            )) : <tr><td colSpan={4} className="muted">Human review queue is clear.</td></tr>}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}
