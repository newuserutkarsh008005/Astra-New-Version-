import { useMutation, useQuery } from '@tanstack/react-query';
import { api, describeError } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { REPORT_ERRORS } from '../lib/postSession.js';
import { formatDate } from '../lib/time.js';
import Button from '../ui/Button.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { FormError } from '../ui/Field.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useT } from '../i18n/LangProvider.jsx';

/** Customers only ever receive RELEASED reports. Download URLs expire in 300 s: fetched on click, never cached. */
export default function ReportsList({ consultationId }) {
  const { t } = useT();
  const q = useQuery({ queryKey: qk.consultationReports(consultationId), queryFn: ({ signal }) => api.get(`/consultations/${consultationId}/reports`, { signal }) });
  const dl = useMutation({ mutationFn: ({ id }) => api.get(`/reports/${id}/download`) });
  const open = (id, which = 'url') => {
    const w = window.open('', '_blank'); // opened synchronously so popup blockers allow it
    dl.mutate({ id, which }, {
      onSuccess: (res) => {
        const url = res[which];
        if (!url) { w?.close(); return; }
        if (w) { w.opener = null; w.location.href = url; } else window.location.assign(url);
      },
      onError: () => w?.close(),
    });
  };
  if (q.isPending) return <Skeleton h="48px" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load reports" />;
  const items = (q.data ?? []).filter((r) => r.hasPdf);
  if (!items.length) return null;
  return (
    <div className="reports">
      <h3>{t('Your reports')}</h3>
      <ul>
        {items.map((r) => (
          <li key={r.id}>
            <span>{t('Report v{v}', { v: r.version })}{r.releasedAt && <span className="meta"> · {formatDate(r.releasedAt)}</span>}</span>
            <Button variant="secondary" busy={dl.isPending && dl.variables?.id === r.id && dl.variables?.which === 'url'} disabled={dl.isPending} onClick={() => open(r.id)}>Download PDF</Button>
            {r.hasAttachment && <Button variant="ghost" busy={dl.isPending && dl.variables?.id === r.id && dl.variables?.which === 'attachmentUrl'} disabled={dl.isPending} onClick={() => open(r.id, 'attachmentUrl')}>Astrologer’s notes (PDF)</Button>}
          </li>
        ))}
      </ul>
      {dl.error && <FormError>{describeError(dl.error, REPORT_ERRORS)}</FormError>}
    </div>
  );
}
