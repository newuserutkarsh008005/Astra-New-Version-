// Admin system monitoring and maintenance (ADMIN role only). Same idempotent maintenance tasks as the
// cron route (/internal/maintenance/run), but authenticated with the admin's own JWT so the cron
// secret never reaches a browser. Every run is recorded in admin_actions.
import { Router } from 'express';
import { requireRole } from '../../core/middleware/require-role.js';
import { sendData } from '../../core/http/response.js';
import { serviceUnavailable } from '../../core/errors/app-error.js';

export const SYSTEM_ACTIONS = Object.freeze({ MAINTENANCE_RUN: 'MAINTENANCE_RUN' });
const RECENT_FAILURES = 20;
const ERROR_CHARS = 200;

const byStatus = (rows) => Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
const clip = (s) => (s == null ? null : String(s).slice(0, ERROR_CHARS));

/**
 * @param {object} deps
 * @param {any} deps.prisma
 * @param {(() => Promise<object>) | null} [deps.runMaintenance]
 * @param {() => number} [deps.now]
 * @param {number} [deps.startedAt]  process start (ms), for uptime
 */
export function createSystemService({ prisma, runMaintenance = null, now = Date.now, startedAt = Date.now() }) {
  return {
    async metrics() {
      const t0 = now();
      await prisma.$queryRaw`SELECT 1`;
      const dbLatencyMs = now() - t0;
      const [users, bookings] = await Promise.all([
        prisma.user.groupBy({ by: ['role', 'status'], _count: { _all: true } }),
        prisma.booking.groupBy({ by: ['status'], _count: { _all: true } }),
      ]);
      const mem = process.memoryUsage();
      return {
        at: new Date(now()).toISOString(),
        uptimeSeconds: Math.floor((now() - startedAt) / 1000),
        database: { ok: true, latencyMs: dbLatencyMs },
        memory: { rssBytes: mem.rss, heapUsedBytes: mem.heapUsed },
        users: users.map((u) => ({ role: u.role, status: u.status, count: u._count._all })),
        bookingsByStatus: byStatus(bookings),
      };
    },

    async jobs() {
      const [outbox, ai, deliveries, outboxFailed, aiFailed, deliveryFailed] = await Promise.all([
        prisma.outboxEvent.groupBy({ by: ['status'], _count: { _all: true } }),
        prisma.aIProcessingJob.groupBy({ by: ['status'], _count: { _all: true } }),
        prisma.notificationDelivery.groupBy({ by: ['status'], _count: { _all: true } }),
        prisma.outboxEvent.findMany({
          where: { status: 'FAILED' }, orderBy: { createdAt: 'desc' }, take: RECENT_FAILURES,
          select: { id: true, eventType: true, attempts: true, lastError: true, createdAt: true },
        }),
        prisma.aIProcessingJob.findMany({
          where: { status: 'FAILED' }, orderBy: { createdAt: 'desc' }, take: RECENT_FAILURES,
          select: { id: true, consultationId: true, attempts: true, failureReason: true, createdAt: true },
        }),
        prisma.notificationDelivery.findMany({
          where: { status: 'FAILED' }, orderBy: { createdAt: 'desc' }, take: RECENT_FAILURES,
          select: { id: true, channel: true, templateKey: true, attempts: true, lastError: true, createdAt: true },
        }),
      ]);
      return {
        outbox: { byStatus: byStatus(outbox), recentFailures: outboxFailed.map((r) => ({ ...r, lastError: clip(r.lastError) })) },
        aiJobs: { byStatus: byStatus(ai), recentFailures: aiFailed.map((r) => ({ ...r, failureReason: clip(r.failureReason) })) },
        notificationDeliveries: {
          byStatus: byStatus(deliveries),
          recentFailures: deliveryFailed.map((r) => ({ ...r, lastError: clip(r.lastError) })),
        },
      };
    },

    async maintenance(actor) {
      if (!runMaintenance) throw serviceUnavailable('Maintenance is not available');
      const startedMs = now();
      let result;
      let failure;
      try {
        result = await runMaintenance();
      } catch (err) {
        failure = err;
      }
      // Recorded outside any transaction, after the tasks (which open their own short transactions).
      await prisma.adminAction.create({
        data: {
          actorId: actor.userId,
          action: SYSTEM_ACTIONS.MAINTENANCE_RUN,
          targetType: 'SYSTEM',
          targetId: null,
          after: failure
            ? { ok: false, durationMs: now() - startedMs, error: clip(failure.code ?? failure.name) }
            : { ok: true, durationMs: now() - startedMs, result },
        },
      });
      if (failure) throw failure;
      return result;
    },
  };
}

export function adminSystemRoutes({ system, authenticate, limiter }) {
  const router = Router();
  const adminOnly = [authenticate, requireRole('ADMIN')];

  router.get('/admin/system/metrics', ...adminOnly, async (req, res) => sendData(res, await system.metrics()));
  router.get('/admin/system/jobs', ...adminOnly, async (req, res) => sendData(res, await system.jobs()));
  router.post('/admin/system/maintenance', ...adminOnly, ...(limiter ? [limiter] : []), async (req, res) => {
    sendData(res, await system.maintenance(req.principal), { status: 202 });
  });
  return router;
}
