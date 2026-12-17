import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError, isApiError } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { CHART_ERRORS, chartMissing, formatCoord } from '../lib/chart.js';
import { formatDate } from '../lib/time.js';
import { useT } from '../i18n/LangProvider.jsx';
import Button from '../ui/Button.jsx';
import { ConfirmDialog } from '../ui/Dialog.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { Icon } from '../ui/Icon.jsx';
import Carto from '../ui/Carto.jsx';
import { useToast } from '../ui/Toast.jsx';
import ChartForm from './ChartForm.jsx';
import ChartPositions from '../components/ChartPositions.jsx';
import { fmtDob } from './Charts.jsx';

export default function ChartDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const q = useQuery({ queryKey: qk.chart(id), queryFn: () => api.get(`/customers/me/charts/${id}`) });

  const del = useMutation({
    mutationFn: () => api.del(`/customers/me/charts/${id}`),
    onSuccess: () => {
      qc.removeQueries({ queryKey: qk.chart(id) });
      qc.invalidateQueries({ queryKey: qk.charts });
      toast.push(t('Chart deleted.'), { tone: 'success' });
      nav('/charts', { replace: true });
    },
  });

  const crumb = <p className="crumb"><Link to="/charts">{t('Birth charts')}</Link> / {q.data?.label ?? t('Chart')}</p>;
  if (q.isPending) return <>{crumb}<Skeleton w="40%" h="48px" /><Skeleton h="240px" className="sk-row" /></>;
  if (q.isError) {
    if (isApiError(q.error) && q.error.status === 404) {
      return <>{crumb}<EmptyState as="h1" title="Chart not found" action={<Button to="/charts">Back to charts</Button>}>{t('It may have been deleted.')}</EmptyState></>;
    }
    return <>{crumb}<ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load this chart" /></>;
  }

  const c = q.data;
  const missing = chartMissing(c);
  const coord = formatCoord(c.latitude, c.longitude);
  const delErr = del.isError ? describeError(del.error, CHART_ERRORS) : null;

  return (
    <>
      {crumb}
      <h1 className="display">{c.label}</h1>
      <p className="lede">{c.fullName}</p>
      <div className="detail" style={{ marginTop: 32 }}>
        <section aria-labelledby="bd-h">
          <span className="panel-tag meta-u"><span className={`dot${missing.length ? ' off' : ''}`} aria-hidden="true" />{missing.length ? t('Missing {list}.', { list: missing.map((m) => t(m)).join(', ') }) : t('Complete')}</span>
          <h2 id="bd-h" className="sr-only">{t('Birth details')}</h2>
          <dl className="data">
            <div><dt>{t('Full name')}</dt><dd>{c.fullName}</dd></div>
            <div><dt>{t('Date')}</dt><dd className="mono">{fmtDob(c.dateOfBirth)}</dd></div>
            <div><dt>{t('Time')}</dt><dd className="mono">{c.birthTimeUnknown || !c.timeOfBirth ? <span className="muted">{t('Unknown')}</span> : c.timeOfBirth}</dd></div>
            <div><dt>{t('Place')}</dt><dd>{c.placeText}</dd></div>
            <div><dt>{t('Coordinates')}</dt><dd className="mono">{coord ?? <span className="muted">{t('Not set')}</span>}</dd></div>
            <div><dt>{t('Time zone')}</dt><dd className="mono">{c.placeTimezone ?? <span className="muted">{t('Not set')}</span>}</dd></div>
            <div><dt>{t('Added')}</dt><dd className="mono">{formatDate(c.createdAt)}</dd></div>
          </dl>
          <div className="detail-actions">
            <Button to={`/book?chart=${c.id}`}>Book with this chart</Button>
            <Button variant="secondary" onClick={() => setEditing(true)}>Edit</Button>
            <Button variant="ghost" onClick={() => { del.reset(); setDeleting(true); }}>Delete</Button>
          </div>
        </section>
        <figure className="carto" style={{ margin: 0 }}>
          <Carto size={320} />
          <figcaption className="meta" style={{ marginTop: 12 }}>{coord ?? c.placeText}</figcaption>
          <div className="notice"><Icon name="info" /><span>{t('This ring is decorative. Calculated positions are listed below.')}</span></div>
        </figure>
      </div>
      <ChartPositions chartId={c.id} incomplete={c.latitude == null || c.longitude == null || !c.placeTimezone} />
      <ChartForm open={editing} onClose={() => setEditing(false)} chart={c} />
      <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} onConfirm={() => del.mutate()} busy={del.isPending} danger title={t('Delete “{label}”?', { label: c.label })} confirmLabel="Delete chart">
        <p>{t('This removes the birth details permanently.')}</p>
        {delErr && <p className="err-inline" role="alert">{delErr}</p>}
      </ConfirmDialog>
    </>
  );
}
