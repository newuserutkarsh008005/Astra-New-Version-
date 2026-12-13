// Customers module service: birth charts (R-CUS-1, BUSINESS-WORKFLOWS §2). Every query is scoped by
// the customer id taken from the verified principal; a chart owned by someone else is "not found".
// Birth details are personal data: nothing here logs a chart or puts its fields in an error.
import { z } from 'zod';
import { conflict, notFound, validationError } from '../../core/errors/app-error.js';
import { parseOrThrow } from '../../core/http/validate.js';
import { withTransaction } from '../../database/prisma.js';

/** Bookings in these states still lie ahead (or are running), so their chart cannot be deleted. */
const UPCOMING_BOOKING_STATUSES = ['PENDING_PAYMENT', 'CONFIRMED'];

function isIanaTimeZone(value) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function isRealDate(value) {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const fields = {
  label: z.string().trim().min(1).max(60),
  fullName: z.string().trim().min(1).max(120),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date as YYYY-MM-DD')
    .refine(isRealDate, 'must be a real calendar date')
    .refine((value) => value >= '1900-01-01', 'must be on or after 1900-01-01'),
  timeOfBirth: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be a 24-hour time as HH:MM')
    .nullable(),
  birthTimeUnknown: z.boolean(),
  placeText: z.string().trim().min(1).max(200),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  placeTimezone: z.string().trim().min(1).max(64).refine(isIanaTimeZone, 'must be an IANA time zone').nullable(),
};

export const createChartSchema = z
  .object({
    label: fields.label,
    fullName: fields.fullName,
    dateOfBirth: fields.dateOfBirth,
    timeOfBirth: fields.timeOfBirth.optional(),
    birthTimeUnknown: fields.birthTimeUnknown.optional(),
    placeText: fields.placeText,
    latitude: fields.latitude.optional(),
    longitude: fields.longitude.optional(),
    placeTimezone: fields.placeTimezone.optional(),
  })
  .strict();

export const updateChartSchema = z
  .object({
    label: fields.label.optional(),
    fullName: fields.fullName.optional(),
    dateOfBirth: fields.dateOfBirth.optional(),
    timeOfBirth: fields.timeOfBirth.optional(),
    birthTimeUnknown: fields.birthTimeUnknown.optional(),
    placeText: fields.placeText.optional(),
    latitude: fields.latitude.optional(),
    longitude: fields.longitude.optional(),
    placeTimezone: fields.placeTimezone.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'at least one field is required');

export const chartIdParams = z.object({ chartId: z.string().uuid('must be a chart id') });

// ── Conversions between the API shape and the columns ─────────────────────

const toDateColumn = (value) => new Date(`${value}T00:00:00Z`);
const toTimeColumn = (value) => (value == null ? null : new Date(`1970-01-01T${value}:00Z`));
const fromDateColumn = (date) => date.toISOString().slice(0, 10);
const fromTimeColumn = (date) => (date == null ? null : date.toISOString().slice(11, 16));
const fromDecimal = (value) => (value == null ? null : Number(value));

/** The only shape in which a chart leaves the API. */
export function toChartView(chart) {
  return {
    id: chart.id,
    label: chart.label,
    fullName: chart.fullName,
    dateOfBirth: fromDateColumn(chart.dateOfBirth),
    timeOfBirth: fromTimeColumn(chart.timeOfBirth),
    birthTimeUnknown: chart.birthTimeUnknown,
    placeText: chart.placeText,
    latitude: fromDecimal(chart.latitude),
    longitude: fromDecimal(chart.longitude),
    placeTimezone: chart.placeTimezone,
    createdAt: chart.createdAt,
    updatedAt: chart.updatedAt,
  };
}

/**
 * Checks the rules that span fields on the complete (merged) chart and returns the column values.
 * Errors name only the field, never its value.
 */
function finalise(chart, latestDate) {
  const issues = [];
  if (chart.dateOfBirth > latestDate) issues.push({ path: 'dateOfBirth', message: 'must not be in the future' });
  if (chart.birthTimeUnknown && chart.timeOfBirth != null) {
    issues.push({ path: 'timeOfBirth', message: 'must be empty when birthTimeUnknown is true' });
  }
  if (!chart.birthTimeUnknown && chart.timeOfBirth == null) {
    issues.push({ path: 'timeOfBirth', message: 'is required unless birthTimeUnknown is true' });
  }
  if ((chart.latitude == null) !== (chart.longitude == null)) {
    issues.push({ path: 'latitude', message: 'latitude and longitude must be given together' });
  }
  // Same 422 VALIDATION_ERROR shape as parseOrThrow, so clients handle one format.
  if (issues.length > 0) throw validationError(issues);
  return {
    label: chart.label,
    fullName: chart.fullName,
    dateOfBirth: toDateColumn(chart.dateOfBirth),
    timeOfBirth: toTimeColumn(chart.timeOfBirth),
    birthTimeUnknown: chart.birthTimeUnknown,
    placeText: chart.placeText,
    latitude: chart.latitude ?? null,
    longitude: chart.longitude ?? null,
    placeTimezone: chart.placeTimezone ?? null,
  };
}

/**
 * The latest birth date accepted (YYYY-MM-DD): tomorrow in UTC, so a customer east of UTC (such as
 * India) who records a birth from their own "today" is not rejected before UTC reaches that date.
 */
function latestBirthDate(now) {
  return new Date(now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const CHART_NOT_FOUND = 'Birth chart not found';

/** @param {{ prisma: any, now?: () => number }} deps */
export function createChartService({ prisma, now = Date.now }) {
  async function list(principal) {
    const charts = await prisma.birthChart.findMany({
      where: { customerId: principal.userId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return charts.map(toChartView);
  }

  async function get(principal, chartId) {
    const chart = await prisma.birthChart.findFirst({ where: { id: chartId, customerId: principal.userId } });
    if (!chart) throw notFound(CHART_NOT_FOUND);
    return toChartView(chart);
  }

  async function create(principal, input) {
    const parsed = parseOrThrow(createChartSchema, input);
    const birthTimeUnknown = parsed.birthTimeUnknown ?? false;
    const data = finalise(
      { ...parsed, birthTimeUnknown, timeOfBirth: parsed.timeOfBirth ?? null },
      latestBirthDate(now),
    );
    const chart = await prisma.birthChart.create({ data: { ...data, customerId: principal.userId } });
    return toChartView(chart);
  }

  async function update(principal, chartId, input) {
    const patch = parseOrThrow(updateChartSchema, input);
    const existing = await prisma.birthChart.findFirst({ where: { id: chartId, customerId: principal.userId } });
    if (!existing) throw notFound(CHART_NOT_FOUND);

    const current = toChartView(existing);
    // Marking the time unknown clears it; giving a time marks it known.
    if (patch.birthTimeUnknown === true && patch.timeOfBirth === undefined) patch.timeOfBirth = null;
    if (patch.timeOfBirth != null && patch.birthTimeUnknown === undefined) patch.birthTimeUnknown = false;
    const data = finalise({ ...current, ...patch }, latestBirthDate(now));

    // Scoped write: a chart deleted in between is reported as not found.
    const { count } = await prisma.birthChart.updateMany({
      where: { id: chartId, customerId: principal.userId },
      data,
    });
    if (count === 0) throw notFound(CHART_NOT_FOUND);
    return get(principal, chartId);
  }

  /**
   * Deletes a chart unless an upcoming booking uses it (BUSINESS-WORKFLOWS §2.2). Past bookings keep
   * their chart snapshot; their chartId becomes null through the foreign key's ON DELETE SET NULL.
   */
  async function remove(principal, chartId) {
    const at = new Date(now());
    await withTransaction(prisma, async (tx) => {
      // Lock the chart row so a booking reservation that takes FOR SHARE on the same chart (Phase 5)
      // cannot slip in between the upcoming-booking check and the delete.
      const locked = await tx.$queryRaw`
        SELECT "id" FROM "birth_charts"
        WHERE "id" = ${chartId}::uuid AND "customerId" = ${principal.userId}::uuid
        FOR UPDATE`;
      if (locked.length === 0) throw notFound(CHART_NOT_FOUND);

      const upcoming = await tx.booking.count({
        where: { chartId, status: { in: UPCOMING_BOOKING_STATUSES }, endsAt: { gt: at } },
      });
      if (upcoming > 0) {
        throw conflict('CHART_IN_USE', 'This chart is used by an upcoming booking and cannot be deleted');
      }
      await tx.birthChart.delete({ where: { id: chartId } });
    });
  }

  return { list, get, create, update, remove };
}
