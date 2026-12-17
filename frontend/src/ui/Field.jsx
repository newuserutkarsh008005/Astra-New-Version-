import { useId } from 'react';
import { useT } from '../i18n/LangProvider.jsx';

/** Labelled field wrapper. `error` comes from fieldErrors(apiError)[name] or client validation. */
export function Field({ label, hint, error, required, children }) {
  const id = useId();
  const { tx } = useT();
  label = tx(label); hint = tx(hint); error = tx(error);
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const describedBy = [hintId, errId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`field${error ? ' has-error' : ''}`}>
      <label className="field__label" htmlFor={id}>
        {label}
        {required && <span className="field__req" aria-hidden="true"> *</span>}
      </label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined, required })}
      {hint && <p id={hintId} className="field__hint">{hint}</p>}
      {error && <p id={errId} className="field__error" role="alert">{error}</p>}
    </div>
  );
}

export const TextField = ({ label, hint, error, required, ...input }) => (
  <Field label={label} hint={hint} error={error} required={required}>{(a) => <input className="input" {...a} {...input} />}</Field>
);

export const TextArea = ({ label, hint, error, required, ...input }) => (
  <Field label={label} hint={hint} error={error} required={required}>{(a) => <textarea className="input input--area" {...a} {...input} />}</Field>
);

export const SelectField = ({ label, hint, error, required, options = [], ...input }) => (
  <Field label={label} hint={hint} error={error} required={required}>
    {(a) => (
      <select className="input input--select" {...a} {...input}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    )}
  </Field>
);

/** Banner for a form-level error (an error with no field, or a conflict code). */
export const FormError = ({ children }) => (children ? <div className="form-error" role="alert">{children}</div> : null);
