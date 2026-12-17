import { describe, expect, it, vi } from 'vitest';
import { PAY_ERRORS, checkoutOptions, verifyBody, waitForConfirmation } from './checkout.js';
import { ApiError, describeError } from './api/errors.js';

describe('checkout', () => {
  it('maps the Razorpay response to the verify body', () => {
    expect(verifyBody({ razorpay_order_id: 'o', razorpay_payment_id: 'p', razorpay_signature: 's' })).toEqual({ orderId: 'o', paymentId: 'p', signature: 's' });
    expect(verifyBody({ razorpay_order_id: 'o' })).toBeNull();
  });
  it('builds options from the server order', () => {
    const o = checkoutOptions({ keyId: 'k', orderId: 'o', amountPaise: 150000, currency: 'INR' });
    expect(o).toMatchObject({ key: 'k', order_id: 'o', amount: 150000, currency: 'INR' });
  });
  it('polls until the booking leaves PENDING_PAYMENT', async () => {
    const f = vi.fn().mockResolvedValueOnce({ status: 'PENDING_PAYMENT' }).mockResolvedValueOnce({ status: 'CONFIRMED' });
    const b = await waitForConfirmation(f, { sleep: async () => {} });
    expect(b.status).toBe('CONFIRMED');
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('gives up after the last try', async () => {
    const f = vi.fn().mockResolvedValue({ status: 'PENDING_PAYMENT' });
    const b = await waitForConfirmation(f, { tries: 3, sleep: async () => {} });
    expect(b.status).toBe('PENDING_PAYMENT');
    expect(f).toHaveBeenCalledTimes(3);
  });
});

describe('loadRazorpay', () => {
  it('lets the customer retry after the script fails to load', async () => {
    const { loadRazorpay } = await import('./checkout.js');
    const made = [];
    const doc = { createElement: () => { const s = { remove: vi.fn() }; made.push(s); return s; }, head: { appendChild: (s) => setTimeout(() => s.onerror()) } };
    const win = {};
    await expect(loadRazorpay(doc, win)).rejects.toThrow();
    doc.head.appendChild = (s) => setTimeout(() => { win.Razorpay = function R() {}; s.onload(); });
    const R = await loadRazorpay(doc, win); expect(R).toBe(win.Razorpay);
    expect(made).toHaveLength(2);
    expect(made[0].remove).toHaveBeenCalled();
  });
});

describe('payment hardening', () => {
  it('maps both signature error spellings to the same copy', () => {
    expect(PAY_ERRORS.PAYMENT_SIGNATURE_INVALID).toBe(PAY_ERRORS.INVALID_SIGNATURE);
    const e = new ApiError({ status: 400, code: 'PAYMENT_SIGNATURE_INVALID', message: 'raw' });
    expect(describeError(e, PAY_ERRORS)).toBe(PAY_ERRORS.INVALID_SIGNATURE);
  });
  it('covers every documented payment code', () => {
    for (const c of ['BOOKING_NOT_PAYABLE', 'PAYMENTS_NOT_CONFIGURED', 'PAYMENT_NOT_CAPTURED', 'INVALID_SIGNATURE']) expect(PAY_ERRORS[c]).toBeTruthy();
  });
  it('late confirm: polling returns CONFIRMED once the webhook lands', async () => {
    const seq = ['PENDING_PAYMENT', 'PENDING_PAYMENT', 'CONFIRMED'];
    let i = 0;
    const b = await waitForConfirmation(async () => ({ status: seq[i++] }), { sleep: async () => {} });
    expect(b.status).toBe('CONFIRMED');
    expect(i).toBe(3);
  });
  it('gives up after the allotted tries and returns the last state', async () => {
    let n = 0;
    const b = await waitForConfirmation(async () => { n += 1; return { status: 'PENDING_PAYMENT' }; }, { tries: 4, sleep: async () => {} });
    expect(b.status).toBe('PENDING_PAYMENT');
    expect(n).toBe(4);
  });
});
