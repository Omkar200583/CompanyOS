import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import AuthGuard from '../../app/guards/AuthGuard.jsx';
import RoleGuard from '../../app/guards/RoleGuard.jsx';
import { AppProvider } from '../../shared/contexts/AppContext.jsx';
import { ForgotPasswordPage, ResetPasswordPage } from '../../shared/components/PasswordRecovery.jsx';
import { NotFound } from '../../shared/components/ui.jsx';

import CustomerLogin from './auth/CustomerLogin.jsx';
import CustomerRegister from './auth/CustomerRegister.jsx';
import CustomerLayout from './layouts/CustomerLayout.jsx';
import CustomerDashboard from './pages/CustomerDashboard.jsx';
import CustomerServicesPage from './pages/CustomerServicesPage.jsx';
import CustomerServiceDetailPage from './pages/CustomerServiceDetailPage.jsx';
import CustomerDepartmentsPage from './pages/CustomerDepartmentsPage.jsx';
import CustomerRequestsPage from './pages/CustomerRequestsPage.jsx';
import CustomerRequestDetailPage from './pages/CustomerRequestDetailPage.jsx';
import CustomerOrdersPage from './pages/CustomerOrdersPage.jsx';
import CustomerCheckoutPage from './pages/CustomerCheckoutPage.jsx';
import CustomerPaymentsPage from './pages/CustomerPaymentsPage.jsx';
import CustomerPaymentDetailPage from './pages/CustomerPaymentDetailPage.jsx';
import CustomerInvoicesPage from './pages/CustomerInvoicesPage.jsx';
import CustomerDocumentsPage from './pages/CustomerDocumentsPage.jsx';
import CustomerAssistantPage from './pages/CustomerAssistantPage.jsx';
import CustomerNotificationsPage from './pages/CustomerNotificationsPage.jsx';
import CustomerSupportPage from './pages/CustomerSupportPage.jsx';
import CustomerProfilePage from './pages/CustomerProfilePage.jsx';
import CustomerSettingsPage from './pages/CustomerSettingsPage.jsx';

/**
 * CompanyOS CUSTOMER APPLICATION — base route /user.
 * The modern service portal: catalog, engagements, Razorpay checkout,
 * invoices, documents, AI assistance. Only CLIENT_ADMIN / CLIENT_USER roles
 * may enter; firm staff are redirected to their own application.
 */
export default function CustomerApp() {
  return (
    <AppProvider app="user">
      <Routes>
        <Route path="login" element={<CustomerLogin />} />
        <Route path="forgot-password" element={<ForgotPasswordPage app="user" />} />
        <Route path="reset-password" element={<ResetPasswordPage app="user" />} />
        <Route path="register" element={<CustomerRegister />} />
        <Route
          element={
            <AuthGuard app="user">
              <RoleGuard app="user">
                <CustomerLayout />
              </RoleGuard>
            </AuthGuard>
          }
        >
          <Route index element={<Navigate to="/user/dashboard" replace />} />
          <Route path="dashboard" element={<CustomerDashboard />} />
          <Route path="services" element={<CustomerServicesPage />} />
          <Route path="services/:serviceId" element={<CustomerServiceDetailPage />} />
          <Route path="departments" element={<CustomerDepartmentsPage />} />
          <Route path="requests" element={<CustomerRequestsPage />} />
          <Route path="requests/:requestId" element={<CustomerRequestDetailPage />} />
          <Route path="orders" element={<CustomerOrdersPage />} />
          <Route path="checkout" element={<CustomerCheckoutPage />} />
          <Route path="payments" element={<CustomerPaymentsPage />} />
          <Route path="payments/:paymentId" element={<CustomerPaymentDetailPage />} />
          <Route path="invoices" element={<CustomerInvoicesPage />} />
          <Route path="documents" element={<CustomerDocumentsPage />} />
          <Route path="assistant" element={<CustomerAssistantPage />} />
          <Route path="notifications" element={<CustomerNotificationsPage />} />
          <Route path="support" element={<CustomerSupportPage />} />
          <Route path="profile" element={<CustomerProfilePage />} />
          <Route path="settings" element={<CustomerSettingsPage />} />
          <Route path="*" element={<NotFound appHome="/user/dashboard" appLabel="Customer" />} />
        </Route>
      </Routes>
    </AppProvider>
  );
}
