// Liveness and readiness (ARCHITECTURE.md §9.3). /health never touches the database so a slow DB
// does not make the platform restart a healthy process; /ready reports whether traffic can be served.
import { Router } from 'express';
import { errorBody, sendData } from '../core/http/response.js';

const READY_TIMEOUT_MS = 2500;

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('readiness check timed out')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function healthRoutes({ db, logger, startedAt = Date.now() }) {
  const router = Router();

  router.get('/health', (req, res) => {
    sendData(res, { status: 'ok', uptimeSeconds: Math.round((Date.now() - startedAt) / 1000) });
  });

  router.get('/ready', async (req, res) => {
    try {
      await withTimeout(db.ping(), READY_TIMEOUT_MS);
      sendData(res, { status: 'ready', checks: { database: 'ok' } });
    } catch (err) {
      (req.log ?? logger).warn({ err: { message: err.message, code: err.code } }, 'readiness check failed');
      res
        .status(503)
        .json(
          errorBody({
            code: 'NOT_READY',
            message: 'Service is not ready',
            details: { checks: { database: 'unavailable' } },
            requestId: req.id,
          }),
        );
    }
  });

  return router;
}
