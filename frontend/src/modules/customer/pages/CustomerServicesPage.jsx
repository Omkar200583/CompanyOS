import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { money0 } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, Loading } from '../../../shared/components/ui.jsx';
import { departmentLabel } from '../../../services/departments.service.js';
import { useCatalog, useSubscriptions } from '../hooks/useCustomerOps.js';

/** CUSTOMER → Service Catalog: browse and buy the firm's real services. */
export default function CustomerServicesPage() {
  const { items: services, error, loading, reload } = useCatalog();
  const { items: subscriptions } = useSubscriptions();
  const navigate = useNavigate();
  const { state } = useStore();
  const catalog = state.serviceCatalog.length ? state.serviceCatalog : services;

  return (
    <Page
      title="Service Catalog"
      subtitle="Everything CompanyOS delivers — pricing and SLA come straight from the backend catalog. Purchases run through Razorpay with backend verification."
      actions={<button className="btn ghost" onClick={() => reload()}>Refresh</button>}
    >
      <Section title="Available services" sub={`${catalog.length} service(s) · live /services/catalog`}>
        {error && !catalog.length ? (
          <div className="err-box show">⚠ {error} — the catalog is served by the backend; nothing is faked here.</div>
        ) : loading && !catalog.length ? (
          <Loading />
        ) : catalog.length ? (
          <div className="co-svc-grid">
            {catalog.map((svc) => {
              const subscribed = (subscriptions || []).some(
                (s) => s.serviceId === svc.id && ['active', 'trialing'].includes(s.status),
              );
              return (
                <div key={svc.id} className="co-svc-card">
                  <div className="flex" style={{ justifyContent: 'space-between' }}>
                    <span className="chip">{departmentLabel(svc.serviceDomain) || svc.serviceDomain}</span>
                    <small>SLA {svc.slaHours}h</small>
                  </div>
                  <b>{svc.name}</b>
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>{svc.description}</p>
                  <div className="flex" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <b>{svc.monthlyPricePaise ? money0(svc.monthlyPricePaise / 100) + ' / mo' : 'Custom'}</b>
                    <span className="flex" style={{ gap: 6 }}>
                      <button className="btn sm" onClick={() => navigate(`/user/services/${svc.id}`)}>Details</button>
                      {!subscribed && svc.monthlyPricePaise ? (
                        <Link className="btn primary sm" to={`/user/checkout?service=${svc.id}`}>Buy</Link>
                      ) : subscribed ? <span className="badge b-approved">Active</span> : null}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : <Empty>No services in the catalog yet.</Empty>}
      </Section>
    </Page>
  );
}
