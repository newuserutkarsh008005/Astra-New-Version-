// Internal maintenance trigger (Phase 5 stand-in for the Phase 7 pg-boss schedule): an external
// free-tier cron calls it to expire stale holds and astrologer proposals. Every booking write
// already sweeps under the schedule lock, so this only keeps the stored statuses tidy; running it
// twice is harmless (idempotent). Hidden (404) unless MAINTENANCE_CRON_SECRET is configured.
import { Router } from 'express';
import { sendData } from '../../core/http/response.js';
import { unauthorized } from '../../core/errors/app-error.js';
import { safeEqual } from '../../core/security/crypto.js';

export const MAINTENANCE_PATH = '/internal/maintenance/run';
export const MAINTENANCE_HEADER = 'x-maintenance-secret';

export function maintenanceRoutes({ secret, bookings, limiter }) {
  const router = Router();
  if (!secret) return router;

  const guards = limiter ? [limiter] : [];
  router.post(MAINTENANCE_PATH, ...guards, async (req, res) => {
    const given = req.get(MAINTENANCE_HEADER);
    if (typeof given !== 'string' || !safeEqual(given, secret)) {
      throw unauthorized();
    }
    sendData(res, await bookings.runMaintenance(), { status: 202 });
  });
  return router;
}
