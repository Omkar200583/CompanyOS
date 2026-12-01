import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import IC from '../../../components.jsx';
import { fmtD } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { StatusBadge, SearchInput, Toolbar, Empty, Loading } from '../../../shared/components/ui.jsx';
import { matchesQuery } from '../../../shared/utilities/nav.js';
import { useUsers, notifyAccessChanged } from '../hooks/useAdminOps.js';
import { adminApi } from '../services/admin.api.js';

/**
 * Staff table reused by the Admin application's user management screens
 * (Users / Employees / Managers). Live `/users` data; admin-only edits
 * surface the backend's real error when not permitted.
 */
export function StaffTable({ roles, title, allowCreate, createRole, createLabel }) {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const { items, error, loading, reload } = useUsers();
  const [q, setQ] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: createRole || 'accountant' });
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);

  const filtered = (items || []).filter((u) => (!roles || roles.includes(u.role)) && matchesQuery(u, q, ['name', 'email', 'role']));

  async function create(e) {
    e.preventDefault();
    setBusy(true);
    setFormErr('');
    try {
      await adminApi.createUser({ name: form.name.trim(), email: form.email.trim(), password: form.password, role: form.role });
      setShowForm(false);
      setForm({ name: '', email: '', password: '', role: createRole || 'accountant' });
      await reload();
      actions.toast(createLabel || 'Staff account created');
    } catch (err) {
      setFormErr(err.message || 'Create failed');
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(u) {
    try {
      await adminApi.updateUser(u.id, { isActive: !u.isActive });
      notifyAccessChanged();
      await reload();
    } catch (err) {
      actions.toast(err.message || 'Update failed — admin permission required');
    }
  }

  return (
    <div className="card">
      <div className="card-h">
        <h2>{title}</h2>
        <span className="sub">{filtered.length} account{filtered.length === 1 ? '' : 's'} · live /users</span>
        <span className="right co-actions-row">
          {allowCreate && (
            <button className="btn sm primary" onClick={() => setShowForm((s) => !s)}>
              {IC.user} New {createRole || 'user'}
            </button>
          )}
          <button className="btn sm ghost" onClick={() => reload()}>{IC.refresh} Refresh</button>
        </span>
      </div>
      <div className="card-b" style={{ display: 'grid', gap: 12 }}>
        <Toolbar>
          <SearchInput value={q} onChange={setQ} placeholder="Search name, email or role…" />
        </Toolbar>
        {showForm && (
          <form className="co-staff-form" onSubmit={create} style={{ display: 'grid', gap: 10, maxWidth: 460, background: 'var(--bg)', padding: 14, borderRadius: 12 }}>
            {formErr && <div className="err-box show">{IC.alert} {formErr}</div>}
            <div className="field"><label>Full name</label>
              <input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="field"><label>Work email</label>
              <input type="email" required value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
            </div>
            <div className="field"><label>Temporary password (min 8 chars)</label>
              <input type="password" required minLength={8} value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
            </div>
            <div className="field"><label>Role</label>
              <select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>
                <option value="accountant">accountant</option>
                <option value="EXPERT_REVIEWER">reviewer (expert)</option>
                <option value="manager">manager</option>
                <option value="admin">admin</option>
                <option value="viewer">viewer</option>
              </select>
            </div>
            <button className="btn primary" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
          </form>
        )}
        {error && <div className="err-box show">{IC.alert} {error}</div>}
        {loading && !items.length ? (
          <Loading />
        ) : filtered.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Member</th><th>Role</th><th>Status</th><th>Joined</th><th></th></tr></thead>
              <tbody>
                {filtered.map((u) => (
                  <tr key={u.id}>
                    <td><span className="cellmain">{u.name}</span><span className="cellsub" style={{ display: 'block' }}>{u.email}</span></td>
                    <td><StatusBadge value={u.role} /></td>
                    <td>
                      {u.isActive
                        ? <span className="badge b-approved">Active</span>
                        : u.accessStatus === 'PENDING'
                          ? <span className="badge b-pending_approval">Pending approval</span>
                          : u.accessStatus === 'REJECTED'
                            ? <span className="badge b-invalid">Rejected</span>
                            : <span className="badge b-invalid">Disabled</span>}
                    </td>
                    <td>{fmtD(u.createdAt)}</td>
                    <td className="num">
                      <button className="btn sm ghost" onClick={() => toggleActive(u)}>
                        {u.isActive ? 'Disable' : u.accessStatus === 'PENDING' ? 'Approve' : 'Enable'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>
            {q ? 'No accounts match the search.' : 'No staff accounts loaded — the /users list requires admin permission on the backend.'}
          </Empty>
        )}
        <div>
          <button className="btn sm ghost" onClick={() => navigate('/admin/users')}>Legacy team manager →</button>
        </div>
      </div>
    </div>
  );
}

/** Approve/reject row actions shared by admin & manager approval pages. */
export function ApprovalActions({ approval, onDecide, busy }) {
  const [comment, setComment] = useState('');
  const [open, setOpen] = useState(false);
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      {open && (
        <input
          className="co-approve-comment"
          placeholder="Comment (optional)"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          style={{ maxWidth: 160 }}
        />
      )}
      <button className="btn sm primary" disabled={busy} onClick={() => onDecide(approval.approvalId, 'approved', comment)}>
        Approve
      </button>
      <button className="btn sm danger" disabled={busy} onClick={() => onDecide(approval.approvalId, 'rejected', comment)}>
        Reject
      </button>
      <button className="btn sm ghost" onClick={() => setOpen((o) => !o)}>{comment || open ? 'Hide note' : 'Add note'}</button>
    </span>
  );
}
