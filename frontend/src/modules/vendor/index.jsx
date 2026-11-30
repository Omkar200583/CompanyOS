import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import AuthGuard from '../../app/guards/AuthGuard.jsx';
import RoleGuard from '../../app/guards/RoleGuard.jsx';
import { AppProvider } from '../../shared/contexts/AppContext.jsx';
import { ForgotPasswordPage, ResetPasswordPage } from '../../shared/components/PasswordRecovery.jsx';
import { NotFound } from '../../shared/components/ui.jsx';

import VendorLogin from './auth/VendorLogin.jsx';
import VendorRegister from './auth/VendorRegister.jsx';
import VendorLayout from './layouts/VendorLayout.jsx';
import VendorDashboard from './pages/VendorDashboard.jsx';
import VendorProfilePage from './pages/VendorProfilePage.jsx';
import VendorAgreementsPage from './pages/VendorAgreementsPage.jsx';
import VendorWorkOrdersPage from './pages/VendorWorkOrdersPage.jsx';
import VendorWorkOrderDetailPage from './pages/VendorWorkOrderDetailPage.jsx';
import VendorDeliverablesPage from './pages/VendorDeliverablesPage.jsx';
import VendorDocumentsPage from './pages/VendorDocumentsPage.jsx';
import VendorInvoicesPage from './pages/VendorInvoicesPage.jsx';
import VendorPaymentsPage from './pages/VendorPaymentsPage.jsx';
import VendorNotificationsPage from './pages/VendorNotificationsPage.jsx';
import VendorSettingsPage from './pages/VendorSettingsPage.jsx';

/**
 * CompanyOS VENDOR APPLICATION — base route /vendor.
 * Professional partner portal for backend `vendor` accounts: agreements,
 * work orders, deliverables, invoices and payments. Vendors only access
 * their own authorized records; all data lives behind /vendor/* contracts.
 */
export default function VendorApp() {
  return (
    <AppProvider app="vendor">
      <Routes>
        <Route path="login" element={<VendorLogin />} />
        <Route path="forgot-password" element={<ForgotPasswordPage app="vendor" />} />
        <Route path="reset-password" element={<ResetPasswordPage app="vendor" />} />
        <Route path="register" element={<VendorRegister />} />
        <Route
          element={
            <AuthGuard app="vendor">
              <RoleGuard app="vendor">
                <VendorLayout />
              </RoleGuard>
            </AuthGuard>
          }
        >
          <Route index element={<Navigate to="/vendor/dashboard" replace />} />
          <Route path="dashboard" element={<VendorDashboard />} />
          <Route path="profile" element={<VendorProfilePage />} />
          <Route path="agreements" element={<VendorAgreementsPage />} />
          <Route path="work-orders" element={<VendorWorkOrdersPage />} />
          <Route path="work-orders/:workOrderId" element={<VendorWorkOrderDetailPage />} />
          <Route path="deliverables" element={<VendorDeliverablesPage />} />
          <Route path="documents" element={<VendorDocumentsPage />} />
          <Route path="invoices" element={<VendorInvoicesPage />} />
          <Route path="payments" element={<VendorPaymentsPage />} />
          <Route path="notifications" element={<VendorNotificationsPage />} />
          <Route path="settings" element={<VendorSettingsPage />} />
          <Route path="*" element={<NotFound appHome="/vendor/dashboard" appLabel="Vendor" />} />
        </Route>
      </Routes>
    </AppProvider>
  );
}
