import { describe, it, expect } from 'vitest';
import { ApiError, isRetryable, fieldErrors, describeError } from './errors.js';
import { shouldRetry, retryDelay } from './queryClient.js';
import { createTokenStore } from './tokens.js';

const e = (o) => new ApiError(o);

describe('errors', () => {
  it('classifies retryable errors', () => {
    expect(isRetryable(e({ status: 0 }))).toBe(true);
    expect(isRetryable(e({ status: 429 }))).toBe(true);
    expect(isRetryable(e({ status: 503 }))).toBe(true);
    expect(isRetryable(e({ status: 409 }))).toBe(false);
    expect(isRetryable(e({ status: 0, code: 'ABORTED' }))).toBe(false);
    expect(isRetryable(new Error('x'))).toBe(false);
  });
  it('maps validation details to fields, first message wins', () => {
    const err = e({ status: 422, details: [{ path: ['birth', 'date'], message: 'a' }, { path: ['birth', 'date'], message: 'b' }, { path: 'name', message: 'c' }] });
    expect(fieldErrors(err)).toEqual({ 'birth.date': 'a', name: 'c' });
    expect(fieldErrors(new Error())).toEqual({});
  });
  it('describes errors with overrides and fallbacks', () => {
    expect(describeError(e({ code: 'SLOT_TAKEN', status: 409 }), { SLOT_TAKEN: 'Taken' })).toBe('Taken');
    expect(describeError(e({ code: 'RATE_LIMITED', status: 429 }))).toMatch(/Too many/);
    expect(describeError(e({ code: 'WEIRD', status: 502 }))).toMatch(/our side/);
    expect(describeError(e({ code: 'WEIRD', status: 400 }))).toMatch(/Something went wrong/);
  });
});

describe('query retry policy', () => {
  it('retries transient errors at most twice', () => {
    expect(shouldRetry(0, e({ status: 503 }))).toBe(true);
    expect(shouldRetry(2, e({ status: 503 }))).toBe(false);
    expect(shouldRetry(0, e({ status: 503, code: 'CONFIG_MISSING' }))).toBe(false);
    expect(shouldRetry(0, e({ status: 404 }))).toBe(false);
  });
  it('honours Retry-After, capped, else backs off', () => {
    expect(retryDelay(0, e({ retryAfter: 5 }))).toBe(5000);
    expect(retryDelay(0, e({ retryAfter: 999 }))).toBe(30000);
    expect(retryDelay(1, e({}))).toBe(2000);
    expect(retryDelay(10, e({}))).toBe(8000);
  });
});

describe('token store', () => {
  it('keeps access in memory, refresh in storage, expires early', () => {
    const m = new Map();
    const s = createTokenStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) });
    s.setBundle({ accessToken: 'a', accessTokenExpiresAt: new Date(Date.now() + 10_000).toISOString(), refreshToken: 'r' });
    expect(s.getAccess()).toBeNull(); // within 15 s skew
    expect(s.getRefresh()).toBe('r');
    s.setBundle({ accessToken: 'a', accessTokenExpiresAt: new Date(Date.now() + 600_000).toISOString(), refreshToken: 'r2' });
    expect(s.getAccess()).toBe('a');
    s.clear();
    expect(s.getAccess()).toBeNull();
    expect(s.getRefresh()).toBeNull();
  });
});

describe('shouldRetryMutation', async () => {
  const { shouldRetryMutation } = await import('./queryClient.js');
  const { isConcurrentUpdate } = await import('./errors.js');
  it('retries a 503 CONCURRENT_UPDATE exactly once', () => {
    const err = e({ status: 503, code: 'CONCURRENT_UPDATE' });
    expect(isConcurrentUpdate(err)).toBe(true);
    expect(shouldRetryMutation(0, err)).toBe(true);
    expect(shouldRetryMutation(1, err)).toBe(false);
  });
  it('never retries other errors', () => {
    for (const err of [e({ status: 503 }), e({ status: 0 }), e({ status: 429 }), e({ status: 409, code: 'CONCURRENT_UPDATE' }), new Error('x')]) {
      expect(shouldRetryMutation(0, err)).toBe(false);
    }
  });
});
