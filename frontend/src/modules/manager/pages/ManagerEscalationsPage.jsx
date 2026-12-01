import React, { useState } from 'react';
import { fmtDT } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, Toolbar, StatusBadge } from '../../../shared/components/ui.jsx';
import { useEscalations } from '../hooks/useManagerOps.js';

/** MANAGER → Escalation Management: list, filter and resolve escalations. */
export default function ManagerEscalationsPage() {
  const [status, setStatus] = useState('OPEN');
  const { items, error, loading, reload, resolve } = useEscalations(status || undefined);
  const { actions } = useStore();
  const [notes, setNotes] = useState({});
  const [busyId, setBusyId] = useState(null);

  async function doResolve(esc) {
    setBusyId(esc.id || esc._id);
    try {
      await resolve(esc.id || esc._id, (notes[esc.id || esc._id] || '').trim() || 'Resolved from manager console');
      actions.toast('Escalation resolved');
    } catch (e) {
      actions.toast(e.message || 'Resolve failed');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Page
      title="Escalation Management"
      subtitle="Escalated cases raised by SLA evaluation or client escalation requests — resolved with notes (PATCH /escalations/:id/resolve)."
      actions={
        <Toolbar>
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter escalations by status">
            <option value="">All</option>
            <option value="OPEN">Open</option>
            <option value="RESOLVED">Resolved</option>
          </select>
          <button className="btn ghost sm" onClick={() => reload()}>Refresh</button>
        </Toolbar>
      }
    >
      <Section title="Escalation queue" sub={`${items.length} case(s)`}>
        {error && <div className="err-box show">⚠ {error}</div>}
        {loading && !items.length ? (
          <Empty>Loading escalations…</Empty>
        ) : items.length ? (
          <div style={{ display: 'grid', gap: 10 }}>
            {items.map((esc) => {
              const id = esc.id || esc._id;
              return (
                <div key={id} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: '13px 15px', display: 'grid', gap: 8 }}>
                  <div className="flex" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <b style={{ fontSize: 13.5 }}>{esc.title || esc.reason || 'Escalation'}</b>
                    <span className="flex" style={{ gap: 6 }}>
                      <StatusBadge value={esc.status || 'OPEN'} />
                      {esc.severity && <span className={`badge ${esc.severity === 'high' ? 'b-invalid' : 'b-pending_approval'}`}>{esc.severity}</span>}
                    </span>
                  </div>
                  <div className="cellsub">{esc.summary || esc.description || esc.reason || ''}</div>
                  <div className="cellsub" style={{ fontSize: 11 }}>
                    Client: {esc.clientCompanyName || esc.clientCompanyId || '—'} · Raised {fmtDT(esc.createdAt || esc.raisedAt)}
                  </div>
                  {esc.status !== 'RESOLVED' && (
                    <div className="flex" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <input
                        placeholder="Resolution notes…"
                        value={notes[id] || ''}
                        onChange={(e) => setNotes((n) => ({ ...n, [id]: e.target.value }))}
                        style={{ flex: 1, minWidth: 200 }}
                      />
                      <button className="btn primary sm" disabled={busyId === id} onClick={() => doResolve(esc)}>
                        {busyId === id ? 'Resolving…' : 'Resolve'}
                      </button>
                    </div>
                  )}
                  {esc.resolutionNotes && <div className="cellsub"><b>Resolution:</b> {esc.resolutionNotes}</div>}
                </div>
              );
            })}
          </div>
        ) : <Empty>No escalations{status ? ` with status ${status}` : ''} — the queue is clear.</Empty>}
      </Section>
    </Page>
  );
}
