import { describe, expect, it } from 'vitest';
import { PROCESSING_COPY, groupInsights, hideInvalidations, processingState, shouldPollIntelligence } from './intelligence.js';
import { qk } from './api/keys.js';

const d = (status) => ({ processing: { status } });

describe('intelligence helpers', () => {
  it('maps all six documented statuses', () => {
    expect(Object.keys(PROCESSING_COPY).sort()).toEqual(['FAILED', 'QUEUED', 'RUNNING', 'SKIPPED_NO_CONSENT', 'SUCCEEDED', 'WAITING_QUOTA']);
    expect(processingState(d('SKIPPED_NO_CONSENT')).text).toMatch(/wasn't allowed/);
    expect(processingState(d('FAILED')).text).toBe('Summary unavailable.');
    expect(processingState(d('WAITING_QUOTA')).text).toMatch(/can take a while/);
  });
  it('polls only while in flight', () => {
    for (const s of ['QUEUED', 'RUNNING', 'WAITING_QUOTA']) expect(shouldPollIntelligence(d(s))).toBe(true);
    for (const s of ['SUCCEEDED', 'FAILED', 'SKIPPED_NO_CONSENT', 'NEW_THING']) expect(shouldPollIntelligence(d(s))).toBe(false);
    expect(shouldPollIntelligence({ processing: null })).toBe(false);
    expect(shouldPollIntelligence(undefined)).toBe(false);
  });
  it('groups insights by category', () => {
    const g = groupInsights([
      { id: 1, category: 'FOLLOW_UP', content: 'f' }, { id: 2, category: 'KEY_POINT', content: 'k' },
      { id: 3, type: 'KEY_POINT', content: 'k2' }, { id: 4, category: 'X', content: 'x' }, { id: 5, category: 'KEY_POINT', content: ' ' },
    ]);
    expect(g.map((x) => x.key)).toEqual(['KEY_POINT', 'FOLLOW_UP']);
    expect(g[0].items.map((i) => i.id)).toEqual([2, 3]);
  });
  it('hide invalidates intelligence and history', () => {
    expect(hideInvalidations(qk, 'c1')).toEqual([['consultations', 'c1', 'intelligence'], ['consultations', 'me', 'history']]);
  });
});
