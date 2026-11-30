import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import IC, { StatCard, Empty } from '../../components.jsx';
import { fmtD, fmtDT, money0, pendingApprovals } from '../../format.js';
import { useStore } from '../../store.jsx';
import { roleServices } from '../../services/roles.service.js';
import { usePaymentsHistory } from '../../hooks/usePayments.js';
import { PaymentsHistoryView } from '../../components/payments/PaymentComponents.jsx';

/**
 * ADMIN workspace — firm-wide control center: customers, staff, revenue,
 * payments, departments, AI agents, approvals, compliance and reports.
 * Aggregates live endpoints the store already refreshes (`/invoices`,
 * `/approvals`, `/users`, `/clients`, `/subscriptions`, `/service-requests`,
 * `/billing/ledger`, `/agents/status`, `/audit-logs`) plus `/payments`.
 */
export default function AdminWorkspace() {
  const { state, actions, refreshAll } = useStore();
  const navigate = useNavigate();
  const payHistory = usePaymentsHistory();
  const [tab, setTab] = useState('overview');

  useEffect(() => {
    refreshAll();
    actions.loadClientPortalData();
    actions.loadBillingLedger();
    payHistory.reload();
  }, []);

  const users = state.users || [];
  const clients = state.firmClients || [];
  const requests = state.serviceRequests || [];
  const subscriptions = state.clientSubscriptions || [];
  const ledger = state.billingLedger || [];
  const summary = state.billingSummary || {};
  const pending = pendingApprovals(state.approvals || []);
  const payments = payHistory.payments || [];
  const revenueVerified = payments
    .filter((p) => p.status === 'verified' || p.status === 'paid')
    .reduce((t, p) => t + (p.amountPaise || 0) / 100, 0);

  const TABS = [
    ['overview', 'Overview'],
    ['customers', 'Customers'],
    ['people', 'Employees & managers'],
    ['vendors', 'Vendors'],
    ['revenue', 'Revenue & payments'],
    ['departments', 'Departments'],
    ['ai', 'AI agents'],
    ['approvals', 'Approvals'],
    ['compliance', 'Compliance'],
    ['reports', 'Reports'],
  ];

  return (
    <div className="view active">
      <div className="view-body" style={{ display: 'grid', gap: 18 }}>
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0 }}>Admin control center</h2>
            <p className="sub" style={{ margin: '4px 0 0' }}>
              {state.company?.name || 'Firm'} · {clients.length} client tenants · {users.length} staff · {requests.length} engagements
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
              <StatCard icon={IC.building} icBg="var(--primary-soft)" icColor="var(--primary)" val={clients.length} label="Client organizations" />
              <StatCard icon={IC.users} icBg="var(--success-soft)" icColor="var(--success)" val={users.length} label="Firm staff" />
              <StatCard icon={IC.briefcase} icBg="var(--warning-soft)" icColor="var(--warning)" val={subscriptions.length} label="Active subscriptions" />
              <StatCard icon={IC.inbox} icBg="var(--primary-soft)" icColor="var(--primary)" val={requests.length} label="Service requests" />
              <StatCard icon={IC.card} icBg="var(--success-soft)" icColor="var(--success)" val={money0(summary.paidAmountRupees ?? revenueVerified)} label="Collected revenue" />
            </div>
            <div className="grid g-2">
              <div className="card">
                <div className="card-h"><h2>Client tenants</h2>
                  <span className="right"><button className="btn sm ghost" onClick={() => navigate('/admin/services')}>Onboard client →</button></span>
                </div>
                <div className="card-b">
                  {clients.length ? clients.slice(0, 6).map((c) => (
                    <div key={c.id} className="flex" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
                      <span><b style={{ fontSize: 13 }}>{c.name}</b><span className="cellsub"> · {c.tenantType || 'client'}</span></span>
                      <span className="cellsub">{fmtD(c.createdAt)}</span>
                    </div>
                  )) : <Empty>No clients onboarded yet.</Empty>}
                </div>
              </div>
              <div className="card">
                <div className="card-h"><h2>Pending human decisions</h2>
                  <span className="right"><button className="btn sm ghost" onClick={() => navigate('/admin/operations')}>Approval workspace →</button></span>
                </div>
                <div className="card-b">
                  {pending.length ? pending.slice(0, 6).map((a) => (
                    <div key={a.approvalId} style={{ padding: '6px 0' }}>
                      <b style={{ fontSize: 13 }}>{a.invoiceNumber || a.invoiceId}</b>
                      <div className="cellsub">{a.vendorName} · waiting since {(a.createdAt || '').slice(0, 10)}</div>
                    </div>
                  )) : <Empty>Approval queue is clear.</Empty>}
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'customers' && (
          <div className="card">
            <div className="card-h"><h2>Customer organizations</h2>
              <span className="right"><button className="btn sm primary" onClick={() => navigate('/admin/services')}>{IC.zap} Onboard</button></span>
            </div>
            <div className="card-b">
              {clients.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Organization</th><th>Tenant</th><th>GSTIN</th><th>Currency</th><th>Created</th></tr></thead>
                    <tbody>
                      {clients.map((c) => (
                        <tr key={c.id}>
                          <td><span className="cellmain">{c.name}</span></td>
                          <td>{c.tenantType || 'client'}</td>
                          <td><code>{c.gstin || '—'}</code></td>
                          <td>{c.currency || 'INR'}</td>
                          <td>{fmtDT(c.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Empty>No client organizations yet — onboard the first one.</Empty>}
            </div>
          </div>
        )}

        {tab === 'people' && (
          <div className="card">
            <div className="card-h"><h2>Employees & managers</h2>
              <span className="right"><button className="btn sm primary" onClick={() => navigate('/admin/users')}>{IC.users} Manage team</button></span>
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
              ) : <Empty>No staff loaded — check that your role can list users.</Empty>}
            </div>
          </div>
        )}

        {tab === 'vendors' && (
          <div className="card">
            <div className="card-h"><h2>Vendors</h2>
              <span className="sub">vendor spend from the invoice ledger</span>
              <span className="right"><button className="btn sm ghost" onClick={() => navigate('/admin/invoices')}>Vendor intelligence →</button></span>
            </div>
            <div className="card-b"><Empty>Vendor analytics live in Vendor Intelligence; vendor workspaces appear once vendor accounts exist.</Empty></div>
          </div>
        )}

        {tab === 'revenue' && (
          <>
            <div className="grid g-stats">
              <StatCard icon={IC.card} icBg="var(--success-soft)" icColor="var(--success)" val={money0(summary.totalBilledRupees ?? 0)} label="Total billed (ledger)" />
              <StatCard icon={IC.check} icBg="var(--success-soft)" icColor="var(--success)" val={money0(summary.paidAmountRupees ?? 0)} label="Collected" />
              <StatCard icon={IC.clock} icBg="var(--warning-soft)" icColor="var(--warning)" val={money0(summary.outstandingAmountRupees ?? 0)} label="Outstanding" />
              <StatCard icon={IC.zap} icBg="var(--primary-soft)" icColor="var(--primary)" val={money0(revenueVerified)} label="Razorpay-verified revenue" />
            </div>
            <PaymentsHistoryView history={payHistory} onRefresh={(status) => payHistory.reload(status)} />
          </>
        )}

        {tab === 'departments' && (
          <div className="card">
            <div className="card-h"><h2>Department operations</h2>
              <span className="right"><button className="btn sm ghost" onClick={() => navigate('/admin/services')}>Departments →</button></span>
            </div>
            <div className="card-b">
              <div className="flex" style={{ gap: 8, flexWrap: 'wrap' }}>
                {Object.entries(
                  (state.serviceCatalog || []).reduce((acc, s) => {
                    const d = s.serviceDomain || s.domain || 'GENERAL';
                    acc[d] = (acc[d] || 0) + 1;
                    return acc;
                  }, {}),
                ).map(([domain, n]) => (
                  <span className="tag" key={domain}>{domain} · {n}</span>
                ))}
              </div>
              <div style={{ marginTop: 10 }}><Empty>Open the Departments screen for the full ten-vertical board with live cases.</Empty></div>
            </div>
          </div>
        )}

        {tab === 'ai' && (
          <div className="card">
            <div className="card-h"><h2>AI agents</h2>
              <span className="right"><button className="btn sm ghost" onClick={() => navigate('/admin/workflows')}>Command center →</button></span>
            </div>
            <div className="card-b">
              {state.agentStatus?.agents?.length ? (
                <div className="flex" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {state.agentStatus.agents.map((a) => <span className="tag" key={a.node}>{a.agent || a.node}</span>)}
                </div>
              ) : <Empty>Agent registry unavailable.</Empty>}
              <div style={{ marginTop: 10 }}>
                {state.agentStatus?.llm?.configured
                  ? <span className="badge b-approved">LLM active</span>
                  : <span className="badge b-neutral">Deterministic fallback</span>}
              </div>
            </div>
          </div>
        )}

        {tab === 'approvals' && (
          <div className="card">
            <div className="card-h"><h2>Approvals & sign-offs</h2>
              <span className="right"><button className="btn sm ghost" onClick={() => navigate('/admin/operations')}>Open workspace →</button></span>
            </div>
            <div className="card-b">
              {pending.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Invoice</th><th>Vendor</th><th className="num">Amount</th><th>Waiting since</th></tr></thead>
                    <tbody>
                      {pending.map((a) => (
                        <tr key={a.approvalId}>
                          <td><span className="cellmain">{a.invoiceNumber || a.invoiceId}</span></td>
                          <td>{a.vendorName || '—'}</td>
                          <td className="num">{money0(a.amountRupees)}</td>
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

        {tab === 'compliance' && (
          <div className="card">
            <div className="card-h"><h2>Compliance posture</h2></div>
            <div className="card-b" style={{ display: 'grid', gap: 10 }}>
              <div className="flex" style={{ gap: 8, flexWrap: 'wrap' }}>
                <span className="badge b-approved">Policies: {state.policies?.length || 0}</span>
                <span className="badge b-pending_approval">Duplicates: {(state.invoices || []).filter((i) => i.status === 'duplicate').length}</span>
                <span className="badge b-invalid">Invalid: {(state.invoices || []).filter((i) => i.status === 'invalid').length}</span>
              </div>
              <Empty>Detailed compliance reporting lives in Exceptions & Compliance and the compliance report export.</Empty>
              <div><button className="btn sm" onClick={() => navigate('/admin/audit-logs')}>Open exceptions →</button></div>
            </div>
          </div>
        )}

        {tab === 'reports' && (
          <div className="card">
            <div className="card-h"><h2>Reports</h2></div>
            <div className="card-b" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => actions.exportCsv()}>Export invoice CSV</button>
              <button className="btn" onClick={() => actions.downloadBillingLedgerCsv()}>Export billing ledger CSV</button>
              <button className="btn" onClick={() => navigate('/admin/reports')}>Financial analytics →</button>
              <button className="btn" onClick={() => navigate('/admin/audit-logs')}>Audit timeline →</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
