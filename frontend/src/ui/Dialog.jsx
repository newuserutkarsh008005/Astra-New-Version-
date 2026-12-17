import { useEffect, useId, useRef } from 'react';
import Button from './Button.jsx';
import { useT } from '../i18n/LangProvider.jsx';

/** Modal built on <dialog>: native focus trap, Esc to close, inert background. */
export default function Dialog({ open, onClose, title, children, actions, variant = 'center' }) {
  const ref = useRef(null);
  const titleId = useId();
  const { t, tx } = useT();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`dialog dialog--${variant}`}
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose?.(); }}
      onClick={(e) => e.target === ref.current && onClose?.()}
    >
      <div className="dialog__panel">
        <header className="dialog__head">
          <h2 id={titleId} className="dialog__title">{tx(title)}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('Close')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </header>
        <div className="dialog__body">{children}</div>
        {actions && <footer className="dialog__foot">{actions}</footer>}
      </div>
    </dialog>
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, children, confirmLabel = 'Confirm', cancelLabel = 'Keep it', danger = false, busy = false }) {
  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      title={title}
      actions={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{cancelLabel}</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} busy={busy}>{confirmLabel}</Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

export const Drawer = (props) => <Dialog {...props} variant="drawer" />;
