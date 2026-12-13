// Astrologers module: the single owner-astrologer's public profile (ADR 0004, R-AST-1). There is no
// onboarding or verification flow: the astrologer is whoever ASTROLOGER_EMAILS names. Specialisations
// live in the bio until a structured list is needed (recorded in PHASE-4-COMPLETION.md).
import { z } from 'zod';
import { notFound } from '../../core/errors/app-error.js';
import { parseOrThrow } from '../../core/http/validate.js';

const language = z.string().trim().min(2).max(40);

export const profileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80),
    bio: z.string().trim().max(2000).nullable().optional(),
    languages: z
      .array(language)
      .min(1)
      .max(10)
      .refine((list) => new Set(list.map((l) => l.toLowerCase())).size === list.length, {
        message: 'Languages must be unique',
      }),
  })
  .strict();

/** What anyone may see. No user id, email or internal ids. */
export function toPublicProfile(profile) {
  return {
    displayName: profile.displayName,
    bio: profile.bio,
    languages: profile.languages,
    updatedAt: profile.updatedAt,
  };
}

/**
 * @param {object} deps
 * @param {any} deps.prisma
 * @param {readonly string[]} deps.astrologerEmails  the allow-list (at most one email, ADR 0004)
 */
export function createAstrologerService({ prisma, astrologerEmails }) {
  const emails = astrologerEmails.map((e) => e.toLowerCase());

  return {
    async getPublic() {
      if (emails.length === 0) throw notFound('Astrologer profile not found');
      const profile = await prisma.astrologerProfile.findFirst({
        where: { user: { email: { in: emails }, status: 'ACTIVE' } },
      });
      if (!profile) throw notFound('Astrologer profile not found');
      return toPublicProfile(profile);
    },

    async getOwn(principal) {
      const profile = await prisma.astrologerProfile.findUnique({ where: { userId: principal.userId } });
      if (!profile) throw notFound('Astrologer profile not found');
      return toPublicProfile(profile);
    },

    async upsertOwn(principal, body) {
      const input = parseOrThrow(profileSchema, body ?? {});
      const data = { displayName: input.displayName, bio: input.bio ?? null, languages: input.languages };
      const profile = await prisma.astrologerProfile.upsert({
        where: { userId: principal.userId },
        create: { userId: principal.userId, ...data },
        update: data,
      });
      return toPublicProfile(profile);
    },
  };
}
