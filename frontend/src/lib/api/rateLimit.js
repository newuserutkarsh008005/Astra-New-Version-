import { useEffect, useState } from 'react';
import { isApiError } from './errors.js';

/** Seconds to wait from a 429 error, or 0. Capped at 10 minutes so a bad header cannot lock the UI. */
export function retryAfterSeconds(error) {
  if (!isApiError(error) || error.status !== 429) return 0;
  const s = Math.ceil(Number(error.retryAfter) || 0);
  return s > 0 ? Math.min(s, 600) : 0;
}

/**
 * Countdown for a 429. While `waiting` is true, disable the action and show `seconds`.
 * Restarts whenever a new error object arrives.
 */
export function useRetryAfter(error) {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const s = retryAfterSeconds(error);
    if (!s) { setUntil(0); return; }
    const t0 = Date.now();
    setNow(t0);
    setUntil(t0 + s * 1000);
  }, [error]);
  useEffect(() => {
    if (!until) return undefined;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= until) { setUntil(0); clearInterval(id); }
    }, 1000);
    return () => clearInterval(id);
  }, [until]);
  const seconds = until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
  return { waiting: seconds > 0, seconds };
}
