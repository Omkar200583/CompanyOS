import React, { useState } from 'react';
import { useStore } from '../../store.jsx';

/**
 * Answer a paused AI workflow (POST /service-requests/:id/decisions/:decisionId).
 * Staff approve or reject approvals; a clarification can be skipped so the
 * workflow continues with the gaps recorded in its output.
 */
export default function PendingDecisionActions({ requestId, decision, onDone }) {
  const { actions } = useStore();
  const [busy, setBusy] = useState(false);

  const send = async (action) => {
    setBusy(true);
    try {
      await actions.decideServiceRequest(requestId, decision.decisionId, { action });
      actions.toast('Decision recorded');
      onDone?.();
    } catch (err) {
      actions.toast(err.message || 'Could not record the decision');
    } finally {
      setBusy(false);
    }
  };

  const options = decision.code === 'approval'
    ? [['approve', 'Approve and continue', 'primary'], ['reject', 'Reject: client must correct', '']]
    : [['skip', 'Continue without the missing items', '']];

  return (
    <div className="flex" style={{ gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
      {options.map(([action, label, tone]) => (
        <button key={action} type="button" className={`btn sm ${tone}`} disabled={busy} onClick={() => send(action)}>
          {label}
        </button>
      ))}
    </div>
  );
}
