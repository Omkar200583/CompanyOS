export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const inrFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
export const money = (v) => (v == null || Number.isNaN(v) ? 'â€”' : inrFmt.format(v));
export const money0 = (v) => (v == null || Number.isNaN(v) ? 'â€”' : '\u20B9' + Math.round(v).toLocaleString('en-IN'));
export const fmtD = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'â€”');
export const fmtDT = (iso) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'â€”';

export function ago(iso) {
  if (!iso) return 'â€”';
  const d = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  if (d < 1) return 'just now';
  if (d < 60) return d + ' min ago';
  if (d < 1440) return Math.round(d / 60) + ' h ago';
  return Math.round(d / 1440) + ' d ago';
}

export const jpretty = (v) => {
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
};

export const STATUS_LABEL = {
  uploaded: 'Uploaded',
  processing: 'Processing',
  extracted: 'Extracted',
  verified: 'Verified',
  invalid: 'Invalid',
  duplicate: 'Duplicate',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  rejected: 'Rejected',
  excluded: 'Excluded',
  failed: 'Failed',
};

export const STATUS_COLORS = {
  approved: '#16A34A',
  verified: '#0D9488',
  pending_approval: '#F59E0B',
  duplicate: '#7C3AED',
  invalid: '#DC2626',
  rejected: '#64748B',
  extracted: '#2563EB',
  processing: '#0891B2',
  uploaded: '#94A3B8',
  excluded: '#94A3B8',
  failed: '#DC2626',
};

export const EXEC_BADGE = {
  completed: 'b-approved',
  failed: 'b-invalid',
  timeout: 'b-invalid',
  running: 'b-processing',
  queued: 'b-uploaded',
  waiting_for_input: 'b-pending_approval',
};

export const PIPELINE = ['manager', 'document', 'verification', 'human_review', 'finance', 'compliance', 'human_approval', 'reporting'];
export const PIPELINE_DESC = {
  manager: 'Plan & route',
  document: 'Extract fields',
  verification: 'Validate & dedupe',
  human_review: 'Human review',
  finance: 'Calculate totals',
  compliance: 'Policy screen',
  human_approval: 'Human approval',
  reporting: 'Report',
};

export const TITLES = {
  overview: 'Dashboard Overview',
  command: 'AI Command Center',
  workflow: 'Workflow Monitor',
  invoices: 'Invoice Inbox',
  upload: 'Invoice Upload',
  exceptions: 'Exceptions & Compliance',
  approvals: 'Human Approval Workspace',
  analytics: 'Financial Analytics',
  vendors: 'Vendor Intelligence',
  assistant: 'AI Finance Assistant',
  policies: 'Finance Policies',
  team: 'Team Management',
  audit: 'Audit Timeline',
  portal: 'Client Service Portal',
  workbench: 'Expert Workbench',
  notifications: 'Alerts & SLA Center',
  billing: 'Billing Ledger',
  engagements: 'Client Engagements',
  settings: 'Settings',
};

export const ROLEOK = { team: ['admin'], audit: ['admin', 'manager'], engagements: ['admin', 'manager'], workbench: ['admin', 'manager', 'reviewer', 'EXPERT_REVIEWER'] };

export const canUpload = (role) => ['admin', 'manager', 'accountant'].includes(role);
export const canDecide = (role) => ['admin', 'manager'].includes(role);
export const canSee = (view, role) => {
  const need = ROLEOK[view];
  return !need || need.includes(role);
};
export const mapOutcome = (st) =>
  ({
    valid: 'verified',
    approved: 'approved',
    rejected: 'rejected',
    duplicate: 'duplicate',
    invalid: 'invalid',
    excluded: 'excluded',
    pending_approval: 'pending_approval',
  }[st] || 'extracted');

export const invLabel = (i) => i.invoiceNumber || (i.file && i.file.originalName) || '(unextracted)';
export const invById = (invoices, id) => invoices.find((i) => i.id === id || i._id === id);
export const pendingApprovals = (approvals) => approvals.filter((a) => a.status === 'pending');
export const isApproved = (i) => i.status === 'approved';
export const monthOf = (i) => (i.invoiceDate || '').slice(0, 7);

export function byMonth(invoices, filter) {
  const m = {};
  invoices.filter(filter).forEach((i) => {
    const k = monthOf(i);
    if (k) m[k] = (m[k] || 0) + (i.grandTotal || 0);
  });
  return m;
}

export const approvedByMonth = (invoices) => byMonth(invoices, isApproved);
export const pendingByMonth = (invoices) => byMonth(invoices, (i) => i.status === 'pending_approval');

export function vendorStats(invoices) {
  const v = {};
  invoices.forEach((i) => {
    const key = i.vendorName || 'Unknown vendor';
    const o = (v[key] = v[key] || {
      vendor: key,
      gstin: i.vendorGstin,
      approved: 0,
      open: 0,
      n: 0,
      flags: [],
    });
    o.n += 1;
    if (isApproved(i)) o.approved += i.grandTotal || 0;
    else if (i.status === 'pending_approval') o.open += i.grandTotal || 0;
    if (i.status === 'duplicate') o.flags.push('Duplicate upload detected (' + invLabel(i) + ')');
    if (i.status === 'invalid') o.flags.push('Failed verification (' + invLabel(i) + ')');
  });
  return Object.values(v).sort((a, b) => b.approved + b.open - (a.approved + a.open));
}

export function exceptionsList(invoices, policy) {
  const out = [];
  invoices.forEach((i) => {
    if (i.status === 'duplicate') {
      out.push({
        i,
        sev: 'high',
        ic: 'x',
        col: 'var(--secondary)',
        bg: 'var(--secondary-soft)',
        prob: 'Possible duplicate',
        rec: 'Review',
        d: 'Same vendor + invoice number inside the duplicate window (' + policy.duplicateWindowDays + ' days).',
      });
    } else if (i.status === 'invalid') {
      out.push({
        i,
        sev: 'high',
        ic: 'x',
        col: 'var(--danger)',
        bg: 'var(--danger-soft)',
        prob: 'Failed verification',
        rec: 'Investigate',
        d: 'Deterministic checks failed (fields or arithmetic).',
      });
    } else if (i.status === 'failed') {
      out.push({
        i,
        sev: 'high',
        ic: 'x',
        col: 'var(--danger)',
        bg: 'var(--danger-soft)',
        prob: 'Processing failed',
        rec: 'Retry',
        d: 'The workflow could not process this document.',
      });
    } else if (i.status === 'extracted' || i.status === 'uploaded') {
      out.push({
        i,
        sev: 'med',
        ic: 'alert',
        col: 'var(--warning)',
        bg: 'var(--warning-soft)',
        prob: 'Awaiting verification',
        rec: 'Open',
        d: 'Extraction/verification has not completed for this document yet.',
      });
    } else if (i.status === 'pending_approval') {
      out.push({
        i,
        sev: 'med',
        ic: 'clock',
        col: 'var(--warning)',
        bg: 'var(--warning-soft)',
        prob: 'Above threshold (' + money0(policy.approvalThresholdRupees) + ')',
        rec: 'Manager approval',
        d: 'Waiting for an authorized human decision â€” AI cannot approve.',
      });
    }
  });
  return out;
}

export function activePolicyRules(policies) {
  const p = policies.find((p) => p.active) || policies[0];
  return p
    ? p.rules
    : {
        approvalThresholdRupees: 50000,
        monthlyBudgetRupees: null,
        duplicateWindowDays: 30,
        maxInvoiceAgeDays: 180,
        requiredFields: [],
        blockedVendors: [],
      };
}

export function monthKeys(invoices) {
  const m = approvedByMonth(invoices);
  const p = pendingByMonth(invoices);
  return [...new Set([...Object.keys(m), ...Object.keys(p)])].sort();
}

export function monthLabel(k) {
  if (!k || !/^\d{4}-\d{2}$/.test(k)) return k || 'â€”';
  return new Date(`${k}-15T12:00:00Z`).toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' });
}



