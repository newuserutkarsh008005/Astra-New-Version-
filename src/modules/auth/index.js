// Public entry point of the auth module (backend-architecture rule 3).
export {
  createAuthService,
  ACCESS_TOKEN_TTL_SECONDS,
  SESSION_TTL_MS,
  OAUTH_STATE_TTL_MS,
  REVOKE_REASONS,
  revokeAllSessionsTx,
} from './service.js';
export { authRoutes } from './routes.js';
export { AUDIT_EVENTS, recordAudit, clientInfo } from './audit.js';
