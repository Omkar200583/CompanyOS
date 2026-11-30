import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { money0 } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, Field, Loading } from '../../../shared/components/ui.jsx';
import { DEPARTMENT_BY_CODE, departmentLabel } from '../../../services/departments.service.js';
import { useCatalog, useSubscriptions } from '../hooks/useCustomerOps.js';

/** CUSTOMER → Service Details: full service info + engagement request form. */
export default function CustomerServiceDetailPage() {
  const { serviceId } = useParams();
  const { items: services, loading } = useCatalog();
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const svc = (state.serviceCatalog.length ? state.serviceCatalog : services).find((s) => s.id === serviceId);
  const dept = DEPARTMENT_BY_CODE[(svc?.serviceDomain || '').toUpperCase()];
  const [busy, setBusy] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const [form, setForm] = useState({ title: '', description: '' });
  const [err, setErr] = useState('');
  const isClientRole = ['CLIENT_ADMIN', 'CLIENT_USER'].includes(state.user?.role);
  const subscription = useSubscriptions().items.find(
    (s) => s.serviceId === serviceId && ['active', 'trialing'].includes(s.status),
  );

  if (loading && !svc) return <Page title="Service details"><Loading /></Page>;
  if (!svc) {
    return (
      <Page title="Service not found">
        <Empty>This service is not in the current catalog. <Link to="/user/services">Back to the catalog</Link>.</Empty>
      </Page>
    );
  }

  /** Direct plan activation (existing POST /subscriptions contract): the plan
   *  starts immediately and the initial invoice is billed — no payment gateway
   *  needed, so service requests work even before Razorpay is configured. */
  async function activatePlan() {
    setSubscribing(true);
    setErr('');
    try {
      const r = await actions.subscribeService({ serviceId: svc.id, billingCycle: 'monthly' });
      actions.toast(
        r?.alreadyActive
          ? `Plan for ${svc.name} was already active`
          : `Plan activated for ${svc.name} — you can create service requests now`,
      );
    } catch (e2) {
      setErr(e2.message || 'Could not activate the plan');
      actions.toast(e2.message || 'Could not activate the plan');
    } finally {
      setSubscribing(false);
    }
  }

  async function submitRequest(e) {
    e.preventDefault();
    if (!form.title.trim()) return setErr('Give the request a short title.');
    setBusy(true);
    setErr('');
    try {
      const created = await actions.createServiceRequest({
        serviceId: svc.id,
        title: form.title.trim(),
        description: form.description.trim() || undefined,
      });
      const reqId = created.serviceRequest?.id;
      actions.toast('Request created — attach documents and submit when ready');
      if (reqId) navigate(`/user/requests/${reqId}`);
    } catch (e2) {
      // The backend requires an active subscription per service: when the
      // 403 arrives, surface the plan-activation action instead of a dead end.
      if (/active subscription/i.test(e2.message || '')) {
        setErr(`${e2.message} — activate the plan below to continue.`);
      } else {
        setErr(e2.message || 'Could not create the request');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page
      title={svc.name}
      subtitle={`${departmentLabel(svc.serviceDomain) || svc.serviceDomain} · ${svc.description || ''}`}
      actions={
        <span className="co-actions-row">
          <Link className="btn ghost" to="/user/services">← Catalog</Link>
          {svc.monthlyPricePaise && <Link className="btn primary" to={`/user/checkout?service=${svc.id}`}>Buy · {money0(svc.monthlyPricePaise / 100)}/mo</Link>}
        </span>
      }
    >
      <div className="grid g-2">
        <Section title="Service facts" sub="from the backend catalog — nothing invented">
          <div className="co-kpis">
            <div className="co-kpi"><b>{svc.monthlyPricePaise ? money0(svc.monthlyPricePaise / 100) + '/mo' : 'Custom quote'}</b><small>Price</small></div>
            <div className="co-kpi"><b>{svc.slaHours ? svc.slaHours + 'h' : '—'}</b><small>Delivery SLA</small></div>
            <div className="co-kpi"><b>{departmentLabel(svc.serviceDomain) || '—'}</b><small>Department</small></div>
          </div>
          {dept && (
            <div style={{ marginTop: 12 }}>
              <b style={{ fontSize: 13.5 }}>{dept.name}</b>
              <p className="cellsub" style={{ marginTop: 4 }}>{dept.blurb}</p>
              <div className="flex" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                {(dept.typical || []).map((t) => <span className="tag" key={t}>{t}</span>)}
              </div>
            </div>
          )}
        </Section>

        <Section title="Raise a service request" sub="creates a draft engagement (POST /service-requests)">
          <div className="co-kpis" style={{ marginBottom: 10 }}>
            <div className="co-kpi">
              <b className={subscription ? 'ok-text' : 'warn-text'}>{subscription ? 'Active' : 'No active plan'}</b>
              <small>Plan status for this service</small>
            </div>
            {subscription && (
              <div className="co-kpi">
                <b>{subscription.renewalDate ? new Date(subscription.renewalDate).toLocaleDateString() : '—'}</b>
                <small>Renews</small>
              </div>
            )}
          </div>
          {!subscription && isClientRole && (
            <button className="btn primary" disabled={subscribing} onClick={activatePlan} style={{ marginBottom: 10 }}>
              {subscribing ? 'Activating…' : 'Activate plan (billed by invoice)'}
            </button>
          )}
          {!subscription && !isClientRole && (
            <p className="muted" style={{ fontSize: 12 }}>Your firm admin must activate a plan for this service before requests can be raised.</p>
          )}
          <form onSubmit={submitRequest} style={{ display: 'grid', gap: 10 }}>
            {err && <div className="err-box show">⚠ {err}</div>}
            <Field label="Request title">
              <input placeholder="e.g. Monthly bookkeeping — March" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
            </Field>
            <Field label="Scope / notes (optional)">
              <textarea rows={4} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
            </Field>
            <button className="btn primary" disabled={busy} type="submit">{busy ? 'Creating…' : 'Create request'}</button>
            <p className="muted" style={{ fontSize: 12 }}>
              Documents are attached on the request page after creation; submitting sends it into the firm's AI workflow.
            </p>
          </form>
        </Section>
      </div>
    </Page>
  );
}
