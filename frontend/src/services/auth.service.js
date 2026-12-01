import { api, setToken, getToken } from '../api.js';
export const authService = {
  login: (email, password) => api('/auth/login', { method: 'POST', body: { email, password } }),
  register: (payload) => api('/auth/register', { method: 'POST', body: payload }),
  forgotPassword: (email) => api('/auth/forgot-password', { method: 'POST', body: { email } }),
  resetPassword: (token, password) => api('/auth/reset-password', { method: 'POST', body: { token, password } }),
  verifyEmail: (token) => api('/auth/verify-email', { method: 'POST', body: { token } }),
  resendVerification: (email) => api('/auth/resend-verification', { method: 'POST', body: { email } }),
  changePassword: (currentPassword, newPassword) => api('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } }),
  acceptInvitation: (token, password) => api('/auth/accept-invitation', { method: 'POST', body: { token, password } }),
  emailServiceStatus: () => api('/email/status'),
  me: () => api('/auth/me'),
  logout: () => setToken(null),
  getToken,
};
