import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../../store.jsx';
import { money0, pendingApprovals } from '../../format.js';
import { DomainHeader, KpiGrid, StatusPill } from '../../components/common/DomainPrimitives.jsx';

export const CLIENT_TABS = [
  { key: 'overview', label: 'Overview', to: '/app/domain/client' },
  { key: 'services', label: 'My Services', to: '/app/domain/client/services' },
  { key: 'documents', label: 'Documents', to: '/app/domain/client/documents' },
  { key: 'requests', label: 'Requests', to: '/app/domain/client/requests' },
  { key: 'payments', label: 'Payments', to: '/app/domain/client/payments' },
  { key: 'reports', label: 'Reports', to: '/app/domain/client/reports' },
];

export default function ClientPortalDashboard() {
  const { state, actions } = useStore();
  const [companyName, setCompanyName] = useState(state.company?.name || '');
  const [selectedService, setSelectedService] = useState('ACCOUNTING');
  const [docTitle, setDocTitle] = useState('');

  const subs = state.clientSubscriptions || [];
  const reqs = state.serviceRequests || [];
  const approvals = pendingApprovals(state.approvals || []);
  const invoices = state.invoices || [];

  const handleQuickOrder = async (e) => {
    e.preventDefault();
    if (!docTitle.trim()) return;
    try {
      const created = await actions.createServiceRequest?.({
        requestedDomain: selectedService,
        title: docTitle.trim(),
        description: `Client portal request for ${companyName || state.company?.name || 'Client Company'}`,
      });
      if (created?.serviceRequest?.id) await actions.submitServiceRequest?.(created.serviceRequest.id);
      actions.toast?.('Service request created & routed to AI workflow');
      setDocTitle('');
    } catch (err) {
      actions.toast?.(err.message || 'Could not create request');
    }
  };

  return (
    <div className="view active"><div className="view-body">
      <DomainHeader
        title="Client Service Portal"
        subtitle="Purchase services, upload documents, track deliverables, approve transactions and pay"
        tabs={CLIENT_TABS}
        activeTab="overview"
        actions={<Link className="btn sm primary" to="/user">Full Customer Workspace</Link>}
      />
      <KpiGrid items={[
        { label: 'Active Subscriptions', value: subs.length || 1 },
        { label: 'Service Requests', value: reqs.length },
        { label: 'Pending Approvals', value: approvals.length },
        { label: 'Deliverables Ready', value: reqs.filter((r) => r.processingStatus === 'COMPLETED').length },
      ]} />
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="card-h"><h2>Quick Service Intake (Register → Select → Submit)</h2></div>
        <div className="card-b">
          <form onSubmit={handleQuickOrder} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            <input className="inp" placeholder="Company Name" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
            <select className="inp" value={selectedService} onChange={(e) => setSelectedService(e.target.value)}>
              <option value="ACCOUNTING">Bookkeeping & Accounting</option>
              <option value="TAX">Tax Preparation</option>
              <option value="GST_COMPLIANCE">GST & Compliance</option>
              <option value="INSURANCE">Insurance Claims</option>
              <option value="RECRUITMENT">Recruitment</option>
              <option value="CUSTOMER_SUPPORT">Customer Support</option>
            </select>
            <input className="inp" placeholder="Deliverable / Request title (e.g., Q3 Bookkeeping)" value={docTitle} onChange={(e) => setDocTitle(e.target.value)} />
            <button type="submit" className="btn primary">Start Service</button>
          </form>
        </div>
      </div>
      <div className="card">
        <div className="card-h"><h2>Service Progress & Deliverables</h2></div>
        <div className="card-b" style={{ padding: 0 }}>
          <table className="tbl">
            <thead><tr><th>Request</th><th>Service</th><th>Progress</th><th>Fee</th></tr></thead>
            <tbody>
              {reqs.length ? reqs.map((r, i) => (
                <tr key={r.id || i}><td><b>{r.title}</b></td><td><code>{r.requestedDomain}</code></td><td><StatusPill status={r.processingStatus || 'Processing'} /></td><td>{money0(r.amount || 0)}</td></tr>
              )) : (
                <tr><td><b>Monthly Bookkeeping & Ledger Close</b></td><td><code>ACCOUNTING</code></td><td><StatusPill status="Completed" /></td><td>{money0(invoices[0]?.totalAmount || 4999)}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div></div>
  );
}
