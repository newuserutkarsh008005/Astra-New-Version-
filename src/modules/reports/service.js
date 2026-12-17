// Reports: astrologer-reviewed report lifecycle DRAFT -> APPROVED -> RELEASED (ARCHITECTURE.md Phase 9).
// PDF upload happens outside any transaction; signed URLs are never logged.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { badRequest, conflict, forbidden, notFound, serviceUnavailable } from '../../core/errors/app-error.js';
import { AUDIT_EVENTS, recordAudit } from '../auth/index.js';
import { renderPdf } from './pdf.js';

export const reportContentSchema = z
  .object({
    summary: z.string().trim().min(1).max(20000),
    recommendations: z.string().trim().max(20000).default(''),
  })
  .strict();

const view = (r) => ({
  id: r.id, consultationId: r.consultationId, version: r.version, status: r.status, content: r.content,
  hasPdf: Boolean(r.pdfObjectId), hasAttachment: Boolean(r.attachmentObjectId), approvedAt: r.approvedAt, releasedAt: r.releasedAt, createdAt: r.createdAt,
});

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export function createReportService({ prisma, storage = null, now = Date.now, logger, ownerEmail = null }) {
  const at = () => new Date(now());

  function requireOwner(principal) {
    if (!ownerEmail || !principal.roles?.includes('ASTROLOGER') || principal.email !== ownerEmail) {
      throw forbidden('Only the owner astrologer can upload report files');
    }
  }

  async function consultationFor(principal, consultationId) {
    const c = await prisma.consultation.findUnique({ where: { id: consultationId }, include: { booking: { select: { customerId: true } } } });
    if (!c) throw notFound('Consultation not found');
    if (principal.roles.includes('CUSTOMER') && !principal.roles.includes('ASTROLOGER') && !principal.roles.includes('ADMIN') && c.booking.customerId !== principal.userId) {
      throw notFound('Consultation not found');
    }
    return c;
  }
  const isStaff = (p) => p.roles.includes('ASTROLOGER') || p.roles.includes('ADMIN');

  async function loadReport(id) {
    const r = await prisma.report.findUnique({ where: { id } });
    if (!r) throw notFound('Report not found');
    return r;
  }

  async function transition(id, from, data) {
    const { count } = await prisma.report.updateMany({ where: { id, status: from }, data });
    if (count !== 1) throw conflict('REPORT_STATE', `Report is not ${from}`);
    return view(await loadReport(id));
  }

  return {
    async createDraft(principal, consultationId) {
      await consultationFor(principal, consultationId);
      const summary = await prisma.consultationSummary.findFirst({
        where: { consultationId, customerDeletedAt: null }, orderBy: { createdAt: 'desc' },
      });
      const content = { summary: summary?.summaryText ?? '', recommendations: '' };
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const max = await prisma.report.aggregate({ where: { consultationId }, _max: { version: true } });
        try {
          return view(await prisma.report.create({ data: { consultationId, version: (max._max.version ?? 0) + 1, content } }));
        } catch (err) {
          if (err?.code !== 'P2002' || attempt === 2) throw err;
        }
      }
      throw conflict('REPORT_VERSION', 'Could not allocate a report version');
    },

    async updateDraft(_principal, id, content) {
      return transition(id, 'DRAFT', { content });
    },

    async approve(principal, id) {
      return transition(id, 'DRAFT', { status: 'APPROVED', approvedById: principal.userId, approvedAt: at() });
    },

    async release(_principal, id) {
      if (!storage) throw serviceUnavailable('Report storage is not configured');
      const r = await loadReport(id);
      if (r.status !== 'APPROVED') throw conflict('REPORT_STATE', 'Report is not APPROVED');
      const pdf = renderPdf({
        title: `Consultation report v${r.version}`,
        sections: [
          { heading: 'Summary', body: r.content.summary ?? '' },
          { heading: 'Recommendations', body: r.content.recommendations || '-' },
        ],
      });
      const key = `reports/${r.consultationId}/${r.id}-v${r.version}.pdf`;
      await storage.upload({ key, body: pdf, contentType: 'application/pdf' }); // outside any transaction
      const checksumSha256 = createHash('sha256').update(pdf).digest('hex');
      const customerId = (await prisma.consultation.findUnique({ where: { id: r.consultationId }, select: { booking: { select: { customerId: true } } } })).booking.customerId;
      await prisma.$transaction(async (tx) => {
        const obj = await tx.storedObject.upsert({
          where: { bucket_objectKey: { bucket: storage.bucket, objectKey: key } },
          create: { bucket: storage.bucket, objectKey: key, purpose: 'REPORT_PDF', mimeType: 'application/pdf', sizeBytes: pdf.length, checksumSha256, ownerId: customerId, uploadStatus: 'UPLOADED' },
          update: { sizeBytes: pdf.length, checksumSha256, uploadStatus: 'UPLOADED' },
        });
        // Guarded on the attachment seen at read time: a concurrent re-upload makes this a 409, never a mismatched pair.
        const { count } = await tx.report.updateMany({
          where: { id, status: 'APPROVED', attachmentObjectId: r.attachmentObjectId },
          data: { status: 'RELEASED', releasedAt: at(), pdfObjectId: obj.id },
        });
        if (count !== 1) throw conflict('REPORT_STATE', 'Report changed while releasing; retry');
        if (r.attachmentObjectId) {
          const att = await tx.storedObject.updateMany({ where: { id: r.attachmentObjectId, uploadStatus: 'UPLOADED' }, data: { ownerId: customerId } });
          if (att.count !== 1) throw conflict('REPORT_ATTACHMENT', 'Uploaded file is not available');
        }
      });
      logger?.info({ reportId: id }, 'report released');
      return view(await loadReport(id));
    },

    /** Owner astrologer attaches a PDF to a DRAFT/APPROVED report; replaces any previous attachment. */
    async uploadAttachment(principal, id, body, contentType) {
      requireOwner(principal);
      if (!storage) throw serviceUnavailable('Report storage is not configured');
      if (!/^application\/pdf\b/i.test(contentType ?? '')) throw badRequest('Content-Type must be application/pdf');
      if (!Buffer.isBuffer(body) || body.length === 0) throw badRequest('PDF body is required');
      if (body.length > MAX_ATTACHMENT_BYTES) throw badRequest('PDF exceeds the size limit');
      if (body.subarray(0, 5).toString('latin1') !== '%PDF-') throw badRequest('File is not a PDF');
      const r = await loadReport(id);
      if (r.status === 'RELEASED') throw conflict('REPORT_STATE', 'Report is already RELEASED');
      const checksumSha256 = createHash('sha256').update(body).digest('hex');
      const key = `reports/${r.consultationId}/${r.id}-attachment-${checksumSha256.slice(0, 16)}.pdf`;
      await storage.upload({ key, body, contentType: 'application/pdf' }); // outside any transaction
      await prisma.$transaction(async (tx) => {
        const obj = await tx.storedObject.upsert({
          where: { bucket_objectKey: { bucket: storage.bucket, objectKey: key } },
          create: { bucket: storage.bucket, objectKey: key, purpose: 'REPORT_PDF', mimeType: 'application/pdf', sizeBytes: body.length, checksumSha256, ownerId: principal.userId, uploadStatus: 'UPLOADED' },
          update: { sizeBytes: body.length, checksumSha256, uploadStatus: 'UPLOADED', deletedAt: null },
        });
        if (obj.id === r.attachmentObjectId) return;
        const { count } = await tx.report.updateMany({ where: { id, status: { in: ['DRAFT', 'APPROVED'] } }, data: { attachmentObjectId: obj.id } });
        if (count !== 1) throw conflict('REPORT_STATE', 'Report is already RELEASED');
        if (r.attachmentObjectId) {
          await tx.storedObject.update({ where: { id: r.attachmentObjectId }, data: { uploadStatus: 'DELETED', deletedAt: at() } });
        }
      });
      logger?.info({ reportId: id }, 'report attachment uploaded');
      return view(await loadReport(id));
    },

    async list(principal, consultationId) {
      await consultationFor(principal, consultationId);
      const where = isStaff(principal) ? { consultationId } : { consultationId, status: 'RELEASED' };
      return (await prisma.report.findMany({ where, orderBy: { version: 'desc' } })).map(view);
    },

    async download(principal, id, info = {}) {
      const r = await loadReport(id);
      await consultationFor(principal, r.consultationId);
      if (!isStaff(principal) && r.status !== 'RELEASED') throw notFound('Report not found');
      if (!r.pdfObjectId) throw notFound('Report PDF not available');
      if (!storage) throw serviceUnavailable('Report storage is not configured');
      const obj = await prisma.storedObject.findUnique({ where: { id: r.pdfObjectId } });
      const url = await storage.signedUrl({ key: obj.objectKey, expiresInSeconds: 300 });
      await prisma.documentAccessLog.create({ data: { objectId: obj.id, userId: principal.userId, action: 'DOWNLOAD', ip: info.ip ?? null } });
      let attachmentUrl = null;
      if (r.attachmentObjectId) {
        const att = await prisma.storedObject.findUnique({ where: { id: r.attachmentObjectId } });
        attachmentUrl = await storage.signedUrl({ key: att.objectKey, expiresInSeconds: 300 });
        await prisma.documentAccessLog.create({ data: { objectId: att.id, userId: principal.userId, action: 'DOWNLOAD', ip: info.ip ?? null } });
      }
      if (principal.roles.includes('ADMIN')) {
        await recordAudit(prisma, { event: AUDIT_EVENTS.ADMIN_CONSULTATION_ACCESS, userId: principal.userId, ...info, metadata: { reportId: id } });
      }
      return { url, attachmentUrl, expiresInSeconds: 300 };
    },
  };
}
