// Public entry point of the bookings module (backend-architecture rule 3).
export {
  createBookingService,
  toBookingView,
  sweepTx,
  confirmPaidTx,
  HISTORY_REASONS,
  OUTBOX_EVENTS,
} from './service.js';
export { occupancy, INACTIVE_STATUSES } from './occupancy.js';
export { TRANSITIONS, canTransition, refundFor, proposalExpiry } from './policy.js';
export { bookingRoutes } from './routes.js';
export { maintenanceRoutes, MAINTENANCE_PATH, MAINTENANCE_HEADER } from './maintenance.js';
