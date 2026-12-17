// Security audit events (docs/security/audit-events.md). Metadata never holds tokens, codes,
// state values or provider payloads: only short reason codes and ids.
export const AUDIT_EVENTS = Object.freeze({
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  LOGIN_FAILED: 'LOGIN_FAILED',
  LOGIN_REFUSED: 'LOGIN_REFUSED',
  OAUTH_STATE_INVALID: 'OAUTH_STATE_INVALID',
  REFRESH_TOKEN_REUSE: 'REFRESH_TOKEN_REUSE',
  ROLE_CHANGED: 'ROLE_CHANGED',
  LOGOUT: 'LOGOUT',
  LOGOUT_ALL: 'LOGOUT_ALL',
  SESSION_REVOKED: 'SESSION_REVOKED',
  USER_SUSPENDED: 'USER_SUSPENDED',
  USER_REACTIVATED: 'USER_REACTIVATED',
  CONFIG_CHANGED: 'CONFIG_CHANGED',
  ADMIN_BOOKING_ACCESS: 'ADMIN_BOOKING_ACCESS',
  ADMIN_REFUND_OVERRIDE: 'ADMIN_REFUND_OVERRIDE',
  ADMIN_CONSULTATION_ACCESS: 'ADMIN_CONSULTATION_ACCESS',
  GOOGLE_CALENDAR_CONNECTED: 'GOOGLE_CALENDAR_CONNECTED',
  GOOGLE_CALENDAR_CONNECT_FAILED: 'GOOGLE_CALENDAR_CONNECT_FAILED',
  GOOGLE_CALENDAR_DISCONNECTED: 'GOOGLE_CALENDAR_DISCONNECTED',
});

const MAX_USER_AGENT = 300;

/** Client details worth keeping in an audit row, trimmed to bounded sizes. */
export function clientInfo(req) {
  const userAgent = typeof req?.get === 'function' ? req.get('user-agent') : undefined;
  return {
    ip: typeof req?.ip === 'string' ? req.ip.slice(0, 64) : null,
    userAgent: typeof userAgent === 'string' ? userAgent.slice(0, MAX_USER_AGENT) : null,
  };
}

/**
 * Writes one audit row. `db` is the Prisma client or a transaction client.
 * @param {any} db
 * @param {{ event: string, userId?: string | null, ip?: string | null, userAgent?: string | null, metadata?: object }} entry
 */
export async function recordAudit(db, { event, userId = null, ip = null, userAgent = null, metadata }) {
  if (!Object.values(AUDIT_EVENTS).includes(event)) throw new Error(`unknown audit event ${event}`);
  await db.securityAuditLog.create({
    data: { event, userId, ip, userAgent, metadata: metadata ?? undefined },
  });
}
