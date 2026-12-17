/** Query keys. One place, so invalidation after a mutation always targets the right cache entries. */
export const qk = {
  me: ['me'],
  astrologer: ['astrologer'],
  reviews: ['reviews'],
  availabilityConfig: ['availability', 'config'],
  slots: (from, to) => ['availability', 'slots', from, to],
  charts: ['charts'],
  chart: (id) => ['charts', id],
  bookings: ['bookings'],
  booking: (id) => ['bookings', id],
  consultations: ['consultations'],
  consultation: (id) => ['consultations', id],
  notifications: ['notifications'],
  sessions: ['sessions'],
};
