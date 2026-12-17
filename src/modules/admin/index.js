// Public entry point of the admin module (backend-architecture rule 3).
export { createModerationService, ADMIN_ACTIONS } from './service.js';
export { adminRoutes } from './routes.js';
export { createSystemService, adminSystemRoutes, SYSTEM_ACTIONS } from './system.js';
