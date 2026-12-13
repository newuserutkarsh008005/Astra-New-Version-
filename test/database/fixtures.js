// Fixtures for real-PostgreSQL integrity tests. Synthetic data only (no real personal data).
import { randomUUID } from 'node:crypto';
import { createPrisma } from '../../src/database/prisma.js';
import { TEST_DATABASE_URL } from '../helpers.js';

export const openPrisma = () => (TEST_DATABASE_URL ? createPrisma({ url: TEST_DATABASE_URL, poolMax: 10 }) : null);

/** Empties every application table (not the migration history). TRUNCATE skips row triggers. */
export async function resetDb(prisma) {
  const rows = await prisma.$queryRaw`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  const list = rows.map((r) => `"public"."${r.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}

export const DAY = 24 * 60 * 60 * 1000;
export const HOUR = 60 * 60 * 1000;
/** A fixed future instant so tests do not depend on the clock. */
export const BASE = new Date('2030-01-15T08:30:00Z'); // 14:00 IST

export const createUser = (prisma, data = {}) =>
  prisma.user.create({
    data: { googleSub: `sub-${randomUUID()}`, email: `user-${randomUUID()}@example.test`, ...data },
  });

export async function createConfig(prisma, version = 1) {
  return prisma.adminConfig.create({
    data: {
      version,
      slotTimes: [{ start: '14:00', end: '15:00' }, { start: '16:00', end: '17:00' }, { start: '18:00', end: '19:00' }],
      refundPolicy: { tiers: [{ minHours: 24, percent: 100 }, { minHours: 2, percent: 50 }, { minHours: 0, percent: 0 }] },
      sessionPricePaise: 150000,
    },
  });
}

export function bookingData(customerId, startsAt = BASE, overrides = {}) {
  return {
    customerId,
    startsAt,
    endsAt: new Date(startsAt.getTime() + HOUR),
    status: 'CONFIRMED',
    paymentMethod: 'RAZORPAY',
    pricePaise: 150000,
    configVersion: 1,
    ...overrides,
  };
}

export async function capturedPayment(prisma, { customerId, bookingId, amountPaise = 150000 }) {
  return prisma.payment.create({
    data: {
      purpose: 'BOOKING',
      bookingId,
      customerId,
      amountPaise,
      status: 'CAPTURED',
      razorpayOrderId: `order_${randomUUID()}`,
      razorpayPaymentId: `pay_${randomUUID()}`,
      capturedAt: new Date(),
    },
  });
}

/** Runs `fn` and returns the error it throws (fails the test if it does not throw). */
export async function caught(fn) {
  try {
    await fn();
  } catch (err) {
    return err;
  }
  throw new Error('expected the operation to fail');
}
