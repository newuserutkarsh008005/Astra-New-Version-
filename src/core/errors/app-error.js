// Operational errors carry an HTTP status and a stable machine-readable code (docs/api/CONVENTIONS.md).
export class AppError extends Error {
  /**
   * @param {object} params
   * @param {number} params.statusCode
   * @param {string} params.code  UPPER_SNAKE_CASE, stable across releases
   * @param {string} params.message  safe to show to clients
   * @param {unknown} [params.details]  safe to show to clients (e.g. field errors)
   * @param {Error} [params.cause]
   */
  constructor({ statusCode, code, message, details, cause }) {
    super(message, cause ? { cause } : undefined);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
  }
}

export const badRequest = (message, details) =>
  new AppError({ statusCode: 400, code: 'BAD_REQUEST', message, details });
export const validationError = (details) =>
  new AppError({ statusCode: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details });
export const unauthorized = (message = 'Authentication required') =>
  new AppError({ statusCode: 401, code: 'UNAUTHORIZED', message });
export const forbidden = (message = 'You do not have access to this resource') =>
  new AppError({ statusCode: 403, code: 'FORBIDDEN', message });
export const notFound = (message = 'Resource not found') =>
  new AppError({ statusCode: 404, code: 'NOT_FOUND', message });
export const conflict = (code, message, details) => new AppError({ statusCode: 409, code, message, details });
export const serviceUnavailable = (message = 'Service temporarily unavailable') =>
  new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message });
