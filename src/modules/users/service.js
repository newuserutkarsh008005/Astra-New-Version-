// Users module service: the signed-in user's own profile (R-AUTH, Phase 3). Identity creation and
// sign-in live in modules/auth; this module owns the profile fields a user may read and change.
import { z } from 'zod';
import { notFound } from '../../core/errors/app-error.js';
import { parseOrThrow } from '../../core/http/validate.js';
import { primaryRole } from './roles.js';

function isIanaTimeZone(value) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const updateProfileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(100).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+[1-9][0-9]{6,14}$/, 'must be an E.164 number such as +919876543210')
      .nullable()
      .optional(),
    timezone: z.string().trim().min(1).max(64).refine(isIanaTimeZone, 'must be an IANA time zone').optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'at least one field is required');

/** The only shape in which a user record leaves the API. Never add status internals or provider ids. */
export function toPublicUser(user, roles) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    phone: user.phone,
    timezone: user.timezone,
    roles,
    primaryRole: primaryRole(roles),
    createdAt: user.createdAt,
  };
}

/** @param {{ userId: string, roles: string[] }} principal */
export async function getProfile(prisma, principal) {
  const user = await prisma.user.findUnique({ where: { id: principal.userId } });
  if (!user) throw notFound('User not found');
  return toPublicUser(user, principal.roles);
}

/** Updates only the caller's own row: the id comes from the verified principal, never the request. */
export async function updateProfile(prisma, principal, input) {
  const data = parseOrThrow(updateProfileSchema, input);
  const user = await prisma.user.update({ where: { id: principal.userId }, data });
  return toPublicUser(user, principal.roles);
}
