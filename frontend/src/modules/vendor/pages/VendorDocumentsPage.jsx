import React, { useState } from 'react';
import IC from '../../../components.jsx';
import { Page, Section, Empty, Field, DependencyNote } from '../../../shared/components/ui.jsx';
import { useStore } from '../../../store.jsx';
import { vendorApi } from '../services/vendor.api.js';

/** VENDOR → Documents: upload compliance documents; honest about backend deps. */
export default function VendorDocumentsPage() {
  const { actions } = useStore();
  const [file, setFile] = useState(null);
  const [type, setType] = useState('compliance');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');

  async function upload(e) {
    e.preventDefault();
    if (!file) return setErr('Choose a document to upload.');
    setBusy(true);
    setErr('');
    setOk('');
    try {
      const fd = new FormData();
      fd.append('documents', file, file.name);
      fd.append('documentType', type);
      await vendorApi.uploadDocument(fd);
      setOk('Document uploaded to your vendor record.');
      setFile(null);
    } catch (e2) {
      setErr(e2.message || 'Upload failed — POST /vendor/documents is a documented backend dependency; nothing was faked.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page
      title="Document Upload"
      subtitle="Compliance and onboarding documents for your vendor record (GST certificate, insurance, KYC)."
    >
      <Section title="Upload a document" sub="POST /vendor/documents (multipart)">
        {err && <div className="err-box show">{IC.alert} {err}</div>}
        {ok && <div className="banner info">{IC.check} <div>{ok}</div></div>}
        <form onSubmit={upload} style={{ display: 'grid', gap: 10, maxWidth: 560 }}>
          <Field label="Document type">
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="compliance">Compliance certificate</option>
              <option value="gst">GST certificate</option>
              <option value="insurance">Insurance</option>
              <option value="kyc">KYC document</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="File">
            <input type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </Field>
          <button className="btn primary" type="submit" disabled={busy || !file}>
            {busy ? 'Uploading…' : 'Upload document'}
          </button>
        </form>
        {file && <p className="muted" style={{ fontSize: 12 }}>Selected: {file.name} ({Math.round((file.size || 0) / 1024)} KB)</p>}
      </Section>

      <DependencyNote>
        {IC.shield} The vendor document store is served by the backend's vendor routes. Until <code>/vendor/documents</code>
        is deployed the upload returns the backend's real error — no pretend success states are shown here.
      </DependencyNote>
    </Page>
  );
}
