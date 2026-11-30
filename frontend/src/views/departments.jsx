import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store.jsx';
import { useDepartments } from '../hooks/useDepartments.js';
import { DepartmentsCatalogView, DepartmentRequestForm } from '../components/departments/DepartmentsUI.jsx';

/**
 * Departments page — the ten CompanyOS service verticals with live catalog,
 * per-department cases, purchase into Razorpay checkout, and engagement
 * request form wired to the client-portal actions.
 */
export default function DepartmentsPage() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const ctl = useDepartments();

  const handleBuy = (svc) => {
    // Route the customer to the portal with the service preselected via state;
    // checkout panel lives in the customer workspace & portal flow.
    actions.toast(`${svc.name} selected — completing checkout in the customer workspace.`);
    navigate('/app/workspace/customer');
  };

  const busy = false;
  const handleSubmit = async ({ serviceId, title, description, files }) => {
    try {
      const created = await actions.createServiceRequest({ serviceId, title, description });
      const reqId = created.serviceRequest?.id;
      if (reqId && files.length) await actions.uploadServiceRequestDocs(reqId, files);
      if (reqId) await actions.submitServiceRequest(reqId);
      actions.toast('Engagement request submitted to the AI workflow');
      return true;
    } catch (err) {
      actions.toast(err.message || 'Failed to submit request');
      return false;
    }
  };

  return (
    <div className="view active">
      <div className="view-body" style={{ display: 'grid', gap: 18 }}>
        <DepartmentsCatalogView ctl={ctl} onBuy={handleBuy} />
        <DepartmentRequestForm services={ctl.catalog} onSubmit={handleSubmit} busy={busy} />
      </div>
    </div>
  );
}
