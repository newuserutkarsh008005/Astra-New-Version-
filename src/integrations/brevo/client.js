// Brevo transactional email adapter (ADR 0017). Plain fetch, no SDK dependency.
// Implements the notifications mailer interface: send({ to, subject, text, html? }) -> { id }.
// Normalised errors:
//   EmailQuotaError (err.quota = true): 429 or 402. The daily free-tier quota is used up; the
//     delivery is deferred (DEFERRED_QUOTA) and retried later.
//   EmailSendError: network error, timeout, 5xx or another 4xx. Retried with backoff up to
//     MAX_EMAIL_ATTEMPTS. err.retryable tells which.
// The API key, recipient address and provider response bodies are never logged or put in errors.
export const BREVO_API = 'https://api.brevo.com/v3';
const DEFAULT_TIMEOUT_MS = 8000;

export class EmailSendError extends Error {
  constructor(reason, { retryable, status } = {}, options) {
    super(`Email send failed: ${reason}`, options);
    this.name = 'EmailSendError';
    this.retryable = Boolean(retryable);
    this.status = status;
  }
}

export class EmailQuotaError extends EmailSendError {
  constructor(status) {
    super('provider quota or rate limit reached', { retryable: true, status });
    this.name = 'EmailQuotaError';
    this.quota = true;
  }
}

/**
 * @param {{ apiKey: string, from: string, fromName?: string, fetchImpl?: typeof fetch, timeoutMs?: number, baseUrl?: string }} options
 */
export function createBrevoMailer({ apiKey, from, fromName = 'ASTRA', fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS, baseUrl = BREVO_API }) {
  if (!apiKey || !from) throw new Error('Brevo API key and sender address are required');

  return {
    async send({ to, subject, text, html }) {
      if (!to) throw new EmailSendError('recipient has no email address', { retryable: false });
      let res;
      try {
        res = await fetchImpl(`${baseUrl}/smtp/email`, {
          method: 'POST',
          headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ sender: { email: from, name: fromName }, to: [{ email: to }], subject, textContent: text, ...(html ? { htmlContent: html } : {}) }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        const reason = err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'timeout' : 'network error';
        throw new EmailSendError(reason, { retryable: true });
      }
      if (res.status === 429 || res.status === 402) throw new EmailQuotaError(res.status);
      if (!res.ok) throw new EmailSendError(`HTTP ${res.status}`, { retryable: res.status >= 500, status: res.status });
      let body = null;
      try { body = await res.json(); } catch { /* empty body is fine */ }
      return { id: typeof body?.messageId === 'string' ? body.messageId : null };
    },
  };
}
