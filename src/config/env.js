// Environment configuration: the only place that reads process.env (ARCHITECTURE.md §14, CLAUDE.md).
// Validates at startup and fails fast. Error messages name the offending keys, never their values.
import { z } from 'zod';

// Treat empty strings ("KEY=") as unset so optional keys can sit blank in .env.
const blankToUndefined = (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const optional = (schema) => z.preprocess(blankToUndefined, schema.optional());
const required = (schema) => z.preprocess(blankToUndefined, schema);

const postgresUrl = z
  .string()
  .refine((v) => /^postgres(ql)?:\/\//.test(v), { message: 'must be a postgres:// or postgresql:// URL' });

const httpUrl = z.string().refine((v) => /^https?:\/\/[^\s]+$/.test(v), { message: 'must be an http(s) URL' });

const csv = (itemSchema) =>
  z.preprocess(
    (v) =>
      typeof v === 'string'
        ? v
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : v,
    z.array(itemSchema),
  );

const emailList = optional(csv(z.email({ message: 'must be a comma-separated list of emails' }))).transform(
  (list) => (list ?? []).map((e) => e.toLowerCase()),
);

const secret = (min) => z.string().min(min, { message: `must be at least ${min} characters` });

const base64Key32 = z.string().refine(
  (v) => {
    try {
      return Buffer.from(v, 'base64').length === 32;
    } catch {
      return false;
    }
  },
  { message: 'must be a base64-encoded 32-byte key' },
);

// Keys for later phases are validated for format when present and become required when their phase
// lands (see docs/architecture/MODULES.md). Phase 3 made the token secrets required everywhere.
const schema = z.object({
  NODE_ENV: z.preprocess(blankToUndefined, z.enum(['development', 'test', 'production']).default('development')),
  PORT: z.preprocess(blankToUndefined, z.coerce.number().int().min(0).max(65535).default(3000)),
  LOG_LEVEL: z.preprocess(
    blankToUndefined,
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  ),
  // Number of reverse-proxy hops in front of the app (Render: 1). Never "true": that trusts spoofed X-Forwarded-For.
  TRUST_PROXY: optional(z.coerce.number().int().min(0).max(5)),
  APP_BASE_URL: optional(httpUrl),
  FRONTEND_ORIGIN: required(csv(httpUrl).pipe(z.array(httpUrl).min(1, { message: 'needs at least one origin' }))),
  DATABASE_URL: required(postgresUrl),
  DIRECT_URL: optional(postgresUrl),
  DB_POOL_MAX: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(20).default(5)),

  // Phase 3 (auth, ADR 0008). Google keys are optional outside production: without them the
  // Google sign-in endpoints answer 503 AUTH_NOT_CONFIGURED.
  JWT_ACCESS_SECRET: required(secret(32)),
  JWT_REFRESH_SECRET: required(secret(32)),
  TOKEN_ENCRYPTION_KEY: required(base64Key32),
  ADMIN_EMAILS: emailList,
  ASTROLOGER_EMAILS: emailList,
  GOOGLE_CLIENT_ID: optional(z.string()),
  GOOGLE_CLIENT_SECRET: optional(z.string()),
  GOOGLE_OAUTH_REDIRECT_URI: optional(httpUrl),
  // Owner Calendar connect (frontend page /studio/calendar/callback). Optional: without it the connect endpoints return 503.
  GOOGLE_CALENDAR_REDIRECT_URI: optional(httpUrl),

  // Phase 6 (payments). Test-mode keys only until live KYC.
  RAZORPAY_KEY_ID: optional(z.string()),
  RAZORPAY_KEY_SECRET: optional(z.string()),
  RAZORPAY_WEBHOOK_SECRET: optional(z.string()),

  // Phase 8 (AI) and storage
  GEMINI_API_KEY: optional(z.string()),
  GEMINI_MODEL: z.preprocess(blankToUndefined, z.string().default('gemini-2.5-flash')),
  SUPABASE_URL: optional(httpUrl),
  SUPABASE_SERVICE_ROLE_KEY: optional(z.string()),

  // Operations
  MAINTENANCE_CRON_SECRET: optional(secret(32)),
  SENTRY_DSN: optional(httpUrl),

  // Email (ADR 0017): Brevo transactional API. Unset = email deliveries are skipped.
  EMAIL_PROVIDER: optional(z.enum(['brevo'])),
  EMAIL_API_KEY: optional(z.string()),
  EMAIL_FROM: optional(z.email()),
});

export class EnvValidationError extends Error {
  constructor(issues) {
    const lines = issues.map((i) => `  - ${i.key}: ${i.message}`);
    super(`Invalid environment configuration:\n${lines.join('\n')}`);
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

/**
 * Parse and validate configuration from an env-like object.
 * @param {Record<string, string | undefined>} source
 * @returns {Readonly<object>} frozen config
 * @throws {EnvValidationError} listing keys and reasons, never values
 */
export function loadConfig(source = process.env) {
  const result = schema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => ({
      key: String(issue.path[0] ?? '(root)'),
      message: issue.code === 'invalid_type' && issue.input === undefined ? 'is required' : issue.message,
    }));
    throw new EnvValidationError(issues);
  }

  const env = result.data;
  const isProduction = env.NODE_ENV === 'production';

  // Cross-field and production-only rules (names only in messages, never values).
  const issues = [];
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    issues.push({ key: 'JWT_REFRESH_SECRET', message: 'must differ from JWT_ACCESS_SECRET' });
  }
  if (env.ASTROLOGER_EMAILS.length > 1) {
    issues.push({ key: 'ASTROLOGER_EMAILS', message: 'may list at most one email (one astrologer, R-AST-1)' });
  }
  if (env.EMAIL_PROVIDER) {
    for (const key of ['EMAIL_API_KEY', 'EMAIL_FROM']) {
      if (!env[key]) issues.push({ key, message: 'is required when EMAIL_PROVIDER is set' });
    }
  }
  if (isProduction) {
    for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_OAUTH_REDIRECT_URI']) {
      if (!env[key]) issues.push({ key, message: 'is required in production' });
    }
    if (env.ADMIN_EMAILS.length === 0) issues.push({ key: 'ADMIN_EMAILS', message: 'is required in production' });
    // Phase 5: the external cron (ADR 0002) needs the maintenance trigger.
    if (!env.MAINTENANCE_CRON_SECRET) issues.push({ key: 'MAINTENANCE_CRON_SECRET', message: 'is required in production' });
    // Phase 6: payments cannot run without Razorpay credentials and the webhook secret.
    for (const key of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']) {
      if (!env[key]) issues.push({ key, message: 'is required in production' });
    }
  }
  if (issues.length > 0) throw new EnvValidationError(issues);

  return Object.freeze({
    nodeEnv: env.NODE_ENV,
    isProduction,
    isTest: env.NODE_ENV === 'test',
    port: env.PORT,
    logLevel: env.LOG_LEVEL,
    trustProxy: env.TRUST_PROXY ?? (isProduction ? 1 : 0),
    appBaseUrl: env.APP_BASE_URL,
    corsOrigins: Object.freeze([...env.FRONTEND_ORIGIN]),
    database: Object.freeze({ url: env.DATABASE_URL, directUrl: env.DIRECT_URL, poolMax: env.DB_POOL_MAX }),
    auth: Object.freeze({
      jwtAccessSecret: env.JWT_ACCESS_SECRET,
      jwtRefreshSecret: env.JWT_REFRESH_SECRET,
      tokenEncryptionKey: env.TOKEN_ENCRYPTION_KEY,
      googleConfigured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_OAUTH_REDIRECT_URI),
      adminEmails: Object.freeze(env.ADMIN_EMAILS),
      astrologerEmails: Object.freeze(env.ASTROLOGER_EMAILS),
      google: Object.freeze({
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        redirectUri: env.GOOGLE_OAUTH_REDIRECT_URI,
        calendarRedirectUri: env.GOOGLE_CALENDAR_REDIRECT_URI,
      }),
    }),
    razorpay: Object.freeze({
      keyId: env.RAZORPAY_KEY_ID,
      keySecret: env.RAZORPAY_KEY_SECRET,
      webhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
      configured: Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET),
    }),
    gemini: Object.freeze({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL }),
    supabase: Object.freeze({ url: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY }),
    maintenanceCronSecret: env.MAINTENANCE_CRON_SECRET,
    sentryDsn: env.SENTRY_DSN,
    email: Object.freeze({
      provider: env.EMAIL_PROVIDER,
      apiKey: env.EMAIL_API_KEY,
      from: env.EMAIL_FROM,
      configured: Boolean(env.EMAIL_PROVIDER && env.EMAIL_API_KEY && env.EMAIL_FROM),
    }),
  });
}
