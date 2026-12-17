import { API_BASE } from '../../config/env.js';
import { createApiClient } from './client.js';
import { createTokenStore } from './tokens.js';

const listeners = new Set();
/** Subscribe to session loss (refresh rejected or no session). Returns an unsubscribe function. */
export const onSessionLost = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const bundleListeners = new Set();
/** Subscribe to new token bundles (sign-in and every refresh). */
export const onBundle = (fn) => (bundleListeners.add(fn), () => bundleListeners.delete(fn));

export const tokens = createTokenStore();
export const api = createApiClient({
  base: API_BASE,
  tokens,
  onSessionLost: (code) => listeners.forEach((fn) => fn(code)),
  onBundle: (b) => bundleListeners.forEach((fn) => fn(b)),
});

export { ApiError, isApiError, fieldErrors, describeError, isRetryable, isConcurrentUpdate } from './errors.js';
export { useCursorList } from './useCursorList.js';
export { nextCursorParam, flattenPages, pageQuery } from './paging.js';
export { useRetryAfter, retryAfterSeconds } from './rateLimit.js';
