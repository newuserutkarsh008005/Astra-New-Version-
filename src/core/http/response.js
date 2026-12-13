// Response envelope helpers (docs/api/CONVENTIONS.md): success is { data, meta? }, failure is { error }.

export function sendData(res, data, { status = 200, meta } = {}) {
  const body = meta === undefined ? { data } : { data, meta };
  return res.status(status).json(body);
}

export function errorBody({ code, message, details, requestId }) {
  const error = { code, message };
  if (details !== undefined) error.details = details;
  if (requestId) error.requestId = requestId;
  return { error };
}
