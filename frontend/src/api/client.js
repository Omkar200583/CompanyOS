import { api, getToken, getBaseUrl, setToken, setBaseUrl, testHealth } from '../api.js';

/**
 * Shared fetch client re-exported for convenience.
 *
 * Historically this module kept its own token key (`companyos_token`) and its
 * own base URL (`VITE_API_URL`), which silently diverged from the main API
 * client in `src/api.js` (`companyos-token`, Settings-configurable base URL).
 * It now delegates to the single source of truth so every module — including
 * the role dashboards built on `apiFetch` — authenticates and targets the
 * same backend the rest of the app uses.
 */
export async function apiFetch(path, options = {}) {
  const init = { ...options };
  delete init.headers;
  // `api()` already attaches the Bearer token, JSON content-type and base URL.
  return api(path, init);
}

export { api, getToken, getBaseUrl, setToken, setBaseUrl, testHealth };
