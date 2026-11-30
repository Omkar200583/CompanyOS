import React from 'react';
import { useStore } from '../../../store.jsx';
import { Page, Section } from '../../../shared/components/ui.jsx';

/** ADMIN → Profile. Admin identity is shown read-only; role/status changes
 * are backend-authorized operations performed from the Users page. */
export function AdminProfilePage() {
  const { state } = useStore();
  return (
    <Page title="Profile" subtitle="Your administrator identity in the firm.">
      <Section title="Account">
        <div style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
          <div><b>Name:</b> {state.user?.name}</div>
          <div><b>Email:</b> {state.user?.email}</div>
          <div><b>Role:</b> <span className="badge b-neutral">{state.user?.role}</span></div>
          <div><b>Tenant:</b> {state.company?.name || '—'}</div>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
          Administrator accounts manage the firm from the Users page. Email and role changes are
          backend-authorized operations recorded in the audit log.
        </p>
      </Section>
    </Page>
  );
}
