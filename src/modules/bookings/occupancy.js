// Which time ranges are taken, as seen by availability (injected into the availability module so
// it never imports bookings). Mirrors the `booking_no_overlap` exclusion constraint, except that it
// already ignores stale rows: a hold past its expiry, and a booking whose astrologer proposal has
// expired (both are swept under the schedule lock before any write, see sweepTx in service.js).

export const INACTIVE_STATUSES = Object.freeze([
  'EXPIRED',
  'CANCELLED_BY_CUSTOMER',
  'CANCELLED_BY_ASTROLOGER',
  'CANCELLED_BY_ADMIN',
]);

const overlaps = (start, end, from, to) => start < to && end > from;

/**
 * @param {any} db  Prisma client or transaction client
 * @param {{ from: Date, to: Date, at: Date, ignoreBookingId?: string }} range
 * @returns {Promise<Array<{ startsAt: Date, endsAt: Date }>>}
 */
export async function occupancy(db, { from, to, at, ignoreBookingId }) {
  const rows = await db.booking.findMany({
    where: {
      ...(ignoreBookingId ? { id: { not: ignoreBookingId } } : {}),
      status: { notIn: INACTIVE_STATUSES },
      OR: [
        { startsAt: { lt: to }, endsAt: { gt: from } },
        { proposedStartsAt: { lt: to }, proposedEndsAt: { gt: from } },
      ],
    },
    select: {
      startsAt: true,
      endsAt: true,
      status: true,
      holdExpiresAt: true,
      proposedStartsAt: true,
      proposedEndsAt: true,
      proposalExpiresAt: true,
    },
  });

  const taken = [];
  for (const row of rows) {
    if (row.status === 'PENDING_PAYMENT' && row.holdExpiresAt && row.holdExpiresAt <= at) continue;
    const proposalOpen = row.proposalExpiresAt ? row.proposalExpiresAt > at : false;
    // An expired proposal cancels the booking (D-21), so neither range is taken any more.
    if (row.proposalExpiresAt && !proposalOpen) continue;
    if (overlaps(row.startsAt, row.endsAt, from, to)) taken.push({ startsAt: row.startsAt, endsAt: row.endsAt });
    if (proposalOpen && overlaps(row.proposedStartsAt, row.proposedEndsAt, from, to)) {
      taken.push({ startsAt: row.proposedStartsAt, endsAt: row.proposedEndsAt });
    }
  }
  return taken;
}
