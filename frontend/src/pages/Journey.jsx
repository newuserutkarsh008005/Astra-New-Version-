import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { formatDate, localTimeZone } from '../lib/time.js';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import Insights from '../components/Insights.jsx';
import { useT } from '../i18n/LangProvider.jsx';
import './sessions.css';

export default function Journey() {
  const { t: tr } = useT();
  const q = useQuery({ queryKey: qk.history('me'), queryFn: () => api.get('/me/consultation-history') });
  const tz = localTimeZone();
  const head = (
    <div className="page-head"><div>
      <p className="crumb">{tr('Your journey')}</p>
      <h1 className="display">{tr('Session summaries')}</h1>
      <p className="lede">{tr('AI summaries of your past consultations, newest first.')}</p>
    </div></div>
  );
  if (q.isPending) return <>{head}<Skeleton h="160px" /></>;
  if (q.isError) return <>{head}<ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load your journey" /></>;
  const timeline = q.data?.timeline ?? [];
  const other = q.data?.otherInsights ?? [];
  return (
    <>
      {head}
      {!timeline.length && !other.length && (
        <EmptyState title="Nothing here yet" action={<Button to="/sessions">Your sessions</Button>}>
          {tr('Summaries appear after a session ends, if you allowed AI processing.')}
        </EmptyState>
      )}
      <ol className="journey">
        {timeline.map((t) => (
          <li key={t.id}>
            <p className="j-date mono">{t.startsAt ? formatDate(t.startsAt, { timeZone: tz }) : tr('Session')}</p>
            <h2 className="sr-only">{t.startsAt ? formatDate(t.startsAt, { timeZone: tz }) : tr('Session')}</h2>
            <p className="summary-text">{t.summaryText}</p>
            <Insights items={t.insights} />
          </li>
        ))}
      </ol>
      {other.length > 0 && <section className="sec"><h2>{tr('Other insights')}</h2><Insights items={other} /></section>}
      <p className="meta"><Link to="/sessions">{tr("Manage summaries from each session's page.")}</Link></p>
    </>
  );
}
