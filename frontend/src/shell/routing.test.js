import { describe, it, expect } from 'vitest';
import { safeNext } from '../auth/safeNext.js';
import { callbackProblem, CALLBACK_MESSAGES } from '../pages/authErrors.js';
import { NAV_ITEMS, visibleNav } from './nav.js';
import { statusMeta } from '../ui/status.js';

describe('safeNext', () => {
  it('allows same-site paths only', () => {
    expect(safeNext('/home')).toBe('/home');
    expect(safeNext('/bookings/1?x=2')).toBe('/bookings/1?x=2');
    for (const bad of ['//evil.com', 'https://evil.com', 'javascript:alert(1)', '', null, '/a b', `/${'a'.repeat(250)}`]) expect(safeNext(bad)).toBe('/home');
  });
});

describe('callbackProblem', () => {
  const p = (q) => new URLSearchParams(q);
  it('maps Google and missing params', () => {
    expect(callbackProblem(p('error=access_denied'))).toEqual({ code: 'access_denied' });
    expect(callbackProblem(p('error=server_error'))).toEqual({ code: 'LOGIN_FAILED' });
    expect(callbackProblem(p('code=1'))).toEqual({ code: 'OAUTH_STATE_INVALID' });
    expect(callbackProblem(p('code=1&state=2'))).toBeNull();
  });
  it('has copy for every backend auth code', () => {
    for (const c of ['OAUTH_STATE_INVALID', 'LOGIN_FAILED', 'INVALID_REFRESH_TOKEN', 'ACCOUNT_DISABLED', 'EMAIL_IN_USE', 'AUTH_NOT_CONFIGURED', 'GOOGLE_UNAVAILABLE', 'access_denied']) expect(CALLBACK_MESSAGES[c]).toBeTruthy();
  });
});

describe('nav', () => {
  it('hides routes that are not built, labels the single astrologer', () => {
    expect(visibleNav().every((i) => i.ready)).toBe(true);
    expect(NAV_ITEMS.find((i) => i.to === '/astrologer')?.label).toBe('Your Astrologer');
  });
});

describe('statusMeta', () => {
  it('falls back for unknown statuses', () => {
    expect(statusMeta('SOMETHING_NEW')).toEqual({ label: 'something new', tone: 'muted' });
  });
});

describe('roles and area navigation', async () => {
  const { hasRole, roleGate } = await import('../auth/roles.js');
  const { navForArea, areaOf } = await import('./nav.js');
  const customer = { roles: ['CUSTOMER'] };
  const astro = { roles: ['CUSTOMER', 'ASTROLOGER'] };
  const admin = { roles: ['ADMIN'] };

  it('hasRole and roleGate', () => {
    expect(hasRole(customer, 'ASTROLOGER')).toBe(false);
    expect(hasRole(astro, 'ASTROLOGER')).toBe(true);
    expect(hasRole(null, 'ADMIN')).toBe(false);
    expect(hasRole({ roles: 'ADMIN' }, 'ADMIN')).toBe(false);
    expect(roleGate('loading', null, 'ADMIN')).toBe('loading');
    expect(roleGate('error', null, 'ADMIN')).toBe('error');
    expect(roleGate('signedOut', null, 'ADMIN')).toBe('signIn');
    expect(roleGate('signedIn', customer, 'ADMIN')).toBe('denied');
    // No role: any signed-in user (e.g. /account); signed-out still goes to sign-in.
    expect(roleGate('signedIn', customer)).toBe('allow');
    expect(roleGate('signedIn', astro, undefined)).toBe('allow');
    expect(roleGate('signedOut', null)).toBe('signIn');
    expect(roleGate('signedIn', customer, 'ASTROLOGER')).toBe('denied');
    expect(roleGate('signedIn', admin, 'ADMIN')).toBe('allow');
  });

  it('never shows studio or admin links to customers, even on those paths', () => {
    for (const p of ['/home', '/studio', '/admin/users']) {
      const n = navForArea(p, customer);
      expect(n.area).toBe('customer');
      expect(n.switches).toEqual([]);
      expect(n.items.some((i) => i.to.startsWith('/studio') || i.to.startsWith('/admin'))).toBe(false);
    }
  });

  it('gives role holders their area and switch links', () => {
    expect(areaOf('/studio/x')).toBe('studio');
    expect(areaOf('/administrator')).toBe('customer');
    const s = navForArea('/studio', astro);
    expect(s.area).toBe('studio');
    expect(s.switches.map((a) => a.key)).toEqual(['customer']);
    const h = navForArea('/home', astro);
    expect(h.switches.map((a) => a.key)).toEqual(['studio']);
    // ADMIN without CUSTOMER never gets the customer app.
    expect(navForArea('/home', admin).area).toBe('admin');
    expect(navForArea('/home', admin).switches).toEqual([]);
    expect(navForArea('/admin', admin).area).toBe('admin');
  });
});

describe('role combinations: one definition for nav, guards and landing', async () => {
  const { roleGate, landingFor, resolveNext, roleForPath } = await import('../auth/roles.js');
  const { navForArea } = await import('./nav.js');
  const CUSTOMER_PATHS = ['/home', '/astrologer', '/charts', '/charts/abc', '/book', '/sessions', '/sessions/9f1c-uuid', '/journey'];
  const cases = [
    { name: 'CUSTOMER', user: { roles: ['CUSTOMER'] }, landing: '/home', areas: ['customer'] },
    { name: 'ASTROLOGER', user: { roles: ['ASTROLOGER'] }, landing: '/studio', areas: ['studio'] },
    { name: 'ADMIN', user: { roles: ['ADMIN'] }, landing: '/admin', areas: ['admin'] },
    { name: 'ADMIN + ASTROLOGER', user: { roles: ['ASTROLOGER', 'ADMIN'] }, landing: '/admin', areas: ['studio', 'admin'] },
  ];

  it('every customer route, including dynamic session detail, needs CUSTOMER', () => {
    for (const p of CUSTOMER_PATHS) expect(roleForPath(p)).toBe('CUSTOMER');
    expect(roleForPath('/studio')).toBe('ASTROLOGER');
    expect(roleForPath('/admin?tab=x')).toBe('ADMIN');
  });

  for (const c of cases) {
    it(`${c.name}: landing, guards, nav and deep links agree`, () => {
      expect(landingFor(c.user)).toBe(c.landing);
      const canCustomer = c.user.roles.includes('CUSTOMER');
      for (const p of CUSTOMER_PATHS) {
        expect(roleGate('signedIn', c.user, roleForPath(p))).toBe(canCustomer ? 'allow' : 'denied');
        expect(resolveNext(c.user, p)).toBe(canCustomer ? p : c.landing);
      }
      expect(resolveNext(c.user, '/studio')).toBe(c.user.roles.includes('ASTROLOGER') ? '/studio' : c.landing);
      expect(resolveNext(c.user, '/admin')).toBe(c.user.roles.includes('ADMIN') ? '/admin' : c.landing);
      // Nav lists exactly the areas the guards allow, from any starting path.
      for (const p of ['/home', '/sessions/x', '/studio', '/admin']) {
        const n = navForArea(p, c.user);
        const shown = [n.area, ...n.switches.map((s) => s.key)].sort();
        expect(shown).toEqual([...c.areas].sort());
        expect(n.items.every((i) => roleGate('signedIn', c.user, roleForPath(i.to)) === 'allow')).toBe(true);
      }
    });
  }

  it('a deep link survives sign-in for the role that may open it', () => {
    expect(resolveNext({ roles: ['CUSTOMER'] }, '/sessions/abc?x=1')).toBe('/sessions/abc?x=1');
    expect(resolveNext({ roles: ['ADMIN', 'ASTROLOGER'] }, '/studio')).toBe('/studio');
    expect(resolveNext({ roles: [] }, '/sessions')).toBe('/home');
    expect(resolveNext(null, null)).toBe('/home');
  });
});
