import React from 'react';
import { useDepartments } from '../../../hooks/useDepartments.js';
import { DepartmentsCatalogView } from '../../../components/departments/DepartmentsUI.jsx';

/**
 * MANAGER → Department Operations: the ten verticals with live catalog,
 * per-department cases and SLA context. Purchases hidden (ops console).
 */
export default function ManagerDepartmentsPage() {
  const ctl = useDepartments();
  return (
    <div className="co-page">
      <DepartmentsCatalogView ctl={ctl} />
    </div>
  );
}
