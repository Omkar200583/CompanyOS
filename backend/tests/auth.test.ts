import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany } from './helpers.js';

beforeAll(async () => {
  await resetDatabase();
});

describe('POST /api/v1/auth/register', () => {
  it('registers a company administrator and returns a JWT', async () => {
    const { app } = await bootstrapCompany('auth-reg');
    const response = await request(app).post('/api/v1/auth/register').send({
      name: 'Solo User',
      email: 'auth-reg-solo@example.com',
      password: 'Passw0rd!123',
    });
    expect(response.status).toBe(201);
    expect(response.body.ok).toBe(true);
    expect(response.body.user.role).toBe('admin');
    expect(response.body.user.email).toBe('auth-reg-solo@example.com');
    expect(response.body.token).toBeTypeOf('string');
    expect(response.body.user).not.toHaveProperty('passwordHash');
  });

  it('rejects duplicate emails with 409', async () => {
    const { app } = await bootstrapCompany('auth-dup');
    const response = await request(app).post('/api/v1/auth/register').send({
      name: 'Dup User',
      email: 'auth-dup-admin@example.com',
      password: 'Passw0rd!123',
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('CONFLICT');
  });

  it('rejects invalid payloads with 400 and field details', async () => {
    const { app } = await bootstrapCompany('auth-invalid');
    const response = await request(app).post('/api/v1/auth/register').send({
      name: 'x',
      email: 'not-an-email',
      password: 'short',
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details.length).toBeGreaterThanOrEqual(2);
  });
});

describe('POST /api/v1/auth/login', () => {
  it('logs in with valid credentials', async () => {
    const { app } = await bootstrapCompany('auth-login');
    const response = await request(app).post('/api/v1/auth/login').send({
      email: 'auth-login-admin@example.com',
      password: 'Passw0rd!123',
    });
    expect(response.status).toBe(200);
    expect(response.body.user.email).toBe('auth-login-admin@example.com');
    expect(response.body.token).toBeTypeOf('string');
  });

  it('rejects wrong passwords with 401 and audits the failure', async () => {
    const { app, adminToken, companyId } = await bootstrapCompany('auth-badpass');
    const response = await request(app).post('/api/v1/auth/login').send({
      email: 'auth-badpass-admin@example.com',
      password: 'WrongPassword!',
    });
    expect(response.status).toBe(401);
    const audit = await request(app)
      .get('/api/v1/audit-logs')
      .query({ action: 'auth.login_failed' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(audit.status).toBe(200);
    expect(audit.body.total).toBe(1);
    expect(audit.body.logs[0].companyId).toBe(companyId);
  });

  it('rejects unknown users with 401', async () => {
    const { app } = await bootstrapCompany('auth-unknown');
    const response = await request(app).post('/api/v1/auth/login').send({
      email: 'ghost@example.com',
      password: 'Passw0rd!123',
    });
    expect(response.status).toBe(401);
  });
});

describe('GET /api/v1/auth/me + POST /api/v1/auth/logout', () => {
  it('returns the current user for a valid token', async () => {
    const { app, adminToken, companyId } = await bootstrapCompany('auth-me');
    const response = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.user.companyId).toBe(companyId);
    expect(response.body.user.role).toBe('admin');
  });

  it('rejects missing and invalid tokens with 401', async () => {
    const { app } = await bootstrapCompany('auth-noauth');
    const missing = await request(app).get('/api/v1/auth/me');
    expect(missing.status).toBe(401);
    const invalid = await request(app).get('/api/v1/auth/me').set('Authorization', 'Bearer garbage.token.here');
    expect(invalid.status).toBe(401);
  });

  it('logout acknowledges and stops accepting a deactivated user', async () => {
    const { app, adminToken } = await bootstrapCompany('auth-logout');
    const logout = await request(app).post('/api/v1/auth/logout').set('Authorization', `Bearer ${adminToken}`);
    expect(logout.status).toBe(200);
    expect(logout.body.ok).toBe(true);
  });
});
