/** processing.status values documented in docs/api/API.md §8a. */
export const PROCESSING_COPY = Object.freeze({
  QUEUED: { text: 'Your summary is queued.', pending: true },
  RUNNING: { text: 'Your summary is being prepared.', pending: true },
  WAITING_QUOTA: { text: 'Queued — this can take a while.', pending: true },
  SUCCEEDED: { text: null, pending: false },
  FAILED: { text: 'Summary unavailable.', pending: false },
  SKIPPED_NO_CONSENT: { text: "No summary: AI processing wasn't allowed.", pending: false },
});
export const INTEL_POLL_MS = 30_000;

export function processingState(data) {
  const s = data?.processing?.status;
  if (!s) return { status: null, text: data?.summary ? null : 'No summary yet. It appears after the session ends.', pending: false };
  const copy = PROCESSING_COPY[s] ?? { text: `Status: ${s}`, pending: false };
  return { status: s, ...copy };
}

/** Poll only while a job is in flight; stop at any terminal or unknown status. */
export const shouldPollIntelligence = (data) => processingState(data).pending;

export const INSIGHT_GROUPS = Object.freeze([
  { key: 'KEY_POINT', label: 'Key points' },
  { key: 'RECOMMENDATION', label: 'Recommendations' },
  { key: 'FOLLOW_UP', label: 'Follow-ups' },
]);

/** Backend sends `category` (the API doc calls it `type`; both accepted). Unknown categories are dropped. */
export function groupInsights(items) {
  const out = Object.fromEntries(INSIGHT_GROUPS.map((g) => [g.key, []]));
  for (const i of Array.isArray(items) ? items : []) {
    const k = i?.category ?? i?.type;
    if (out[k] && typeof i.content === 'string' && i.content.trim()) out[k].push(i);
  }
  return INSIGHT_GROUPS.map((g) => ({ ...g, items: out[g.key] })).filter((g) => g.items.length);
}

/** Every key the hide action must refresh: this consultation's intelligence and the customer history. */
export const hideInvalidations = (qk, id) => [qk.intelligence(id), qk.history('me')];
