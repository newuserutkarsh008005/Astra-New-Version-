// Notifications: in-app + email from booking outbox events (ADR 0013).
// Reads outbox rows without changing their status (other consumers own dispatch); idempotent per
// NotificationDelivery.idempotencyKey. Emails carry no summary text or birth details.
import { notFound } from '../../core/errors/app-error.js';
import { renderEmail } from './email-template.js';

export const TEMPLATES = Object.freeze({
  'booking.confirmed': { title: 'Booking confirmed', body: 'Your consultation booking is confirmed.' },
  'booking.cancelled': { title: 'Booking cancelled', body: 'Your consultation booking was cancelled.' },
  'booking.rescheduled': { title: 'Booking rescheduled', body: 'Your consultation has a new time.' },
  'booking.reschedule_proposed': { title: 'New time proposed', body: 'The astrologer proposed a new time for your consultation.' },
});
export const MAX_EMAIL_ATTEMPTS = 5;
export const SCAN_WINDOW_MS = 7 * 24 * 3600 * 1000;
const BOOKING_EMAIL_FIELDS = Object.freeze({ id: true, startsAt: true, endsAt: true, proposedStartsAt: true, proposedEndsAt: true, serviceName: true, serviceDurationMinutes: true, pricePaise: true, currency: true });
const backoff = (attempts) => Math.min(60_000 * 2 ** attempts, 6 * 3600 * 1000);

export function createNotificationService({ prisma, mailer = null, now = Date.now, logger, batch = 50, appUrl = null }) {
  const at = () => new Date(now());

  async function fanOut() {
    const events = await prisma.outboxEvent.findMany({
      where: { aggregateType: 'BOOKING', eventType: { in: Object.keys(TEMPLATES) }, createdAt: { gte: new Date(now() - SCAN_WINDOW_MS) } },
      orderBy: { createdAt: 'asc' },
      take: 500,
    });
    if (!events.length) return 0;
    const done = new Set(
      (await prisma.notificationDelivery.findMany({ where: { eventId: { in: events.map((e) => e.id) }, channel: 'IN_APP' }, select: { eventId: true } })).map((d) => d.eventId),
    );
    let created = 0;
    for (const e of events.filter((ev) => !done.has(ev.id))) {
      const booking = await prisma.booking.findUnique({ where: { id: e.aggregateId }, select: { customerId: true } });
      if (!booking) continue;
      const t = TEMPLATES[e.eventType];
      const recipientId = booking.customerId;
      try {
        await prisma.$transaction(async (tx) => {
          await tx.notificationDelivery.create({
            data: { eventId: e.id, channel: 'IN_APP', recipientId, templateKey: e.eventType, idempotencyKey: `${e.id}:IN_APP:${recipientId}`, status: 'SENT', sentAt: at() },
          });
          await tx.notification.create({ data: { userId: recipientId, type: e.eventType, title: t.title, body: t.body, data: { bookingId: e.aggregateId } } });
          await tx.notificationDelivery.create({
            data: { eventId: e.id, channel: 'EMAIL', recipientId, templateKey: e.eventType, idempotencyKey: `${e.id}:EMAIL:${recipientId}`, nextAttemptAt: at() },
          });
        });
        created += 1;
      } catch (err) {
        if (err?.code !== 'P2002') throw err; // concurrent run already fanned this event out
      }
    }
    return created;
  }

  async function sendEmails() {
    if (!mailer) return { sent: 0, failed: 0, skipped: 'mailer not configured' };
    const due = await prisma.notificationDelivery.findMany({
      where: { channel: 'EMAIL', status: { in: ['PENDING', 'FAILED', 'DEFERRED_QUOTA'] }, attempts: { lt: MAX_EMAIL_ATTEMPTS }, nextAttemptAt: { lte: at() } },
      orderBy: { nextAttemptAt: 'asc' },
      take: batch,
    });
    let sent = 0;
    let failed = 0;
    for (const d of due) {
      // Claim: bump attempts guarded on the value read, and push nextAttemptAt out as a lease.
      const { count } = await prisma.notificationDelivery.updateMany({
        where: { id: d.id, attempts: d.attempts, status: d.status },
        data: { attempts: d.attempts + 1, nextAttemptAt: new Date(now() + backoff(d.attempts)) },
      });
      if (count !== 1) continue;
      const user = await prisma.user.findUnique({ where: { id: d.recipientId }, select: { email: true, displayName: true, timezone: true } });
      const event = await prisma.outboxEvent.findUnique({ where: { id: d.eventId }, select: { aggregateId: true } });
      const booking = event ? await prisma.booking.findUnique({ where: { id: event.aggregateId }, select: BOOKING_EMAIL_FIELDS }) : null;
      try {
        const msg = renderEmail(d.templateKey, { name: user?.displayName, timezone: user?.timezone }, booking, { appUrl });
        const out = await mailer.send({ to: user?.email, ...msg });
        await prisma.notificationDelivery.update({ where: { id: d.id }, data: { status: 'SENT', sentAt: at(), providerMessageId: out?.id ?? null, lastError: null } });
        sent += 1;
      } catch (err) {
        const status = err?.quota ? 'DEFERRED_QUOTA' : 'FAILED';
        await prisma.notificationDelivery.update({ where: { id: d.id }, data: { status, lastError: String(err?.message ?? 'send failed').slice(0, 300) } });
        logger?.warn({ deliveryId: d.id, status }, 'email delivery failed');
        failed += 1;
      }
    }
    return { sent, failed };
  }

  return {
    async runMaintenance() {
      const fannedOut = await fanOut();
      return { fannedOut, email: await sendEmails() };
    },
    async listMine(principal) {
      return prisma.notification.findMany({
        where: { userId: principal.userId }, orderBy: { createdAt: 'desc' }, take: 100,
        select: { id: true, type: true, title: true, body: true, data: true, readAt: true, createdAt: true },
      });
    },
    async markRead(principal, id) {
      const { count } = await prisma.notification.updateMany({ where: { id, userId: principal.userId, readAt: null }, data: { readAt: at() } });
      if (!count && !(await prisma.notification.findFirst({ where: { id, userId: principal.userId } }))) throw notFound('Notification not found');
      return { id, read: true };
    },
  };
}
