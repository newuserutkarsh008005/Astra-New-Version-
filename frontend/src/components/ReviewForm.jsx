import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, describeError, isApiError } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { REVIEW_ERRORS, validateReview } from '../lib/postSession.js';
import Button from '../ui/Button.jsx';
import { FormError } from '../ui/Field.jsx';
import { useT } from '../i18n/LangProvider.jsx';

/** The backend has no "my review" read, so an existing review is only known from REVIEW_EXISTS. */
export default function ReviewForm({ bookingId }) {
  const { t } = useT();
  const qc = useQueryClient();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [err, setErr] = useState(null);
  const m = useMutation({
    mutationFn: (body) => api.post(`/bookings/${bookingId}/review`, body),
    onSettled: () => { qc.invalidateQueries({ queryKey: qk.reviews }); qc.invalidateQueries({ queryKey: qk.booking(bookingId) }); },
  });
  const exists = isApiError(m.error) && m.error.code === 'REVIEW_EXISTS';
  if (m.isSuccess || exists) return <section className="sec"><h2>{t('Your review')}</h2><p className="muted" role="status">{t(exists ? REVIEW_ERRORS.REVIEW_EXISTS : 'Thank you! Your review is published.')}</p></section>;
  const submit = (e) => {
    e.preventDefault();
    const v = validateReview({ rating, comment });
    setErr(v.errors);
    if (v.ok) m.mutate(v.body);
  };
  return (
    <section className="sec">
      <h2>{t('Rate this session')}</h2>
      <form className="review-form" onSubmit={submit} noValidate>
        <div className="stars-input" role="radiogroup" aria-label={t('Rating')}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`}
              className={n <= rating ? 'on' : ''} onClick={() => setRating(n)}>★</button>
          ))}
        </div>
        {err?.rating && <FormError>{err.rating}</FormError>}
        <label className="field"><span>{t('Comment (optional)')}</span>
          <textarea rows={3} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} />
        </label>
        {err?.comment && <FormError>{err.comment}</FormError>}
        {m.error && <FormError>{describeError(m.error, REVIEW_ERRORS)}</FormError>}
        <Button type="submit" busy={m.isPending}>Publish review</Button>
      </form>
    </section>
  );
}
