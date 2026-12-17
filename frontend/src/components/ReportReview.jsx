import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, describeError, isApiError } from '../lib/api/index.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { REVIEW_ERRORS, validateReason } from '../lib/postSession.js';
import Button from '../ui/Button.jsx';
import Dialog from '../ui/Dialog.jsx';
import { FormError, TextArea } from '../ui/Field.jsx';
import { useToast } from '../ui/Toast.jsx';
import { useT } from '../i18n/LangProvider.jsx';

export default function ReportReview({ reviewId }) {
  const { t } = useT();
  const { status } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState(null);
  const m = useMutation({
    mutationFn: (body) => api.post(`/reviews/${reviewId}/report`, body),
    onSuccess: () => { setOpen(false); toast.push(t('Thanks — we will look at this review.')); },
  });
  if (status !== 'signedIn') return null;
  const done = m.isSuccess || (isApiError(m.error) && m.error.code === 'REVIEW_ALREADY_REPORTED');
  if (done) return <span className="meta">{t('Reported')}</span>;
  const submit = () => { const v = validateReason(reason); setErr(v.ok ? null : v.error); if (v.ok) m.mutate(v.body); };
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>Report</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Report this review"
        actions={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button variant="danger" busy={m.isPending} onClick={submit}>Send report</Button></>}>
        <TextArea label="What's wrong with it?" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} error={err} />
        {m.error && <FormError>{describeError(m.error, REVIEW_ERRORS)}</FormError>}
      </Dialog>
    </>
  );
}
