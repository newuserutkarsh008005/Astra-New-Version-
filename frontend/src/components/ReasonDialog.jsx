import { useEffect, useState } from 'react';
import Dialog from '../ui/Dialog.jsx';
import Button from '../ui/Button.jsx';
import { FormError, TextArea } from '../ui/Field.jsx';
import { checkReason } from '../lib/staffOps.js';

/** Dialog that collects a reason before a staff action. onSubmit(reason) runs the action; error shows an API failure. */
export default function ReasonDialog({ open, onClose, onSubmit, title, label = 'Reason', confirmLabel = 'Confirm', required = true, min = 1, busy = false, error, danger = false, children }) {
  const [text, setText] = useState('');
  const [local, setLocal] = useState('');
  useEffect(() => { if (open) { setText(''); setLocal(''); } }, [open]);
  const submit = () => {
    const r = checkReason(text, { required, min });
    if (r.error) return setLocal(r.error);
    setLocal('');
    onSubmit(r.value);
  };
  return (
    <Dialog open={open} onClose={onClose} title={title}
      actions={<>
        <Button variant="ghost" onClick={onClose}>Keep it</Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={submit} busy={busy}>{confirmLabel}</Button>
      </>}>
      {children}
      <TextArea label={label} required={required} value={text} onChange={(e) => setText(e.target.value)} error={local} maxLength={500} rows={3} />
      <FormError>{error}</FormError>
    </Dialog>
  );
}
