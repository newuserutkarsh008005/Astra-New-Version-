// Bearer access-token authentication (ADR 0008). The JWT proves who signed in; the session row
// proves the sign-in is still valid, so logout, logout-all and suspension apply on the next request.
// Roles come from the current allow-lists (D-14), never from the token or the request. The
// `rolesFor` function is injected by the users module so core/ holds no business rules.
import { AppError, unauthorized } from '../errors/app-error.js';
import { JwtError, verifyJwt } from '../security/jwt.js';

export const ACCESS_TOKEN_ISSUER = 'astra-api';
export const ACCESS_TOKEN_AUDIENCE = 'astra-api';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const accountDisabled = () =>
  new AppError({ statusCode: 403, code: 'ACCOUNT_DISABLED', message: 'This account cannot sign in' });

function bearerToken(req) {
  const header = req.get('authorization');
  if (typeof header !== 'string') return null;
  const match = /^Bearer ([A-Za-z0-9_\-.]+)$/.exec(header.trim());
  return match ? match[1] : null;
}

/**
 * @param {object} deps
 * @param {{ auth: { jwtAccessSecret: string } }} deps.config
 * @param {import('@prisma/client').PrismaClient} deps.prisma
 * @param {(email: string | null) => string[]} deps.rolesFor
 * @param {() => number} [deps.now]
 */
export function requireAuth({ config, prisma, rolesFor, now = Date.now }) {
  return async function requireAuthMiddleware(req, _res, next) {
    const token = bearerToken(req);
    if (!token) return next(unauthorized());

    let claims;
    try {
      claims = verifyJwt(token, {
        secret: config.auth.jwtAccessSecret,
        issuer: ACCESS_TOKEN_ISSUER,
        audience: ACCESS_TOKEN_AUDIENCE,
        now: now(),
      });
    } catch (err) {
      if (err instanceof JwtError) return next(unauthorized('Invalid or expired access token'));
      return next(err);
    }
    if (typeof claims.sub !== 'string' || typeof claims.sid !== 'string' || !UUID.test(claims.sid)) {
      return next(unauthorized('Invalid or expired access token'));
    }

    try {
      const session = await prisma.session.findUnique({ where: { id: claims.sid }, include: { user: true } });
      const t = now();
      if (
        !session ||
        session.userId !== claims.sub ||
        session.revokedAt !== null ||
        session.expiresAt.getTime() <= t
      ) {
        return next(unauthorized('Session is no longer valid'));
      }
      if (session.user.status !== 'ACTIVE') return next(accountDisabled());

      req.principal = {
        userId: session.user.id,
        sessionId: session.id,
        email: session.user.email,
        roles: rolesFor(session.user.email),
      };
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
