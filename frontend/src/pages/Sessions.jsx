import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, useCursorList } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { formatDate, formatTime } from '../lib/time.js';
import { hasOpenProposal, isLapsedHold, isLiveHold, splitSessions } from '../lib/booking.js';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import StatusBadge from '../ui/StatusBadge.jsx';
import Tabs from '../ui/Tabs.jsx';
import { useT } from '../i18n/LangProvider.jsx';
import './sessions.css';

// Separate key from qk.bookings (Home caches a plain array there); invalidating qk.bookings still covers it.
export const SESSIONS_KEY = [...qk.bookings, 'list'];

export function SessionFlag({ b }) {
  const { t } = useT();
  if (isLapsedHold(b)) return <span className="badge badge--neutral">{t('Hold expired')}</span>;
  return <StatusBadge status={b.status} />;
}

function Row({ b, tz }) {
  const { t, html } = useT();
  const loc = html === 'hi' ? 'hi-IN' : 'en-IN';
  const note = isLiveHold(b) ? t('On hold: pay to confirm') : hasOpenProposal(b) ? t('New time proposed') : null;
  return (
    <li>
      <Link className="sess-row" to={`/sessions/${b.id}`}>
        <span className="sess-date" aria-hidden="true">
          <span className="d">{new Date(b.startsAt).toLocaleDateString(loc, { day: 'numeric', timeZone: tz })}</span>
          <span className="m">{new Date(b.startsAt).toLocaleDateString(loc, { month: 'short', timeZone: tz })}</span>
        </span>
        <span className="sess-body">
          <b>{formatDate(b.startsAt, { timeZone: tz })}, {formatTime(b.startsAt, { timeZone: tz })}</b>
          {b.serviceName && <span className="meta">{b.serviceName}</span>}
          <span className="meta">{tz}{note && <> · <span className="sess-note">{note}</span></>}</span>
        </span>
        <SessionFlag b={b} />
      </Link>
    </li>
  );
}

export default function Sessions() {
  const { t } = useT();
  const [tab, setTab] = useState('upcoming');
  const config = useQuery({ queryKey: qk.availabilityConfig, queryFn: () => api.get('/availability/config') });
  const list = useCursorList(SESSIONS_KEY, '/bookings', { limit: 20 });
  const tz = config.data?.timezone;
  const { upcoming, past } = useMemo(() => splitSessions(list.items), [list.items]);

  const head = (
    <div className="page-head">
      <div><p className="crumb">{t('Your Astrologer')}</p><h1 className="display">{t('Sessions')}</h1></div>
      <Button to="/book">Book a session</Button>
    </div>
  );
  if (list.isPending || config.isPending) return <>{head}<Skeleton h="72px" /><Skeleton h="72px" /><Skeleton h="72px" /></>;
  if (list.isError) return <>{head}<ErrorState error={list.error} onRetry={() => list.refetch()} title="Couldn't load your sessions" /></>;
  if (config.isError) return <>{head}<ErrorState error={config.error} onRetry={() => config.refetch()} title="Couldn't load session settings" /></>;

  const more = list.hasNextPage && (
    <div className="sess-more">
      <Button variant="ghost" onClick={() => list.fetchNextPage()} busy={list.isFetchingNextPage}>Load older bookings</Button>
      <p className="meta">{t('Bookings load newest first, so older ones may belong to either tab.')}</p>
    </div>
  );
  if (list.isFetchNextPageError) { /* shown inline below */ }
  const pane = (items, empty) => (
    <>
      {items.length ? <ul className="sess-list">{items.map((b) => <Row key={b.id} b={b} tz={tz} />)}</ul> : empty}
      {list.isFetchNextPageError && <ErrorState error={list.error} onRetry={() => list.fetchNextPage()} title="Couldn't load more" />}
      {more}
    </>
  );

  if (!list.items.length) {
    return <>{head}<EmptyState title="No sessions yet" action={<Button to="/book">Book your first session</Button>}>When you book a session with your astrologer it will appear here.</EmptyState></>;
  }

  return (
    <div className="sessions">
      {head}
      <Tabs label="Sessions" value={tab} onChange={setTab} tabs={[
        { value: 'upcoming', label: 'Upcoming', count: upcoming.length, content: pane(upcoming, <EmptyState title="Nothing coming up" action={<Button to="/book">Book a session</Button>}>You have no upcoming sessions.</EmptyState>) },
        { value: 'past', label: 'Past', count: past.length, content: pane(past, <EmptyState title="No past sessions">Completed, cancelled and expired bookings will show here.</EmptyState>) },
      ]} />
    </div>
  );
}
