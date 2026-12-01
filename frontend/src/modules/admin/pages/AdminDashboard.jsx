import React from 'react';
import { Link } from 'react-router-dom';
import IC from '../../../components.jsx';
import { fmtD, fmtDT, money0, pendingApprovals, vendorStats } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { StatCard, Empty } from '../../../shared/components/ui.jsx';
import { StatusBadge } from '../../../shared/components/ui.jsx';
import { usePendingAccessCount } from '../hooks/useAdminOps.js';
import { isOpenStatus } from '../../../shared/utilities/jobStatus.js';

/**
 * ADMIN application dashboard — the company-wide command overview: revenue,
 * people, operations, AI agents, department performance and compliance.
 * Every figure is computed from the store's live backend data.
 */
export default function AdminDashboard() {
  const { state } = useStore();
  // Only approved staff count as team members; pending sign-ups are shown separately.
  const users = (state.users || []).filter((u) => u.isActive && ['manager', 'accountant', 'reviewer', 'EXPERT_REVIEWER'].includes(u.role));
  const accessPending = usePendingAccessCount();
  const clients = state.firmClients || [];
  const requests = state.serviceRequests || [];
  const subscriptions = state.clientSubscriptions || [];
  const invoices = state.invoices || [];
  const approvals = state.approvals || [];
  const ledger = state.billingLedger || [];
  const summary = state.billingSummary || {};
  const executions = state.executions || [];
  const pending = pendingApprovals(approvals);
  const activeExecs = executions.filter((e) => ['queued', 'running', 'waiting_for_input'].includes(e.status));
  const verifiedLedger = ledger.filter((e) => e.status === 'paid');
  const completed = requests.filter((r) => r.processingStatus === 'COMPLETED');
  const activeRequests = requests.filter((r) => isOpenStatus(r.processingStatus));

  const byDomain = requests.reduce((acc, r) => {
    const d = r.requestedDomain || 'GENERAL';
    acc[d] = acc[d] || { total: 0, open: 0, done: 0 };
    acc[d].total += 1;
    if (['COMPLETED'].includes(r.processingStatus)) acc[d].done += 1;
    else if (isOpenStatus(r.processingStatus)) acc[d].open += 1;
    return acc;
  }, {});
  const domains = Object.entries(byDomain).sort((a, b) => b[1].total - a[1].total).slice(0, 6);
  const topVendors = vendorStats(invoices).slice(0, 5);

  return (
    <div className="co-page">
      <div className="co-hero">
        <div>
          <h2>Company command center</h2>
          <p className="muted" style={{ fontSize: 13, margin: '3px 0 0' }}>
            {state.company?.name || 'Firm'} · {clients.length} client tenants · {users.length} staff · {subscriptions.length} active plans
          </p>
        </div>
        <div className="co-actions-row">
          <Link className="btn sm" to="/admin/operations">Operations monitor</Link>
          <Link className="btn sm primary" to="/admin/approvals">{IC.checkSquare} Approvals {pending.length ? `(${pending.length})` : ''}</Link>
        </div>
      </div>

      {accessPending > 0 && (
        <div className="banner info" role="status">
          {IC.users}
          <div>
            <b>{accessPending} access request{accessPending === 1 ? '' : 's'} waiting for your approval.</b>{' '}
            <Link to="/admin/access-requests">Review access requests →</Link>
          </div>
        </div>
      )}

      <div className="grid g-stats">
        <StatCard icon={IC.card} icBg="var(--success-soft)" icColor="var(--success)" val={money0(summary.paidAmountRupees ?? 0)} label="Collected revenue" />
        <StatCard icon={IC.building} icBg="var(--primary-soft)" icColor="var(--primary)" val={clients.length} label="Customer tenants" />
        <StatCard icon={IC.users} icBg="var(--secondary-soft)" icColor="var(--secondary)" val={users.length} label="Employees & managers" />
        <StatCard icon={IC.briefcase} icBg="var(--warning-soft)" icColor="var(--warning)" val={activeRequests.length} label="Active service requests" />
        <StatCard icon={IC.check} icBg="var(--success-soft)" icColor="var(--success)" val={completed.length} label="Completed services" />
        <StatCard icon={IC.clock} icBg="var(--warning-soft)" icColor="var(--warning)" val={pending.length} label="Pending approvals" />
      </div>

      <div className="grid g-2">
        <div className="card">
          <div className="card-h"><h2>Department performance</h2>
            <span className="right"><Link className="btn sm ghost" to="/admin/departments">All departments →</Link></span>
          </div>
          <div className="card-b">
            {domains.length ? (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Department</th><th className="num">Engagements</th><th className="num">Open</th><th className="num">Done</th></tr></thead>
                  <tbody>
                    {domains.map(([d, v]) => (
                      <tr key={d}>
                        <td><span className="cellmain">{d}</span></td>
                        <td className="num">{v.total}</td>
                        <td className="num">{v.open}</td>
                        <td className="num">{v.done}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty>No department engagements yet.</Empty>}
          </div>
        </div>
        <div className="card">
          <div className="card-h"><h2>AI agent status</h2>
            <span className="right"><Link className="btn sm ghost" to="/admin/ai-agents">Manage →</Link></span>
          </div>
          <div className="card-b" style={{ display: 'grid', gap: 10 }}>
            {state.agentStatus?.agents?.length ? (
              <div className="flex" style={{ gap: 6, flexWrap: 'wrap' }}>
                {state.agentStatus.agents.map((a) => <span className="tag" key={a.node}>{a.agent || a.node}</span>)}
              </div>
            ) : <Empty>Agent registry unavailable.</Empty>}
            <div className="flex" style={{ gap: 8, flexWrap: 'wrap' }}>
              {state.agentStatus?.llm?.configured
                ? <span className="badge b-approved">LLM active</span>
                : <span className="badge b-neutral">Deterministic fallback</span>}
              <span className="badge b-processing">{activeExecs.length} live workflows</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid g-2">
        <div className="card">
          <div className="card-h"><h2>Financial overview</h2>
            <span className="right"><Link className="btn sm ghost" to="/admin/finance">Finance →</Link></span>
          </div>
          <div className="card-b co-kpis">
            <div className="co-kpi"><b>{money0(summary.totalBilledRupees ?? 0)}</b><small>Total billed</small></div>
            <div className="co-kpi"><b>{money0(summary.paidAmountRupees ?? 0)}</b><small>Collected</small></div>
            <div className="co-kpi"><b>{money0(summary.outstandingAmountRupees ?? 0)}</b><small>Outstanding</small></div>
            <div className="co-kpi"><b>{verifiedLedger.length}</b><small>Paid ledger entries</small></div>
          </div>
        </div>
        <div className="card">
          <div className="card-h"><h2>Compliance overview</h2>
            <span className="right"><Link className="btn sm ghost" to="/admin/compliance">Compliance →</Link></span>
          </div>
          <div className="card-b">
            <div className="flex" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span className="badge b-approved">Policies: {state.policies?.length || 0}</span>
              <span className="badge b-pending_approval">Duplicates: {invoices.filter((i) => i.status === 'duplicate').length}</span>
              <span className="badge b-invalid">Invalid: {invoices.filter((i) => i.status === 'invalid').length}</span>
            </div>
            <div style={{ marginTop: 10 }}>
              {topVendors.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Top vendor spend</th><th className="num">Approved</th><th className="num">Open</th></tr></thead>
                    <tbody>
                      {topVendors.map((v) => (
                        <tr key={v.vendor}>
                          <td><span className="cellmain">{v.vendor}</span></td>
                          <td className="num">{money0(v.approved)}</td>
                          <td className="num">{money0(v.open)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Empty>No vendor spend recorded yet.</Empty>}
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-h"><h2>Business analytics</h2>
          <span className="right"><Link className="btn sm ghost" to="/admin/analytics">Full analytics →</Link></span>
        </div>
        <div className="card-b">
          {activeExecs.length || executions.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Recent workflow executions</th><th>Status</th><th>Updated</th></tr></thead>
                <tbody>
                  {executions.slice(0, 5).map((e) => (
                    <tr key={e.executionId}>
                      <td><code>{e.executionId?.slice(0, 18)}…</code></td>
                      <td><StatusBadge value={e.status} /></td>
                      <td>{fmtDT(e.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>No workflow executions yet — run the AI workflow from an invoice or service request.</Empty>}
        </div>
      </div>
    </div>
  );
}
