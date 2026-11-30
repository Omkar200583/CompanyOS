import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import AuthGuard from '../../app/guards/AuthGuard.jsx';
import RoleGuard from '../../app/guards/RoleGuard.jsx';
import { AppProvider } from '../../shared/contexts/AppContext.jsx';
import { ForgotPasswordPage, ResetPasswordPage } from '../../shared/components/PasswordRecovery.jsx';
import { NotFound } from '../../shared/components/ui.jsx';

import EmployeeLogin from './auth/EmployeeLogin.jsx';
import EmployeeRegister from './auth/EmployeeRegister.jsx';
import EmployeeLayout from './layouts/EmployeeLayout.jsx';
import EmployeeDashboard from './pages/EmployeeDashboard.jsx';
import EmployeeTasksPage from './pages/EmployeeTasksPage.jsx';
import EmployeeTaskDetailPage from './pages/EmployeeTaskDetailPage.jsx';
import EmployeeClientsPage from './pages/EmployeeClientsPage.jsx';
import EmployeeProjectsPage from './pages/EmployeeProjectsPage.jsx';
import EmployeeVerificationPage from './pages/EmployeeVerificationPage.jsx';
import EmployeeSubmissionsPage from './pages/EmployeeSubmissionsPage.jsx';
import EmployeeDepartmentPage from './pages/EmployeeDepartmentPage.jsx';
import EmployeeNotificationsPage from './pages/EmployeeNotificationsPage.jsx';
import EmployeePerformancePage from './pages/EmployeePerformancePage.jsx';
import { EmployeeProfilePage, EmployeeSettingsPage } from './pages/EmployeeProfileSettings.jsx';

/**
 * CompanyOS EMPLOYEE APPLICATION — base route /employee.
 * Productivity & task workspace for accountant/reviewer firm staff.
 * Managers, admins, clients and vendors are redirected to their own apps.
 */
export default function EmployeeApp() {
  return (
    <AppProvider app="employee">
      <Routes>
        <Route path="login" element={<EmployeeLogin />} />
        <Route path="register" element={<EmployeeRegister />} />
        <Route path="forgot-password" element={<ForgotPasswordPage app="employee" />} />
        <Route path="reset-password" element={<ResetPasswordPage app="employee" />} />
        <Route
          element={
            <AuthGuard app="employee">
              <RoleGuard app="employee">
                <EmployeeLayout />
              </RoleGuard>
            </AuthGuard>
          }
        >
          <Route index element={<Navigate to="/employee/dashboard" replace />} />
          <Route path="dashboard" element={<EmployeeDashboard />} />
          <Route path="tasks" element={<EmployeeTasksPage />} />
          <Route path="tasks/:taskId" element={<EmployeeTaskDetailPage />} />
          <Route path="clients" element={<EmployeeClientsPage />} />
          <Route path="projects" element={<EmployeeProjectsPage />} />
          <Route path="verification" element={<EmployeeVerificationPage />} />
          <Route path="submissions" element={<EmployeeSubmissionsPage />} />
          <Route path="department" element={<EmployeeDepartmentPage />} />
          <Route path="notifications" element={<EmployeeNotificationsPage />} />
          <Route path="performance" element={<EmployeePerformancePage />} />
          <Route path="profile" element={<EmployeeProfilePage />} />
          <Route path="settings" element={<EmployeeSettingsPage />} />
          <Route path="*" element={<NotFound appHome="/employee/dashboard" appLabel="Employee" />} />
        </Route>
      </Routes>
    </AppProvider>
  );
}
