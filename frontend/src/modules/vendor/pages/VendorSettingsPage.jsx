import React, { useState } from 'react';
import { useStore, getBaseUrl } from '../../../store.jsx';
import { Page, Section, Field } from '../../../shared/components/ui.jsx';
import { ChangePasswordCard } from '../../../shared/components/EmailAccountActions.jsx';

/** VENDOR → Settings: appearance + backend connection for the partner portal. */
export default function VendorSettingsPage() {
  const { state, actions } = useStore();
  const [apiUrl, setApiUrl] = useState(getBaseUrl());

  return (
    <Page title="Settings" subtitle="Appearance and backend connection for the vendor application.">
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
      <ChangePasswordCard />
    </Page>
  );
}
