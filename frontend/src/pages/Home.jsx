import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, isApiError } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { formatDate, formatTime, localTimeZone } from '../lib/time.js';
import { formatPaise } from '../lib/money.js';
import { isLiveHold, nextBooking } from '../lib/booking.js';
import { chartMissing, formatCoord } from '../lib/chart.js';
import Button from '../ui/Button.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import StatusBadge from '../ui/StatusBadge.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import Carto from '../ui/Carto.jsx';
import { useT } from '../i18n/LangProvider.jsx';
import { fmtDob } from './Charts.jsx';

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function Home() {
  const { t, html } = useT();
  const loc = html === 'hi' ? 'hi-IN' : 'en-IN';
  const { user: sessionUser } = useAuth();
  const me = useQuery({ queryKey: qk.me, queryFn: () => api.get('/users/me'), initialData: sessionUser ?? undefined });
  const charts = useQuery({ queryKey: qk.charts, queryFn: () => api.get('/customers/me/charts') });
  const bookings = useQuery({ queryKey: qk.bookings, queryFn: () => api.get('/bookings', { query: { limit: 100 } }) });
  const astro = useQuery({ queryKey: qk.astrologer, queryFn: () => api.get('/astrologer'), retry: (n, e) => !(isApiError(e) && e.status === 404) && n < 2 });
  const config = useQuery({ queryKey: qk.availabilityConfig, queryFn: () => api.get('/availability/config') });

  const name = me.data?.displayName?.split(' ')[0];
  const next = bookings.data ? nextBooking(bookings.data) : null;
  const chart = charts.data?.[0];
  const tz = config.data?.timezone ?? localTimeZone();

  const actions = [];
  if (charts.data && charts.data.length === 0) actions.push({ to: '/charts', t: t('Add a birth chart'), s: t('Your astrologer reads from it. Needed before booking.') });
  if (chart && chartMissing(chart).length) actions.push({ to: `/charts/${chart.id}`, t: t('Complete “{label}”', { label: chart.label }), s: t('Missing {list}.', { list: chartMissing(chart).map((m) => t(m)).join(', ') }) });
  if (bookings.data && !next && charts.data?.length) actions.push({ to: '/book', t: t('Book a session'), s: config.data ? `${formatPaise(config.data.sessionPricePaise, config.data.currency)} · ${t('one sitting')}` : t('Pick a date and time.') });
  if (next && isLiveHold(next)) actions.push({ to: `/book?hold=${next.id}`, t: t('You have a slot on hold'), s: t('Pay before the hold expires to confirm it.') });

  return (
    <div className="home">
      <div>
        <p className="crumb">{formatDate(new Date().toISOString())}</p>
        <h1 className="display">{t(greeting())}{name ? `, ${name}` : ''}.</h1>

        <section className="sec" aria-labelledby="nx-h">
          <h2 id="nx-h" className="sec-head meta-u">{t('Next session')}</h2>
          {bookings.isPending ? <Skeleton h="88px" /> : bookings.isError ? (
            <ErrorState error={bookings.error} onRetry={() => bookings.refetch()} title="Couldn't load your bookings" />
          ) : next ? (
            <div className="next">
              <div className="next-date" aria-hidden="true"><span className="d">{new Date(next.startsAt).toLocaleDateString(loc, { day: 'numeric', timeZone: tz })}</span><span className="m">{new Date(next.startsAt).toLocaleDateString(loc, { month: 'short', timeZone: tz })}</span></div>
              <div className="next-body">
                <p className="t">{formatDate(next.startsAt, { timeZone: tz })}, {formatTime(next.startsAt, { timeZone: tz })}</p>
                <p className="meta">{tz} · <StatusBadge status={next.status} /></p>
                <p><Link to={`/sessions/${next.id}`}>{t('View session')}</Link> · <Link to="/sessions">{t('All sessions')}</Link></p>
              </div>
            </div>
          ) : (
            <p className="muted">{t('No upcoming session.')} {charts.data?.length ? <Link to="/book">{t('Book one')}</Link> : null}</p>
          )}
        </section>

        {actions.length > 0 && (
          <section className="sec" aria-labelledby="ac-h">
            <h2 id="ac-h" className="sec-head meta-u">{t('Worth doing')}</h2>
            <ol className="actions">
              {actions.map((a) => <li key={a.t}><Link to={a.to}><b>{a.t}</b><span className="s">{a.s}</span></Link></li>)}
            </ol>
          </section>
        )}

        <section className="sec" aria-labelledby="sc-h">
          <h2 id="sc-h" className="sec-head meta-u">{t('Shortcuts')}</h2>
          <div className="shortcuts">
            <Link to="/charts">{t('Birth charts')}</Link>
            <Link to="/book">{t('Book a session')}</Link>
            <Link to="/astrologer">{t('Your Astrologer')}</Link>
          </div>
        </section>
      </div>

      <aside>
        <section className="identity" aria-labelledby="id-h">
          <div className="ring" aria-hidden="true"><Carto size={180} /></div>
          <h2 id="id-h" className="meta-u">{chart ? chart.label : t('Your chart')}</h2>
          {charts.isPending ? <Skeleton h="100px" /> : chart ? (
            <>
              <dl className="id-rows">
                <div><dt>{t('Born')}</dt><dd>{fmtDob(chart.dateOfBirth)}{chart.timeOfBirth && !chart.birthTimeUnknown ? `, ${chart.timeOfBirth}` : ''}</dd></div>
                <div><dt>{t('Place')}</dt><dd>{chart.placeText}</dd></div>
                {formatCoord(chart.latitude, chart.longitude) && <div><dt>{t('Coords')}</dt><dd className="mono">{formatCoord(chart.latitude, chart.longitude)}</dd></div>}
              </dl>
              <p className="id-note"><Link to={`/charts/${chart.id}`}>{t('Open chart')}</Link></p>
            </>
          ) : (
            <>
              <p className="id-note">{t('Add your birth details so your astrologer has them ready.')}</p>
              <Button variant="secondary" to="/charts">Add a chart</Button>
            </>
          )}
        </section>

        <section className="sec" aria-labelledby="as-h">
          <h2 id="as-h" className="sec-head meta-u">{t('Your Astrologer')}</h2>
          <Link to="/astrologer" className="astro-row">
            <span className="mono-disc" aria-hidden="true">{astro.data?.displayName?.[0] ?? '✦'}</span>
            <span className="astro-name">{astro.data?.displayName ?? (astro.isError ? t('Profile not published yet') : '…')}</span>
          </Link>
        </section>
      </aside>
    </div>
  );
}
