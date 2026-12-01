import React, { useEffect, useState } from 'react';
import { useStore } from '../../../store.jsx';
import IC from '../../../components.jsx';
import { Page, Section, Field } from '../../../shared/components/ui.jsx';
import { useVendorAccount } from '../hooks/useVendorOps.js';

/** VENDOR → Profile: editable partner record (PATCH /vendor/profile). */
export default function VendorProfilePage() {
  const { actions } = useStore();
  const { profile, saveProfile, errors } = useVendorAccount();
  const [form, setForm] = useState({ name: '', gstin: '', contactEmail: '', services: '' });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (profile) {
      setForm({
        name: profile.name || '',
        gstin: profile.gstin || '',
        contactEmail: profile.contactEmail || '',
        services: (profile.services || []).join(', '),
      });
    }
  }, [profile && profile.name, profile && profile.gstin]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    const body = {
      name: form.name.trim(),
      gstin: form.gstin.trim() || undefined,
      contactEmail: form.contactEmail.trim() || undefined,
      services: form.services.split(',').map((s) => s.trim()).filter(Boolean),
    };
    const r = await saveProfile(body);
    setSaving(false);
    if (r.ok) setSaved(true);
    else actions.toast(r.error || 'Save failed');
  }

  return (
    <Page
      title="Vendor Profile"
      subtitle="Your organization record used on agreements, work orders and invoices."
    >
      <Section title="Organization profile" sub="PATCH /vendor/profile">
        {errors.profile && (
          <div className="err-box show">⚠ {errors.profile} — the backend's vendor routes are a documented dependency; nothing is mocked.</div>
        )}
        {saved && <div className="banner info">{IC.check} Profile saved.</div>}
        <form onSubmit={submit} style={{ display: 'grid', gap: 10, maxWidth: 620 }}>
          <Field label="Organization name">
            <input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          </Field>
          <Field label="GSTIN">
            <input maxLength={15} placeholder="27AAACZ1234E1ZQ" value={form.gstin} onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))} />
          </Field>
          <Field label="Contact email">
            <input type="email" value={form.contactEmail} onChange={(e) => setForm((f) => ({ ...f, contactEmail: e.target.value }))} />
          </Field>
          <Field label="Services offered (comma-separated)">
            <input placeholder="Courier, Printing, IT support" value={form.services} onChange={(e) => setForm((f) => ({ ...f, services: e.target.value }))} />
          </Field>
          <button className="btn primary" type="submit" disabled={saving || !profile}>
            {saving ? 'Saving…' : 'Save profile'}
          </button>
          {!profile && !errors.profile && <p className="muted" style={{ fontSize: 12 }}>Loading your vendor record…</p>}
        </form>
      </Section>
    </Page>
  );
}
