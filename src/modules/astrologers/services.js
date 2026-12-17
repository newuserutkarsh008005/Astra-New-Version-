// Astrologer service catalogue (ADR 0016). The single owner-astrologer (ADR 0004) offers several
// named services, each with its own duration and price. A service is never hard-deleted: bookings
// keep a foreign key (RESTRICT) and a name/duration snapshot, so DELETE only deactivates it.
import { z } from 'zod';
import { forbidden, notFound } from '../../core/errors/app-error.js';
import { parseOrThrow } from '../../core/http/validate.js';

const name = z.string().trim().min(1).max(80);
const description = z.string().trim().max(1000).nullable();
const durationMinutes = z.number().int().min(15).max(480);
const pricePaise = z.number().int().positive().max(100_000_000);

export const createServiceSchema = z
  .object({ name, description: description.optional(), durationMinutes, pricePaise, active: z.boolean().optional() })
  .strict();

export const updateServiceSchema = z
  .object({
    name: name.optional(),
    description: description.optional(),
    durationMinutes: durationMinutes.optional(),
    pricePaise: pricePaise.optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

const idSchema = z.uuid();

export function toServiceView(s) {
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    durationMinutes: s.durationMinutes,
    pricePaise: s.pricePaise,
    currency: s.currency,
    active: s.active,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

/**
 * @param {object} deps
 * @param {any} deps.prisma
 * @param {readonly string[]} deps.astrologerEmails  the allow-list (at most one email, ADR 0004)
 */
export function createServiceCatalog({ prisma, astrologerEmails }) {
  const owner = astrologerEmails[0]?.toLowerCase() ?? null;

  function assertOwner(principal) {
    if (!owner || principal?.email?.toLowerCase() !== owner || !principal.roles?.includes('ASTROLOGER')) {
      throw forbidden('Only the astrologer can manage services');
    }
  }

  async function load(id) {
    const parsed = idSchema.safeParse(id);
    if (!parsed.success) throw notFound('Service not found');
    const service = await prisma.service.findUnique({ where: { id: parsed.data } });
    if (!service) throw notFound('Service not found');
    return service;
  }

  return {
    /** Public: active services, cheapest first. */
    async listActive() {
      const rows = await prisma.service.findMany({ where: { active: true }, orderBy: [{ pricePaise: 'asc' }, { name: 'asc' }] });
      return rows.map(toServiceView);
    },

    async listAll(principal) {
      assertOwner(principal);
      const rows = await prisma.service.findMany({ orderBy: [{ active: 'desc' }, { createdAt: 'asc' }] });
      return rows.map(toServiceView);
    },

    async create(principal, input) {
      assertOwner(principal);
      const body = parseOrThrow(createServiceSchema, input);
      return toServiceView(await prisma.service.create({ data: body }));
    },

    async update(principal, id, input) {
      assertOwner(principal);
      const body = parseOrThrow(updateServiceSchema, input);
      const current = await load(id);
      return toServiceView(await prisma.service.update({ where: { id: current.id }, data: body }));
    },

    /** Soft delete: hides the service from customers; existing bookings are unaffected. */
    async deactivate(principal, id) {
      assertOwner(principal);
      const current = await load(id);
      return toServiceView(await prisma.service.update({ where: { id: current.id }, data: { active: false } }));
    },
  };
}
