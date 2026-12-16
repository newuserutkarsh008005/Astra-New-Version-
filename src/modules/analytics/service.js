// Admin analytics computed with SQL aggregates on the transactional tables (no warehouse, §14.1).
export function createAnalyticsService({ prisma }) {
  return {
    async overview({ from, to } = {}) {
      const range = from || to ? { createdAt: { ...(from && { gte: from }), ...(to && { lt: to }) } } : {};
      const [bookings, captured, refunds, reviews] = await Promise.all([
        prisma.booking.groupBy({ by: ['status'], where: range, _count: { _all: true } }),
        prisma.payment.aggregate({ where: { ...range, status: 'CAPTURED' }, _sum: { amountPaise: true }, _count: { _all: true } }),
        prisma.refund.groupBy({ by: ['status'], where: range, _sum: { amountPaise: true }, _count: { _all: true } }),
        prisma.review.aggregate({ where: { ...range, hiddenAt: null }, _avg: { rating: true }, _count: { _all: true } }),
      ]);
      const refunded = refunds.find((r) => r.status === 'PROCESSED')?._sum.amountPaise ?? 0;
      const gross = captured._sum.amountPaise ?? 0;
      return {
        currency: 'INR',
        bookingsByStatus: Object.fromEntries(bookings.map((b) => [b.status, b._count._all])),
        revenue: { capturedPayments: captured._count._all, grossPaise: gross, refundedPaise: refunded, netPaise: gross - refunded },
        refundsByStatus: Object.fromEntries(refunds.map((r) => [r.status, { count: r._count._all, amountPaise: r._sum.amountPaise ?? 0 }])),
        reviews: { count: reviews._count._all, averageRating: reviews._avg.rating },
      };
    },
  };
}
