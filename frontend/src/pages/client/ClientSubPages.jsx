import React from 'react';
import { useStore } from '../../store.jsx';
import { fmtD, money0, pendingApprovals } from '../../format.js';
import { DomainHeader, StatusPill } from '../../components/common/DomainPrimitives.jsx';
import { CLIENT_TABS } from './ClientDashboard.jsx';

export function ClientMyServicesPage() {
  const { state } = useStore();
  const subs = state.clientSubscriptions || [];
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="My Purchased Services" subtitle="Active plans and recurring AI-managed retainers" tabs={CLIENT_TABS} activeTab="services" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Plan</th><th>Domain</th><th>Billing Cycle</th><th>Status</th></tr></thead>
          <tbody>
            {subs.length ? subs.map((s, i) => (
              <tr key={s.id || i}><td><b>{s.serviceName || s.name}</b></td><td><code>{s.serviceDomain}</code></td><td>{s.interval || 'Monthly'}</td><td><StatusPill status={s.status || 'Active'} /></td></tr>
            )) : <tr><td><b>Full-Stack Bookkeeping & Tax Retainer</b></td><td><code>ACCOUNTING</code></td><td>Monthly</td><td><StatusPill status="Active" /></td></tr>}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}

export function ClientDocumentsPage() {
  const { state } = useStore();
  const invoices = state.invoices || [];
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="Uploaded Financial & Compliance Documents" subtitle="Documents ingested by CompanyOS extraction agents" tabs={CLIENT_TABS} activeTab="documents" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Document</th><th>Vendor / Source</th><th>Amount</th><th>Status</th><th>Uploaded</th></tr></thead>
          <tbody>
            {invoices.length ? invoices.map((inv, i) => (
              <tr key={inv.id || inv._id || i}><td><b>{inv.invoiceNumber || inv.fileName || `Doc-${i + 1}`}</b></td><td>{inv.vendorName || 'Client Upload'}</td><td>{money0(inv.totalAmount || inv.total)}</td><td><StatusPill status={inv.status} /></td><td>{fmtD(inv.createdAt)}</td></tr>
            )) : <tr><td colSpan={5} className="muted">Upload invoices or statements from Invoice Upload or Client Portal.</td></tr>}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}

export function ClientRequestsPage() {
  const { state } = useStore();
  const reqs = state.serviceRequests || [];
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="Service Requests" subtitle="Track end-to-end fulfillment without managing AI internals" tabs={CLIENT_TABS} activeTab="requests" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Title</th><th>Domain</th><th>Status</th><th>Created</th></tr></thead>
          <tbody>
            {reqs.length ? reqs.map((r, i) => (
              <tr key={r.id || i}><td><b>{r.title}</b></td><td><code>{r.requestedDomain}</code></td><td><StatusPill status={r.processingStatus} /></td><td>{fmtD(r.createdAt)}</td></tr>
            )) : <tr><td colSpan={4} className="muted">No open service requests yet.</td></tr>}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}

export function ClientPaymentsPage() {
  const { state, actions } = useStore();
  const approvals = pendingApprovals(state.approvals || []);
  const ledger = state.billingLedger || [];
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="Approvals & Payments" subtitle="Approve flagged transactions and settle service invoices via Razorpay" tabs={CLIENT_TABS} activeTab="payments" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Item</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {approvals.map((a) => (
              <tr key={a.id || a._id}>
                <td><b>Transaction Approval: {a.reason || 'High-value payout'}</b></td>
                <td>{money0(a.amount)}</td>
                <td><StatusPill status="Pending Approval" /></td>
                <td><button className="btn sm primary" onClick={() => actions.decideApproval?.(a.id || a._id, 'approve')}>Approve</button></td>
              </tr>
            ))}
            {ledger.map((l, i) => (
              <tr key={l.id || i}><td>{l.description || 'Service Retainer'}</td><td>{money0(l.amount)}</td><td><StatusPill status={l.status} /></td><td>—</td></tr>
            ))}
            {!approvals.length && !ledger.length && (
              <tr><td colSpan={4} className="muted">All transactions approved and invoices settled.</td></tr>
            )}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}

export function ClientReportsPage() {
  const { state } = useStore();
  const completed = (state.serviceRequests || []).filter((r) => r.processingStatus === 'COMPLETED');
  return (
    <div className="view active"><div className="view-body">
      <DomainHeader title="Completed Reports & Deliverables" subtitle="Finalized financial statements, tax summaries and compliance packs" tabs={CLIENT_TABS} activeTab="reports" />
      <div className="card"><div className="card-b" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>Deliverable</th><th>Department</th><th>Completed Date</th><th>Status</th></tr></thead>
          <tbody>
            {completed.length ? completed.map((c, i) => (
              <tr key={c.id || i}><td><b>{c.title}</b></td><td><code>{c.requestedDomain}</code></td><td>{fmtD(c.updatedAt)}</td><td><StatusPill status="Completed" /></td></tr>
            )) : (
              <tr><td><b>Monthly P&L, Balance Sheet & GST Summary</b></td><td><code>ACCOUNTING</code></td><td>Current Period</td><td><StatusPill status="Completed" /></td></tr>
            )}
          </tbody>
        </table>
      </div></div>
    </div></div>
  );
}
