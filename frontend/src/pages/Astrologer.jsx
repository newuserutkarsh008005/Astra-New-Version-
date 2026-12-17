import { useQuery } from '@tanstack/react-query';
import { api, isApiError } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { formatPaise } from '../lib/money.js';
import { formatDate } from '../lib/time.js';
import { refundLines } from '../lib/booking.js';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useT } from '../i18n/LangProvider.jsx';
import ReportReview from '../components/ReportReview.jsx';

function Stars({ n }) {
  const { t } = useT();
  return <span className="stars-row" aria-label={t('{n} out of 5', { n })}>{'★★★★★'.slice(0, Math.round(n))}<span className="muted">{'★★★★★'.slice(Math.round(n))}</span></span>;
}

export default function Astrologer() {
  const { t } = useT();
  const astro = useQuery({ queryKey: qk.astrologer, queryFn: () => api.get('/astrologer'), retry: (n, e) => !(isApiError(e) && e.status === 404) && n < 2 });
  const reviews = useQuery({ queryKey: qk.reviews, queryFn: () => api.get('/reviews') });
  const config = useQuery({ queryKey: qk.availabilityConfig, queryFn: () => api.get('/availability/config') });
  const notSetUp = astro.isError && isApiError(astro.error) && astro.error.status === 404;
  const a = astro.data;
  const cfg = config.data;

  return (
    <div className="astro">
      <p className="crumb">{t('Your Astrologer')}</p>
      {astro.isPending ? (
        <><Skeleton w="50%" h="56px" /><Skeleton h="120px" className="sk-row" /></>
      ) : notSetUp ? (
        <EmptyState as="h1" title="Profile not published yet">
          {t('Your astrologer hasn’t published their profile in the app yet. You can still see the session price and policy, and book a session.')}
        </EmptyState>
      ) : astro.isError ? (
        <ErrorState error={astro.error} onRetry={() => astro.refetch()} title="Couldn't load the profile" />
      ) : (
        <header className="astro-head">
          <figure className="astro-photo">
            {/* TODO: temporary random placeholder portrait, replace with the astrologer's real photo */}
            <img
              src="https://picsum.photos/seed/astra-astrologer/400/500"
              alt=""
              onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/photos/moon.jpg' }}
            />
          </figure>
          <div className="astro-id">
            <h1 className="display">{a.displayName}</h1>
            {a.languages?.length > 0 && <p className="langs meta-u">{a.languages.join(' · ')}</p>}
            {a.bio && <p className="bio">{a.bio}</p>}
          </div>
        </header>
      )}

      <div className="detail astro-body">
        <div>
          <section className="sec" aria-labelledby="rv-h">
            <h2 id="rv-h" className="sec-head meta-u">{t('Reviews')}</h2>
            {reviews.isPending ? <Skeleton h="80px" /> : reviews.isError ? (
              <ErrorState error={reviews.error} onRetry={() => reviews.refetch()} title="Couldn't load reviews" />
            ) : reviews.data.summary.count === 0 ? (
              <p className="muted">{t('No reviews yet. Reviews appear here after completed sessions.')}</p>
            ) : (
              <>
                <p className="rating-sum"><span className="n">{reviews.data.summary.averageRating.toFixed(1)}</span> <Stars n={reviews.data.summary.averageRating} /> <span className="meta">{t(reviews.data.summary.count === 1 ? '{n} review' : '{n} reviews', { n: reviews.data.summary.count })}</span></p>
                {reviews.data.items.map((r) => (
                  <article key={r.id} className="review">
                    <Stars n={r.rating} />
                    {r.comment && <p>{r.comment}</p>}
                    <p className="meta">{r.authorName ? `${r.authorName} · ` : ''}{formatDate(r.createdAt)} <ReportReview reviewId={r.id} /></p>
                  </article>
                ))}
              </>
            )}
          </section>
        </div>
        <aside className="book-aside" aria-labelledby="ba-h">
          <h2 id="ba-h" className="meta-u">{t('One session')}</h2>
          {config.isPending ? <Skeleton h="140px" /> : config.isError ? (
            <ErrorState error={config.error} onRetry={() => config.refetch()} title="Couldn't load session details" />
          ) : (
            <>
              <p className="price">{formatPaise(cfg.sessionPricePaise, cfg.currency)}</p>
              <dl className="kv">
                <div><dt>{t('Times shown in')}</dt><dd className="mono">{cfg.timezone}</dd></div>
                <div><dt>{t('Slot hold')}</dt><dd>{t('{n} min to pay', { n: cfg.holdMinutes })}</dd></div>
                <div><dt>{t('Reschedule')}</dt><dd>{t('Up to {n} h before', { n: cfg.rescheduleMinHours })}</dd></div>
              </dl>
              <Button to="/book" className="btn--block">Book a session</Button>
              {cfg.refundPolicy?.tiers?.length > 0 && (
                <details className="policy-d"><summary>{t('Refund policy')}</summary><ul className="policy">{refundLines(cfg.refundPolicy.tiers).map((l) => <li key={l}>{l}</li>)}</ul></details>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
