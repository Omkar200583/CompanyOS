import React, { useState, useEffect } from 'react';
import { useStore } from '../store.jsx';
import { fmtDT, money0 } from '../format.js';

export function FirmEngagementsView() {
  const { state, actions } = useStore();
  const [clientName, setClientName] = useState('');
  const [gstin, setGstin] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    actions.loadClientPortalData();
  }, []);

  const clients = state.firmClients || [];
  const subscriptions = state.clientSubscriptions || [];
  const requests = state.serviceRequests || [];

  const handleOnboard = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await actions.onboardClient({
        clientName: clientName.trim(),
        gstin: gstin.trim() || null,
        adminName: adminName.trim(),
        adminEmail: adminEmail.trim(),
        adminPassword,
      });
      setClientName('');
      setGstin('');
      setAdminName('');
      setAdminEmail('');
      setAdminPassword('');
      actions.toast('Client organization onboarded with isolated tenant workspace');
    } catch (err) {
      actions.toast(err.message || 'Client onboarding failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <form className="card" onSubmit={handleOnboard}>
        <h2 style={{ marginTop: 0 }}>Onboard New Client Organization</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          <input className="input" required placeholder="Client Organization Name" value={clientName} onChange={(e) => setClientName(e.target.value)} />
          <input className="input" placeholder="Client GSTIN (optional)" value={gstin} onChange={(e) => setGstin(e.target.value)} />
          <input className="input" required placeholder="Client Admin Full Name" value={adminName} onChange={(e) => setAdminName(e.target.value)} />
          <input className="input" required type="email" placeholder="Client Admin Email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} />
          <input className="input" required type="password" minLength={8} placeholder="Temporary Password (min 8 chars)" value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} />
        </div>
        <div style={{ marginTop: 12 }}>
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? 'Onboarding…' : 'Create Client Tenant & Admin'}
          </button>
        </div>
      </form>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Managed Client Organizations ({clients.length})</h3>
        <table className="table">
          <thead>
            <tr>
              <th>Organization</th>
              <th>Tenant Type</th>
              <th>GSTIN</th>
              <th>Currency</th>
              <th>Created</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.id}>
                <td><b>{c.name}</b></td>
                <td>{c.tenantType}</td>
                <td>{c.gstin || '—'}</td>
                <td>{c.currency}</td>
                <td>{fmtDT(c.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Active Client Subscriptions ({subscriptions.length}) & Service Requests ({requests.length})</h3>
        <table className="table">
          <thead>
            <tr>
              <th>Request</th>
              <th>Domain</th>
              <th>Client Tenant</th>
              <th>Status</th>
              <th>SLA Due</th>
            </tr>
          </thead>
          <tbody>
            {requests.map((sr) => (
              <tr key={sr.id}>
                <td><b>{sr.title}</b></td>
                <td>{sr.requestedDomain}</td>
                <td><code>{sr.clientCompanyId}</code></td>
                <td>{sr.processingStatus}</td>
                <td>{fmtDT(sr.slaDueAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
