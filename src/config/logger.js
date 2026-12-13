// Structured JSON logging (ARCHITECTURE.md §13.1). Secrets are redacted before anything is written.
import pino from 'pino';

// Paths follow pino's redact syntax. Wildcards cover one level of nesting; keep sensitive values
// out of deeper structures rather than relying on redaction alone.
export const REDACT_PATHS = Object.freeze([
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-razorpay-signature"]',
  'req.headers["x-maintenance-secret"]',
  'res.headers["set-cookie"]',
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'idToken',
  'secret',
  'apiKey',
  'authorization',
  '*.password',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.idToken',
  '*.secret',
  '*.apiKey',
  '*.authorization',
  '*.clientSecret',
  '*.keySecret',
  '*.webhookSecret',
  '*.serviceRoleKey',
  '*.databaseUrl',
  '*.recordingUrl',
  '*.transcript',
]);

/**
 * @param {{ level?: string, destination?: import('pino').DestinationStream }} [options]
 */
export function createLogger({ level = 'info', destination } = {}) {
  return pino(
    {
      level,
      base: { service: 'astra-backend' },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: [...REDACT_PATHS], censor: '[REDACTED]' },
      formatters: { level: (label) => ({ level: label }) },
    },
    destination,
  );
}
