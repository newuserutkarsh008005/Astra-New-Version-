// Reviews: one per COMPLETED booking by its customer; admin moderation is audited as AdminAction.
import { z } from 'zod';
import { conflict, notFound } from '../../core/errors/app-error.js';

export const reviewSchema = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(2000).optional() }).strict();
export const reportReviewSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
export const hideReviewSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
export const REVIEW_ACTIONS = Object.freeze({ REVIEW_HIDDEN: 'REVIEW_HIDDEN', REVIEW_UNHIDDEN: 'REVIEW_UNHIDDEN' });

const publicView = (r) => ({ id: r.id, rating: r.rating, comment: r.comment, createdAt: r.createdAt });

export function createReviewService({ prisma, now = Date.now }) {
  const at = () => new Date(now());
  return {
    async create(principal, bookingId, { rating, comment }) {
      const b = await prisma.booking.findFirst({ where: { id: bookingId, customerId: principal.userId } });
      if (!b) throw notFound('Booking not found');
      if (b.status !== 'COMPLETED') throw conflict('BOOKING_NOT_COMPLETED', 'Only completed bookings can be reviewed');
      try {
        return publicView(await prisma.review.create({ data: { bookingId, customerId: principal.userId, rating, comment: comment ?? null } }));
      } catch (err) {
        if (err?.code === 'P2002') throw conflict('REVIEW_EXISTS', 'This booking already has a review');
        throw err;
      }
    },
    async listPublic() {
      const where = { hiddenAt: null };
      const [items, agg] = await Promise.all([
        prisma.review.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 }),
        prisma.review.aggregate({ where, _avg: { rating: true }, _count: { _all: true } }),
      ]);
      const avg = agg._avg.rating;
      return { summary: { count: agg._count._all, averageRating: avg === null ? null : Math.round(avg * 100) / 100 }, items: items.map(publicView) };
    },
    async report(principal, reviewId, { reason }) {
      const r = await prisma.review.findFirst({ where: { id: reviewId, hiddenAt: null } });
      if (!r) throw notFound('Review not found');
      try {
        await prisma.reviewReport.create({ data: { reviewId, reporterId: principal.userId, reason } });
      } catch (err) {
        if (err?.code === 'P2002') throw conflict('REVIEW_ALREADY_REPORTED', 'You already reported this review');
        throw err;
      }
      return { reported: true };
    },
    async setHidden(principal, reviewId, hide, reason) {
      return prisma.$transaction(async (tx) => {
        const before = await tx.review.findUnique({ where: { id: reviewId } });
        if (!before) throw notFound('Review not found');
        if (Boolean(before.hiddenAt) === hide) throw conflict('REVIEW_STATE', hide ? 'Review is already hidden' : 'Review is not hidden');
        const after = await tx.review.update({
          where: { id: reviewId },
          data: hide ? { hiddenAt: at(), hiddenById: principal.userId, hiddenReason: reason } : { hiddenAt: null, hiddenById: null, hiddenReason: null },
        });
        await tx.reviewReport.updateMany({ where: { reviewId, resolvedAt: null }, data: { resolvedAt: at() } });
        await tx.adminAction.create({
          data: {
            actorId: principal.userId, action: hide ? REVIEW_ACTIONS.REVIEW_HIDDEN : REVIEW_ACTIONS.REVIEW_UNHIDDEN, targetType: 'REVIEW', targetId: reviewId,
            before: { hidden: Boolean(before.hiddenAt) }, after: { hidden: hide }, reason,
          },
        });
        return { id: after.id, hidden: hide };
      });
    },
    async listReported() {
      return prisma.review.findMany({
        where: { reports: { some: { resolvedAt: null } } },
        include: { reports: { where: { resolvedAt: null }, select: { reason: true, createdAt: true } } },
        orderBy: { createdAt: 'desc' }, take: 100,
      });
    },
  };
}
