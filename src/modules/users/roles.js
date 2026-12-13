// Roles come from the env allow-lists at each sign-in, refresh and request (D-14, R-AUTH-4).
// The `users.role` column stores the highest role for reporting and joins; authorization uses
// the full set computed here, so an owner can be both ADMIN and ASTROLOGER.
export const ROLES = Object.freeze({ CUSTOMER: 'CUSTOMER', ASTROLOGER: 'ASTROLOGER', ADMIN: 'ADMIN' });
const RANK = [ROLES.ADMIN, ROLES.ASTROLOGER, ROLES.CUSTOMER];

/**
 * @param {string | null | undefined} email
 * @param {{ adminEmails: string[], astrologerEmails: string[] }} lists  lowercased by env.js
 * @returns {string[]}  ADMIN and/or ASTROLOGER for listed emails, otherwise ['CUSTOMER']
 */
export function resolveRoles(email, { adminEmails, astrologerEmails }) {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const roles = [];
  if (normalized && adminEmails.includes(normalized)) roles.push(ROLES.ADMIN);
  if (normalized && astrologerEmails.includes(normalized)) roles.push(ROLES.ASTROLOGER);
  return roles.length > 0 ? roles : [ROLES.CUSTOMER];
}

/** The highest role in the set: ADMIN > ASTROLOGER > CUSTOMER. */
export function primaryRole(roles) {
  return RANK.find((role) => roles.includes(role)) ?? ROLES.CUSTOMER;
}
