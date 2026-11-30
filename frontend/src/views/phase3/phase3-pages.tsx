import React from 'react';
import { useStore } from '../../store.jsx';
import { getToken, getBaseUrl } from '../../api.js';

import { FirmPhase3Panel } from '../../components/phase3/FirmPhase3Panel';
import { ClientPortalView } from '../client-portal.jsx';

export function FirmPhase3Page() {
  const { state, actions } = useStore();

  React.useEffect(() => {
    if (getToken()) {
      actions.loadClientPortalData();
    }
  }, []);
  const token = getToken();

  const clients = (state.firmClients || []).map((client) => ({
    id: String(client.id || client._id || client.clientCompanyId || ''),
    name: client.name || client.clientName || 'Unnamed client',
  })).filter((client) => client.id);

  const services = (state.serviceCatalog || []).map((service) => ({
    id: String(service.id || service._id || ''),
    name: service.name || service.serviceName || 'Unnamed service',
    serviceDomain: service.serviceDomain || service.domain || 'GENERAL',
  })).filter((service) => service.id);

  if (!token) {
    return <div className="banner info">Please log in to access Phase 3 operations.</div>;
  }

  return (
    <div className="view active">
      <div className="view-body">
        <FirmPhase3Panel
          token={token}
          baseUrl={getBaseUrl()}
          clients={clients}
          services={services}
        />
      </div>
    </div>
  );
}

export function ClientPortalWithPhase3() {
  return <ClientPortalView />;
}
