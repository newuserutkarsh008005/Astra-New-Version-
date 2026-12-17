// Sign-in, refresh, logout and session management (ADR 0008, R-AUTH-1..7).
// Rules kept here:
// - External calls (Google) never run inside a database transaction.
// - Tokens, codes, state and binding values are never stored in plain form or logged:
//   they are stored as HMAC-SHA256 hashes, and the PKCE verifier is encrypted.
// - Every query on sessions is scoped by the principal's user id.
import { z } from 'zod';
import { AppError, forbidden, notFound } from '../../core/errors/app-error.js';
import { parseOrThrow } from '../../core/http/validate.js';
import { ACCESS_TOKEN_AUDIENCE, ACCESS_TOKEN_ISSUER, accountDisabled } from '../../core/middleware/require-auth.js';
import { decrypt, encrypt, hmacSha256, pkceChallenge, randomToken, safeEqual } from '../../core/security/crypto.js';
import { signJwt } from '../../core/security/jwt.js';
import { classifyDbError } from '../../database/errors.js';
import { withTransaction } from '../../database/prisma.js';
import { GoogleRejectedError, GoogleUnavailableError } from '../../integrations/google/oauth.js';
import { primaryRole, resolveRoles, toPublicUser } from '../users/index.js';
import { AUDIT_EVENTS, recordAudit } from './audit.js';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const VERIFIER_AAD = 'oauth-state-verifier:v1';

export const REVOKE_REASONS = Object.freeze({
  LOGOUT: 'LOGOUT',
  LOGOUT_ALL: 'LOGOUT_ALL',
  USER_REVOKED: 'USER_REVOKED',
  REFRESH_TOKEN_REUSE: 'REFRESH_TOKEN_REUSE',
  ADMIN_SUSPENDED: 'ADMIN_SUSPENDED',
});

/**
 * Revokes every open session of a user, and their refresh tokens, inside the caller's transaction.
 * Used by other modules (admin suspension) through the auth module's public entry point.
 * @returns {Promise<number>} the number of sessions revoked
 */
export async function revokeAllSessionsTx(tx, userId, reason, at) {
  if (!Object.values(REVOKE_REASONS).includes(reason)) throw new Error(`unknown revoke reason ${reason}`);
  const { count } = await tx.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: at, revokeReason: reason },
  });
  await tx.refreshToken.updateMany({
    where: { session: { userId }, revokedAt: null },
    data: { revokedAt: at },
  });
  return count;
}

// ── Errors ──────────────────────────────────────────────────────────────
export const authNotConfigured = () =>
  new AppError({ statusCode: 503, code: 'AUTH_NOT_CONFIGURED', message: 'Google sign-in is not configured on this server' });
export const oauthStateInvalid = () =>
  new AppError({ statusCode: 400, code: 'OAUTH_STATE_INVALID', message: 'The sign-in attempt is invalid or has expired; start again' });
export const loginFailed = () =>
  new AppError({ statusCode: 400, code: 'LOGIN_FAILED', message: 'Google sign-in could not be completed' });
export const googleUnavailable = () =>
  new AppError({ statusCode: 503, code: 'GOOGLE_UNAVAILABLE', message: 'Google sign-in is temporarily unavailable; try again' });
export const emailInUse = () =>
  new AppError({ statusCode: 409, code: 'EMAIL_IN_USE', message: 'This email is already linked to another account' });
export const invalidRefreshToken = () =>
  new AppError({ statusCode: 401, code: 'INVALID_REFRESH_TOKEN', message: 'Refresh token is invalid or expired' });

// ── Input schemas ───────────────────────────────────────────────────────
// A same-site path only: starts with one "/", no "//" or "\" (open-redirect guard), no whitespace.
const SAFE_PATH = /^\/(?![/\\])[^\s\\]*$/;
const opaque = z.string().min(16).max(256).regex(/^[A-Za-z0-9_-]+$/, 'must be a URL-safe token');

export const startSchema = z.strictObject({
  redirectPath: z.string().max(200).regex(SAFE_PATH, 'must be a path on this site').optional(),
});
export const callbackSchema = z.strictObject({
  code: z.string().min(1).max(2048),
  state: opaque,
  binding: opaque,
});
export const calendarCallbackSchema = callbackSchema;
export const calendarConnectFailed = () =>
  new AppError({ statusCode: 400, code: 'CONNECT_FAILED', message: 'Google Calendar access was not granted; start again and allow calendar access' });
const calendarNotConfigured = () =>
  new AppError({ statusCode: 503, code: 'AUTH_NOT_CONFIGURED', message: 'Google Calendar connect is not configured on this server' });
// Different AAD from login: a login state used here (or the reverse) fails to decrypt → OAUTH_STATE_INVALID.
const CALENDAR_VERIFIER_AAD = 'oauth-state-verifier:calendar:v1';
const credentialAad = (userId) => `google_credential:${userId}`;
const CALENDAR_EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events';

export const refreshSchema = z.strictObject({ refreshToken: opaque });

// Thrown inside a transaction to roll it back; handled by the caller.
class Abort extends Error {
  constructor(kind) {
    super(kind);
    this.kind = kind;
  }
}

/**
 * @param {object} deps
 * @param {any} deps.config                 validated config (config.auth used)
 * @param {any} deps.prisma                 Prisma client
 * @param {any | null} [deps.google]        Google OAuth adapter; null when not configured
 * @param {(email: string | null) => string[]} [deps.rolesFor]
 * @param {() => number} [deps.now]
 */
export function createAuthService({ config, prisma, google = null, rolesFor, now = Date.now }) {
  const { jwtAccessSecret, jwtRefreshSecret, tokenEncryptionKey } = config.auth;
  const roleLookup = rolesFor ?? ((email) => resolveRoles(email, config.auth));
  const hash = (value) => hmacSha256(jwtRefreshSecret, value);
  const audit = (db, event, client, fields = {}) =>
    recordAudit(db, { event, ip: client?.ip ?? null, userAgent: client?.userAgent ?? null, ...fields });

  function issueAccessToken(userId, sessionId) {
    const { token, expiresAt } = signJwt({
      secret: jwtAccessSecret,
      claims: { sub: userId, sid: sessionId },
      ttlSeconds: ACCESS_TOKEN_TTL_SECONDS,
      issuer: ACCESS_TOKEN_ISSUER,
      audience: ACCESS_TOKEN_AUDIENCE,
      now: now(),
    });
    return { accessToken: token, accessTokenExpiresAt: expiresAt.toISOString() };
  }

  /** Revokes a session and every refresh token in it. Returns the number of sessions revoked (0 or 1). */
  async function revokeSessionTx(tx, where, reason, at) {
    const { count } = await tx.session.updateMany({
      where: { ...where, revokedAt: null },
      data: { revokedAt: at, revokeReason: reason },
    });
    await tx.refreshToken.updateMany({
      where: { session: where, revokedAt: null },
      data: { revokedAt: at },
    });
    return count;
  }

  async function revokeForReuse(session, client) {
    const at = new Date(now());
    await withTransaction(prisma, async (tx) => {
      await revokeSessionTx(tx, { id: session.id }, REVOKE_REASONS.REFRESH_TOKEN_REUSE, at);
      await audit(tx, AUDIT_EVENTS.REFRESH_TOKEN_REUSE, client, {
        userId: session.userId,
        metadata: { sessionId: session.id },
      });
    });
  }

  /** Owner Calendar connect: only the owner astrologer (first ASTROLOGER_EMAILS entry). */
  function requireOwner(principal) {
    const owner = config.auth.astrologerEmails?.[0];
    if (!owner || !principal.roles?.includes('ASTROLOGER') || principal.email !== owner) {
      throw forbidden('Only the owner astrologer can connect Google Calendar');
    }
    if (!google?.calendarConfigured) throw calendarNotConfigured();
  }

  async function consumeState({ state, binding }, aad, client) {
    const at = new Date(now());
    const stateHash = hash(state);
    const consumed = await prisma.oAuthState.updateMany({
      where: { stateHash, consumedAt: null, expiresAt: { gt: at } },
      data: { consumedAt: at },
    });
    const fail = async (reason) => {
      await audit(prisma, AUDIT_EVENTS.OAUTH_STATE_INVALID, client, { metadata: { reason, flow: 'calendar' } });
      return oauthStateInvalid();
    };
    if (consumed.count !== 1) throw await fail('state');
    const record = await prisma.oAuthState.findUnique({ where: { stateHash } });
    if (!record || !safeEqual(record.bindingHash, hash(binding))) throw await fail('binding');
    try {
      return { record, verifier: decrypt(tokenEncryptionKey, record.codeVerifierEncrypted, aad) };
    } catch {
      throw await fail('verifier');
    }
  }

  return {
    /** Owner Calendar connect, step 1: single-use state + Google consent URL for calendar.events. */
    async startCalendarConnect(principal, input) {
      requireOwner(principal);
      const { redirectPath } = parseOrThrow(startSchema, input ?? {});
      const state = randomToken(32);
      const binding = randomToken(32);
      const verifier = randomToken(48);
      await prisma.oAuthState.create({
        data: {
          stateHash: hash(state),
          nonceHash: hash(randomToken(32)), // no ID token in this flow; column is required
          bindingHash: hash(binding),
          codeVerifierEncrypted: encrypt(tokenEncryptionKey, verifier, CALENDAR_VERIFIER_AAD),
          redirectPath: redirectPath ?? null,
          expiresAt: new Date(now() + OAUTH_STATE_TTL_MS),
        },
      });
      const authorizationUrl = google.buildCalendarAuthorizationUrl({
        state,
        codeChallenge: pkceChallenge(verifier),
        loginHint: principal.email,
      });
      return { authorizationUrl, binding };
    },

    /** Owner Calendar connect, step 2: consume state, exchange code (outside any transaction), store tokens encrypted. */
    async completeCalendarConnect(principal, input, client) {
      requireOwner(principal);
      const parsed = parseOrThrow(calendarCallbackSchema, input ?? {});
      const { record, verifier } = await consumeState(parsed, CALENDAR_VERIFIER_AAD, client);

      let tokens;
      try {
        tokens = await google.exchangeCalendarCode({ code: parsed.code, codeVerifier: verifier });
      } catch (err) {
        const reason = err instanceof GoogleUnavailableError ? `unavailable:${err.reason}` : err instanceof GoogleRejectedError ? err.reason : null;
        if (reason === null) throw err;
        await audit(prisma, AUDIT_EVENTS.GOOGLE_CALENDAR_CONNECT_FAILED, client, { userId: principal.userId, metadata: { reason } });
        throw err instanceof GoogleUnavailableError ? googleUnavailable() : calendarConnectFailed();
      }
      const missing = !tokens.refreshToken ? 'no_refresh_token' : !tokens.scopes.includes(CALENDAR_EVENTS_SCOPE) ? 'scope_not_granted' : null;
      if (missing) {
        await audit(prisma, AUDIT_EVENTS.GOOGLE_CALENDAR_CONNECT_FAILED, client, { userId: principal.userId, metadata: { reason: missing } });
        throw calendarConnectFailed();
      }

      const aad = credentialAad(principal.userId);
      const data = {
        refreshTokenEncrypted: encrypt(tokenEncryptionKey, tokens.refreshToken, aad),
        accessTokenEncrypted: tokens.accessToken ? encrypt(tokenEncryptionKey, tokens.accessToken, aad) : null,
        accessTokenExpiresAt: tokens.accessToken && tokens.expiresIn ? new Date(now() + tokens.expiresIn * 1000) : null,
        scopes: tokens.scopes,
      };
      const credential = await withTransaction(prisma, async (tx) => {
        const saved = await tx.googleCredential.upsert({
          where: { userId: principal.userId },
          create: { userId: principal.userId, ...data },
          update: data,
        });
        await audit(tx, AUDIT_EVENTS.GOOGLE_CALENDAR_CONNECTED, client, { userId: principal.userId, metadata: { scopes: tokens.scopes } });
        return saved;
      });
      return { connected: true, scopes: credential.scopes, connectedAt: credential.updatedAt.toISOString(), redirectPath: record.redirectPath };
    },

    /** Whether the owner has a stored Calendar credential. */
    async calendarStatus(principal) {
      requireOwner(principal);
      const credential = await prisma.googleCredential.findUnique({ where: { userId: principal.userId } });
      if (!credential) return { connected: false, scopes: [], connectedAt: null };
      return { connected: true, scopes: credential.scopes, connectedAt: credential.updatedAt.toISOString() };
    },

    /** Deletes the stored credential (idempotent), then revokes it at Google best effort, outside the transaction. */
    async disconnectCalendar(principal, client) {
      requireOwner(principal);
      const removed = await withTransaction(prisma, async (tx) => {
        const credential = await tx.googleCredential.findUnique({ where: { userId: principal.userId } });
        if (!credential) return null;
        await tx.googleCredential.delete({ where: { userId: principal.userId } });
        await audit(tx, AUDIT_EVENTS.GOOGLE_CALENDAR_DISCONNECTED, client, { userId: principal.userId });
        return credential;
      });
      if (removed) {
        let token = null;
        try {
          token = decrypt(tokenEncryptionKey, removed.refreshTokenEncrypted, credentialAad(principal.userId));
        } catch {
          /* unreadable: nothing to revoke */
        }
        if (token) await google.revokeToken(token);
      }
    },

    /** Step 1: create a single-use OAuth state and return Google's authorization URL plus the browser binding. */
    async startGoogleLogin(input) {
      if (!google) throw authNotConfigured();
      const { redirectPath } = parseOrThrow(startSchema, input ?? {});
      const state = randomToken(32);
      const nonce = randomToken(32);
      const binding = randomToken(32);
      const verifier = randomToken(48);

      await prisma.oAuthState.create({
        data: {
          stateHash: hash(state),
          nonceHash: hash(nonce),
          bindingHash: hash(binding),
          codeVerifierEncrypted: encrypt(tokenEncryptionKey, verifier, VERIFIER_AAD),
          redirectPath: redirectPath ?? null,
          expiresAt: new Date(now() + OAUTH_STATE_TTL_MS),
        },
      });

      const authorizationUrl = google.buildAuthorizationUrl({ state, nonce, codeChallenge: pkceChallenge(verifier) });
      return { authorizationUrl, binding };
    },

    /** Step 2: consume the state, exchange the code with Google, then sign in or create the user. */
    async completeGoogleLogin(input, client) {
      if (!google) throw authNotConfigured();
      const { code, state, binding } = parseOrThrow(callbackSchema, input ?? {});
      const at = new Date(now());
      const stateHash = hash(state);

      // Atomic single use: only one caller can flip consumedAt, and only before expiry.
      const consumed = await prisma.oAuthState.updateMany({
        where: { stateHash, consumedAt: null, expiresAt: { gt: at } },
        data: { consumedAt: at },
      });
      if (consumed.count !== 1) {
        await audit(prisma, AUDIT_EVENTS.OAUTH_STATE_INVALID, client, { metadata: { reason: 'state' } });
        throw oauthStateInvalid();
      }
      const record = await prisma.oAuthState.findUnique({ where: { stateHash } });
      if (!record || !safeEqual(record.bindingHash, hash(binding))) {
        await audit(prisma, AUDIT_EVENTS.OAUTH_STATE_INVALID, client, { metadata: { reason: 'binding' } });
        throw oauthStateInvalid();
      }
      let verifier;
      try {
        verifier = decrypt(tokenEncryptionKey, record.codeVerifierEncrypted, VERIFIER_AAD);
      } catch {
        await audit(prisma, AUDIT_EVENTS.OAUTH_STATE_INVALID, client, { metadata: { reason: 'verifier' } });
        throw oauthStateInvalid();
      }

      // External calls: outside any transaction.
      let identity;
      try {
        const { idToken } = await google.exchangeCode({ code, codeVerifier: verifier });
        identity = await google.verifyIdToken(idToken, {
          nonceMatches: (nonce) => safeEqual(hash(nonce), record.nonceHash),
        });
      } catch (err) {
        if (err instanceof GoogleUnavailableError) {
          await audit(prisma, AUDIT_EVENTS.LOGIN_FAILED, client, { metadata: { reason: `unavailable:${err.reason}` } });
          throw googleUnavailable();
        }
        if (err instanceof GoogleRejectedError) {
          await audit(prisma, AUDIT_EVENTS.LOGIN_FAILED, client, { metadata: { reason: err.reason } });
          throw loginFailed();
        }
        throw err;
      }

      const roles = roleLookup(identity.email);
      const role = primaryRole(roles);
      const refreshToken = randomToken(32);
      const sessionExpiresAt = new Date(now() + SESSION_TTL_MS);

      let outcome;
      try {
        outcome = await withTransaction(prisma, async (tx) => {
          const existing = await tx.user.findUnique({ where: { googleSub: identity.sub } });
          if (existing && existing.status !== 'ACTIVE') return { refused: existing };

          const user = existing
            ? await tx.user.update({
                where: { id: existing.id },
                data: {
                  email: identity.email,
                  role,
                  lastLoginAt: at,
                  avatarUrl: identity.picture ?? existing.avatarUrl,
                  // A name the user set in their profile wins over Google's.
                  displayName: existing.displayName ?? identity.name,
                },
              })
            : await tx.user.create({
                data: {
                  googleSub: identity.sub,
                  email: identity.email,
                  displayName: identity.name,
                  avatarUrl: identity.picture,
                  role,
                  lastLoginAt: at,
                },
              });

          if (existing && existing.role !== role) {
            await audit(tx, AUDIT_EVENTS.ROLE_CHANGED, client, {
              userId: user.id,
              metadata: { from: existing.role, to: role, source: 'login' },
            });
          }

          const session = await tx.session.create({
            data: {
              userId: user.id,
              ip: client?.ip ?? null,
              userAgent: client?.userAgent ?? null,
              expiresAt: sessionExpiresAt,
              lastUsedAt: at,
            },
          });
          await tx.refreshToken.create({
            data: { sessionId: session.id, tokenHash: hash(refreshToken), expiresAt: sessionExpiresAt },
          });
          await audit(tx, AUDIT_EVENTS.LOGIN_SUCCESS, client, {
            userId: user.id,
            metadata: { sessionId: session.id, newUser: !existing },
          });
          return { user, session };
        });
      } catch (err) {
        if (classifyDbError(err)?.constraint === 'users_email_key') {
          await audit(prisma, AUDIT_EVENTS.LOGIN_FAILED, client, { metadata: { reason: 'email_in_use' } });
          throw emailInUse();
        }
        throw err;
      }

      if (outcome.refused) {
        await audit(prisma, AUDIT_EVENTS.LOGIN_REFUSED, client, {
          userId: outcome.refused.id,
          metadata: { status: outcome.refused.status },
        });
        throw accountDisabled();
      }

      return {
        ...issueAccessToken(outcome.user.id, outcome.session.id),
        refreshToken,
        refreshTokenExpiresAt: sessionExpiresAt.toISOString(),
        user: toPublicUser(outcome.user, roles),
        redirectPath: record.redirectPath ?? null,
      };
    },

    /** Rotates a refresh token. A rotated or revoked token presented again ends the session (no grace window). */
    async refresh(input, client) {
      const { refreshToken } = parseOrThrow(refreshSchema, input ?? {});
      const at = new Date(now());
      const record = await prisma.refreshToken.findUnique({
        where: { tokenHash: hash(refreshToken) },
        include: { session: { include: { user: true } } },
      });
      if (!record) throw invalidRefreshToken();
      const { session } = record;

      if (record.rotatedAt || record.revokedAt) {
        if (!session.revokedAt) await revokeForReuse(session, client);
        throw invalidRefreshToken();
      }
      if (session.revokedAt || session.expiresAt <= at || record.expiresAt <= at) throw invalidRefreshToken();
      if (session.user.status !== 'ACTIVE') throw accountDisabled();

      const roles = roleLookup(session.user.email);
      const role = primaryRole(roles);
      const nextToken = randomToken(32);

      let user;
      try {
        user = await withTransaction(prisma, async (tx) => {
          const rotated = await tx.refreshToken.updateMany({
            where: { id: record.id, rotatedAt: null, revokedAt: null },
            data: { rotatedAt: at },
          });
          if (rotated.count !== 1) throw new Abort('reuse');

          const touched = await tx.session.updateMany({
            where: { id: session.id, revokedAt: null, expiresAt: { gt: at } },
            data: { lastUsedAt: at },
          });
          if (touched.count !== 1) throw new Abort('session');

          await tx.refreshToken.create({
            data: { sessionId: session.id, tokenHash: hash(nextToken), expiresAt: session.expiresAt },
          });

          if (session.user.role === role) return session.user;
          const updated = await tx.user.update({ where: { id: session.user.id }, data: { role } });
          await audit(tx, AUDIT_EVENTS.ROLE_CHANGED, client, {
            userId: updated.id,
            metadata: { from: session.user.role, to: role, source: 'refresh' },
          });
          return updated;
        });
      } catch (err) {
        if (err instanceof Abort) {
          if (err.kind === 'reuse') await revokeForReuse(session, client);
          throw invalidRefreshToken();
        }
        throw err;
      }

      return {
        ...issueAccessToken(user.id, session.id),
        refreshToken: nextToken,
        refreshTokenExpiresAt: session.expiresAt.toISOString(),
        user: toPublicUser(user, roles),
      };
    },

    /** Ends the caller's current session. */
    async logout(principal, client) {
      const at = new Date(now());
      await withTransaction(prisma, async (tx) => {
        await revokeSessionTx(tx, { id: principal.sessionId, userId: principal.userId }, REVOKE_REASONS.LOGOUT, at);
        await audit(tx, AUDIT_EVENTS.LOGOUT, client, {
          userId: principal.userId,
          metadata: { sessionId: principal.sessionId },
        });
      });
    },

    /** Ends every session of the caller, including the current one. */
    async logoutAll(principal, client) {
      const at = new Date(now());
      await withTransaction(prisma, async (tx) => {
        const count = await revokeSessionTx(tx, { userId: principal.userId }, REVOKE_REASONS.LOGOUT_ALL, at);
        await audit(tx, AUDIT_EVENTS.LOGOUT_ALL, client, { userId: principal.userId, metadata: { sessions: count } });
      });
    },

    /** The caller's active sessions, newest use first. */
    async listSessions(principal) {
      const sessions = await prisma.session.findMany({
        where: { userId: principal.userId, revokedAt: null, expiresAt: { gt: new Date(now()) } },
        orderBy: { lastUsedAt: 'desc' },
        select: { id: true, ip: true, userAgent: true, createdAt: true, lastUsedAt: true, expiresAt: true },
      });
      return sessions.map((s) => ({ ...s, current: s.id === principal.sessionId }));
    },

    /** Revokes one of the caller's own sessions. Another user's session id gives 404, not 403. */
    async revokeSession(principal, sessionId, client) {
      const at = new Date(now());
      const count = await withTransaction(prisma, async (tx) => {
        const revoked = await revokeSessionTx(tx, { id: sessionId, userId: principal.userId }, REVOKE_REASONS.USER_REVOKED, at);
        if (revoked === 1) {
          await audit(tx, AUDIT_EVENTS.SESSION_REVOKED, client, {
            userId: principal.userId,
            metadata: { sessionId, current: sessionId === principal.sessionId },
          });
        }
        return revoked;
      });
      if (count !== 1) throw notFound('Session not found');
    },
  };
}
