/** Booking status → customer-facing label and tone. Covers every status the backend defines. */
export const BOOKING_STATUS = {
  PENDING_PAYMENT: { label: 'Awaiting payment', tone: 'warn' },
  CONFIRMED: { label: 'Confirmed', tone: 'ok' },
  AWAITING_COMPLETION: { label: 'Wrapping up', tone: 'info' },
  COMPLETED: { label: 'Completed', tone: 'ok' },
  NO_SHOW_REPORTED: { label: 'Under review', tone: 'warn' },
  DISPUTED: { label: 'Under review', tone: 'warn' },
  NO_SHOW_CUSTOMER: { label: 'Missed', tone: 'muted' },
  NO_SHOW_ASTROLOGER: { label: 'Astrologer missed', tone: 'error' },
  EXPIRED: { label: 'Hold expired', tone: 'muted' },
  CANCELLED_BY_CUSTOMER: { label: 'Cancelled', tone: 'muted' },
  CANCELLED_BY_ASTROLOGER: { label: 'Cancelled by astrologer', tone: 'error' },
  CANCELLED_BY_ADMIN: { label: 'Cancelled', tone: 'muted' },
  ACTIVE: { label: 'Active', tone: 'ok' },
  INACTIVE: { label: 'Inactive', tone: 'muted' },
};

export const statusMeta = (s) => BOOKING_STATUS[s] ?? { label: String(s ?? 'Unknown').replace(/_/g, ' ').toLowerCase(), tone: 'muted' };
