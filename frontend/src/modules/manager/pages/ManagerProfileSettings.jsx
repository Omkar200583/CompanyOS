import React, { useState } from 'react';
import { useStore, getBaseUrl } from '../../../store.jsx';
import { Page, Section, Field } from '../../../shared/components/ui.jsx';
import { ChangePasswordCard } from '../../../shared/components/EmailAccountActions.jsx';

/** MANAGER → Profile & Settings. */
export function ManagerProfilePage() {
  const { state } = useStore();
  return (
    <Page title="Profile" subtitle="Your manager identity in the firm.">
      <Section title="Account">
        <div style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
          <div><b>Name:</b> {state.user?.name}</div>
          <div><b>Email:</b> {state.user?.email}</div>
          <div><b>Role:</b> <span className="badge b-neutral">{state.user?.role}</span></div>
          <div><b>Tenant:</b> {state.company?.name || '—'}</div>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
          Manager accounts are provisioned by admins; profile edits (role, status) are backend-authorized operations
          that admins perform through the Admin application.
        </p>
      </Section>
      <ChangePasswordCard />
    </Page>
  );
}

export function ManagerSettingsPage() {
  const { state, actions } = useStore();
  const [apiUrl, setApiUrl] = useState(getBaseUrl());
  return (
    <Page title="Settings" subtitle="Appearance and backend connection for the manager application.">
      <div className="grid g-2">
        <Section title="Appearance">
          <div className="flex" style={{ gap: 8 }}>
            <button className="btn" onClick={() => actions.setTheme('light')}>Light</button>
            <button className="btn" onClick={() => actions.setTheme('dark')}>Dark</button>
          </div>
          <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>Active theme: <b>{state.ui.theme}</b></p>
        </Section>
        <Section title="Backend connection">
          <Field label="API base URL" hint="One shared API client and token store for the whole platform.">
            <input value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
          </Field>
          <button className="btn primary" onClick={() => actions.changeBaseUrl(apiUrl.trim())}>Apply & reconnect</button>
        </Section>
      </div>
    </Page>
  );
}
