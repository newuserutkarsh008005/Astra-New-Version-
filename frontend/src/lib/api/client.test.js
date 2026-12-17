import { describe, it, expect, vi } from 'vitest';
import { createApiClient } from './client.js';
import { createTokenStore } from './tokens.js';
import { ApiError } from './errors.js';

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const res = (status, json, headers = {}) => ({ status, ok: status >= 200 && status < 300, json: async () => json, headers: { get: (k) => headers[k] ?? null } });
const future = () => new Date(Date.now() + 3600_000).toISOString();
const bundle = (n) => ({ accessToken: `at${n}`, accessTokenExpiresAt: future(), refreshToken: `rt${n}`, refreshTokenExpiresAt: future(), user: { id: 'u' } });

function setup(handler, { signedIn = true } = {}) {
  const tokens = createTokenStore(memStorage());
  if (signedIn) tokens.setBundle(bundle(0));
  const fetchImpl = vi.fn(handler);
  const onSessionLost = vi.fn();
  const api = createApiClient({ base: 'http://x/api/v1', fetchImpl, tokens, lock: (_n, fn) => fn(), onSessionLost });
  return { api, tokens, fetchImpl, onSessionLost };
}

describe('api client', () => {
  it('unwraps data and sends bearer token', async () => {
    const { api, fetchImpl } = setup(async () => res(200, { data: { id: 1 } }));
    expect(await api.get('/users/me')).toEqual({ id: 1 });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://x/api/v1/users/me');
    expect(init.headers.Authorization).toBe('Bearer at0');
  });

  it('page returns the full envelope and drops empty query params', async () => {
    const { api, fetchImpl } = setup(async () => res(200, { data: [1], meta: { nextCursor: 'c' } }));
    expect(await api.page('/bookings', { query: { limit: 10, cursor: '' } })).toEqual({ data: [1], meta: { nextCursor: 'c' } });
    expect(fetchImpl.mock.calls[0][0]).toBe('http://x/api/v1/bookings?limit=10');
  });

  it('maps error envelope to ApiError with details and requestId', async () => {
    const { api } = setup(async () => res(422, { error: { code: 'VALIDATION_ERROR', message: 'bad', details: [{ path: ['name'], message: 'req' }], requestId: 'r1' } }));
    await expect(api.post('/charts', {})).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR', requestId: 'r1', details: [{ path: ['name'], message: 'req' }] });
  });

  it('surfaces Retry-After on 429', async () => {
    const { api } = setup(async () => res(429, { error: { code: 'RATE_LIMITED', message: 'slow' } }, { 'Retry-After': '7' }));
    await expect(api.get('/x')).rejects.toMatchObject({ code: 'RATE_LIMITED', retryAfter: 7 });
  });

  it('maps fetch failure to NETWORK_ERROR and 204 to null', async () => {
    const a = setup(async () => { throw new TypeError('fail'); });
    await expect(a.api.get('/x')).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
    const b = setup(async () => res(204));
    expect(await b.api.post('/auth/logout')).toBeNull();
  });

  it('refreshes once on 401 and retries with the new token', async () => {
    const { api, fetchImpl, tokens } = setup(async (url, init) => {
      if (url.endsWith('/auth/refresh')) return res(200, { data: bundle(1) });
      return init.headers.Authorization === 'Bearer at1' ? res(200, { data: 'ok' }) : res(401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
    });
    expect(await api.get('/x')).toBe('ok');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(tokens.getRefresh()).toBe('rt1');
  });

  it('single-flights concurrent refreshes', async () => {
    let refreshes = 0;
    const { api } = setup(async (url, init) => {
      if (url.endsWith('/auth/refresh')) { refreshes += 1; await new Promise((r) => setTimeout(r, 5)); return res(200, { data: bundle(1) }); }
      return init.headers.Authorization === 'Bearer at1' ? res(200, { data: 'ok' }) : res(401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
    });
    expect(await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')])).toEqual(['ok', 'ok', 'ok']);
    expect(refreshes).toBe(1);
  });

  it('clears the session when refresh is rejected', async () => {
    const { api, tokens, onSessionLost } = setup(async (url) =>
      url.endsWith('/auth/refresh') ? res(401, { error: { code: 'INVALID_REFRESH_TOKEN', message: 'x' } }) : res(401, { error: { code: 'UNAUTHORIZED', message: 'x' } }));
    await expect(api.get('/x')).rejects.toBeInstanceOf(ApiError);
    expect(tokens.getRefresh()).toBeNull();
    expect(onSessionLost).toHaveBeenCalledWith('INVALID_REFRESH_TOKEN');
  });

  it('does not refresh on non-UNAUTHORIZED 401 codes or 403', async () => {
    const { api, fetchImpl } = setup(async () => res(403, { error: { code: 'FORBIDDEN', message: 'x' } }));
    await expect(api.get('/x')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('rejects without a session and skips auth when auth:false', async () => {
    const { api, fetchImpl, onSessionLost } = setup(async () => res(200, { data: 1 }), { signedIn: false });
    await expect(api.get('/x')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(onSessionLost).toHaveBeenCalled();
    expect(await api.get('/astrologer', { auth: false })).toBe(1);
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });

  it('fails clearly when the API origin is not configured', async () => {
    const tokens = createTokenStore(memStorage());
    const api = createApiClient({ base: '/api/v1', fetchImpl: vi.fn(), tokens });
    await expect(api.get('/x', { auth: false })).rejects.toMatchObject({ code: 'API_NOT_CONFIGURED' });
  });
});
