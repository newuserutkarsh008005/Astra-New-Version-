// Admin-facing reads and status writes on User rows (R-ADM-1). The users module owns `users.status`;
// the admin module orchestrates moderation and calls these through modules/users/index.js.
import { z } from 'zod';
import { badRequest } from '../../core/errors/app-error.js';
import { parseOrThrow } from '../../core/http/validate.js';

export const USER_STATUSES = Object.freeze(['ACTIVE', 'SUSPENDED', 'DELETION_PENDING', 'DELETED']);

export const listUsersQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().max(200).optional(),
    status: z.enum(USER_STATUSES).optional(),
  })
  .strict();

/** What an admin sees of a user. No birth details, provider ids or phone numbers (R-ADM-1). */
export function toAdminUserView(user) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    suspendedReason: user.suspendedReason,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

function encodeCursor(user) {
  return Buffer.from(JSON.stringify({ c: user.createdAt.toISOString(), i: user.id })).toString('base64url');
}

function decodeCursor(cursor) {
  try {
    const { c, i } = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    const createdAt = new Date(c);
    if (typeof i !== 'string' || !/^[0-9a-f-]{36}$/i.test(i) || Number.isNaN(createdAt.getTime())) throw new Error();
    return { createdAt, id: i };
  } catch {
    throw badRequest('Invalid cursor');
  }
}

/** Newest first, keyset-paginated on (createdAt, id) (docs/api/CONVENTIONS.md). */
export async function listUsersForAdmin(prisma, input) {
  const { limit, cursor, status } = parseOrThrow(listUsersQuery, input);
  const where = status ? { status } : {};
  if (cursor) {
    const after = decodeCursor(cursor);
    where.OR = [
      { createdAt: { lt: after.createdAt } },
      { createdAt: after.createdAt, id: { lt: after.id } },
    ];
  }
  const rows = await prisma.user.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  const nextCursor = rows.length > limit ? encodeCursor(page[page.length - 1]) : null;
  return { users: page.map(toAdminUserView), nextCursor };
}

/**
 * Moves a user from one status to another inside the caller's transaction, guarded on the current
 * status so two concurrent moderation requests cannot both apply. Returns the before and after
 * views, or null when the row was not in `from` (the caller decides between 404 and 409).
 */
export async function changeUserStatusTx(tx, userId, { from, to, suspendedReason = null }) {
  const before = await tx.user.findUnique({ where: { id: userId } });
  if (!before || before.status !== from) return { before: before ? toAdminUserView(before) : null, after: null };
  const { count } = await tx.user.updateMany({
    where: { id: userId, status: from },
    data: { status: to, suspendedReason },
  });
  if (count === 0) return { before: toAdminUserView(before), after: null };
  const after = await tx.user.findUnique({ where: { id: userId } });
  return { before: toAdminUserView(before), after: toAdminUserView(after) };
}
