import { describe, it, expect } from 'vitest';
import { nextCursorParam, flattenPages, pageQuery } from './paging.js';
import { retryAfterSeconds } from './rateLimit.js';
import { ApiError } from './errors.js';

describe('cursor paging', () => {
  it('continues while nextCursor is set and stops exactly at null', () => {
    expect(nextCursorParam({ data: [1], meta: { nextCursor: 'c2' } })).toBe('c2');
    expect(nextCursorParam({ data: [1], meta: { nextCursor: null } })).toBeUndefined();
    expect(nextCursorParam({ data: [] })).toBeUndefined();
    expect(nextCursorParam(undefined)).toBeUndefined();
  });

  it('walks a three-page list and fetches nothing after the last page', () => {
    const server = { undefined: { data: [1, 2], meta: { nextCursor: 'b' } }, b: { data: [3], meta: { nextCursor: 'c' } }, c: { data: [4], meta: { nextCursor: null } } };
    const pages = [];
    let cursor;
    do { const p = server[cursor]; pages.push(p); cursor = nextCursorParam(p); } while (cursor !== undefined && pages.length < 10);
    expect(pages).toHaveLength(3);
    expect(flattenPages({ pages })).toEqual([1, 2, 3, 4]);
  });

  it('flattens safely', () => {
    expect(flattenPages(undefined)).toEqual([]);
    expect(flattenPages({ pages: [{ data: null }, { data: [1] }] })).toEqual([1]);
  });

  it('builds page queries with a clamped limit and drops empty values', () => {
    expect(pageQuery({ limit: 500, status: '' }, 'x')).toEqual({ limit: 100, cursor: 'x' });
    expect(pageQuery({ limit: 0 })).toEqual({ limit: 1 });
    expect(pageQuery({ limit: -3, q: 'a' })).toEqual({ limit: 1, q: 'a' });
    expect(pageQuery({ limit: '20', from: null })).toEqual({ limit: 20 });
  });
});

describe('retryAfterSeconds', () => {
  const e = (o) => new ApiError(o);
  it('only waits on 429 and rounds up', () => {
    expect(retryAfterSeconds(e({ status: 429, retryAfter: 2.2 }))).toBe(3);
    expect(retryAfterSeconds(e({ status: 503, retryAfter: 5 }))).toBe(0);
    expect(retryAfterSeconds(e({ status: 429 }))).toBe(0);
    expect(retryAfterSeconds(new Error('x'))).toBe(0);
    expect(retryAfterSeconds(null)).toBe(0);
  });
  it('caps a bad header at 10 minutes', () => {
    expect(retryAfterSeconds(e({ status: 429, retryAfter: 99999 }))).toBe(600);
  });
});
