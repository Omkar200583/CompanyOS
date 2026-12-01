import React from 'react';
import { useStore } from '../../store.jsx';
import { fmtDT, money0, pendingApprovals } from '../../format.js';
import { DomainHeader, StatusPill } from '../../components/common/DomainPrimitives.jsx';
import { ADMIN_TABS } from './AdminDashboard.jsx';

export function AdminCompaniesPage() {
  const { state } = useStore();
  const list = state.firmClients?.length ? state.firmClients : (state.company ? [state.company] : []);
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="Registered Companies" subtitle="Tenant companies onboarded onto CompanyOS" tabs={ADMIN_TABS} activeTab="companies" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Company</th><th>Plan / Tier</th><th>GSTIN / Tax ID</th><th>Status</th></tr></thead>
          <tbody>
            {list.length ? list.map((c, i) => (
              <tr key={c.id || c._id || i}><td><b>{c.name || c.companyName}</b></td><td>{c.plan || 'Enterprise AI'}</td><td>{c.gstin || c.taxId || 'Verified'}</td><td><StatusPill status={c.status || 'Active'} /></td></tr>
            )) : <tr><td colSpan={4} className="muted">No tenant companies loaded yet.</td></tr>}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}

export function AdminUsersPage() {
  const { state } = useStore();
  const users = state.users || [];
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="Platform Users" subtitle="Staff, managers, reviewers and client accounts" tabs={ADMIN_TABS} activeTab="users" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th></tr></thead>
          <tbody>
            {users.length ? users.map((u, i) => (
              <tr key={u.id || u._id || i}><td><b>{u.name}</b></td><td>{u.email}</td><td><code>{u.role}</code></td><td><StatusPill status="Active" /></td></tr>
            )) : <tr><td colSpan={4} className="muted">No user records returned by backend.</td></tr>}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}

export function AdminAgentsPage() {
  const { state } = useStore();
  const agents = [
    { name: 'Manager Agent', role: 'Task decomposition & routing', engine: 'LangGraph Supervisor', status: 'Active' },
    { name: 'Finance Agent', role: 'Bookkeeping, invoices & reconciliation', engine: 'Deterministic + LLM', status: 'Active' },
    { name: 'Tax Agent', role: 'Tax extraction, liability & return prep', engine: 'Tax Rules + Human Gate', status: 'Active' },
    { name: 'Compliance Agent', role: 'GST/KYC checks & deadline tracking', engine: 'Policy Engine', status: 'Active' },
    { name: 'Insurance Agent', role: 'Claim intake, policy check & missing docs', engine: 'Document Extractor', status: 'Active' },
    { name: 'Recruitment Agent', role: 'JD draft, resume match & screening', engine: 'HR Pipeline + Human Gate', status: 'Active' },
    { name: 'Customer Support Agent', role: 'Ticket triage, KB answers & escalation', engine: 'RAG Support', status: 'Active' },
  ];
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="AI Agents Registry" subtitle={`AI Engine: ${state.agentStatus?.engineReachable !== false ? 'Connected (Port 8000)' : 'Offline'}`} tabs={ADMIN_TABS} activeTab="agents" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Agent</th><th>Responsibility</th><th>Runtime</th><th>Status</th></tr></thead>
          <tbody>
            {agents.map((a) => (
              <tr key={a.name}><td><b>{a.name}</b></td><td>{a.role}</td><td>{a.engine}</td><td><StatusPill status={a.status} /></td></tr>
            ))}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}

export function AdminServicesPage() {
  const { state } = useStore();
  const catalog = state.serviceCatalog || [];
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="Managed AI Services" subtitle="Published CompanyOS service packages" tabs={ADMIN_TABS} activeTab="services" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Service</th><th>Domain</th><th>Price</th><th>Status</th></tr></thead>
          <tbody>
            {catalog.length ? catalog.map((s, i) => (
              <tr key={s.id || i}><td><b>{s.name}</b></td><td><code>{s.serviceDomain}</code></td><td>{money0(s.price)}</td><td><StatusPill status="Active" /></td></tr>
            )) : <tr><td colSpan={4} className="muted">Service catalog uses live backend /services/catalog entries.</td></tr>}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}

export function AdminApprovalsPage() {
  const { state, actions } = useStore();
  const list = pendingApprovals(state.approvals || []);
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="Pending Approvals" subtitle="High-risk transactions, tax filings and escalations requiring sign-off" tabs={ADMIN_TABS} activeTab="approvals" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Approval ID</th><th>Type / Reason</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {list.length ? list.map((a) => (
              <tr key={a.id || a._id}>
                <td><code>{String(a.id || a._id).slice(-8)}</code></td>
                <td>{a.reason || a.type || 'Policy threshold'}</td>
                <td>{money0(a.amount)}</td>
                <td><StatusPill status={a.status || 'Pending'} /></td>
                <td style={{ display: 'flex', gap: 6 }}>
                  <button className="btn sm primary" onClick={() => actions.decideApproval?.(a.id || a._id, 'approve')}>Approve</button>
                  <button className="btn sm" onClick={() => actions.decideApproval?.(a.id || a._id, 'reject')}>Reject</button>
                </td>
              </tr>
            )) : <tr><td colSpan={5} className="muted">No pending approvals in queue.</td></tr>}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}

export function AdminBillingPage() {
  const { state } = useStore();
  const ledger = state.billingLedger || [];
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="Revenue & Billing" subtitle="Razorpay verified payments and subscription ledger" tabs={ADMIN_TABS} activeTab="billing" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Reference</th><th>Client</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead>
          <tbody>
            {ledger.length ? ledger.map((b, i) => (
              <tr key={b.id || i}><td><code>{b.reference || b.orderId || i + 1}</code></td><td>{b.clientName || 'Client'}</td><td>{money0(b.amount)}</td><td><StatusPill status={b.status} /></td><td>{fmtDT(b.createdAt)}</td></tr>
            )) : <tr><td colSpan={5} className="muted">No billing ledger entries recorded yet.</td></tr>}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}

export function AdminSystemMonitoringPage() {
  const { state } = useStore();
  const execs = state.executions || [];
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="System Monitoring" subtitle="API Gateway (5000), LangGraph AI Engine (8000), MongoDB & Workflow Health" tabs={ADMIN_TABS} activeTab="monitoring" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Component / Execution</th><th>Agent</th><th>Status</th><th>Updated</th></tr></thead>
          <tbody>
            <tr><td><b>Backend API (Port 5000)</b></td><td>Express + MongoDB</td><td><StatusPill status={state.connected ? 'Active' : 'Offline'} /></td><td>Live</td></tr>
            <tr><td><b>AI Engine (Port 8000)</b></td><td>LangGraph Multi-Agent</td><td><StatusPill status={state.agentStatus?.engineReachable !== false ? 'Active' : 'Standby'} /></td><td>Live</td></tr>
            {execs.slice(0, 10).map((e, i) => (
              <tr key={e.id || e._id || i}><td><code>{String(e.id || e._id || i).slice(-8)}</code></td><td>{e.currentNode || 'manager'}</td><td><StatusPill status={e.status} /></td><td>{fmtDT(e.updatedAt || e.createdAt)}</td></tr>
            ))}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}
