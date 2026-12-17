// Pure helpers for cursor pagination (kept free of the API client so they test in isolation).
const MAX_LIMIT = 100;

/** The cursor for the next page, or undefined to stop. The API ends a list with `meta.nextCursor: null`. */
export function nextCursorParam(lastPage) {
  const c = lastPage?.meta?.nextCursor;
  return c ? c : undefined;
}

/** All loaded items, in order. */
export function flattenPages(data) {
  return data?.pages?.flatMap((p) => (Array.isArray(p?.data) ? p.data : [])) ?? [];
}

/** Builds the query string for one page; `limit` is clamped to the documented maximum of 100. */
export function pageQuery(query = {}, cursor) {
  const out = {};
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') out[k] = v;
  if ('limit' in out) out.limit = Math.min(Math.max(1, Number(out.limit) || 1), MAX_LIMIT);
  if (cursor) out.cursor = cursor;
  return out;
}
