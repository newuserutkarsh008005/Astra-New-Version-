import { QueryClient } from '@tanstack/react-query';
import { isRetryable } from './errors.js';

const MAX_RETRIES = 2;

/** Retry only transient failures (network, 408, 429, 5xx), at most twice. Never retry other 4xx. */
export function shouldRetry(failureCount, error) {
  return failureCount < MAX_RETRIES && isRetryable(error);
}

/** Honour Retry-After on 429; otherwise exponential backoff capped at 8 s. */
export function retryDelay(attempt, error) {
  if (error?.retryAfter) return Math.min(error.retryAfter, 30) * 1000;
  return Math.min(1000 * 2 ** attempt, 8000);
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, gcTime: 5 * 60_000, retry: shouldRetry, retryDelay, refetchOnWindowFocus: true },
      // Mutations are never retried automatically: booking and payment calls must not be duplicated.
      mutations: { retry: false },
    },
  });
}
