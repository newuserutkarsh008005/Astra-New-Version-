/**
 * Customer navigation. An item is shown only once its route exists (no dead links).
 * Phase 2 flips `ready` on "Your Astrologer"; later phases add charts, bookings, consultations.
 */
export const NAV_ITEMS = [
  { to: '/home', label: 'Home', ready: true },
  { to: '/astrologer', label: 'Your Astrologer', ready: false },
];
export const visibleNav = (items = NAV_ITEMS) => items.filter((i) => i.ready);
