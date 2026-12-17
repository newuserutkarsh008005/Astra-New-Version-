import { useT } from '../i18n/LangProvider.jsx';
import Button from './Button.jsx';
import { describeError, isApiError } from '../lib/api/errors.js';

/** Error with plain copy, a retry, and the request id for support. */
export default function ErrorState({ error, title = 'Something went wrong', messages, onRetry }) {
  const { t, tx } = useT();
  const requestId = isApiError(error) ? error.requestId : undefined;
  return (
    <div className="state state--error" role="alert">
      <h2 className="state__title">{tx(title)}</h2>
      <p className="state__body">{error ? describeError(error, messages) : t('Please try again.')}</p>
      {onRetry && <div className="state__action"><Button variant="secondary" onClick={onRetry}>{t('Try again')}</Button></div>}
      {requestId && <p className="state__ref">{t('Reference:')} <code>{requestId}</code></p>}
    </div>
  );
}
