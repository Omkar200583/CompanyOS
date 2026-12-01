/* ---------- shared icons ---------- */
const S = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };
export const IC = {
  check: <svg {...S} strokeWidth="2.2"><path d="M20 6 9 17l-5-5" /></svg>,
  x: <svg {...S} strokeWidth="2.2"><path d="M18 6 6 18M6 6l12 12" /></svg>,
  alert: <svg {...S}><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" /></svg>,
  info: <svg {...S}><circle cx="12" cy="12" r="9" /><path d="M12 8h.01M12 11v6" /></svg>,
  back: <svg {...S}><path d="M19 12H5M12 19l-7-7 7-7" /></svg>,
  send: <svg {...S}><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" /></svg>,
  clock: <svg {...S}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 3" /></svg>,
  user: <svg {...S}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" /></svg>,
  bot: <svg {...S}><rect x="5" y="7" width="14" height="11" rx="3" /><path d="M12 3v4M9 12h.01M15 12h.01" /></svg>,
  file: <svg {...S}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></svg>,
  zap: <svg {...S}><path d="M13 2 4 14h6l-1 8 9-12h-6z" /></svg>,
  refresh: <svg {...S}><path d="M21 12a9 9 0 1 1-2.6-6.3" /><path d="M21 3v6h-6" /></svg>,
  upload: <svg {...S}><path d="M12 16V4M6 10l6-6 6 6" /><path d="M4 20h16" /></svg>,
  play: <svg {...S}><path d="M6 4l14 8-14 8z" /></svg>,
  search: <svg {...S} style={{ width: 15, height: 15 }}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>,
  dashboard: <svg {...S}><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></svg>,
  cpu: <svg {...S}><rect x="5" y="5" width="14" height="14" rx="3" /><rect x="9.5" y="9.5" width="5" height="5" /><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" /></svg>,
  activity: <svg {...S}><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></svg>,
  inbox: <svg {...S}><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.4 5.6 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.4-6.4A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.8 1.6z" /></svg>,
  shield: <svg {...S}><path d="M12 22s8-3.5 8-10V5l-8-3-8 3v7c0 6.5 8 10 8 10z" /></svg>,
  checkSquare: <svg {...S}><rect x="3" y="3" width="18" height="18" rx="3" /><path d="m8.5 12 2.5 2.5L16 9" /></svg>,
  chart: <svg {...S}><path d="M3 3v18h18" /><path d="M7 15v-4M12 15V7M17 15v-7" /></svg>,
  building: <svg {...S}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M9 8h.01M15 8h.01M9 12h.01M15 12h.01M9 16h.01M15 16h.01" /></svg>,
  chat: <svg {...S}><path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z" /></svg>,
  settings: <svg {...S}><circle cx="12" cy="12" r="3" /><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.06-.4.1-.8.1-1.2z" /></svg>,
  users: <svg {...S}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5" /><path d="M17 5a3.5 3.5 0 0 1 0 6.4M21.5 20c0-2.6-1.6-4.3-4-5" /></svg>,
  list: <svg {...S}><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></svg>,
  sun: <svg {...S}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>,
  moon: <svg {...S}><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z" /></svg>,
  card: <svg {...S}><rect x="2" y="5" width="20" height="14" rx="3" /><path d="M2 10h20M6 15h4" /></svg>,
  briefcase: <svg {...S}><rect x="3" y="7" width="18" height="13" rx="2.5" /><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12h18" /></svg>,
};
export default IC;

/* ---------- shared UI ---------- */
export function Badge({ st }) {
  return <span className={`badge b-${st}`}>{STATUS_LABEL[st] || st}</span>;
}
import { STATUS_LABEL } from './format.js';

export function ExecBadge({ st }) {
  const map = { completed:'b-approved', failed:'b-invalid', timeout:'b-invalid', running:'b-processing', queued:'b-uploaded', waiting_for_input:'b-pending_approval' };
  return <span className={`badge ${map[st] || 'b-neutral'}`}>{st}</span>;
}
export function ConfBar({ c }) {
  if (c == null) return <span className="muted" style={{ fontSize: 12 }}>—</span>;
  const pct = Math.round(c * 100);
  const col = pct >= 95 ? 'var(--success)' : pct >= 85 ? 'var(--warning)' : 'var(--danger)';
  return <span className="conf"><span className="bar"><i style={{ width: pct + '%', background: col }} /></span><b>{pct}%</b></span>;
}
export function StatCard({ icon, icBg, icColor, val, label, trend }) {
  return (
    <div className="card stat">
      <span className="ic" style={{ background: icBg, color: icColor }}>{icon}</span>
      <div style={{ minWidth: 0 }}>
        <b>{val}</b><small>{label}</small>
        {trend ? <span className={`trend ${trend[1]}`}>{trend[0]}</span> : ''}
      </div>
    </div>
  );
}
export function TableWrap({ thead, children }) {
  return <div className="table-wrap"><table><thead>{thead}</thead><tbody>{children}</tbody></table></div>;
}
export function ErrBox({ e }) {
  return <div className="banner err">{IC.alert}<div><b>{e.code || 'ERROR'}:</b> {e.message || String(e)}</div></div>;
}
export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}
export function Field({ label, children }) {
  return <div className="field"><label>{label}</label>{children}</div>;
}
