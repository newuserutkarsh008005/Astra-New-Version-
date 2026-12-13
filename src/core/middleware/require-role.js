import { forbidden, unauthorized } from '../errors/app-error.js';

/** Passes when the authenticated principal holds at least one of `roles`. Use after requireAuth. */
export function requireRole(...roles) {
  if (roles.length === 0) throw new Error('requireRole needs at least one role');
  return function requireRoleMiddleware(req, _res, next) {
    const principal = req.principal;
    if (!principal) return next(unauthorized());
    if (!roles.some((role) => principal.roles.includes(role))) return next(forbidden());
    return next();
  };
}
