import React, { useState } from 'react';
import { useStore, getBaseUrl } from '../../../store.jsx';
import { Page, Section, Field } from '../../../shared/components/ui.jsx';
import { ChangePasswordCard } from '../../../shared/components/EmailAccountActions.jsx';

/** CUSTOMER → Business Settings: backend connection + theme for this portal. */
export default function CustomerSettingsPage() {
  const { state, actions } = useStore();
  const [apiUrl, setApiUrl] = useState(getBaseUrl());

  return (
    <Page
      title="Business Settings"
      subtitle="Runtime configuration for the customer application. These settings are shared with the whole platform (single JWT + single API client)."
    >
      <div className="grid g-2">
        <Section title="Backend connection">
          <Field label="API base URL" hint="Stored as companyos-api in localStorage — the same endpoint every application in this build uses.">
            <input value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
          </Field>
          <button className="btn primary" onClick={() => actions.changeBaseUrl(apiUrl.trim())}>Apply & reconnect</button>
        </Section>
        <Section title="Appearance">
          <div className="flex" style={{ gap: 8 }}>
            <button className="btn" onClick={() => actions.setTheme('light')}>Light</button>
            <button className="btn" onClick={() => actions.setTheme('dark')}>Dark</button>
          </div>
          <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>Active theme: <b>{state.ui.theme}</b></p>
        </Section>
      </div>
      <ChangePasswordCard />
    </Page>
  );
}
