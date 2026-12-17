/**
 * Token storage. The access token lives only in memory; the refresh token lives in localStorage so a
 * reload or a second tab can resume the session. Every refresh rotates it, so it is always replaced.
 */
export const REFRESH_KEY = 'astra.refresh';
export const BINDING_KEY = 'astra.oauth.binding';

export function createTokenStore(storage = safeStorage('localStorage')) {
  let access = null;
  let accessExpiresAt = 0;
  return {
    getAccess: () => (access && Date.now() < accessExpiresAt - 15_000 ? access : null),
    getRefresh: () => storage?.getItem(REFRESH_KEY) ?? null,
    setBundle(bundle) {
      access = bundle.accessToken;
      accessExpiresAt = Date.parse(bundle.accessTokenExpiresAt) || 0;
      storage?.setItem(REFRESH_KEY, bundle.refreshToken);
    },
    clear() {
      access = null;
      accessExpiresAt = 0;
      storage?.removeItem(REFRESH_KEY);
    },
  };
}

export function safeStorage(name) {
  try {
    const s = globalThis[name];
    if (!s) return null;
    const probe = '__astra__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}
