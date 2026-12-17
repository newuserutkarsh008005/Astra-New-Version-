import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError, isApiError } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { INTEL_POLL_MS, hideInvalidations, processingState, shouldPollIntelligence } from '../lib/intelligence.js';
import Button from '../ui/Button.jsx';
import { ConfirmDialog } from '../ui/Dialog.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { FormError } from '../ui/Field.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useToast } from '../ui/Toast.jsx';
import Insights from './Insights.jsx';
import { useT } from '../i18n/LangProvider.jsx';

export default function SummaryPanel({ consultationId }) {
  const { t, tx } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const q = useQuery({
    queryKey: qk.intelligence(consultationId),
    queryFn: () => api.get(`/consultations/${consultationId}/intelligence`),
    refetchInterval: (query) => (shouldPollIntelligence(query.state.data) ? INTEL_POLL_MS : false),
  });
  const hide = useMutation({
    mutationFn: () => api.del(`/consultations/${consultationId}/summary`),
    onSuccess: () => { setConfirm(false); toast.push(t('Summary removed'), { tone: 'success' }); },
    onSettled: () => hideInvalidations(qk, consultationId).forEach((queryKey) => qc.invalidateQueries({ queryKey })),
  });

  if (q.isPending) return <Skeleton h="80px" />;
  if (q.isError) {
    if (isApiError(q.error) && q.error.status === 404) return null;
    return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load your summary" />;
  }
  const d = q.data;
  const st = processingState(d);
  return (
    <div className="summary">
      <h3>{t('Session summary')}</h3>
      {d.summary ? (
        <>
          <p className="meta">{t('AI-generated. It may contain mistakes.')}</p>
          <p className="summary-text">{d.summary.summaryText}</p>
          <Insights items={d.insights} />
          <Button variant="ghost" onClick={() => setConfirm(true)}>Remove summary</Button>
        </>
      ) : <p className="muted" role="status">{tx(st.text) ?? t('No summary available.')}</p>}
      <ConfirmDialog open={confirm} onClose={() => { if (!hide.isPending) { setConfirm(false); hide.reset(); } }} danger busy={hide.isPending}
        title="Remove this summary?" confirmLabel="Remove" onConfirm={() => hide.mutate()}>
        <p>{t("The summary and its insights will be removed from your account. This can't be undone.")}</p>
        {hide.error && <FormError>{describeError(hide.error)}</FormError>}
      </ConfirmDialog>
    </div>
  );
}
