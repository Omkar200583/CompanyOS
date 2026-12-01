import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { StoreProvider } from '../src/store.jsx';
import App from '../src/App.jsx';

const json = (payload) =>
  new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });

function mockBackend(user) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const u = String(url);
    if (u.endsWith('/auth/me')) return json({ ok: true, user });
    if (u.includes('/notifications')) return json({ ok: true, notifications: [], unreadCount: 0 });
    if (u.includes('/service-requests')) return json({ ok: true, serviceRequests: [] });
    return json({ ok: true, items: [], users: [], approvals: [], cases: [] });
  });
}

describe('Employee and Manager dashboards load service requests on bootstrap', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem('companyos-token', 'tok');
  });

  it.each([
    ['employee', '/employee/dashboard', { id: 'u3', name: 'Kiran', email: 'k@firm.in', role: 'accountant', companyId: 'c1' }],
    ['manager', '/manager/dashboard', { id: 'u4', name: 'Meera', email: 'm@firm.in', role: 'manager', companyId: 'c1' }],
  ])('%s portal requests /service-requests', async (_name, path, user) => {
    const spy = mockBackend(user);
    render(
      <MemoryRouter initialEntries={[path]}>
        <StoreProvider>
          <App />
        </StoreProvider>
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(spy.mock.calls.some(([u]) => String(u).includes('/service-requests'))).toBe(true);
    });
  });
});
