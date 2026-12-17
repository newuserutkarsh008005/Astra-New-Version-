import { AREA_DEFS, allowedAreas, areaFor } from '../auth/roles.js';

// Primary navigation. Only routes that exist and work are listed.
export const NAV_ITEMS = [
  { to: '/home', label: 'Home', short: 'Home', icon: 'home', ready: true },
  { to: '/astrologer', label: 'Your Astrologer', short: 'Astrologer', icon: 'user', ready: true },
  { to: '/charts', label: 'Birth Charts', short: 'Charts', icon: 'chart', ready: true },
  { to: '/book', label: 'Book a session', short: 'Book', icon: 'cal', ready: true },
  { to: '/sessions', label: 'Your sessions', short: 'Sessions', icon: 'video', ready: true },
  { to: '/journey', label: 'Your journey', short: 'Journey', icon: 'doc', ready: true },
];

export function visibleNav(items = NAV_ITEMS) {
  return items.filter((i) => i.ready);
}

// Astrologer studio and admin areas. Only role holders ever see these (see navForArea).
// `end` marks an area root so it is not highlighted on its sub-pages.
export const STUDIO_NAV = [
  { to: '/studio', label: 'Sessions', short: 'Sessions', icon: 'video', ready: true, end: true },
  { to: '/studio/availability', label: 'Availability', short: 'Availability', icon: 'cal', ready: true },
  { to: '/studio/services', label: 'Services', short: 'Services', icon: 'star', ready: true },
  { to: '/studio/profile', label: 'Public profile', short: 'Profile', icon: 'user', ready: true },
];
export const ADMIN_NAV = [
  { to: '/admin', label: 'Overview', short: 'Overview', icon: 'chart', ready: true, end: true },
  { to: '/admin/bookings', label: 'Bookings', short: 'Bookings', icon: 'cal', ready: true },
  { to: '/admin/users', label: 'Users', short: 'Users', icon: 'user', ready: true },
  { to: '/admin/reviews', label: 'Reported reviews', short: 'Reviews', icon: 'star', ready: true },
  { to: '/admin/settings', label: 'Booking settings', short: 'Settings', icon: 'edit', ready: true },
];

// Presentation for each area. Which role may enter it comes from auth/roles.js (AREA_DEFS), shared with the route guards.
const AREA_UI = {
  customer: { label: 'Customer app', icon: 'home', items: NAV_ITEMS },
  studio: { label: 'Astrologer studio', icon: 'video', items: STUDIO_NAV },
  admin: { label: 'Admin console', icon: 'info', items: ADMIN_NAV },
};
// Display order in the sidebar switcher.
const ORDER = ['customer', 'studio', 'admin'];

export function areaOf(pathname = '') {
  return areaFor(pathname).key;
}

/**
 * Nav for the current area plus links to the other areas this user may enter.
 * Only areas whose role the user holds are ever listed.
 */
export function navForArea(pathname, user) {
  const allowed = allowedAreas(user).map((a) => a.key).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const key = areaOf(pathname);
  // Off-limits path (the guard shows the denied screen): show the user's own landing area's nav instead.
  const current = allowed.includes(key) ? key : allowedAreas(user)[0]?.key || null;
  const switches = allowed
    .filter((k) => k !== current)
    .map((k) => ({ key: k, to: AREA_DEFS.find((a) => a.key === k).to, label: AREA_UI[k].label, icon: AREA_UI[k].icon }));
  return { area: current || key, items: current ? visibleNav(AREA_UI[current].items) : [], switches };
}
