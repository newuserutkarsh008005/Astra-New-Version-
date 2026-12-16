// Razorpay adapter (Orders, Payments, Refunds REST API). ADR 0010.
// Plain fetch with HTTP Basic auth, so no SDK dependency. Normalised errors:
//   RazorpayUnavailableError: network error, timeout, 429 or 5xx. The outcome of a write may be
//     unknown, so callers must reconcile (fetch) before re-issuing it.
//   RazorpayRejectedError: any other 4xx. The request was refused and nothing happened.
// Raw provider bodies, the key secret and card/UPI details are never logged or put in errors.
export const RAZORPAY_API = 'https://api.razorpay.com/v1';
const DEFAULT_TIMEOUT_MS = 8000;

export class RazorpayUnavailableError extends Error {
  constructor(reason, options) {
    super(`Razorpay unavailable: ${reason}`, options);
    this.name = 'RazorpayUnavailableError';
    this.reason = reason;
  }
}

export class RazorpayRejectedError extends Error {
  constructor(reason, status) {
    super(`Razorpay rejected the request: ${reason}`);
    this.name = 'RazorpayRejectedError';
    this.reason = reason;
    this.status = status;
  }
}

/**
 * @param {{ keyId: string, keySecret: string, fetchImpl?: typeof fetch, timeoutMs?: number, baseUrl?: string }} options
 */
export function createRazorpayClient({ keyId, keySecret, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS, baseUrl = RAZORPAY_API }) {
  if (!keyId || !keySecret) throw new Error('Razorpay keys are required');
  const authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

  async function call(method, path, body) {
    let res;
    try {
      res = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: { authorization, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new RazorpayUnavailableError(err?.name === 'TimeoutError' ? 'timeout' : 'network', { cause: err });
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (res.status === 429 || res.status >= 500) throw new RazorpayUnavailableError(`http_${res.status}`);
    if (!res.ok) {
      const code = typeof data?.error?.code === 'string' ? data.error.code : `http_${res.status}`;
      throw new RazorpayRejectedError(code, res.status);
    }
    return data;
  }

  return {
    keyId,
    /** @returns {Promise<{ id: string, amount: number, currency: string, receipt: string, status: string }>} */
    createOrder: ({ amountPaise, currency, receipt, notes }) =>
      call('POST', '/orders', { amount: amountPaise, currency, receipt, notes }),
    fetchPayment: (paymentId) => call('GET', `/payments/${encodeURIComponent(paymentId)}`),
    /** @returns {Promise<{ items: any[] }>} */
    fetchOrderPayments: (orderId) => call('GET', `/orders/${encodeURIComponent(orderId)}/payments`),
    /** `receipt` is our idempotency reference; Razorpay also honours it via X-Refund-Idempotency. */
    createRefund: ({ paymentId, amountPaise, receipt, notes }) =>
      call('POST', `/payments/${encodeURIComponent(paymentId)}/refund`, { amount: amountPaise, receipt, notes, speed: 'normal' }),
    /** All refunds of a payment: used to reconcile a refund whose create call had an unknown outcome. */
    fetchPaymentRefunds: (paymentId) => call('GET', `/payments/${encodeURIComponent(paymentId)}/refunds`),
  };
}
