import { ApiError } from './errors.js';

/**
 * Cross-tab lock. Web Locks serialise refreshes across tabs so one rotated refresh token is never
 * presented twice (reuse revokes the session). Falls back to running directly where unsupported.
 */
export const browserLock = (name, fn) =>
  globalThis.navigator?.locks?.request ? globalThis.navigator.locks.request(name, fn) : fn();

/**
 * The one HTTP client for the ASTRA API.
 * - unwraps `{ data, meta }`, throws ApiError for `{ error }`
 * - attaches the bearer token, refreshes once on 401 UNAUTHORIZED and retries
 * - refresh is single-flight within the tab and locked across tabs
 * - surfaces Retry-After on 429
 */
export function createApiClient({ base, fetchImpl = (...a) => globalThis.fetch(...a), tokens, lock = browserLock, onSessionLost = () => {}, onBundle = () => {} }) {
  let inflight = null;

  async function raw(path, { method = 'GET', body, query, signal, token, contentType } = {}) {
    if (!base || base === '/api/v1') throw new ApiError({ code: 'API_NOT_CONFIGURED', message: 'VITE_API_ORIGIN is not set' });
    let url = `${base}${path}`;
    if (query) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
      const s = qs.toString();
      if (s) url += `?${s}`;
    }
    const headers = { Accept: 'application/json' };
    // contentType sends `body` as-is (e.g. a PDF Blob); otherwise the body is JSON.
    if (body !== undefined) headers['Content-Type'] = contentType ?? 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    let res;
    try {
      res = await fetchImpl(url, { method, headers, body: body === undefined ? undefined : contentType ? body : JSON.stringify(body), signal, credentials: 'omit' });
    } catch (e) {
      if (e?.name === 'AbortError') throw new ApiError({ code: 'ABORTED', message: 'Request aborted' });
      throw new ApiError({ code: 'NETWORK_ERROR', message: 'Network request failed' });
    }
    if (res.status === 204) return { data: null, meta: undefined };
    let json = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    if (!res.ok || json?.error) {
      const e = json?.error ?? {};
      const retryAfter = Number(res.headers?.get?.('Retry-After')) || undefined;
      throw new ApiError({
        status: res.status,
        code: e.code ?? (res.status === 429 ? 'RATE_LIMITED' : res.status >= 500 ? 'INTERNAL_ERROR' : 'HTTP_ERROR'),
        message: e.message ?? `HTTP ${res.status}`,
        details: e.details,
        requestId: e.requestId ?? res.headers?.get?.('X-Request-Id') ?? undefined,
        retryAfter,
      });
    }
    return { data: json?.data ?? null, meta: json?.meta };
  }

  /** Exchanges the stored refresh token for a new bundle. Returns the access token or null. */
  function refresh() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        return await lock('astra-auth-refresh', async () => {
          // Read inside the lock: another tab may have rotated the token while we waited.
          const rt = tokens.getRefresh();
          if (!rt) return null;
          try {
            const { data } = await raw('/auth/refresh', { method: 'POST', body: { refreshToken: rt } });
            tokens.setBundle(data);
            onBundle(data);
            return data.accessToken;
          } catch (e) {
            if (e.status === 401 || e.status === 403) {
              tokens.clear();
              onSessionLost(e.code);
              return null;
            }
            throw e;
          }
        });
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  async function request(path, opts = {}) {
    const { auth = true } = opts;
    if (!auth) return raw(path, opts);
    let token = tokens.getAccess();
    if (!token && tokens.getRefresh()) token = await refresh();
    if (!token) {
      onSessionLost('UNAUTHORIZED');
      throw new ApiError({ status: 401, code: 'UNAUTHORIZED', message: 'Not signed in' });
    }
    try {
      return await raw(path, { ...opts, token });
    } catch (e) {
      if (e.status !== 401 || e.code !== 'UNAUTHORIZED') throw e;
      const next = await refresh();
      if (!next) throw e;
      return raw(path, { ...opts, token: next });
    }
  }

  const call = (method) => (path, body, opts = {}) => request(path, { ...opts, method, body }).then((r) => r.data);
  return {
    request,
    refresh,
    get: (path, opts = {}) => request(path, opts).then((r) => r.data),
    page: (path, opts = {}) => request(path, opts),
    post: call('POST'),
    put: call('PUT'),
    patch: call('PATCH'),
    del: (path, opts = {}) => request(path, { ...opts, method: 'DELETE' }).then((r) => r.data),
  };
}
