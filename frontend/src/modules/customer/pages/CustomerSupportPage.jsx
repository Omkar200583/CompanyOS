import React from 'react';
import { Link } from 'react-router-dom';
import IC from '../../../components.jsx';
import { Page, Section } from '../../../shared/components/ui.jsx';
import { useStore } from '../../../store.jsx';
import { isOpenStatus } from '../../../shared/utilities/jobStatus.js';

/** CUSTOMER → Support: escalation path, SLA help and the AI assistant. */
export default function CustomerSupportPage() {
  const { state } = useStore();

  return (
    <Page
      title="Support"
      subtitle="Get help with engagements, SLA questions or billing — through escalations to the firm's operations team or the AI assistant."
    >
      <div className="grid g-2">
        <Section title="Raise an escalation" sub="SLA breach, blocked engagement or dispute">
          <p style={{ fontSize: 13.5, marginTop: 0 }}>
            Escalations go to the firm's operations queue and are worked under SLA; resolution notes flow back into
            your notification feed. The client portal hosts the escalation form with your engagement context.
          </p>
          <Link className="btn primary" to="/user/requests">{IC.shield} Open escalations (client portal)</Link>
          <div style={{ marginTop: 14, display: 'grid', gap: 6, fontSize: 13 }}>
            <span className="cellsub">Open requests: {(state.serviceRequests || []).filter((r) => isOpenStatus(r.processingStatus)).length}</span>
            <span className="cellsub">Unread alerts: {state.unreadNotifications || 0}</span>
          </div>
        </Section>

        <Section title="AI assistance" sub="instant answers about your account">
          <p style={{ fontSize: 13.5, marginTop: 0 }}>
            The CompanyOS assistant answers service, request and payment questions and can route you to the right
            screen. It connects to the backend AI workflow, and when that route is offline it answers from your real
            workspace data with a clear label — never canned fake replies.
          </p>
          <Link className="btn" to="/user/assistant">{IC.chat} Open the AI assistant</Link>
        </Section>
      </div>
    </Page>
  );
}
