// Availability module: versioned admin configuration (slot times, booking window, hold and refund
// rules, price) and slot blocks (D-17, D-18, R-SLOT). Owns the admin_configs and slot_blocks tables.
//
// This module never imports the bookings module (bookings depends on it, not the other way round).
// Whether a slot is taken by a booking is answered by an injected `occupancy(db, range)` function,
// wired in src/routes/index.js.
import { z } from 'zod';
import { AppError, conflict, notFound, validationError } from '../../core/errors/app-error.js';
import { parseOrThrow } from '../../core/http/validate.js';
import { withTransaction } from '../../database/prisma.js';
import { ADVISORY_LOCK, lockForTransaction } from '../../database/locks.js';
import { AUDIT_EVENTS, recordAudit } from '../auth/index.js';
import {
  addDays,
  dateRange,
  fromDateColumn,
  isIanaTimeZone,
  isRealDate,
  localDate,
  minutesOf,
  toDateColumn,
  zonedToUtc,
} from './time.js';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Values used for any field an admin has not set yet. The session price has no default: it is a
 * business decision and must be set explicitly before bookings open (CONFIG_MISSING until then).
 */
export const CONFIG_DEFAULTS = Object.freeze({
  timezone: 'Asia/Kolkata',
  slotTimes: [
    { start: '14:00', end: '15:00' },
    { start: '16:00', end: '17:00' },
    { start: '18:00', end: '19:00' },
  ],
  windowStartDays: 2,
  windowEndDays: 30,
  holdMinutes: 10,
  rescheduleMinHours: 24,
  refundPolicy: {
    tiers: [
      { minHours: 24, percent: 100 },
      { minHours: 2, percent: 50 },
      { minHours: 0, percent: 0 },
    ],
  },
  currency: 'INR',
  reminderOffsetMinutes: 60,
});

const slotSchema = z.object({ start: z.string().regex(HHMM), end: z.string().regex(HHMM) }).strict();
const tierSchema = z
  .object({ minHours: z.number().min(0).max(8760), percent: z.number().int().min(0).max(100) })
  .strict();

/** The complete configuration, checked after a patch is merged onto the current version. */
const fullConfigSchema = z
  .object({
    timezone: z.string().refine(isIanaTimeZone, 'must be an IANA time zone'),
    slotTimes: z.array(slotSchema).min(1).max(24),
    windowStartDays: z.number().int().min(0).max(365),
    windowEndDays: z.number().int().min(1).max(365),
    holdMinutes: z.number().int().min(1).max(60),
    rescheduleMinHours: z.number().int().min(0).max(720),
    refundPolicy: z.object({ tiers: z.array(tierSchema).min(1).max(10) }).strict(),
    sessionPricePaise: z.number().int().min(0).max(100_000_000),
    currency: z.string().regex(/^[A-Z]{3}$/),
    reminderOffsetMinutes: z.number().int().min(0).max(1440),
  })
  .strict()
  .superRefine((config, ctx) => {
    const slots = [...config.slotTimes].sort((a, b) => minutesOf(a.start) - minutesOf(b.start));
    slots.forEach((slot, i) => {
      if (minutesOf(slot.end) <= minutesOf(slot.start)) {
        ctx.addIssue({ code: 'custom', path: ['slotTimes'], message: 'every slot must end after it starts' });
      }
      if (i > 0 && minutesOf(slot.start) < minutesOf(slots[i - 1].end)) {
        ctx.addIssue({ code: 'custom', path: ['slotTimes'], message: 'slots must not overlap' });
      }
    });
    if (config.windowEndDays <= config.windowStartDays) {
      ctx.addIssue({ code: 'custom', path: ['windowEndDays'], message: 'must be after windowStartDays' });
    }
    const hours = config.refundPolicy.tiers.map((t) => t.minHours);
    if (new Set(hours).size !== hours.length) {
      ctx.addIssue({ code: 'custom', path: ['refundPolicy', 'tiers'], message: 'minHours must be distinct' });
    }
    if (!hours.includes(0)) {
      ctx.addIssue({ code: 'custom', path: ['refundPolicy', 'tiers'], message: 'a tier with minHours 0 is required' });
    }
  });

/** Admin request: any subset of the fields, plus a required reason. */
export const configPatchSchema = z
  .object({
    timezone: z.string().optional(),
    slotTimes: z.array(slotSchema).optional(),
    windowStartDays: z.number().optional(),
    windowEndDays: z.number().optional(),
    holdMinutes: z.number().optional(),
    rescheduleMinHours: z.number().optional(),
    refundPolicy: z.object({ tiers: z.array(tierSchema) }).strict().optional(),
    sessionPricePaise: z.number().optional(),
    currency: z.string().optional(),
    reminderOffsetMinutes: z.number().optional(),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

const dateString = z.string().refine(isRealDate, 'must be a date (YYYY-MM-DD)');

export const rangeQuerySchema = z.object({ from: dateString.optional(), to: dateString.optional() });

export const blockSchema = z
  .object({
    date: dateString,
    start: z.string().regex(HHMM, 'must be HH:MM').optional(),
    note: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const blockIdParams = z.object({ blockId: z.uuid() }).strict();

const CONFIG_FIELDS = [
  'timezone',
  'slotTimes',
  'windowStartDays',
  'windowEndDays',
  'holdMinutes',
  'rescheduleMinHours',
  'refundPolicy',
  'sessionPricePaise',
  'currency',
  'reminderOffsetMinutes',
];

/** The configuration fields only (no id, author or reason). */
function configValues(config) {
  return Object.fromEntries(CONFIG_FIELDS.map((key) => [key, config[key]]));
}

/** The only shape in which a configuration leaves the API. */
export function toConfigView(config) {
  return { version: config.version, ...configValues(config), createdAt: config.createdAt };
}

/** The latest configuration version, or null when none has been created. */
export async function currentConfig(db) {
  return db.adminConfig.findFirst({ orderBy: { version: 'desc' } });
}

/** The latest configuration; 503 CONFIG_MISSING until an admin has created one. */
export async function requireConfig(db) {
  const config = await currentConfig(db);
  if (!config) {
    throw new AppError({
      statusCode: 503,
      code: 'CONFIG_MISSING',
      message: 'Booking is not open yet: the schedule has not been configured',
    });
  }
  return config;
}

/** The configured slots on a local date, as UTC instants. */
export function slotsFor(config, date) {
  return [...config.slotTimes]
    .sort((a, b) => minutesOf(a.start) - minutesOf(b.start))
    .map(({ start, end }) => ({
      date,
      start,
      end,
      startsAt: zonedToUtc(date, start, config.timezone),
      endsAt: zonedToUtc(date, end, config.timezone),
    }));
}

/** The bookable local dates, inclusive (D-18: today + windowStartDays to today + windowEndDays). */
export function windowDates(config, at) {
  const today = localDate(at, config.timezone);
  return { today, from: addDays(today, config.windowStartDays), to: addDays(today, config.windowEndDays) };
}

/** The configured slot that starts exactly at `startsAt`, or null. */
export function findSlot(config, startsAt) {
  const date = localDate(startsAt, config.timezone);
  return slotsFor(config, date).find((slot) => slot.startsAt.getTime() === startsAt.getTime()) ?? null;
}

async function activeBlocks(db, fromDate, toDate) {
  return db.slotBlock.findMany({
    where: { removedAt: null, blockDate: { gte: toDateColumn(fromDate), lte: toDateColumn(toDate) } },
    orderBy: [{ blockDate: 'asc' }, { slotStart: 'asc' }],
  });
}

function isBlockedBy(blocks, slot) {
  return blocks.some(
    (b) => fromDateColumn(b.blockDate) === slot.date && (b.slotStart === null || b.slotStart === slot.start),
  );
}

const overlaps = (a, b) => a.startsAt < b.endsAt && b.startsAt < a.endsAt;

/**
 * Checks that `startsAt` is a configured, unblocked, unoccupied slot inside the booking window.
 * Call it inside a transaction that holds ADVISORY_LOCK.BOOKING_SCHEDULE.
 *
 * @returns {{ date: string, start: string, end: string, startsAt: Date, endsAt: Date }}
 */
export async function checkSlotTx(tx, { config, startsAt, at, occupancy, ignoreBookingId }) {
  const slot = findSlot(config, startsAt);
  if (!slot) throw validationError([{ path: 'startsAt', message: 'is not a configured slot start time' }]);

  const { from, to } = windowDates(config, at);
  if (slot.date < from || slot.date > to || slot.startsAt <= at) {
    throw new AppError({
      statusCode: 422,
      code: 'OUTSIDE_BOOKING_WINDOW',
      message: `Slots can be booked from ${from} to ${to} (${config.timezone})`,
      details: { from, to, timezone: config.timezone },
    });
  }

  const blocks = await activeBlocks(tx, slot.date, slot.date);
  const taken = await occupancy(tx, { from: slot.startsAt, to: slot.endsAt, at, ignoreBookingId });
  if (isBlockedBy(blocks, slot) || taken.some((range) => overlaps(range, slot))) {
    throw conflict('SLOT_UNAVAILABLE', 'The requested time slot is not available');
  }
  return slot;
}

function toBlockView(block) {
  return {
    id: block.id,
    date: fromDateColumn(block.blockDate),
    start: block.slotStart,
    note: block.note,
    createdById: block.createdById,
    createdAt: block.createdAt,
  };
}

/**
 * @param {object} deps
 * @param {any} deps.prisma
 * @param {(db: any, range: { from: Date, to: Date, at: Date, ignoreBookingId?: string }) =>
 *   Promise<Array<{ startsAt: Date, endsAt: Date }>>} deps.occupancy  booked or held time ranges
 * @param {() => number} [deps.now]
 */
export function createAvailabilityService({ prisma, occupancy, now = Date.now }) {
  if (typeof occupancy !== 'function') throw new TypeError('occupancy must be a function');

  /** Public slot list for a date range, clamped to the booking window. */
  async function listSlots(query) {
    const at = new Date(now());
    const range = parseOrThrow(rangeQuerySchema, query ?? {});
    const config = await requireConfig(prisma);
    const window = windowDates(config, at);
    const from = range.from && range.from > window.from ? range.from : window.from;
    const to = range.to && range.to < window.to ? range.to : window.to;
    const meta = { timezone: config.timezone, from, to, configVersion: config.version };
    if (from > to) return { slots: [], meta };

    const slots = dateRange(from, to).flatMap((date) => slotsFor(config, date)).filter((s) => s.startsAt > at);
    if (slots.length === 0) return { slots: [], meta };
    const blocks = await activeBlocks(prisma, from, to);
    const taken = await occupancy(prisma, { from: slots[0].startsAt, to: slots.at(-1).endsAt, at });
    return {
      slots: slots.map((slot) => ({
        date: slot.date,
        start: slot.start,
        end: slot.end,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        // Blocked and booked look the same to clients: who booked what is not public.
        available: !isBlockedBy(blocks, slot) && !taken.some((range) => overlaps(range, slot)),
      })),
      meta,
    };
  }

  async function getConfig() {
    return toConfigView(await requireConfig(prisma));
  }

  /** Creates the next configuration version from the current one plus `input` (ADMIN only). */
  async function updateConfig(actor, input, meta = {}) {
    const { reason, ...patch } = parseOrThrow(configPatchSchema, input);
    return withTransaction(prisma, async (tx) => {
      // Same lock as reservations: a booking never reads a configuration that is being replaced.
      await lockForTransaction(tx, ADVISORY_LOCK.BOOKING_SCHEDULE);
      const current = await currentConfig(tx);
      const before = current ? configValues(current) : null;
      const merged = parseOrThrow(fullConfigSchema, { ...CONFIG_DEFAULTS, ...(before ?? {}), ...patch });
      const created = await tx.adminConfig.create({
        data: { version: (current?.version ?? 0) + 1, ...merged, reason, createdById: actor.userId },
      });
      await tx.adminAction.create({
        data: {
          actorId: actor.userId,
          action: 'CONFIG_CHANGED',
          targetType: 'CONFIG',
          targetId: String(created.version),
          before,
          after: merged,
          reason,
        },
      });
      await recordAudit(tx, {
        event: AUDIT_EVENTS.CONFIG_CHANGED,
        userId: actor.userId,
        ip: meta.ip,
        userAgent: meta.userAgent,
        metadata: { version: created.version, fields: Object.keys(patch) },
      });
      return toConfigView(created);
    }, { timeoutMs: 10_000 });
  }

  async function listBlocks(query) {
    const range = parseOrThrow(rangeQuerySchema, query ?? {});
    const config = await requireConfig(prisma);
    const today = localDate(new Date(now()), config.timezone);
    const from = range.from ?? today;
    const to = range.to ?? addDays(from, 90);
    if (from > to) return [];
    return (await activeBlocks(prisma, from, to)).map(toBlockView);
  }

  /** Blocks a whole day or one slot (ASTROLOGER or ADMIN). Refused when a booking holds it. */
  async function createBlock(actor, input) {
    const body = parseOrThrow(blockSchema, input);
    return withTransaction(prisma, async (tx) => {
      await lockForTransaction(tx, ADVISORY_LOCK.BOOKING_SCHEDULE);
      const at = new Date(now());
      const config = await requireConfig(tx);
      if (body.date < localDate(at, config.timezone)) {
        throw validationError([{ path: 'date', message: 'must be today or later' }]);
      }
      const daySlots = slotsFor(config, body.date);
      let range;
      if (body.start) {
        const slot = daySlots.find((s) => s.start === body.start);
        if (!slot) throw validationError([{ path: 'start', message: 'is not a configured slot start time' }]);
        range = { from: slot.startsAt, to: slot.endsAt };
      } else {
        range = {
          from: zonedToUtc(body.date, '00:00', config.timezone),
          to: zonedToUtc(addDays(body.date, 1), '00:00', config.timezone),
        };
      }
      const taken = await occupancy(tx, { ...range, at });
      if (taken.length > 0) {
        throw conflict('SLOT_HAS_BOOKINGS', 'A booking holds this time; cancel or reschedule it before blocking');
      }
      const block = await tx.slotBlock.create({
        data: {
          blockDate: toDateColumn(body.date),
          slotStart: body.start ?? null,
          note: body.note ?? null,
          createdById: actor.userId,
        },
      });
      return toBlockView(block);
    }, { timeoutMs: 10_000 });
  }

  async function removeBlock(actor, blockId) {
    const { count } = await prisma.slotBlock.updateMany({
      where: { id: blockId, removedAt: null },
      data: { removedAt: new Date(now()), removedById: actor.userId },
    });
    if (count === 0) throw notFound('Block not found');
  }

  return { listSlots, getConfig, updateConfig, listBlocks, createBlock, removeBlock };
}
