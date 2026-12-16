// Public entry point of the availability module (backend-architecture rule 3).
export {
  createAvailabilityService,
  CONFIG_DEFAULTS,
  currentConfig,
  requireConfig,
  slotsFor,
  windowDates,
  findSlot,
  checkSlotTx,
  toConfigView,
} from './service.js';
export { availabilityRoutes } from './routes.js';
export { localDate, zonedToUtc } from './time.js';
