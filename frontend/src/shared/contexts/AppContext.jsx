import React, { createContext, useContext } from 'react';
import { appConfig } from '../../modules/roles.js';

/**
 * Provides the current application's configuration (key, base route, label,
 * home) to everything rendered inside a layout. Pages use it to build
 * app-scoped links without hardcoding route prefixes.
 */
const AppCtx = createContext(null);

export function AppProvider({ app, children }) {
  const conf = appConfig(app);
  const value = React.useMemo(
    () => ({
      app,
      base: conf?.base || '/' + app,
      label: conf?.label || 'CompanyOS',
      tagline: conf?.tagline || '',
      home: conf?.home || conf?.base,
      login: conf?.login,
      accent: conf?.accent,
    }),
    [app],
  );
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp() {
  const v = useContext(AppCtx);
  if (!v) {
    // Not fatal — primitives may render outside an application in tests.
    return { app: null, base: '', label: 'CompanyOS', tagline: '', home: '/' };
  }
  return v;
}

/** Convenience: app-scoped path. */
export function appPath(path) {
  const { base } = useAppSafe();
  return base + (path.startsWith('/') ? path : '/' + path);
}

function useAppSafe() {
  const v = useContext(AppCtx);
  return v || { base: '' };
}
