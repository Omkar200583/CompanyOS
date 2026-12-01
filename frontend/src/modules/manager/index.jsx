import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import EmployeeTaskDetailPage from '../employee/pages/EmployeeTaskDetailPage.jsx';
import AuthGuard from '../../app/guards/AuthGuard.jsx';
import RoleGuard from '../../app/guards/RoleGuard.jsx';
import { AppProvider } from '../../shared/contexts/AppContext.jsx';
import { ForgotPasswordPage, ResetPasswordPage } from '../../shared/components/PasswordRecovery.jsx';
import { NotFound } from '../../shared/components/ui.jsx';

import ManagerLogin from './auth/ManagerLogin.jsx';
import ManagerRegister from './auth/ManagerRegister.jsx';
import ManagerLayout from './layouts/ManagerLayout.jsx';
import ManagerDashboard from './pages/ManagerDashboard.jsx';
import { ManagerTeamPage, ManagerEmployeesPage } from './pages/ManagerTeamPages.jsx';
import ManagerTaskAssignmentPage from './pages/ManagerTaskAssignmentPage.jsx';
import { ManagerOperationsPage, ManagerServiceRequestsPage } from './pages/ManagerOperationsPages.jsx';
import ManagerReviewsPage from './pages/ManagerReviewsPage.jsx';
import ManagerApprovalsPage from './pages/ManagerApprovalsPage.jsx';
import ManagerSlaPage from './pages/ManagerSlaPage.jsx';
import ManagerEscalationsPage from './pages/ManagerEscalationsPage.jsx';
import ManagerDepartmentsPage from './pages/ManagerDepartmentsPage.jsx';
import ManagerReportsPage from './pages/ManagerReportsPage.jsx';
import ManagerNotificationsPage from './pages/ManagerNotificationsPage.jsx';
import { ManagerProfilePage, ManagerSettingsPage } from './pages/ManagerProfileSettings.jsx';

/**
 * CompanyOS MANAGER APPLICATION — base route /manager.
 * Operations & team control center for backend `manager` accounts. Managers
 * never receive unrestricted admin permissions; admin-only screens live in
 * the Admin application only.
 */
export default function ManagerApp() {
  return (
    <AppProvider app="manager">
      <Routes>
        <Route path="login" element={<ManagerLogin />} />
        <Route path="register" element={<ManagerRegister />} />
        <Route path="forgot-password" element={<ForgotPasswordPage app="manager" />} />
        <Route path="reset-password" element={<ResetPasswordPage app="manager" />} />
        <Route
          element={
            <AuthGuard app="manager">
              <RoleGuard app="manager">
                <ManagerLayout />
              </RoleGuard>
            </AuthGuard>
          }
        >
          <Route index element={<Navigate to="/manager/dashboard" replace />} />
          <Route path="dashboard" element={<ManagerDashboard />} />
          <Route path="team" element={<ManagerTeamPage />} />
          <Route path="employees" element={<ManagerEmployeesPage />} />
          <Route path="tasks" element={<ManagerTaskAssignmentPage />} />
          <Route path="operations" element={<ManagerOperationsPage />} />
          <Route path="service-requests" element={<ManagerServiceRequestsPage />} />
          <Route path="deliverable-reviews" element={<ManagerReviewsPage />} />
          <Route path="deliverable-reviews/:taskId" element={<EmployeeTaskDetailPage />} />
          <Route path="approvals" element={<ManagerApprovalsPage />} />
          <Route path="sla" element={<ManagerSlaPage />} />
          <Route path="escalations" element={<ManagerEscalationsPage />} />
          <Route path="departments" element={<ManagerDepartmentsPage />} />
          <Route path="reports" element={<ManagerReportsPage />} />
          <Route path="notifications" element={<ManagerNotificationsPage />} />
          <Route path="profile" element={<ManagerProfilePage />} />
          <Route path="settings" element={<ManagerSettingsPage />} />
          <Route path="*" element={<NotFound appHome="/manager/dashboard" appLabel="Manager" />} />
        </Route>
      </Routes>
    </AppProvider>
  );
}
