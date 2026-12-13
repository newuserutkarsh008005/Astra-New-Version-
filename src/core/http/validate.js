// Request validation at the route edge (docs/api/CONVENTIONS.md). zod object schemas strip
// unknown keys by default; failures become 422 VALIDATION_ERROR with `{ path, message }` details.
import { validationError } from '../errors/app-error.js';

/**
 * @template T
 * @param {import('zod').ZodType<T>} schema
 * @param {unknown} input
 * @returns {T}
 */
export function parseOrThrow(schema, input) {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw validationError(
    result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
  );
}

/** Replaces `req.body` with the parsed (stripped) value. A missing body is validated as `{}`. */
export function validateBody(schema) {
  return function validateBodyMiddleware(req, _res, next) {
    req.body = parseOrThrow(schema, req.body ?? {});
    next();
  };
}

/** Stores the parsed route params in `req.validParams` (Express 5 params are recomputed per layer). */
export function validateParams(schema) {
  return function validateParamsMiddleware(req, _res, next) {
    req.validParams = parseOrThrow(schema, req.params);
    next();
  };
}
