// Auth HTTP routes (docs/security/oauth-flows.md, token-lifecycle.md). Controllers only translate
// HTTP to service calls; tokens are returned in JSON bodies and never logged.
import { Router } from 'express';
import { z } from 'zod';
import { sendData } from '../../core/http/response.js';
import { validateParams } from '../../core/http/validate.js';
import { clientInfo } from './audit.js';

const sessionParams = z.object({ id: z.uuid() });
const noStore = (_req, res, next) => {
  // Responses that carry tokens must not be cached by browsers or proxies.
  res.setHeader('Cache-Control', 'no-store');
  next();
};

/**
 * @param {object} deps
 * @param {ReturnType<import('./service.js').createAuthService>} deps.auth
 * @param {import('express').RequestHandler} deps.authenticate
 * @param {{ authStart: import('express').RequestHandler, authCallback: import('express').RequestHandler, authRefresh: import('express').RequestHandler }} deps.limiters
 */
export function authRoutes({ auth, authenticate, limiters }) {
  const router = Router();

  router.post('/auth/google/start', limiters.authStart, noStore, async (req, res) => {
    sendData(res, await auth.startGoogleLogin(req.body ?? {}));
  });

  router.post('/auth/google/callback', limiters.authCallback, noStore, async (req, res) => {
    sendData(res, await auth.completeGoogleLogin(req.body ?? {}, clientInfo(req)));
  });

  router.post('/auth/refresh', limiters.authRefresh, noStore, async (req, res) => {
    sendData(res, await auth.refresh(req.body ?? {}, clientInfo(req)));
  });

  router.post('/auth/logout', authenticate, async (req, res) => {
    await auth.logout(req.principal, clientInfo(req));
    res.status(204).end();
  });

  router.post('/auth/logout-all', authenticate, async (req, res) => {
    await auth.logoutAll(req.principal, clientInfo(req));
    res.status(204).end();
  });

  router.get('/auth/sessions', authenticate, async (req, res) => {
    sendData(res, await auth.listSessions(req.principal));
  });

  router.delete('/auth/sessions/:id', authenticate, validateParams(sessionParams), async (req, res) => {
    await auth.revokeSession(req.principal, req.validParams.id, clientInfo(req));
    res.status(204).end();
  });

  // Owner Google Calendar connect (docs/security/oauth-flows.md §Calendar).
  router.post('/auth/google/calendar/start', authenticate, limiters.authStart, noStore, async (req, res) => {
    sendData(res, await auth.startCalendarConnect(req.principal, req.body ?? {}));
  });
  router.post('/auth/google/calendar/callback', authenticate, limiters.authCallback, noStore, async (req, res) => {
    sendData(res, await auth.completeCalendarConnect(req.principal, req.body ?? {}, clientInfo(req)));
  });
  router.get('/auth/google/calendar', authenticate, noStore, async (req, res) => {
    sendData(res, await auth.calendarStatus(req.principal));
  });
  router.delete('/auth/google/calendar', authenticate, noStore, async (req, res) => {
    await auth.disconnectCalendar(req.principal, clientInfo(req));
    res.status(204).end();
  });

  return router;
}
