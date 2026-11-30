import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import AuthGuard from '../../app/guards/AuthGuard.jsx';
import RoleGuard from '../../app/guards/RoleGuard.jsx';
import { AppProvider } from '../../shared/contexts/AppContext.jsx';
import { ForgotPasswordPage, ResetPasswordPage } from '../../shared/components/PasswordRecovery.jsx';
import { NotFound } from '../../shared/components/ui.jsx';

import AdminLogin from './auth/AdminLogin.jsx';
import AdminRegister from './auth/AdminRegister.jsx';
import AdminLayout from './layouts/AdminLayout.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';
import AdminUsersPage from './pages/AdminUsersPage.jsx';
import { AdminProfilePage } from './pages/AdminProfilePage.jsx';
import AdminAccessRequestsPage from './pages/AdminAccessRequestsPage.jsx';
import AdminCustomersPage from './pages/AdminCustomersPage.jsx';
import AdminEmployeesPage from './pages/AdminEmployeesPage.jsx';
import AdminManagersPage from './pages/AdminManagersPage.jsx';
import AdminVendorsPage from './pages/AdminVendorsPage.jsx';
import AdminDepartmentsPage from './pages/AdminDepartmentsPage.jsx';
import AdminServicesPage from './pages/AdminServicesPage.jsx';
import AdminOperationsPage from './pages/AdminOperationsPage.jsx';
import AdminAiAgentsPage from './pages/AdminAiAgentsPage.jsx';
import AdminWorkflowsPage from './pages/AdminWorkflowsPage.jsx';
import AdminApprovalsPage from './pages/AdminApprovalsPage.jsx';
import AdminFinancePage from './pages/AdminFinancePage.jsx';
import AdminPaymentsPage from './pages/AdminPaymentsPage.jsx';
import AdminInvoicesPage from './pages/AdminInvoicesPage.jsx';
import AdminCompliancePage from './pages/AdminCompliancePage.jsx';
import AdminAnalyticsPage from './pages/AdminAnalyticsPage.jsx';
import AdminReportsPage from './pages/AdminReportsPage.jsx';
import AdminAuditLogsPage from './pages/AdminAuditLogsPage.jsx';
import AdminSettingsPage from './pages/AdminSettingsPage.jsx';

/**
 * CompanyOS ADMIN APPLICATION — base route /admin.
 * Owns its own login, layout, navigation and every admin page. Only the
 * `admin` backend role may enter; everyone else is redirected to their own
 * application by RoleGuard.
 */
export default function AdminApp() {
  return (
    <AppProvider app="admin">
      <Routes>
        <Route path="login" element={<AdminLogin />} />
        <Route path="register" element={<AdminRegister />} />
        <Route path="forgot-password" element={<ForgotPasswordPage app="admin" />} />
        <Route path="reset-password" element={<ResetPasswordPage app="admin" />} />
        <Route
          element={
            <AuthGuard app="admin">
              <RoleGuard app="admin">
                <AdminLayout />
              </RoleGuard>
            </AuthGuard>
          }
        >
          <Route index element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="dashboard" element={<AdminDashboard />} />
          <Route path="access-requests" element={<AdminAccessRequestsPage />} />
          <Route path="users" element={<AdminUsersPage />} />
          <Route path="customers" element={<AdminCustomersPage />} />
          <Route path="employees" element={<AdminEmployeesPage />} />
          <Route path="managers" element={<AdminManagersPage />} />
          <Route path="vendors" element={<AdminVendorsPage />} />
          <Route path="departments" element={<AdminDepartmentsPage />} />
          <Route path="services" element={<AdminServicesPage />} />
          <Route path="operations" element={<AdminOperationsPage />} />
          <Route path="ai-agents" element={<AdminAiAgentsPage />} />
          <Route path="workflows" element={<AdminWorkflowsPage />} />
          <Route path="approvals" element={<AdminApprovalsPage />} />
          <Route path="finance" element={<AdminFinancePage />} />
          <Route path="payments" element={<AdminPaymentsPage />} />
          <Route path="invoices" element={<AdminInvoicesPage />} />
          <Route path="compliance" element={<AdminCompliancePage />} />
          <Route path="analytics" element={<AdminAnalyticsPage />} />
          <Route path="reports" element={<AdminReportsPage />} />
          <Route path="audit-logs" element={<AdminAuditLogsPage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
          <Route path="profile" element={<AdminProfilePage />} />
          <Route path="*" element={<NotFound appHome="/admin/dashboard" appLabel="Admin" />} />
        </Route>
      </Routes>
    </AppProvider>
  );
}
