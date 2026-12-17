import { QueryClient } from '@tanstack/react-query';
import { isConcurrentUpdate, isRetryable } from './errors.js';

const MAX_RETRIES = 2;
/** 503s that describe a settled state, not a transient outage: retrying only delays the message. */
const NON_TRANSIENT_CODES = new Set(['CONFIG_MISSING']);

/** Retry only transient failures (network, 408, 429, 5xx), at most twice. Never retry other 4xx. */
export function shouldRetry(failureCount, error) {
  return failureCount < MAX_RETRIES && isRetryable(error) && !NON_TRANSIENT_CODES.has(error?.code);
}

/** Honour Retry-After on 429; otherwise exponential backoff capped at 8 s. */
export function retryDelay(attempt, error) {
  if (error?.retryAfter) return Math.min(error.retryAfter, 30) * 1000;
  return Math.min(1000 * 2 ** attempt, 8000);
}

/**
 * Mutations retry exactly once, and only for 503 CONCURRENT_UPDATE (documented as safe to repeat).
 * Everything else, payments included, is never retried automatically.
 */
export function shouldRetryMutation(failureCount, error) {
  return failureCount < 1 && isConcurrentUpdate(error);
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, gcTime: 5 * 60_000, retry: shouldRetry, retryDelay, refetchOnWindowFocus: true },
      // Mutations are not retried, except one retry for 503 CONCURRENT_UPDATE. Payment mutations pass retry: false.
      mutations: { retry: shouldRetryMutation, retryDelay: 500 },
    },
  });
}
