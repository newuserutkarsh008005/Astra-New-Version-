import { randomUUID } from 'node:crypto';

const SAFE_ID = /^[A-Za-z0-9._-]{1,128}$/;

// Accepts a caller-supplied X-Request-Id only when it is short and safe to log; otherwise generates one.
export function requestId() {
  return function requestIdMiddleware(req, res, next) {
    const incoming = req.get('x-request-id');
    req.id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
    res.set('X-Request-Id', req.id);
    next();
  };
}
