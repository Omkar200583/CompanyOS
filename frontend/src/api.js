const DEFAULT_API_URL = 'http://localhost:5000/api/v1';
const ENV_API_URL = String(import.meta.env?.VITE_API_URL || '').trim().replace(/\/+$/, '');

let baseUrl = ENV_API_URL || DEFAULT_API_URL;
let token = null;

try {
  baseUrl =
    globalThis.localStorage.getItem('companyos-api') ||
    ENV_API_URL ||
    DEFAULT_API_URL;

  token =
    globalThis.localStorage.getItem('companyos-token') || null;
} catch {
  // Browser storage unavailable.
}

/**
 * Token is re-read from storage on every access: the module may be imported
 * long before login/logout happens (SPA + multi-tab scenarios), and a cached
 * in-memory value would go stale or leak a signed-out session.
 */
export const getToken = () => {
  // Always re-read storage: another tab may have logged in or out since this
  // module loaded, and a cached in-memory value would go stale (or keep a
  // signed-out session alive). Keep the module mirror in step.
  try {
    token = globalThis.localStorage.getItem('companyos-token') || null;
  } catch {
    // storage unavailable — fall back to the module mirror
  }
  return token;
};

// React to logins/logouts that happen in OTHER tabs (storage event fires
// only for changes made by a different tab, so this never loops locally).
if (typeof globalThis.addEventListener === 'function') {
  globalThis.addEventListener('storage', (e) => {
    if (e.key === null || e.key === 'companyos-token') {
      try {
        token = globalThis.localStorage.getItem('companyos-token') || null;
      } catch {
        token = null;
      }
      globalThis.dispatchEvent(new CustomEvent('companyos-session-changed'));
    }
  });
}

export const getBaseUrl = () => baseUrl;

export function setBaseUrl(url) {
  baseUrl =
    String(url || '').trim().replace(/\/+$/, '') ||
    DEFAULT_API_URL;

  try {
    globalThis.localStorage.setItem('companyos-api', baseUrl);
  } catch {}
}

export function setToken(value) {
  token = value || null;

  try {
    if (token) {
      globalThis.localStorage.setItem('companyos-token', token);
    } else {
      globalThis.localStorage.removeItem('companyos-token');
    }
  } catch {}
}

async function parseResponse(response) {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return response.json();
  }
  return response.text();
}

function createApiError(response, data) {
  const error = data?.error || {};
  let message =
    error.message ||
    (typeof data === 'string' && data) ||
    `Request failed with status ${response.status}`;
  // Validation failures: name the offending fields instead of a bare "validation failed".
  if (error.code === 'VALIDATION_ERROR' && Array.isArray(error.details) && error.details.length) {
    const fields = error.details
      .map((d) => (d?.path ? `${d.path}: ${d.message}` : d?.message))
      .filter(Boolean)
      .slice(0, 4)
      .join('; ');
    if (fields) message = `${message} (${fields})`;
  }
  const apiError = new Error(message);
  apiError.code = error.code || `HTTP_${response.status}`;
  apiError.status = response.status;
  apiError.details = error.details;
  return apiError;
}

export async function api(
  path,
  {
    method = 'GET',
    body,
    form,
    raw = false,
    signal,
  } = {}
) {
  const cleanPath = String(path).replace(/^\/+/, '');
  const endpoint = `${baseUrl}/${cleanPath}`;
  const headers = {};

  const currentToken = getToken();
  if (currentToken) {
    headers.Authorization = `Bearer ${currentToken}`;
  }

  if (!form && body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response;
  try {
    response = await globalThis.fetch(endpoint, {
      method,
      headers,
      body: form
        ? form
        : body !== undefined
          ? JSON.stringify(body)
          : undefined,
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw error;
    }
    const networkError = new Error(
      `Cannot connect to backend at ${baseUrl}. Check backend availability and CORS.`
    );
    networkError.code = 'NETWORK';
    throw networkError;
  }

  if (!response.ok) {
    const errData = await parseResponse(response);
    const error = createApiError(response, errData);
    if (response.status === 401) {
      setToken(null);
      // Tell the app the session is gone (expired token / secret rotation /
      // logged out elsewhere) so dashboards reset instead of rendering with
      // stale user state. 403 is NOT handled here: it means authenticated
      // but forbidden — the caller decides what to show.
      try {
        globalThis.dispatchEvent(new CustomEvent('companyos-session-expired'));
      } catch {}
    }
    throw error;
  }

  if (raw) {
    return response.text();
  }

  return parseResponse(response);
}

export async function testHealth() {
  const healthUrl = baseUrl.replace(/\/api\/v1\/?$/, '');
  const response = await globalThis.fetch(`${healthUrl}/health`);
  if (!response.ok) {
    throw new Error(`Backend health check failed: ${response.status}`);
  }
  return response.json();
}
