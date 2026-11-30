import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';

const CSS = getComputedStyle(document.documentElement);
const c = name => CSS.getPropertyValue(name).trim() || undefined;

export function MonthlyBars({ months }) {
  return (
    <div className="chart-wrap">
      <ResponsiveContainer width="100%" height={230}>
        <BarChart data={months} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: c('--border') }} tick={{ fontSize: 11, fill: c('--muted') }} />
          <YAxis tickLine={false} axisLine={false} width={54} tick={{ fontSize: 10, fill: c('--muted') }} tickFormatter={v => '₹' + Intl.NumberFormat('en-IN', { notation: 'compact' }).format(v)} />
          <Tooltip formatter={v => '₹' + Number(v).toLocaleString('en-IN')} contentStyle={{ borderRadius: 10, border: '1px solid ' + c('--border'), fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="a" name="approved" fill={c('--primary') || '#2563EB'} radius={[4, 4, 0, 0]} maxBarSize={34} />
          <Bar dataKey="p" name="pending" fill={c('--secondary') || '#7C3AED'} radius={[4, 4, 0, 0]} maxBarSize={34} opacity={0.85} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function StatusDonut({ segs }) {
  const total = segs.reduce((t, s) => t + s.value, 0) || 1;
  return (
    <div style={{ position: 'relative', width: 190, height: 190, flex: '0 0 auto' }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={segs} dataKey="value" nameKey="label" innerRadius={52} outerRadius={72} paddingAngle={1} stroke="none" startAngle={90} endAngle={-270}>
            {segs.map(s => <Cell key={s.label} fill={s.color} />)}
          </Pie>
          <Tooltip formatter={(v, n) => [v + ' invoice(s)', n]} contentStyle={{ borderRadius: 10, border: '1px solid ' + c('--border'), fontSize: 12 }} />
        </PieChart>
      </ResponsiveContainer>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 24, fontWeight: 800 }}>{total}</div>
          <div style={{ fontSize: 10, color: 'var(--muted)', letterSpacing: '.08em' }}>INVOICES</div>
        </div>
      </div>
    </div>
  );
}
