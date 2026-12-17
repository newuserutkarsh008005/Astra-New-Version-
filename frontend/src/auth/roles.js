// Role names as the API returns them in `user.roles` (docs/api/API.md §auth).
export const ROLES = { CUSTOMER: 'CUSTOMER', ASTROLOGER: 'ASTROLOGER', ADMIN: 'ADMIN' };

/**
 * The single source of truth for which role may enter which area. Navigation (shell/nav.js),
 * route guards (app/Router.jsx) and post-sign-in redirects all read from here.
 * Order is landing priority: ADMIN first, so an ADMIN + ASTROLOGER account lands on /admin.
 */
export const AREA_DEFS = [
  { key: 'admin', to: '/admin', prefix: '/admin', role: ROLES.ADMIN },
  { key: 'studio', to: '/studio', prefix: '/studio', role: ROLES.ASTROLOGER },
  { key: 'customer', to: '/home', prefix: null, role: ROLES.CUSTOMER },
];

export function hasRole(user, role) {
  return Array.isArray(user?.roles) && user.roles.includes(role);
}

/** Which area a path belongs to. Anything outside /studio and /admin is the customer app. */
export function areaFor(pathname = '') {
  const p = String(pathname).split(/[?#]/)[0];
  return AREA_DEFS.find((a) => a.prefix && (p === a.prefix || p.startsWith(`${a.prefix}/`))) || AREA_DEFS.find((a) => a.key === 'customer');
}

export function roleForPath(pathname) {
  return areaFor(pathname).role;
}

/** Areas this user may enter, in landing-priority order. */
export function allowedAreas(user) {
  return AREA_DEFS.filter((a) => hasRole(user, a.role));
}

/** Where a signed-in user lands by default. A user with no recognised role gets /home (and sees the denied screen). */
export function landingFor(user) {
  return allowedAreas(user)[0]?.to || '/home';
}

/** Keeps a (pre-sanitised) deep link only if this user's roles allow it; otherwise their landing page. */
export function resolveNext(user, next) {
  if (next && hasRole(user, roleForPath(next))) return next;
  return landingFor(user);
}

/** What a role-guarded route renders: 'loading' | 'error' | 'signIn' | 'denied' | 'allow'. */
export function roleGate(status, user, role) {
  if (status === 'loading') return 'loading';
  if (status === 'error') return 'error';
  if (status !== 'signedIn') return 'signIn';
  if (!role) return 'allow'; // signed-in only (any role), e.g. /account
  return hasRole(user, role) ? 'allow' : 'denied';
}
