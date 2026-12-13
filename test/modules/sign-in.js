// Test-only sign-in: creates a user and a live session directly in the database and signs an access
// token the same way the auth service does. Used by module tests that are not about sign-in itself
// (the full Google flow is covered in test/modules/auth/auth.test.js).
import { randomUUID } from 'node:crypto';
import { signJwt } from '../../src/core/security/jwt.js';
import { ACCESS_TOKEN_AUDIENCE, ACCESS_TOKEN_ISSUER } from '../../src/core/middleware/require-auth.js';
import { createUser } from '../database/fixtures.js';

export const bearer = (token) => ({ Authorization: `Bearer ${token}` });

/** A new live session and access token for an existing user (as if they signed in again). */
export async function tokenFor(prisma, config, user) {
  const session = await prisma.session.create({
    data: { userId: user.id, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
  });
  const { token } = signJwt({
    secret: config.auth.jwtAccessSecret,
    claims: { sub: user.id, sid: session.id },
    ttlSeconds: 900,
    issuer: ACCESS_TOKEN_ISSUER,
    audience: ACCESS_TOKEN_AUDIENCE,
    now: Date.now(),
  });
  return { session, token, auth: bearer(token) };
}

/**
 * @param {any} prisma
 * @param {{ auth: { jwtAccessSecret: string } }} config
 * @param {object} [userData] fields for the user row (email, status, ...)
 */
export async function signIn(prisma, config, userData = {}) {
  const user = await createUser(prisma, { email: `user-${randomUUID()}@example.test`, ...userData });
  return { user, ...(await tokenFor(prisma, config, user)) };
}
