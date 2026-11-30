import React from 'react';
import { Link } from 'react-router-dom';
import { ROLE_APPS } from '../../modules/roles.js';

/**
 * Cross-links shown top-right on every sign-in / sign-up screen so a visitor
 * can hop between the five portals. `mode` picks which screen of the other
 * portals to link to; portals with no sign-up screen fall back to sign in.
 */
export default function PortalLinks({ current, mode = 'login' }) {
  return (
    <div className="co-gate-links">
      {Object.values(ROLE_APPS)
        .filter((a) => a.key !== current)
        .map((a) => (
          <Link key={a.key} to={(mode === 'register' && a.register) || a.login}>
            {a.label.replace('CompanyOS ', '')}
          </Link>
        ))}
    </div>
  );
}
