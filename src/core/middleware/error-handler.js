import { AppError } from '../errors/app-error.js';
import { errorBody } from '../http/response.js';
import { describeDbError, toDomainError } from '../../database/errors.js';

export function notFoundHandler() {
  return function notFoundMiddleware(req, res) {
    res.status(404).json(
      errorBody({ code: 'ROUTE_NOT_FOUND', message: `No route for ${req.method} ${req.path}`, requestId: req.id }),
    );
  };
}

// Maps body-parser failures to client errors instead of 500s.
function fromBodyParser(err) {
  if (err?.type === 'entity.parse.failed') {
    return new AppError({ statusCode: 400, code: 'INVALID_JSON', message: 'Request body is not valid JSON' });
  }
  if (err?.type === 'entity.too.large') {
    return new AppError({ statusCode: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' });
  }
  if (err?.type === 'encoding.unsupported' || err?.type === 'charset.unsupported') {
    return new AppError({ statusCode: 415, code: 'UNSUPPORTED_ENCODING', message: 'Unsupported request encoding' });
  }
  return null;
}

/**
 * What may be logged for an error. Database errors (and errors caused by one) are reduced to their
 * SQLSTATE, Prisma code and constraint name: their message and `meta` can hold row values, which
 * are personal data (ADR 0007). Other errors keep pino's standard serialisation.
 */
function loggable(err) {
  const db = describeDbError(err);
  if (db) return { db };
  const causeDb = describeDbError(err?.cause);
  if (causeDb) return { err: { type: err.name, code: err.code, message: err.message, stack: err.stack }, db: causeDb };
  return { err };
}

/**
 * Last middleware. Operational errors return their own status and code. Anything else becomes a
 * generic 500: internal messages and stack traces never reach the client.
 */
export function errorHandler({ logger }) {
  // Express identifies error middleware by its four parameters.
  // eslint-disable-next-line no-unused-vars
  return function errorMiddleware(err, req, res, next) {
    // A database error no service mapped still gets its generic domain error (409/503), not a 500.
    const known = err instanceof AppError ? err : (fromBodyParser(err) ?? toDomainError(err));
    const log = req.log ?? logger;

    if (known) {
      if (known.statusCode >= 500) log.error({ ...loggable(err), code: known.code }, 'request failed');
      return res.status(known.statusCode).json(
        errorBody({ code: known.code, message: known.message, details: known.details, requestId: req.id }),
      );
    }

    log.error(loggable(err), 'unhandled error');
    if (res.headersSent) return next(err);
    return res
      .status(500)
      .json(errorBody({ code: 'INTERNAL_ERROR', message: 'An unexpected error occurred', requestId: req.id }));
  };
}
