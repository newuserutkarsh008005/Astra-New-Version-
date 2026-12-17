// Razorpay Checkout glue. The script is loaded only when the customer chooses to pay.
const SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let pending = null;

const SIGNATURE = 'We couldn’t verify that payment. If money was taken, it will be confirmed or refunded automatically.';
/** Customer copy for payment error codes (API.md payments). Both signature spellings map the same (A1). */
export const PAY_ERRORS = Object.freeze({
  BOOKING_NOT_PAYABLE: 'This hold can no longer be paid for: it may have expired or already been paid.',
  PAYMENTS_NOT_CONFIGURED: 'Online payment isn’t switched on yet. Your hold will be released automatically; no money has been taken.',
  PAYMENT_NOT_CAPTURED: 'Your bank hasn’t completed the payment yet. If money was taken, it will be confirmed or refunded automatically.',
  INVALID_SIGNATURE: SIGNATURE,
  PAYMENT_SIGNATURE_INVALID: SIGNATURE,
});

export function loadRazorpay(doc = globalThis.document, win = globalThis.window) {
  if (win?.Razorpay) return Promise.resolve(win.Razorpay);
  if (pending) return pending;
  pending = new Promise((resolve, reject) => {
    const s = doc.createElement('script');
    s.src = SRC;
    s.async = true;
    s.onload = () => {
      if (win.Razorpay) return resolve(win.Razorpay);
      pending = null; s.remove();
      reject(new Error('Checkout failed to load. Please try again.'));
    };
    s.onerror = () => { pending = null; s.remove(); reject(new Error('Checkout failed to load. Check your connection and try again.')); };
    doc.head.appendChild(s);
  });
  return pending;
}

/** Map Razorpay's handler response to the body of POST /payments/verify. */
export function verifyBody(r = {}) {
  if (!r.razorpay_order_id || !r.razorpay_payment_id || !r.razorpay_signature) return null;
  return { orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature };
}

/** Options for new Razorpay(...) from the server's order. */
export function checkoutOptions(order, { name = 'ASTRA', description = 'Consultation', prefill, onPaid, onDismiss } = {}) {
  return {
    key: order.keyId,
    order_id: order.orderId,
    amount: order.amountPaise,
    currency: order.currency,
    name,
    description,
    prefill,
    theme: { color: '#0b0d14' },
    handler: onPaid,
    modal: { ondismiss: onDismiss },
  };
}

/** Poll a booking until it leaves PENDING_PAYMENT (webhook fallback). */
export async function waitForConfirmation(fetchBooking, { tries = 6, delay = 1500, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let b = null;
  for (let i = 0; i < tries; i += 1) {
    b = await fetchBooking();
    if (b?.status !== 'PENDING_PAYMENT') return b;
    if (i < tries - 1) await sleep(delay);
  }
  return b;
}
