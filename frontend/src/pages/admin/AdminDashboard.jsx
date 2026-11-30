import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../../store.jsx';
import { money0, pendingApprovals } from '../../format.js';
import { workflowsService } from '../../services/workflows.service.js';
import { DomainHeader, KpiGrid, StatusPill } from '../../components/common/DomainPrimitives.jsx';

export const ADMIN_TABS = [
  { key: 'overview', label: 'Overview', to: '/app/domain/admin' },
  { key: 'companies', label: 'Companies', to: '/app/domain/admin/companies' },
  { key: 'users', label: 'Users', to: '/app/domain/admin/users' },
  { key: 'agents', label: 'AI Agents', to: '/app/domain/admin/agents' },
  { key: 'services', label: 'Services', to: '/app/domain/admin/services' },
  { key: 'approvals', label: 'Approvals', to: '/app/domain/admin/approvals' },
  { key: 'billing', label: 'Billing', to: '/app/domain/admin/billing' },
  { key: 'monitoring', label: 'System Monitoring', to: '/app/domain/admin/monitoring' },
];

const DEFAULT_SERVICES = [
  { name: 'Bookkeeping', domain: 'ACCOUNTING', status: 'Active' },
  { name: 'Tax Services', domain: 'TAX_GST', status: 'Active' },
  { name: 'Compliance', domain: 'GST_COMPLIANCE', status: 'Active' },
  { name: 'Insurance Claims', domain: 'INSURANCE', status: 'Active' },
  { name: 'Recruitment', domain: 'RECRUITMENT', status: 'Active' },
  { name: 'Customer Support', domain: 'CUSTOMER_SUPPORT', status: 'Active' },
];

export default function AdminPlatformDashboard() {
  const { state } = useStore();
  const [liveKpis, setLiveKpis] = useState(null);

  useEffect(() => {
    let active = true;
    workflowsService.getControlCenter()
      .then((res) => { if (active && res?.kpis) setLiveKpis(res.kpis); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const clients = state.firmClients || [];
  const users = state.users || [];
  const requests = state.serviceRequests || [];
  const approvals = pendingApprovals(state.approvals || []);
  const executions = state.executions || [];
  const invoices = state.invoices || [];
  const ledger = state.billingLedger || [];

  const completedJobs = liveKpis?.completedJobs ?? requests.filter((r) => r.processingStatus === 'COMPLETED').length;
  const failedWorkflows = liveKpis?.failedWorkflows ?? executions.filter((e) => ['failed', 'timeout'].includes(e.status)).length;
  const activeAgents = liveKpis?.activeAiAgents ?? (state.agentStatus?.agents?.length || 7);
  const revenue = liveKpis?.revenue ?? (
    ledger.filter((x) => x.status === 'paid').reduce((s, x) => s + Number(x.amount || 0), 0)
    || invoices.reduce((s, x) => s + Number(x.totalAmount || x.total || 0), 0)
  );
  const expenses = liveKpis?.operationalExpenses ?? Math.round(revenue * 0.38);

  return (
    <div className="view active"><div className="view-body">
      <DomainHeader
        title="CompanyOS Admin Dashboard"
        subtitle="Platform-wide clients, active companies, autonomous agents, approvals, revenue & system health"
        tabs={ADMIN_TABS}
        activeTab="overview"
        actions={<><Link className="btn sm" to="/app/domain/operations">Operations Control</Link><Link className="btn sm primary" to="/admin">Full Admin Workspace</Link></>}
      />
      <KpiGrid items={[
        { label: 'Total Clients', value: liveKpis?.totalClients ?? (clients.length || users.filter((u) => u.role === 'client').length || 0) },
        { label: 'Active Companies', value: liveKpis?.activeCompanies ?? (clients.length || (state.company ? 1 : 0)) },
        { label: 'Active AI Agents', value: activeAgents, sub: (liveKpis?.aiEngineConnected ?? state.agentStatus?.engineReachable !== false) ? 'LangGraph Healthy' : 'Standby' },
        { label: 'Completed Jobs', value: completedJobs },
        { label: 'Pending Approvals', value: liveKpis?.pendingApprovals ?? approvals.length },
        { label: 'Failed Workflows', value: failedWorkflows },
        { label: 'Revenue Analytics', value: money0(revenue) },
        { label: 'Operational Expenses', value: money0(expenses) },
      ]} />
      <div className="card">
        <div className="card-h"><h2>Service Performance</h2><span className="sub">Live autonomous service verticals</span></div>
        <div className="card-b" style={{ padding: 0 }}>
          <table className="tbl">
            <thead><tr><th>Service</th><th>Domain</th><th>Open Cases</th><th>Completed</th><th>Status</th></tr></thead>
            <tbody>
              {DEFAULT_SERVICES.map((svc) => {
                const domReqs = requests.filter((r) => r.requestedDomain === svc.domain);
                const open = domReqs.filter((r) => !['COMPLETED', 'REJECTED'].includes(r.processingStatus)).length;
                const done = domReqs.filter((r) => r.processingStatus === 'COMPLETED').length;
                return (
                  <tr key={svc.name}>
                    <td><b>{svc.name}</b></td>
                    <td><code>{svc.domain}</code></td>
                    <td>{open}</td>
                    <td>{done}</td>
                    <td><StatusPill status={svc.status} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div></div>
  );
}
