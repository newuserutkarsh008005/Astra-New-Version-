// Express application factory. Dependencies are injected so tests can build the app without a
// network listener and with a fake or real database.
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import { requestId } from './core/middleware/request-id.js';
import { errorHandler, notFoundHandler } from './core/middleware/error-handler.js';
import { healthRoutes } from './routes/health.js';
import { apiV1Routes, createLimiters } from './routes/index.js';
import { createBookingService, maintenanceRoutes } from './modules/bookings/index.js';
import { createPaymentService, paymentWebhookRoutes } from './modules/payments/index.js';
import { createConsultationService } from './modules/consultations/index.js';
import { createIntelligenceService } from './modules/intelligence/index.js';
import { createBrevoMailer } from './integrations/brevo/client.js';
import { createGeminiClient } from './integrations/gemini/client.js';
import { createGoogleCalendar } from './integrations/google/calendar.js';
import { createRazorpayClient } from './integrations/razorpay/client.js';
import { createSupabaseStorage } from './integrations/storage/supabase.js';
import { createReportService } from './modules/reports/index.js';
import { createNotificationService } from './modules/notifications/index.js';

export const JSON_BODY_LIMIT = '100kb';

/**
 * @param {object} deps
 * @param {ReturnType<import('./config/env.js').loadConfig>} deps.config
 * @param {import('pino').Logger} deps.logger
 * @param {{ ping: () => Promise<void> }} deps.db
 * @param {any} [deps.prisma]  Prisma client; without it only health routes are served (Phase 1 tests)
 * @param {any} [deps.google]  Google OAuth adapter, or null when Google is not configured
 * @param {ReturnType<typeof createLimiters>} [deps.limiters]
 * @param {() => number} [deps.now]  clock, injectable for tests
 * @param {any} [deps.razorpay]  Razorpay adapter override (tests); defaults to the real client when configured
 * @param {(app: import('express').Express) => void} [deps.extraRoutes]  test hook, mounted before 404
 */
export function createApp({ config, logger, db, prisma, google = null, limiters = createLimiters(), now = Date.now, razorpay, calendar, storage, mailer, extraRoutes }) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  // Order matters (express-api-engineering): request id -> logger -> security headers -> CORS ->
  // raw-body webhook routes (Phase 6) -> JSON parser -> rate limits (Phase 3) -> routes -> 404 -> errors.
  app.use(requestId());
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      customLogLevel: (req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
      autoLogging: { ignore: (req) => req.url === '/health' },
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(helmet());

  const allowed = new Set(config.corsOrigins);
  app.use(
    cors({
      origin: (origin, callback) => callback(null, !origin || allowed.has(origin)),
      credentials: true,
      exposedHeaders: ['X-Request-Id'],
    }),
  );

  const bookings = prisma ? createBookingService({ prisma, now }) : null;
  const provider = razorpay ?? (config.razorpay?.configured ? createRazorpayClient(config.razorpay) : null);
  const payments = prisma && provider ? createPaymentService({ prisma, razorpay: provider, config, now, logger }) : null;
  const meet = calendar !== undefined ? calendar : config.auth.googleConfigured
    ? createGoogleCalendar({ clientId: config.auth.google.clientId, clientSecret: config.auth.google.clientSecret })
    : null;
  const consultations = prisma ? createConsultationService({ prisma, config, calendar: meet, now, logger }) : null;
  const ai = config.gemini?.apiKey ? createGeminiClient(config.gemini) : null;
  const intelligence = prisma ? createIntelligenceService({ prisma, ai, now, logger }) : null;
  const objectStore = storage !== undefined ? storage : config.supabase?.url && config.supabase?.serviceRoleKey
    ? createSupabaseStorage({ url: config.supabase.url, serviceRoleKey: config.supabase.serviceRoleKey })
    : null;
  const reports = prisma ? createReportService({ prisma, storage: objectStore, now, logger, ownerEmail: config.auth?.astrologerEmails?.[0] ?? null }) : null;
  // Tests inject a mailer (or null); otherwise build Brevo from config when configured (ADR 0017).
  const emailMailer = mailer !== undefined
    ? mailer
    : config.email?.configured ? createBrevoMailer({ apiKey: config.email.apiKey, from: config.email.from }) : null;
  const notifications = prisma ? createNotificationService({ prisma, mailer: emailMailer, now, logger, appUrl: config.corsOrigins?.[0] ?? null }) : null;
  // Raw body for signature verification: must come before express.json().
  app.use(paymentWebhookRoutes({ payments, limiter: limiters.webhook }));

  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  app.use(healthRoutes({ db, logger }));
  let runMaintenance = null;
  if (bookings) {
    const tasks = [async () => ({ consultations: await consultations.runMaintenance() })];
    tasks.push(async () => ({ intelligence: await intelligence.runMaintenance() }));
    tasks.push(async () => ({ notifications: await notifications.runMaintenance() }));
    if (payments) tasks.push(async () => ({ payments: await payments.runMaintenance() }));
    app.use(maintenanceRoutes({ secret: config.maintenanceCronSecret, bookings, tasks, limiter: limiters.maintenance }));
    // Same task list for the admin-authenticated trigger (POST /api/v1/admin/system/maintenance).
    runMaintenance = async () => {
      const result = { ...(await bookings.runMaintenance()) };
      for (const task of tasks) Object.assign(result, await task());
      return result;
    };
  }
  app.use('/api/v1', limiters.api, apiV1Routes({ config, prisma, google, bookings, payments, consultations, intelligence, reports, notifications, runMaintenance, limiters, now }));
  extraRoutes?.(app);

  app.use(notFoundHandler());
  app.use(errorHandler({ logger }));

  return app;
}
