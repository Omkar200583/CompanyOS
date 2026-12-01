import React, { useState } from 'react';
import { useStore, getBaseUrl } from '../../../store.jsx';
import { Page, Section, Field } from '../../../shared/components/ui.jsx';
import { ChangePasswordCard } from '../../../shared/components/EmailAccountActions.jsx';

/** EMPLOYEE → Profile & Settings combined into two focused pages. */
export function EmployeeProfilePage() {
  const { state } = useStore();
  return (
    <Page title="Profile" subtitle="Your firm identity — managed by administrators; shown here read-only.">
      <Section title="Account">
        <div style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
          <div><b>Name:</b> {state.user?.name}</div>
          <div><b>Email:</b> {state.user?.email}</div>
          <div><b>Role:</b> <span className="badge b-neutral">{state.user?.role}</span></div>
          <div><b>Department tenant:</b> {state.company?.name || '—'}</div>
          <div><b>Member since:</b> {(state.user?.createdAt || '').slice(0, 10) || '—'}</div>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
          Role, department and access changes are admin operations on the backend (PATCH /users) — they cannot be
          self-edited from the employee application.
        </p>
      </Section>
      <ChangePasswordCard />
    </Page>
  );
}

export function EmployeeSettingsPage() {
  const { state, actions } = useStore();
  const [apiUrl, setApiUrl] = useState(getBaseUrl());
  return (
    <Page title="Settings" subtitle="Workspace appearance and backend connection.">
      <div className="grid g-2">
        <Section title="Appearance">
          <div className="flex" style={{ gap: 8 }}>
            <button className="btn" onClick={() => actions.setTheme('light')}>Light</button>
            <button className="btn" onClick={() => actions.setTheme('dark')}>Dark</button>
          </div>
          <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>Active theme: <b>{state.ui.theme}</b></p>
        </Section>
        <Section title="Backend connection">
          <Field label="API base URL" hint="Shared with the whole platform — one token store, one API client.">
            <input value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
          </Field>
          <button className="btn primary" onClick={() => actions.changeBaseUrl(apiUrl.trim())}>Apply & reconnect</button>
        </Section>
      </div>
    </Page>
  );
}
