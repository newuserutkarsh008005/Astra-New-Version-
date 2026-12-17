import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError } from '../../lib/api/index.js';
import { qk } from '../../lib/api/keys.js';
import { formatDateTime } from '../../lib/time.js';
import ReasonDialog from '../../components/ReasonDialog.jsx';
import Button from '../../ui/Button.jsx';
import EmptyState from '../../ui/EmptyState.jsx';
import ErrorState from '../../ui/ErrorState.jsx';
import StatusBadge from '../../ui/StatusBadge.jsx';
import { Skeleton } from '../../ui/Skeleton.jsx';
import { useToast } from '../../ui/Toast.jsx';
import { useT } from '../../i18n/LangProvider.jsx';
import './admin.css';

// Admin: reported reviews with hide / unhide (GET /admin/reviews/reported).
export default function AdminReviews() {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const key = qk.adminList('reviews-reported');
  const q = useQuery({ queryKey: key, queryFn: () => api.get('/admin/reviews/reported') });
  const [target, setTarget] = useState(null);
  const act = useMutation({
    mutationFn: ({ review, reason }) => api.post(`/admin/reviews/${review.id}/${review.hiddenAt ? 'unhide' : 'hide'}`, { reason }),
    onSuccess: (_, v) => { setTarget(null); toast.push(t(v.review.hiddenAt ? 'Review restored' : 'Review hidden'), { tone: 'success' }); },
    onSettled: () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: qk.reviews }); },
  });
  const items = q.data ?? [];
  return (
    <>
      <div className="page-head"><div>
        <p className="crumb">{t('Administration')}</p>
        <h1 className="display">{t('Reported reviews')}</h1>
        <p className="lede">{t('Reviews clients have flagged. Hidden reviews leave the public page and the rating.')}</p>
      </div></div>
      {q.isPending ? <Skeleton h="8rem" /> : q.isError ? <ErrorState error={q.error} onRetry={q.refetch} /> :
        !items.length ? <EmptyState title="No reported reviews">Nothing needs moderation right now.</EmptyState> : (
          <ul className="admin-list">
            {items.map((r) => (
              <li key={r.id} className="admin-item">
                <div className="admin-item__main">
                  <strong>{'★'.repeat(r.rating ?? 0)}</strong>
                  {r.comment && <span>{r.comment}</span>}
                  {r.hiddenReason && <span className="muted">{t('Hidden')}: {r.hiddenReason}</span>}
                  {(r.reports ?? []).map((p, i) => <span key={i} className="muted">{t('Reported')}: {p.reason} · {formatDateTime(p.createdAt)}</span>)}
                </div>
                <div className="admin-row">
                  {r.hiddenAt && <StatusBadge status="HIDDEN" label="hidden" tone="neutral" />}
                  <Button variant="ghost" onClick={() => { act.reset(); setTarget(r); }}>{r.hiddenAt ? 'Unhide' : 'Hide'}</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      <ReasonDialog open={Boolean(target)} onClose={() => setTarget(null)} title={target?.hiddenAt ? 'Restore this review?' : 'Hide this review?'}
        confirmLabel={target?.hiddenAt ? 'Unhide' : 'Hide'} danger={!target?.hiddenAt} busy={act.isPending}
        error={act.error ? t(describeError(act.error)) : ''} onSubmit={(reason) => act.mutate({ review: target, reason })} />
    </>
  );
}
