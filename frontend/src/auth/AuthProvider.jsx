import { resolveNext } from './roles.js';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, tokens, onSessionLost, onBundle } from '../lib/api/index.js';
import { BINDING_KEY, REFRESH_KEY, safeStorage } from '../lib/api/tokens.js';
import { qk } from '../lib/api/keys.js';
import { safeNext } from './safeNext.js';

const AuthContext = createContext(null);
const session = safeStorage('sessionStorage');


export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const [state, setState] = useState(() => ({ status: tokens.getRefresh() ? 'loading' : 'signedOut', user: null }));

  useEffect(() => {
    const offBundle = onBundle((b) => {
      setState({ status: 'signedIn', user: b.user });
      qc.setQueryData(qk.me, b.user);
    });
    const offLost = onSessionLost(() => {
      setState({ status: 'signedOut', user: null });
      qc.clear();
    });
    // Another tab signed out (the refresh token was removed).
    const onStorage = (e) => {
      if (e.key === REFRESH_KEY && e.newValue === null) {
        tokens.clear();
        setState({ status: 'signedOut', user: null });
        qc.clear();
      }
    };
    window.addEventListener('storage', onStorage);
    // Resume a stored session.
    if (tokens.getRefresh()) {
      api.refresh().then((t) => !t && setState({ status: 'signedOut', user: null })).catch(() => setState((s) => (s.status === 'loading' ? { status: 'error', user: null } : s)));
    }
    return () => {
      offBundle();
      offLost();
      window.removeEventListener('storage', onStorage);
    };
  }, [qc]);

  const startSignIn = useCallback(async (next) => {
    const data = await api.post('/auth/google/start', { redirectPath: safeNext(next) }, { auth: false });
    session?.setItem(BINDING_KEY, data.binding);
    window.location.assign(data.authorizationUrl);
  }, []);

  const completeSignIn = useCallback(async ({ code, state: oauthState }) => {
    const binding = session?.getItem(BINDING_KEY);
    if (!binding) {
      const e = new Error('missing binding');
      e.code = 'OAUTH_STATE_INVALID';
      throw e;
    }
    try {
      const bundle = await api.post('/auth/google/callback', { code, state: oauthState, binding }, { auth: false });
      tokens.setBundle(bundle);
      setState({ status: 'signedIn', user: bundle.user });
      qc.setQueryData(qk.me, bundle.user);
      return resolveNext(bundle.user, safeNext(bundle.redirectPath ?? '/home'));
    } finally {
      session?.removeItem(BINDING_KEY);
    }
  }, [qc]);

  const signOut = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // The local session ends regardless; the server session expires on its own.
    }
    tokens.clear();
    qc.clear();
    setState({ status: 'signedOut', user: null });
  }, [qc]);

  /** Ends the session on this device without calling the server (used after logout-all or revoking this device). */
  const endLocal = useCallback(() => {
    tokens.clear();
    qc.clear();
    setState({ status: 'signedOut', user: null });
  }, [qc]);

  /** POST /auth/logout-all. Throws on failure so the caller can show the error; the local session is kept then. */
  const signOutEverywhere = useCallback(async () => {
    await api.post('/auth/logout-all');
    endLocal();
  }, [endLocal]);

  /** Replaces the signed-in user after PATCH /users/me. */
  const setUser = useCallback((user) => {
    setState((s) => (s.status === 'signedIn' ? { ...s, user } : s));
    qc.setQueryData(qk.me, user);
  }, [qc]);

  const value = useMemo(
    () => ({ ...state, startSignIn, completeSignIn, signOut, signOutEverywhere, endLocal, setUser }),
    [state, startSignIn, completeSignIn, signOut, signOutEverywhere, endLocal, setUser],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
