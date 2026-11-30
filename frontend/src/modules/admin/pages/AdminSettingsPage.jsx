import React, { useEffect, useState } from 'react';
import { useStore, getBaseUrl } from '../../../store.jsx';
import { Page, Section, Field } from '../../../shared/components/ui.jsx';
import { ChangePasswordCard } from '../../../shared/components/EmailAccountActions.jsx';
import { useCompanySettings } from '../hooks/useAdminOps.js';

/** Admin → Company Settings: tenant profile, thresholds and runtime config. */
export default function AdminSettingsPage() {
  const { state, actions } = useStore();
  const { company, save, saving, error } = useCompanySettings();
  const co = company || state.company || {};
  const [form, setForm] = useState({
    name: co.name || '',
    gstin: co.gstin || '',
    address: co.address || '',
    approvalThresholdRupees: co.settings?.approvalThresholdRupees ?? 50000,
    monthlyBudgetRupees: co.settings?.monthlyBudgetRupees ?? '',
  });
  const [apiUrl, setApiUrl] = useState(getBaseUrl());

  // Sync the form once the company record arrives from the backend.
  useEffect(() => {
    if (!co || !co.name) return;
    setForm((f) => ({
      ...f,
      name: f.name || co.name || '',
      gstin: f.gstin || co.gstin || '',
      address: f.address || co.address || '',
      approvalThresholdRupees: f.approvalThresholdRupees ?? co.settings?.approvalThresholdRupees ?? 50000,
      monthlyBudgetRupees: f.monthlyBudgetRupees ?? co.settings?.monthlyBudgetRupees ?? '',
    }));
  }, [co && co.name, co && co.gstin]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Page
      title="Company Settings"
      subtitle="Tenant profile and finance-policy defaults (PATCH /companies/current), plus the runtime backend configuration."
    >
      <div className="grid g-2">
        <Section title="Company profile">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await save({
                name: form.name.trim(),
                gstin: form.gstin.trim() || undefined,
                address: form.address.trim() || undefined,
                settings: {
                  approvalThresholdRupees: Number(form.approvalThresholdRupees) || undefined,
                  monthlyBudgetRupees: form.monthlyBudgetRupees ? Number(form.monthlyBudgetRupees) : null,
                },
              });
            }}
            style={{ display: 'grid', gap: 10 }}
          >
            {error && <div className="err-box show">⚠ {error}</div>}
            <Field label="Company name">
              <input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </Field>
            <Field label="GSTIN (optional)">
              <input maxLength={15} value={form.gstin} onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))} />
            </Field>
            <Field label="Registered address (optional)">
              <input value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
            </Field>
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label="Approval threshold (₹)">
                <input type="number" value={form.approvalThresholdRupees} onChange={(e) => setForm((f) => ({ ...f, approvalThresholdRupees: e.target.value }))} />
              </Field>
              <Field label="Monthly budget (₹)">
                <input type="number" placeholder="200000" value={form.monthlyBudgetRupees} onChange={(e) => setForm((f) => ({ ...f, monthlyBudgetRupees: e.target.value }))} />
              </Field>
            </div>
            <button className="btn primary" disabled={saving} type="submit">{saving ? 'Saving…' : 'Save company settings'}</button>
          </form>
        </Section>

        <Section title="Runtime configuration">
          <div style={{ display: 'grid', gap: 10 }}>
            <Field label="Backend API base URL" hint="Same store/settings-configurable URL the whole platform uses (companyos-api in localStorage).">
              <input value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
            </Field>
            <button className="btn" onClick={() => actions.changeBaseUrl(apiUrl.trim())}>Apply API URL</button>
            <div className="co-kpis">
              <div className="co-kpi"><b>{state.ui.theme}</b><small>Active theme</small></div>
              <div className="co-kpi"><b>{state.booted ? 'yes' : 'no'}</b><small>Session booted</small></div>
            </div>
            <p className="muted" style={{ fontSize: 12 }}>
              Razorpay keys live server-side only. The frontend uses the public <code>VITE_RAZORPAY_KEY_ID</code>; the
              secret key never touches the browser.
            </p>
          </div>
        </Section>
      </div>
      <ChangePasswordCard />
    </Page>
  );
}
