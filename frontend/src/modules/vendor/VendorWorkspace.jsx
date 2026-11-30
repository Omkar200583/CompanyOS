import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import IC, { StatCard, Empty, ErrBox } from '../../components.jsx';
import { fmtDT, money0 } from '../../format.js';
import { roleServices } from '../../services/roles.service.js';
import { useStore } from '../../store.jsx';

/**
 * VENDOR workspace — profile, agreements, assigned work, requests,
 * deliverables, payments/invoices and notifications. All `/vendor/*` routes;
 * when the backend does not expose vendor accounts yet, each block surfaces
 * the real backend error instead of mock data.
 */
const VENDOR_TABS = [
  ['overview', 'Overview'],
  ['profile', 'Profile'],
  ['agreements', 'Agreements'],
  ['work', 'Assigned work'],
  ['requests', 'Requests'],
  ['deliverables', 'Deliverables'],
  ['payments', 'Payments & invoices'],
  ['notifications', 'Notifications'],
];

export default function VendorWorkspace() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const [tab, setTab] = useState('overview');
  const [profile, setProfile] = useState(null);
  const [agreements, setAgreements] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [requests, setRequests] = useState([]);
  const [deliverables, setDeliverables] = useState([]);
  const [payments, setPayments] = useState([]);
  const [errors, setErrors] = useState({});
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({ name: '', gstin: '', services: '', contactEmail: '' });

  const fail = (k) => (e) => setErrors((prev) => ({ ...prev, [k]: e.message || 'Unavailable' }));

  useEffect(() => {
    actions.loadNotifications();
    roleServices.vendorProfile().then((v) => {
      setProfile(v);
      setProfileForm({
        name: v.name || '',
        gstin: v.gstin || '',
        services: (v.services || []).join(', '),
        contactEmail: v.contactEmail || '',
      });
    }).catch(fail('profile'));
    roleServices.vendorAgreements().then(setAgreements).catch(fail('agreements'));
    roleServices.vendorAssignedWork().then(setAssignments).catch(fail('work'));
    roleServices.vendorRequests().then(setRequests).catch(fail('requests'));
    roleServices.vendorDeliverables().then(setDeliverables).catch(fail('deliverables'));
    roleServices.vendorPayments().then(setPayments).catch(fail('payments'));
  }, []);

  const notifications = (state.notifications || []).slice(0, 8);
  const openWork = assignments.filter((a) => !['COMPLETED', 'DONE'].includes(a.status || a.processingStatus));
  const earnings = payments.reduce((t, p) => t + (p.amountPaise || p.amountRupees * 100 || 0) / 100, 0);

  async function saveProfile(e) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const body = {
        name: profileForm.name.trim(),
        gstin: profileForm.gstin.trim() || undefined,
        contactEmail: profileForm.contactEmail.trim() || undefined,
        services: profileForm.services.split(',').map((s) => s.trim()).filter(Boolean),
      };
      await roleServices.updateVendorProfile(body);
      setProfile((p) => ({ ...(p || {}), ...body }));
      actions.toast('Vendor profile saved');
      setErrors((prev) => ({ ...prev, profile: undefined }));
    } catch (err) {
      setErrors((prev) => ({ ...prev, profile: err.message || 'Save failed' }));
    } finally {
      setSavingProfile(false);
    }
  }

  return (
    <div className="view active">
      <div className="view-body" style={{ display: 'grid', gap: 18 }}>
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0 }}>Vendor workspace</h2>
            <p className="sub" style={{ margin: '4px 0 0' }}>
              {(profile && profile.name) || state.user?.name || 'Vendor'} · {openWork.length} open assignment{openWork.length === 1 ? '' : 's'} · {agreements.length} agreement{agreements.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="tabs" style={{ flexWrap: 'wrap' }}>
            {VENDOR_TABS.map(([k, label]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>
        </div>

        {tab === 'overview' && (
          <>
            <div className="grid g-stats">
              <StatCard icon={IC.briefcase} icBg="var(--primary-soft)" icColor="var(--primary)" val={openWork.length} label="Open assignments" />
              <StatCard icon={IC.file} icBg="var(--success-soft)" icColor="var(--success)" val={deliverables.length} label="Deliverables" />
              <StatCard icon={IC.card} icBg="var(--success-soft)" icColor="var(--success)" val={money0(earnings)} label="Lifetime earnings" />
              <StatCard icon={IC.list} icBg="var(--warning-soft)" icColor="var(--warning)" val={agreements.length} label="Agreements" />
              <StatCard icon={IC.bell || IC.chat} icBg="var(--primary-soft)" icColor="var(--primary)" val={state.unreadNotifications || 0} label="Unread alerts" />
            </div>
            {errors.profile && !profile && (
              <ErrBox e={{ code: 'VENDOR', message: errors.profile + ' — the backend does not expose vendor profile routes yet, or this account is not a vendor.' }} />
            )}
            <div className="grid g-2">
              <div className="card">
                <div className="card-h"><h2>Assigned work</h2>
                  <span className="right"><button className="btn sm ghost" onClick={() => setTab('work')}>All →</button></span>
                </div>
                <div className="card-b">
                  {openWork.length ? openWork.slice(0, 5).map((a, i) => (
                    <div key={a.id || i} style={{ padding: '6px 0' }}>
                      <b style={{ fontSize: 13 }}>{a.title || a.taskName || 'Assignment'}</b>
                      <div className="cellsub">{a.department || a.serviceDomain || ''} · due {fmtDT(a.dueAt || a.slaDueAt)}</div>
                    </div>
                  )) : <Empty>{errors.work ? errors.work : 'No open assignments.'}</Empty>}
                </div>
              </div>
              <div className="card">
                <div className="card-h"><h2>Latest notifications</h2>
                  <span className="right"><button className="btn sm ghost" onClick={() => navigate('/vendor/notifications')}>All →</button></span>
                </div>
                <div className="card-b">
                  {notifications.length ? notifications.map((n) => (
                    <div key={n.id} style={{ padding: '6px 0' }}>
                      <b style={{ fontSize: 13 }}>{n.title}</b>
                      <div className="cellsub">{fmtDT(n.createdAt)}</div>
                    </div>
                  )) : <Empty>No notifications.</Empty>}
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'profile' && (
          <form className="card" onSubmit={saveProfile}>
            <div className="card-h"><h2>Vendor profile</h2><span className="sub">PATCH /vendor/profile</span></div>
            <div className="card-b" style={{ display: 'grid', gap: 10, maxWidth: 640 }}>
              {errors.profile && <ErrBox e={{ code: 'VENDOR', message: errors.profile }} />}
              <div className="field"><label>Organization name</label>
                <input required value={profileForm.name} onChange={(e) => setProfileForm((f) => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="field"><label>GSTIN</label>
                <input placeholder="27AAACZ1234E1ZQ" maxLength={15} value={profileForm.gstin} onChange={(e) => setProfileForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))} />
              </div>
              <div className="field"><label>Contact email</label>
                <input type="email" value={profileForm.contactEmail} onChange={(e) => setProfileForm((f) => ({ ...f, contactEmail: e.target.value }))} />
              </div>
              <div className="field"><label>Services offered (comma-separated)</label>
                <input placeholder="Audit, GST filing, Payroll" value={profileForm.services} onChange={(e) => setProfileForm((f) => ({ ...f, services: e.target.value }))} />
              </div>
              <div><button className="btn primary" type="submit" disabled={savingProfile}>{savingProfile ? 'Saving…' : 'Save profile'}</button></div>
            </div>
          </form>
        )}

        {tab === 'agreements' && (
          <div className="card">
            <div className="card-h"><h2>Agreements</h2></div>
            <div className="card-b">
              {agreements.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Agreement</th><th>Scope</th><th>Period</th><th>Status</th></tr></thead>
                    <tbody>
                      {agreements.map((a, i) => (
                        <tr key={a.id || a._id || i}>
                          <td><span className="cellmain">{a.title || a.name || 'Agreement'}</span></td>
                          <td>{a.scope || a.services?.join(', ') || '—'}</td>
                          <td>{fmtDT(a.startDate)} → {fmtDT(a.endDate)}</td>
                          <td><span className="badge b-approved">{a.status || 'active'}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Empty>{errors.agreements || 'No agreements on record.'}</Empty>}
            </div>
          </div>
        )}

        {(tab === 'work' || tab === 'requests') && (
          <div className="card">
            <div className="card-h"><h2>{tab === 'work' ? 'Assigned work' : 'Requests from the firm'}</h2></div>
            <div className="card-b">
              {(() => {
                const items = tab === 'work' ? assignments : requests;
                const err = tab === 'work' ? errors.work : errors.requests;
                return items.length ? (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Title</th><th>Department</th><th>Status</th><th>Due</th></tr></thead>
                      <tbody>
                        {items.map((a, i) => (
                          <tr key={a.id || a._id || i}>
                            <td><span className="cellmain">{a.title || a.taskName || 'Item'}</span></td>
                            <td><span className="chip">{a.department || a.serviceDomain || '—'}</span></td>
                            <td><span className="badge b-processing">{a.status || a.processingStatus || 'open'}</span></td>
                            <td>{fmtDT(a.dueAt || a.slaDueAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <Empty>{err || 'Nothing here yet.'}</Empty>;
              })()}
            </div>
          </div>
        )}

        {tab === 'deliverables' && (
          <div className="card">
            <div className="card-h"><h2>Deliverables</h2></div>
            <div className="card-b">
              {deliverables.length ? (
                <div style={{ display: 'grid', gap: 10 }}>
                  {deliverables.map((d, i) => (
                    <div key={d.id || d._id || i} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12 }}>
                      <b style={{ fontSize: 13.5 }}>{d.title || 'Deliverable'}</b>
                      <p style={{ margin: '6px 0', fontSize: 13 }}>{d.summary || d.description || ''}</p>
                      <div className="cellsub">
                        Status: <b>{d.deliveryStatus || d.status || 'submitted'}</b>
                        {d.auditHash ? <> · SHA-256 <code>{String(d.auditHash).slice(0, 12)}…</code></> : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : <Empty>{errors.deliverables || 'No deliverables submitted yet.'}</Empty>}
            </div>
          </div>
        )}

        {tab === 'payments' && (
          <div className="card">
            <div className="card-h"><h2>Payments & invoices</h2></div>
            <div className="card-b">
              {payments.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Date</th><th>Reference</th><th className="num">Amount</th><th>Status</th></tr></thead>
                    <tbody>
                      {payments.map((p, i) => (
                        <tr key={p.id || p._id || i}>
                          <td>{(p.paidAt || p.createdAt || '').slice(0, 10) || '—'}</td>
                          <td><code>{p.invoiceNumber || p.reference || p.id || '—'}</code></td>
                          <td className="num">{money0((p.amountPaise || (p.amountRupees || 0) * 100) / 100)}</td>
                          <td><span className={`badge ${p.status === 'paid' ? 'b-approved' : 'b-pending_approval'}`}>{p.status || 'pending'}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Empty>{errors.payments || 'No payments recorded yet.'}</Empty>}
            </div>
          </div>
        )}

        {tab === 'notifications' && (
          <div className="card">
            <div className="card-h"><h2>Notifications</h2>
              <span className="right"><button className="btn sm ghost" onClick={() => navigate('/vendor/notifications')}>Notification center →</button></span>
            </div>
            <div className="card-b" style={{ display: 'grid', gap: 8 }}>
              {notifications.length ? notifications.map((n) => (
                <div key={n.id} style={{ display: 'grid', gap: 2 }}>
                  <span><b style={{ fontSize: 13 }}>{n.title}</b> <span className={`badge ${n.severity === 'critical' ? 'b-invalid' : n.severity === 'warning' ? 'b-pending_approval' : 'b-approved'}`}>{n.severity}</span></span>
                  <span className="cellsub">{n.message}</span>
                </div>
              )) : <Empty>No notifications.</Empty>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
