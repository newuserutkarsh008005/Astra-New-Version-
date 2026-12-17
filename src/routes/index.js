// Route registry. Module routers are mounted under /api/v1 as their phases land (docs/architecture/MODULES.md).
import { Router } from 'express';
import { rateLimit, RATE_LIMITS } from '../core/middleware/rate-limit.js';
import { requireAuth } from '../core/middleware/require-auth.js';
import { authRoutes, createAuthService } from '../modules/auth/index.js';
import { rolesFor, userRoutes } from '../modules/users/index.js';
import { createChartService, customerRoutes } from '../modules/customers/index.js';
import { astrologerRoutes, createAstrologerService, createServiceCatalog } from '../modules/astrologers/index.js';
import { adminRoutes, adminSystemRoutes, createModerationService, createSystemService } from '../modules/admin/index.js';
import { availabilityRoutes, createAvailabilityService } from '../modules/availability/index.js';
import { bookingRoutes, createBookingService, occupancy } from '../modules/bookings/index.js';
import { paymentRoutes } from '../modules/payments/index.js';
import { consultationRoutes, createConsultationService } from '../modules/consultations/index.js';
import { createIntelligenceService, intelligenceRoutes } from '../modules/intelligence/index.js';
import { createReportService, reportRoutes } from '../modules/reports/index.js';
import { createNotificationService, notificationRoutes } from '../modules/notifications/index.js';
import { createReviewService, reviewRoutes } from '../modules/reviews/index.js';
import { analyticsRoutes, createAnalyticsService } from '../modules/analytics/index.js';

/** One limiter instance per name, so tests can build an app with fresh counters. */
export function createLimiters({ now } = {}) {
  const make = (name) => rateLimit({ name, ...RATE_LIMITS[name], now });
  return {
    api: make('api'),
    authStart: make('authStart'),
    authCallback: make('authCallback'),
    authRefresh: make('authRefresh'),
    maintenance: make('maintenance'),
    webhook: make('webhook'),
    transcript: make('transcript'),
  };
}

/**
 * @param {object} [deps]
 * @param {any} [deps.config]
 * @param {any} [deps.prisma]   modules that need the database are mounted only when it is given
 * @param {any} [deps.google]   Google OAuth adapter, or null when Google is not configured
 * @param {ReturnType<typeof createBookingService>} [deps.bookings]  shared with the maintenance route
 * @param {ReturnType<typeof createLimiters>} [deps.limiters]
 * @param {() => number} [deps.now]
 */
export function apiV1Routes({ config, prisma, google = null, bookings, payments = null, consultations = null, intelligence = null, reports = null, notifications = null, runMaintenance = null, limiters = createLimiters(), now = Date.now } = {}) {
  const router = Router();
  if (!prisma) return router;
  const bookingService = bookings ?? createBookingService({ prisma, now });

  const roles = rolesFor(config);
  const authenticate = requireAuth({ config, prisma, rolesFor: roles, now });
  const auth = createAuthService({ config, prisma, google, rolesFor: roles, now });

  router.use(authRoutes({ auth, authenticate, limiters }));
  router.use(userRoutes({ prisma, authenticate }));
  router.use(customerRoutes({ charts: createChartService({ prisma, now }), authenticate }));
  router.use(
    astrologerRoutes({
      astrologers: createAstrologerService({ prisma, astrologerEmails: config.auth.astrologerEmails }),
      services: createServiceCatalog({ prisma, astrologerEmails: config.auth.astrologerEmails }),
      authenticate,
    }),
  );
  router.use(
    adminRoutes({
      moderation: createModerationService({ prisma, adminEmails: config.auth.adminEmails, now }),
      authenticate,
    }),
  );
  router.use(
    adminSystemRoutes({
      system: createSystemService({ prisma, runMaintenance, now }),
      authenticate,
      limiter: limiters.maintenance,
    }),
  );
  router.use(availabilityRoutes({ availability: createAvailabilityService({ prisma, occupancy, now }), authenticate }));
  router.use(bookingRoutes({ bookings: bookingService, authenticate }));
  router.use(paymentRoutes({ payments, authenticate }));
  router.use(
    consultationRoutes({
      consultations: consultations ?? createConsultationService({ prisma, config, now }),
      authenticate,
      transcriptLimiter: limiters.transcript,
    }),
  );
  router.use(intelligenceRoutes({ intelligence: intelligence ?? createIntelligenceService({ prisma, now }), authenticate }));
  router.use(reportRoutes({ reports: reports ?? createReportService({ prisma, now, ownerEmail: config?.auth?.astrologerEmails?.[0] ?? null }), authenticate }));
  router.use(notificationRoutes({ notifications: notifications ?? createNotificationService({ prisma, now }), authenticate }));
  router.use(reviewRoutes({ reviews: createReviewService({ prisma, now }), authenticate }));
  router.use(analyticsRoutes({ analytics: createAnalyticsService({ prisma }), authenticate }));
  return router;
}
