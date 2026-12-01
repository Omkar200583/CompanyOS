import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import { useDepartments } from '../../../hooks/useDepartments.js';
import { DepartmentsCatalogView, DepartmentRequestForm } from '../../../components/departments/DepartmentsUI.jsx';

/**
 * CUSTOMER → Department Catalog: the ten CompanyOS verticals with live
 * services, per-department cases and the engagement request form. Reuses
 * the shared departments components; "Buy" routes into this application's
 * checkout instead of the legacy workspace.
 */
export default function CustomerDepartmentsPage() {
  const ctl = useDepartments();
  const navigate = useNavigate();
  const { actions } = useStore();

  const handleBuy = (svc) => {
    actions.toast(`${svc.name} selected — completing checkout below.`);
    navigate(`/user/checkout?service=${svc.id}`);
  };

  const handleSubmit = async ({ serviceId, title, description, files }) => {
    try {
      const created = await actions.createServiceRequest({ serviceId, title, description });
      const reqId = created.serviceRequest?.id;
      if (reqId && files.length) await actions.uploadServiceRequestDocs(reqId, files);
      if (reqId) await actions.submitServiceRequest(reqId);
      actions.toast('Engagement request submitted to the AI workflow');
      navigate(reqId ? `/user/requests/${reqId}` : '/user/requests');
      return true;
    } catch (err) {
      actions.toast(err.message || 'Failed to submit request');
      return false;
    }
  };

  return (
    <div className="co-page">
      <DepartmentsCatalogView ctl={ctl} onBuy={handleBuy} />
      <DepartmentRequestForm services={ctl.catalog} onSubmit={handleSubmit} busy={false} />
    </div>
  );
}
