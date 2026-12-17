import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from './index.js';
import { flattenPages, nextCursorParam, pageQuery } from './paging.js';

/**
 * Cursor-paged list (`{ data, meta: { nextCursor } }`).
 * Returns the useInfiniteQuery result plus `items` (all pages flattened).
 */
export function useCursorList(key, path, query = {}, options = {}) {
  const result = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam, signal }) => api.page(path, { query: pageQuery(query, pageParam), signal }),
    initialPageParam: undefined,
    getNextPageParam: nextCursorParam,
    ...options,
  });
  return { ...result, items: flattenPages(result.data) };
}
