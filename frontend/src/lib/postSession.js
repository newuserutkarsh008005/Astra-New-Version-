/** Notifications: GET /me/notifications returns up to 100, newest first; readAt null = unread. */
export const NOTIF_POLL_MS = 120_000;
export const unreadCount = (list) => (Array.isArray(list) ? list.filter((n) => !n.readAt).length : 0);
export const markReadLocal = (list, id, at = new Date().toISOString()) =>
  Array.isArray(list) ? list.map((n) => (n.id === id && !n.readAt ? { ...n, readAt: at } : n)) : list;
export const notifLink = (n) => (n?.data?.bookingId ? `/sessions/${n.data.bookingId}` : null);

/** Reviews: rating 1–5 (int, required), comment ≤ 2000 optional — mirrors the server schema. */
export function validateReview({ rating, comment }) {
  const errors = {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.rating = 'Choose a rating from 1 to 5.';
  const c = (comment ?? '').trim();
  if (c.length > 2000) errors.comment = 'Keep it under 2000 characters.';
  return { errors, ok: !Object.keys(errors).length, body: c ? { rating, comment: c } : { rating } };
}
export function validateReason(reason) {
  const r = (reason ?? '').trim();
  if (!r) return { ok: false, error: 'Tell us what is wrong.' };
  if (r.length > 500) return { ok: false, error: 'Keep it under 500 characters.' };
  return { ok: true, body: { reason: r } };
}
export const REVIEW_ERRORS = {
  BOOKING_NOT_COMPLETED: 'You can review a session once it is completed.',
  REVIEW_EXISTS: 'You have already reviewed this session. Thank you!',
  REVIEW_ALREADY_REPORTED: 'You already reported this review.',
};
export const REPORT_ERRORS = { SERVICE_UNAVAILABLE: 'Report downloads are not available right now.' };
