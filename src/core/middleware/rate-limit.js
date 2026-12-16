// In-memory fixed-window rate limiter (R-AUTH-6, CAPACITY S-3). One API instance on the free tier
// (ADR 0004), so process memory is enough; a second instance would need a shared store and an ADR.
// Keys are the limiter name plus the client IP (`trust proxy` is set explicitly in app.js).
import { AppError } from '../errors/app-error.js';

/**
 * @param {object} opts
 * @param {string} opts.name
 * @param {number} opts.limit  requests allowed per window
 * @param {number} opts.windowMs
 * @param {(req: import('express').Request) => string} [opts.key]
 * @param {() => number} [opts.now]
 * @param {number} [opts.maxKeys]  memory bound; beyond it, expired windows are swept and, if still
 *   full, the oldest key is evicted
 */
export function rateLimit({ name, limit, windowMs, key = (req) => req.ip ?? 'unknown', now = Date.now, maxKeys = 50_000 }) {
  /** @type {Map<string, { count: number, resetAt: number }>} */
  const windows = new Map();
  let nextSweep = 0;

  function sweep(t) {
    for (const [k, w] of windows) if (w.resetAt <= t) windows.delete(k);
    nextSweep = t + windowMs;
  }

  function middleware(req, res, next) {
    const t = now();
    if (t >= nextSweep || windows.size >= maxKeys) sweep(t);
    if (windows.size >= maxKeys) windows.delete(windows.keys().next().value);

    const k = key(req);
    let w = windows.get(k);
    if (!w || w.resetAt <= t) {
      w = { count: 0, resetAt: t + windowMs };
      windows.set(k, w);
    }
    w.count += 1;

    const resetSeconds = Math.max(0, Math.ceil((w.resetAt - t) / 1000));
    res.setHeader('RateLimit-Limit', String(limit));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, limit - w.count)));
    res.setHeader('RateLimit-Reset', String(resetSeconds));

    if (w.count > limit) {
      res.setHeader('Retry-After', String(resetSeconds));
      return next(
        new AppError({ statusCode: 429, code: 'RATE_LIMITED', message: 'Too many requests; try again later', details: { limiter: name } }),
      );
    }
    return next();
  }

  middleware.reset = () => windows.clear();
  return middleware;
}

/** Limits from docs/security/permission-matrix.md (per IP, per minute). */
export const RATE_LIMITS = Object.freeze({
  api: { limit: 300, windowMs: 60_000 },
  authStart: { limit: 20, windowMs: 60_000 },
  authCallback: { limit: 10, windowMs: 60_000 },
  authRefresh: { limit: 30, windowMs: 60_000 },
  maintenance: { limit: 10, windowMs: 60_000 },
  webhook: { limit: 120, windowMs: 60_000 },
  transcript: { limit: 120, windowMs: 60_000 },
});
