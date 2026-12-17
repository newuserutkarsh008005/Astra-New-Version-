import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { formatCoord } from '../lib/chart.js';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { Icon } from '../ui/Icon.jsx';
import { useT } from '../i18n/LangProvider.jsx';
import ChartForm from './ChartForm.jsx';

export const fmtDob = (ymd) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export default function Charts() {
  const { t } = useT();
  const nav = useNavigate();
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: qk.charts, queryFn: () => api.get('/customers/me/charts') });
  const charts = q.data ?? [];

  return (
    <>
      <div className="page-head">
        <div>
          <p className="crumb">{t('Your records')}</p>
          <h1 className="display">{t('Birth charts')}</h1>
          <p className="lede">{t('The birth details your astrologer reads from. Each session is booked against one chart.')}</p>
        </div>
        {charts.length > 0 && <Button onClick={() => setAdding(true)}>Add a chart</Button>}
      </div>

      {q.isPending ? (
        <div aria-busy="true" aria-label={t('Loading charts')}>{[0, 1, 2].map((i) => <Skeleton key={i} h="56px" className="sk-row" />)}</div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load your charts" />
      ) : charts.length === 0 ? (
        <EmptyState title="No charts yet" action={<Button onClick={() => setAdding(true)}>Add your first chart</Button>}>
          {t("Add your own birth details, or someone you're booking for. You need a chart before you can book a session.")}
        </EmptyState>
      ) : (
        <table className="ledger">
          <caption className="sr-only">{t('Your birth charts')}</caption>
          <thead><tr><th scope="col">{t('Label')}</th><th scope="col">{t('Name')}</th><th scope="col">{t('Born')}</th><th scope="col">{t('Place')}</th><th scope="col">{t('Coordinates')}</th><th scope="col"><span className="sr-only">{t('Open')}</span></th></tr></thead>
          <tbody>
            {charts.map((c) => (
              <tr key={c.id} className="row" onClick={() => nav(`/charts/${c.id}`)}>
                <td><Link className="lbl" to={`/charts/${c.id}`} onClick={(e) => e.stopPropagation()}>{c.label}</Link></td>
                <td className="c-name">{c.fullName}</td>
                <td className="c-dob mono">{fmtDob(c.dateOfBirth)}{c.birthTimeUnknown || !c.timeOfBirth ? `, ${t('time unknown')}` : `, ${c.timeOfBirth}`}</td>
                <td className="c-place">{c.placeText}</td>
                <td className="c-coord mono">{formatCoord(c.latitude, c.longitude) ?? <span className="muted">{t('Not set')}</span>}</td>
                <td className="c-act" aria-hidden="true"><span className="icon-btn"><Icon name="r" /></span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <ChartForm open={adding} onClose={() => setAdding(false)} onSaved={(c) => c?.id && nav(`/charts/${c.id}`)} />
    </>
  );
}
