/**
 * Role model for the five CompanyOS applications. The backend roles seen in
 * the codebase are `admin`, `manager`, `accountant`, `reviewer`, `viewer`,
 * `CLIENT_ADMIN`, `CLIENT_USER`; the product personas map onto them and each
 * persona owns one independent frontend application:
 *
 *   admin    → /admin/*     (CompanyOS Admin application)
 *   CLIENT_* → /user/*      (CompanyOS Customer application)
 *   accountant/reviewer → /employee/*  (Employee application)
 *   manager  → /manager/*   (Manager application)
 *   vendor   → /vendor/*    (Vendor application)
 *
 * All comparisons go through normalizeRole/hasRole: a role stored with
 * legacy casing ('ADMIN' from an older app version) is the SAME role and must
 * never lock a legitimate user out of their own application.
 */
import { normalizeRole, hasRole } from '../shared/roleUtils.js';

export const PERSONAS = {
  CUSTOMER: {
    key: 'CUSTOMER',
    label: 'Customer',
    app: 'user',
    /** Client-side users of a managed client tenant. */
    match: (user) => hasRole(user, 'CLIENT_ADMIN', 'CLIENT_USER'),
    home: '/user/dashboard',
    login: '/user/login',
  },
  ADMIN: {
    key: 'ADMIN',
    label: 'Admin',
    app: 'admin',
    match: (user) => hasRole(user, 'admin'),
    home: '/admin/dashboard',
    login: '/admin/login',
  },
  EMPLOYEE: {
    key: 'EMPLOYEE',
    label: 'Employee',
    app: 'employee',
    /** Firm staff who execute work (accountants, reviewers, experts). */
    match: (user) => hasRole(user, 'accountant', 'reviewer', 'EXPERT_REVIEWER'),
    home: '/employee/dashboard',
    login: '/employee/login',
  },
  MANAGER: {
    key: 'MANAGER',
    label: 'Manager',
    app: 'manager',
    match: (user) => hasRole(user, 'manager'),
    home: '/manager/dashboard',
    login: '/manager/login',
  },
  VENDOR: {
    key: 'VENDOR',
    label: 'Vendor',
    app: 'vendor',
    /** Vendors are identified by role `vendor` on the backend when supported. */
    match: (user) => hasRole(user, 'vendor', 'VENDOR'),
    home: '/vendor/dashboard',
    login: '/vendor/login',
  },
};

export function personaFor(user) {
  const found = Object.values(PERSONAS).find((p) => p.match(user));
  return found || null;
}

/** Where a freshly-authenticated user should land based on their role. */
export function homeFor(user) {
  return (personaFor(user) || {}).home || '/app/overview';
}

/** Which application (route base) a persona owns. */
export function appFor(user) {
  return (personaFor(user) || {}).app || null;
}

/**
 * The five independent applications and who may enter them. Access is
 * deliberately strict — each role may only enter its own application; the
 * backend must enforce the same permissions server-side.
 */
export const ROLE_APPS = {
  admin: {
    key: 'admin',
    base: '/admin',
    label: 'CompanyOS Admin',
    tagline: 'Enterprise command center',
    allow: ['admin'],
    home: '/admin/dashboard',
    login: '/admin/login',
    register: '/admin/register',
  },
  user: {
    key: 'user',
    base: '/user',
    label: 'CompanyOS Customer',
    tagline: 'Modern service portal',
    allow: ['CLIENT_ADMIN', 'CLIENT_USER'],
    home: '/user/dashboard',
    login: '/user/login',
    register: '/user/register',
  },
  employee: {
    key: 'employee',
    base: '/employee',
    label: 'CompanyOS Employee',
    tagline: 'Productivity & task workspace',
    allow: ['accountant', 'reviewer', 'EXPERT_REVIEWER'],
    home: '/employee/dashboard',
    login: '/employee/login',
    register: '/employee/register',
  },
  manager: {
    key: 'manager',
    base: '/manager',
    label: 'CompanyOS Manager',
    tagline: 'Operations & team control center',
    allow: ['manager'],
    home: '/manager/dashboard',
    login: '/manager/login',
    register: '/manager/register',
  },
  vendor: {
    key: 'vendor',
    base: '/vendor',
    label: 'CompanyOS Vendor',
    tagline: 'Professional partner portal',
    allow: ['vendor', 'VENDOR'],
    home: '/vendor/dashboard',
    login: '/vendor/login',
    register: '/vendor/register',
  },
};

export const ROLE_APP_BASES = ['admin', 'user', 'employee', 'manager', 'vendor'];

export function appConfig(app) {
  return ROLE_APPS[app] || null;
}

/** Strict role check for the five independent applications. */
export function canAccessRoleApp(app, user) {
  const conf = ROLE_APPS[app];
  if (!conf) return true;
  return !!user && conf.allow.some((role) => normalizeRole(role) === normalizeRole(user.role));
}

/** Roles allowed to access each (legacy) workspace route — kept for /app compat. */
export const WORKSPACE_ROLES = {
  '/app/workspace/customer': ['CLIENT_ADMIN', 'CLIENT_USER', 'admin', 'manager'],
  '/app/workspace/admin': ['admin'],
  '/app/workspace/employee': ['accountant', 'reviewer', 'manager', 'admin'],
  '/app/workspace/manager': ['manager', 'admin'],
  '/app/workspace/vendor': ['vendor', 'VENDOR', 'admin'],
};

export function canAccessWorkspace(path, user) {
  const allowed = WORKSPACE_ROLES[path];
  if (!allowed) return true; // not a workspace route
  return !!user && allowed.some((role) => normalizeRole(role) === normalizeRole(user.role));
}
