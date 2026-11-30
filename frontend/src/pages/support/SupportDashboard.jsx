import React, { useEffect, useState } from 'react';
import { supportService } from '../../services/support.service.js';
import { useStore } from '../../store.jsx';
import { DomainHeader, KpiGrid, StatusPill } from '../../components/common/DomainPrimitives.jsx';

const SUP_TABS = [
  { key: 'overview', label: 'Support Overview' },
  { key: 'tickets', label: 'Tickets' },
  { key: 'conversations', label: 'Conversations' },
  { key: 'resolutions', label: 'Resolutions' },
];

const INITIAL_TICKETS = [
  { id: 'TKT-401', client: 'Client A', category: 'Billing & GST', kbMatch: '96%', draft: 'Attached revised GST-compliant invoice #INV-209.', status: 'Completed', remote: false },
  { id: 'TKT-402', client: 'Client B', category: 'Tax Filing Query', kbMatch: '82%', draft: 'Drafted advance tax installment schedule for Q3.', status: 'Processing', remote: false },
  { id: 'TKT-403', client: 'Client C', category: 'Insurance Dispute', kbMatch: '68%', draft: 'Requires specialist review on policy exclusion clause.', status: 'Human Review', remote: false },
];

export default function SupportServiceDashboard() {
  const { actions } = useStore();
  const [tab, setTab] = useState('overview');
  const [tickets, setTickets] = useState(INITIAL_TICKETS);

  useEffect(() => {
    supportService.listTickets()
      .then((res) => {
        if (Array.isArray(res?.tickets) && res.tickets.length) {
          setTickets(res.tickets.map((t) => ({
            id: String(t._id),
            client: 'Client Org',
            category: t.metadata?.category || 'General Inquiry',
            kbMatch: t.metadata?.kbConfidence || '90%',
            draft: t.metadata?.aiDraftResponse || t.summary,
            status: t.status === 'PENDING_APPROVAL' ? 'Escalated to Human' : t.status,
            remote: true,
          })));
        }
      })
      .catch(() => {});
  }, []);

  const escalate = async (t) => {
    if (t.remote) {
      try { await supportService.escalateTicket(t.id, 'Escalated from Support Dashboard'); } catch {}
    }
    setTickets((prev) => prev.map((x) => (x.id === t.id ? { ...x, status: 'Escalated to Human' } : x)));
    actions.toast?.('Ticket escalated to human support specialist');
  };

  return (
    <div className="view active"><div className="view-body">
      <DomainHeader
        title="Customer Support Operations Dashboard"
        subtitle="AI customer conversations, automatic ticket classification, knowledge-base search, response generation and escalation"
        tabs={SUP_TABS}
        activeTab={tab}
        onTab={setTab}
      />
      <KpiGrid items={[
        { label: 'Active Conversations', value: 18 },
        { label: 'Auto-Classified Tickets', value: tickets.length },
        { label: 'KB Auto-Resolution Rate', value: '88%' },
        { label: 'Escalated to Humans', value: tickets.filter((t) => t.status.includes('Escalat') || t.status === 'Human Review').length },
      ]} />
      <div className="card">
        <div className="card-h"><h2>Ticket Triage & AI Knowledge-Base Drafts</h2></div>
        <div className="card-b" style={{ padding: 0 }}>
          <table className="tbl">
            <thead><tr><th>Ticket</th><th>Client</th><th>Auto-Category</th><th>KB Confidence</th><th>AI Drafted Response</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {tickets.map((t) => (
                <tr key={t.id}>
                  <td><code>{t.id}</code></td>
                  <td><b>{t.client}</b></td>
                  <td>{t.category}</td>
                  <td>{t.kbMatch}</td>
                  <td style={{ maxWidth: 280 }}>{t.draft}</td>
                  <td><StatusPill status={t.status} /></td>
                  <td><button className="btn sm" onClick={() => escalate(t)}>Escalate to Human</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div></div>
  );
}
