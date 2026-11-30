import React, { useCallback, useEffect, useState } from 'react';
import { Page, Section, Empty, Loading, StatusBadge, SearchInput } from '../../../shared/components/ui.jsx';
import { fmtDT } from '../../../format.js';
import IC from '../../../components.jsx';
import { useStore } from '../../../store.jsx';
import { adminApi } from '../services/admin.api.js';
import { notifyAccessChanged } from '../hooks/useAdminOps.js';
import { Link } from 'react-router-dom';
import { ROLE_APPS } from '../../../modules/roles.js';

const STATUS_TABS = [
  { key: 'pending', label: 'Pending', hint: 'Access requests awaiting a decision' },
  { key: 'rejected', label: 'Rejected', hint: 'Rejected requests (reapplication allowed)' },
  { key: 'active', label: 'Active accounts', hint: 'Approved accounts' },
  { key: 'suspended', label: 'Disabled', hint: 'Deactivated accounts' },
];

const ROLES = ['manager', 'accountant', 'EXPERT_REVIEWER', 'CLIENT_ADMIN', 'CLIENT_USER', 'VENDOR', 'admin', 'viewer'];

/**
 * ADMIN → Access Requests: every registration / access request that arrived
 * through the public sign-up forms (staff portals, customer portal, vendor
 * portal). Real /users data — pending rows are INACTIVE accounts created by
 * POST /auth/request-access (accessStatus=PENDING) or vendor registrations.
 * Approve = PATCH /users/:id {isActive:true}; Reject = POST /users/:id/reject-access
 * {reason}. Both are admin-only and audited on the backend.
 */
export default function AdminAccessRequestsPage() {
  const { state, actions } = useStore();
  const [tab, setTab] = useState('pending');
  const [role, setRole] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rejecting, setRejecting] = useState(null); // user id with open reason box
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ status: tab, page: String(page), limit: '25' });
      if (role) params.set('role', role);
      if (q.trim()) params.set('q', q.trim());
      const r = await adminApi.listUsers(params.toString());
      setRows(r.users || []);
      setTotal(r.total || 0);
      setPages(r.pages || 1);
    } catch (e) {
      setError(e.message || 'Could not load access requests');
    } finally {
      setLoading(false);
    }
  }, [tab, role, q, page]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [tab, role, q]);

  async function approve(u) {
    setBusyId(u.id);
    setError('');
    try {
      await adminApi.updateUser(u.id, { isActive: true });
      actions.toast(`${u.name} approved — they can now sign in`);
      notifyAccessChanged();
      await load();
    } catch (e) {
      setError(e.message || 'Approve failed');
    } finally {
      setBusyId('');
    }
  }

  async function reject(u) {
    setBusyId(u.id);
    setError('');
    try {
      await adminApi.rejectAccess(u.id, reason.trim());
      actions.toast(`Access request from ${u.email} rejected`);
      notifyAccessChanged();
      setRejecting(null);
      setReason('');
      await load();
    } catch (e) {
      setError(e.message || 'Reject failed');
    } finally {
      setBusyId('');
    }
  }

  return (
    <Page
      title="Access Requests"
      subtitle="Registration and access requests from every public sign-up form. Approve to activate the account; reject with a reason — the requester can reapply. Every decision is audited server-side."
    >
      <Section title="Filters">
        <div className="flex" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {STATUS_TABS.map((t) => (
            <button
              key={t.key}
              className={'btn sm ' + (tab === t.key ? 'primary' : 'ghost')}
              onClick={() => setTab(t.key)}
              title={t.hint}
            >
              {t.label}
            </button>
          ))}
          <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Filter by role" style={{ maxWidth: 200 }}>
            <option value="">All roles</option>
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <div style={{ minWidth: 220 }}>
            <SearchInput value={q} onChange={setQ} placeholder="Search name or email…" />
          </div>
          <button className="btn sm ghost" onClick={() => load()}>{IC.refresh} Refresh</button>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
          {STATUS_TABS.find((t) => t.key === tab)?.hint} · {total} record{total === 1 ? '' : 's'}
        </p>
      </Section>

      <Section title="Portal sign-up pages">
        <div className="flex" style={{ gap: 8, flexWrap: 'wrap' }}>
          {Object.values(ROLE_APPS).filter((a) => a.key !== 'admin').map((a) => (
            <Link key={a.key} className="btn sm ghost" to={a.register}>{a.label.replace('CompanyOS ', '')} sign-up</Link>
          ))}
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
          To test another account without signing out of Admin, open these in a private window.
        </p>
      </Section>

      {error && <div className="err-box show">{IC.alert} {error}</div>}

      <Section title="Requests">
        {loading && !rows.length ? (
          <Loading />
        ) : rows.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Requester</th><th>Requested role</th><th>Firm</th><th>Submitted</th><th>Status</th><th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <span className="cellmain">{u.name}</span>
                      <span className="cellsub" style={{ display: 'block' }}>{u.email}</span>
                      {u.accessRejectionReason && (
                        <span className="cellsub" style={{ display: 'block', color: 'var(--danger, #b91c1c)' }}>
                          Rejected: {u.accessRejectionReason}
                        </span>
                      )}
                    </td>
                    <td><StatusBadge value={u.role} /></td>
                    <td><span className="cellsub">{state.company?.name || u.firmId || '—'}</span></td>
                    <td>{fmtDT(u.createdAt)}</td>
                    <td>
                      {u.isActive
                        ? <span className="badge b-approved">Active</span>
                        : u.accessStatus === 'PENDING'
                          ? <span className="badge b-pending_approval">Pending approval</span>
                          : u.accessStatus === 'REJECTED'
                            ? <span className="badge b-invalid">Rejected</span>
                            : <span className="badge b-invalid">Disabled</span>}
                    </td>
                    <td className="num">
                      {!u.isActive && u.accessStatus === 'PENDING' && (
                        <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                          <button className="btn sm primary" disabled={busyId === u.id} onClick={() => approve(u)}>
                            {busyId === u.id ? 'Approving…' : 'Approve'}
                          </button>
                          {rejecting === u.id ? (
                            <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                              <input
                                placeholder="Rejection reason (required)"
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                style={{ maxWidth: 220 }}
                                aria-label="Rejection reason"
                              />
                              <button className="btn sm danger" disabled={busyId === u.id || reason.trim().length < 3} onClick={() => reject(u)}>
                                Confirm reject
                              </button>
                              <button className="btn sm ghost" onClick={() => { setRejecting(null); setReason(''); }}>Cancel</button>
                            </span>
                          ) : (
                            <button className="btn sm ghost" onClick={() => { setRejecting(u.id); setReason(''); }}>Reject…</button>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>
            {tab === 'pending'
              ? 'No pending access requests. New registrations from the staff, customer and vendor sign-up forms will appear here.'
              : 'No records for this filter.'}
          </Empty>
        )}
        {pages > 1 && (
          <div className="flex" style={{ gap: 8, marginTop: 10, alignItems: 'center' }}>
            <button className="btn sm ghost" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>← Prev</button>
            <span className="muted" style={{ fontSize: 12.5 }}>Page {page} of {pages}</span>
            <button className="btn sm ghost" disabled={page >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))}>Next →</button>
          </div>
        )}
      </Section>
    </Page>
  );
}
