/** Error thrown for every failed API call. Switch on `code`, never on `message`. */
export class ApiError extends Error {
  constructor({ status = 0, code = 'NETWORK_ERROR', message = 'Request failed', details, requestId, retryAfter } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
    this.retryAfter = retryAfter;
  }
}

export const isApiError = (e) => e instanceof ApiError;

/** Network failures, 408, 429 and 5xx may be retried; other 4xx are final. */
export function isRetryable(error) {
  if (!isApiError(error)) return false;
  if (error.code === 'ABORTED') return false;
  if (error.status === 0) return true;
  return error.status === 408 || error.status === 429 || error.status >= 500;
}

/** 503 CONCURRENT_UPDATE: the server lost an optimistic-lock race and says the request is safe to repeat. */
export const isConcurrentUpdate = (error) => isApiError(error) && error.status === 503 && error.code === 'CONCURRENT_UPDATE';

/** Maps a VALIDATION_ERROR `details` array to `{ field: message }`; the first message per field wins. */
export function fieldErrors(error) {
  const out = {};
  if (!isApiError(error) || !Array.isArray(error.details)) return out;
  for (const d of error.details) {
    if (!d || typeof d.message !== 'string') continue;
    const key = Array.isArray(d.path) ? d.path.join('.') : String(d.path ?? '');
    if (key && !(key in out)) out[key] = d.message;
  }
  return out;
}

/** Plain-language copy for codes a customer can meet anywhere. Page-specific codes are mapped where they occur. */
const COMMON = {
  NETWORK_ERROR: 'We could not reach ASTRA. Check your connection and try again.',
  RATE_LIMITED: 'Too many requests. Please wait a moment and try again.',
  UNAUTHORIZED: 'Your session has ended. Please sign in again.',
  FORBIDDEN: 'You do not have access to this.',
  NOT_FOUND: 'We could not find what you were looking for.',
  INTERNAL_ERROR: 'Something went wrong on our side. Please try again.',
  SERVICE_UNAVAILABLE: 'ASTRA is temporarily unavailable. Please try again shortly.',
  NOT_READY: 'ASTRA is temporarily unavailable. Please try again shortly.',
  API_NOT_CONFIGURED: 'This build is not connected to the ASTRA service.',
};

export function describeError(error, overrides = {}) {
  const code = isApiError(error) ? error.code : 'INTERNAL_ERROR';
  return overrides[code] ?? COMMON[code] ?? (isApiError(error) && error.status >= 500 ? COMMON.INTERNAL_ERROR : 'Something went wrong. Please try again.');
}
