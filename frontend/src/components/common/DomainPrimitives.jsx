import React from 'react';
import { Link } from 'react-router-dom';

export function DomainHeader({ title, subtitle, tabs = [], activeTab, onTab, actions }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>{title}</h2>
          {subtitle && <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--muted)' }}>{subtitle}</p>}
        </div>
        {actions && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{actions}</div>}
      </div>
      {tabs.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
          {tabs.map((t) =>
            t.to ? (
              <Link key={t.key} to={t.to} className={`btn sm ${activeTab === t.key ? 'primary' : ''}`}>{t.label}</Link>
            ) : (
              <button key={t.key} type="button" className={`btn sm ${activeTab === t.key ? 'primary' : ''}`} onClick={() => onTab && onTab(t.key)}>{t.label}</button>
            )
          )}
        </div>
      )}
    </div>
  );
}

export function KpiGrid({ items }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 18 }}>
      {items.map((k) => (
        <div key={k.label} className="card" style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>{k.label}</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{k.value}</div>
          {k.sub && <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>{k.sub}</div>}
        </div>
      ))}
    </div>
  );
}

export function StatusPill({ status }) {
  const s = String(status || 'Active');
  const norm = s.toLowerCase();
  let cls = 'b-verified';
  if (norm.includes('fail') || norm.includes('reject') || norm.includes('high') || norm.includes('invalid')) cls = 'b-invalid';
  else if (norm.includes('review') || norm.includes('pending') || norm.includes('wait') || norm.includes('escalat')) cls = 'b-pending_approval';
  else if (norm.includes('process') || norm.includes('run') || norm.includes('open') || norm.includes('screen')) cls = 'b-processing';
  else if (norm.includes('complet') || norm.includes('approv') || norm.includes('active') || norm.includes('paid') || norm.includes('verif')) cls = 'b-approved';
  return <span className={`badge ${cls}`}>{s}</span>;
}
