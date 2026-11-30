import React, { useState } from 'react';
import { useStore } from '../../../store.jsx';
import { Page, Section, Field } from '../../../shared/components/ui.jsx';
import { useBusinessProfile } from '../hooks/useCustomerOps.js';

/** CUSTOMER → Profile: account identity and business profile. */
export default function CustomerProfilePage() {
  const { state } = useStore();
  const { company, save, saving, error } = useBusinessProfile();
  const co = company || state.company || {};
  const [form, setForm] = useState({
    name: co.name || '',
    gstin: co.gstin || '',
    address: co.address || '',
  });

  return (
    <Page
      title="Profile"
      subtitle="Your account identity and the business profile the firm uses on invoices and engagements."
    >
      <div className="grid g-2">
        <Section title="Account" sub="from the authenticated session">
          <div style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
            <div><b>Name:</b> {state.user?.name}</div>
            <div><b>Email:</b> {state.user?.email}</div>
            <div><b>Role:</b> <span className="badge b-neutral">{state.user?.role}</span></div>
            <div><b>Tenant:</b> {state.company?.name || '—'}</div>
          </div>
          <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
            Client-team accounts are issued by the firm during onboarding. Password changes happen through the firm's
            account administration.
          </p>
        </Section>

        <Section title="Business profile" sub="PATCH /companies/current — client administrator only">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await save({ name: form.name.trim(), gstin: form.gstin.trim() || undefined, address: form.address.trim() || undefined });
            }}
            style={{ display: 'grid', gap: 10 }}
          >
            {error && <div className="err-box show">⚠ {error}</div>}
            <Field label="Business name">
              <input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </Field>
            <Field label="GSTIN">
              <input maxLength={15} value={form.gstin} onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))} />
            </Field>
            <Field label="Address">
              <input value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
            </Field>
            <button className="btn primary" disabled={saving} type="submit">{saving ? 'Saving…' : 'Save business profile'}</button>
          </form>
        </Section>
      </div>
    </Page>
  );
}
