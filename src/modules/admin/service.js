// Admin module: account moderation (ARCHITECTURE §15 Phase 4 "administrative moderation", R-ADM-1).
// Owns the admin_actions table. Status writes go through the users module and session revocation
// and audit go through the auth module, each via its public index.js, all in one transaction so a
// suspension can never be recorded without its sessions being revoked (or the other way round).
import { z } from 'zod';
import { conflict, notFound } from '../../core/errors/app-error.js';
import { parseOrThrow } from '../../core/http/validate.js';
import { withTransaction } from '../../database/prisma.js';
import { AUDIT_EVENTS, REVOKE_REASONS, recordAudit, revokeAllSessionsTx } from '../auth/index.js';
import { changeUserStatusTx, listUsersForAdmin } from '../users/index.js';

export const ADMIN_ACTIONS = Object.freeze({
  USER_SUSPENDED: 'USER_SUSPENDED',
  USER_REACTIVATED: 'USER_REACTIVATED',
  REVIEW_HIDDEN: 'REVIEW_HIDDEN',
  REVIEW_UNHIDDEN: 'REVIEW_UNHIDDEN',
});

export const userIdParams = z.object({ userId: z.uuid() }).strict();

export const suspendSchema = z
  .object({ reason: z.string().trim().min(1).max(500) })
  .strict();

export const reactivateSchema = z
  .object({ reason: z.string().trim().min(1).max(500).optional() })
  .strict();

/**
 * @param {object} deps
 * @param {any} deps.prisma
 * @param {readonly string[]} deps.adminEmails  allow-listed admins, who cannot be suspended here
 * @param {() => number} [deps.now]
 */
export function createModerationService({ prisma, adminEmails, now = Date.now }) {
  const protectedEmails = new Set(adminEmails.map((e) => e.toLowerCase()));

  async function transition(actor, userId, { from, to, action, auditEvent, reason, suspendedReason, revoke }, meta) {
    const at = new Date(now());
    return withTransaction(prisma, async (tx) => {
      const { before, after } = await changeUserStatusTx(tx, userId, { from, to, suspendedReason });
      if (!before) throw notFound('User not found');
      if (!after) {
        throw conflict('INVALID_STATUS_TRANSITION', `User is ${before.status}, expected ${from}`, {
          status: before.status,
        });
      }
      let sessionsRevoked = 0;
      if (revoke) sessionsRevoked = await revokeAllSessionsTx(tx, userId, REVOKE_REASONS.ADMIN_SUSPENDED, at);
      await tx.adminAction.create({
        data: {
          actorId: actor.userId,
          action,
          targetType: 'USER',
          targetId: userId,
          before: { status: before.status },
          after: { status: after.status },
          reason: reason ?? null,
        },
      });
      await recordAudit(tx, {
        event: auditEvent,
        userId,
        ip: meta?.ip ?? null,
        userAgent: meta?.userAgent ?? null,
        metadata: { actorId: actor.userId, sessionsRevoked },
      });
      return { user: after, sessionsRevoked };
    });
  }

  return {
    list: (query) => listUsersForAdmin(prisma, query),

    async suspend(actor, userId, body, meta) {
      const { reason } = parseOrThrow(suspendSchema, body ?? {});
      if (userId === actor.userId) throw conflict('CANNOT_MODERATE_SELF', 'Admins cannot suspend themselves');
      const target = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
      if (!target) throw notFound('User not found');
      if (target.email && protectedEmails.has(target.email.toLowerCase())) {
        throw conflict('PROTECTED_ACCOUNT', 'Allow-listed admin accounts cannot be suspended');
      }
      return transition(
        actor,
        userId,
        {
          from: 'ACTIVE',
          to: 'SUSPENDED',
          action: ADMIN_ACTIONS.USER_SUSPENDED,
          auditEvent: AUDIT_EVENTS.USER_SUSPENDED,
          reason,
          suspendedReason: reason,
          revoke: true,
        },
        meta,
      );
    },

    async reactivate(actor, userId, body, meta) {
      const { reason } = parseOrThrow(reactivateSchema, body ?? {});
      return transition(
        actor,
        userId,
        {
          from: 'SUSPENDED',
          to: 'ACTIVE',
          action: ADMIN_ACTIONS.USER_REACTIVATED,
          auditEvent: AUDIT_EVENTS.USER_REACTIVATED,
          reason,
          suspendedReason: null,
          revoke: false,
        },
        meta,
      );
    },
  };
}
