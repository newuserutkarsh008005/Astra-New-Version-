import { useQuery } from '@tanstack/react-query';
import { api, isApiError } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { planetRow } from '../lib/positions.js';
import ErrorState from '../ui/ErrorState.jsx';
import KundliChart from './KundliChart.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useT } from '../i18n/LangProvider.jsx';

const title = (s = '') => s.charAt(0) + s.slice(1).toLowerCase();

// `source` lets the astrologer studio reuse this view for a booking's chart (/astrologer/bookings/:id/chart).
export default function ChartPositions({ chartId, incomplete, source, heading = 'Positions' }) {
  const { t } = useT();
  const q = useQuery({
    queryKey: source ? source.key : qk.chartComputed(chartId),
    queryFn: () => api.get(source ? source.url : `/customers/me/charts/${chartId}/computed`),
    enabled: !incomplete,
    retry: (n, e) => !(isApiError(e) && [409, 422].includes(e.status)) && n < 2,
  });
  return (
    <section className="positions" aria-labelledby="pos-h">
      <h2 id="pos-h">{t(heading)}</h2>
      {incomplete || (q.isError && isApiError(q.error) && q.error.status === 409) ? (
        <p className="muted">{t('Add coordinates and a time zone to this chart to see calculated positions.')}</p>
      ) : q.isPending ? <Skeleton h="220px" /> : q.isError ? (
        q.error.status === 422
          ? <p className="muted">{t("The time zone on this chart isn't recognised. Edit the chart to fix it.")}</p>
          : <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't calculate positions" />
      ) : (
        <>
          <p className="meta">
            {title(q.data.zodiac)} · {title(q.data.ayanamsa?.name)} {t('ayanamsa')} {q.data.ayanamsa?.degrees?.toFixed(2)}°
            {q.data.houseSystem && <> · {q.data.houseSystem === 'WHOLE_SIGN' ? t('Whole-sign houses') : q.data.houseSystem}</>}
          </p>
          {q.data.ascendant && <p className="asc">{t('Ascendant')} <strong>{q.data.ascendant.sign}</strong> <span className="mono">{planetRow(q.data.ascendant).degree}</span></p>}
          {q.data.birthTimeKnown && <KundliChart ascendant={q.data.ascendant} planets={q.data.planets} />}
          <table className="ledger pos-table">
            <caption className="sr-only">{t('Planetary positions')}</caption>
            <thead><tr><th scope="col">{t('Body')}</th><th scope="col">{t('Sign')}</th><th scope="col">{t('Degree')}</th><th scope="col">{t('Nakshatra')}</th>{q.data.birthTimeKnown && <th scope="col">{t('House')}</th>}</tr></thead>
            <tbody>
              {q.data.planets.map(planetRow).map((p) => (
                <tr key={p.body}>
                  <th scope="row">{p.body}{p.retrograde && <abbr className="rx" title={t('Retrograde')}>℞</abbr>}</th>
                  <td>{p.sign}</td>
                  <td className="mono">{p.degree}</td>
                  <td>{p.nakshatra}</td>
                  {q.data.birthTimeKnown && <td className="mono">{p.house ?? '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          {q.data.notes?.map((n) => <p key={n} className="meta">{n}</p>)}
          <p className="meta">{t("Calculated by the app. Your astrologer's reading may use additional factors.")}</p>
        </>
      )}
    </section>
  );
}
