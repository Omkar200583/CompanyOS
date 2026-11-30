import React, { useState } from 'react';
import { fmtDT } from '../../../format.js';
import { Page, Section, Empty, Loading, Toolbar, SearchInput } from '../../../shared/components/ui.jsx';
import { useAuditLogs } from '../hooks/useAdminOps.js';
import { matchesQuery } from '../../../shared/utilities/nav.js';

/** Admin → Audit Logs: the admin-only audit timeline (GET /audit-logs). */
export default function AdminAuditLogsPage() {
  const { items: logs, error, loading, reload } = useAuditLogs();
  const [q, setQ] = useState('');

  // The backend sends `actor` as { userId, email, role } and the target as
  // resourceType / resourceId.
  const rows = logs.map((l) => ({ ...l, actorLabel: l.actor?.email || l.actor?.role || 'system' }));
  const filtered = rows.filter((l) => matchesQuery(l, q, ['action', 'actorLabel', 'resourceType', 'resourceId']));

  return (
    <Page
      title="Audit Logs"
      subtitle="Immutable action history for the tenant — who did what, when. Requires the admin role server-side; other roles receive the backend's real 403."
      actions={<button className="btn ghost" onClick={() => reload()}>Refresh</button>}
    >
      <Section title="Audit timeline" sub={`${filtered.length} of ${logs.length} entries · live /audit-logs`}>
        <Toolbar>
          <SearchInput value={q} onChange={setQ} placeholder="Search action, actor or entity…" />
        </Toolbar>
        {error && <div className="err-box show">⚠ {error}</div>}
        {loading && !logs.length ? (
          <Loading />
        ) : filtered.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Detail</th></tr></thead>
              <tbody>
                {filtered.slice(0, 60).map((l, i) => (
                  <tr key={l.id || i}>
                    <td>{fmtDT(l.createdAt)}</td>
                    <td><span className="cellmain">{l.actorLabel}</span></td>
                    <td><span className="chip">{l.action}</span></td>
                    <td><code>{l.resourceType || '—'}{l.resourceId ? `:${String(l.resourceId).slice(0, 8)}` : ''}</code></td>
                    <td><span className="cellsub">{l.actor?.role || ''}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No audit entries recorded{q ? ' for this search' : ''}.</Empty>}
      </Section>
    </Page>
  );
}
