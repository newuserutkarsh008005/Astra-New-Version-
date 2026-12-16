// In-memory stand-in for src/integrations/razorpay/client.js. Tests drive it directly:
// capture(orderId) simulates the customer paying; failNext/timeoutNext inject provider errors.
import { randomUUID } from 'node:crypto';
import { RazorpayRejectedError, RazorpayUnavailableError } from '../../../src/integrations/razorpay/client.js';

export function createFakeRazorpay({ fee = 3540, tax = 540 } = {}) {
  const orders = new Map();
  const payments = new Map();
  const refunds = new Map(); // paymentId -> refund[]
  const calls = [];
  const faults = [];

  function fault(op) {
    const i = faults.findIndex((f) => f.op === op);
    if (i === -1) return null;
    return faults.splice(i, 1)[0];
  }

  const client = {
    keyId: 'rzp_test_fake',
    calls,
    orders,
    payments,
    refunds,
    failNext(op, error) {
      faults.push({ op, error });
    },
    /** The provider recorded the call but the response never arrived. */
    timeoutAfterNext(op) {
      faults.push({ op, after: true });
    },
    capture(orderId, { amount, currency } = {}) {
      const order = orders.get(orderId);
      const payment = {
        id: `pay_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
        entity: 'payment',
        order_id: orderId,
        amount: amount ?? order.amount,
        currency: currency ?? order.currency,
        status: 'captured',
        fee,
        tax,
        method: 'upi',
      };
      payments.set(payment.id, payment);
      return payment;
    },
    async createOrder({ amountPaise, currency, receipt, notes }) {
      calls.push({ op: 'createOrder', receipt });
      const f = fault('createOrder');
      if (f?.error) throw f.error;
      const order = { id: `order_${randomUUID().replaceAll('-', '').slice(0, 14)}`, amount: amountPaise, currency, receipt, notes, status: 'created' };
      orders.set(order.id, order);
      return order;
    },
    async fetchPayment(id) {
      calls.push({ op: 'fetchPayment', id });
      const f = fault('fetchPayment');
      if (f?.error) throw f.error;
      const p = payments.get(id);
      if (!p) throw new RazorpayRejectedError('BAD_REQUEST_ERROR', 400);
      return p;
    },
    async fetchOrderPayments(orderId) {
      calls.push({ op: 'fetchOrderPayments', orderId });
      const f = fault('fetchOrderPayments');
      if (f?.error) throw f.error;
      return { items: [...payments.values()].filter((p) => p.order_id === orderId) };
    },
    async createRefund({ paymentId, amountPaise, receipt, notes }) {
      calls.push({ op: 'createRefund', paymentId, receipt, amountPaise });
      const f = fault('createRefund');
      if (f?.error) throw f.error;
      const list = refunds.get(paymentId) ?? [];
      let refund = list.find((r) => r.receipt === receipt);
      if (!refund) {
        refund = { id: `rfnd_${randomUUID().replaceAll('-', '').slice(0, 14)}`, entity: 'refund', payment_id: paymentId, amount: amountPaise, receipt, notes, status: 'pending' };
        list.push(refund);
        refunds.set(paymentId, list);
      }
      if (f?.after) throw new RazorpayUnavailableError('timeout');
      return refund;
    },
    async fetchPaymentRefunds(paymentId) {
      calls.push({ op: 'fetchPaymentRefunds', paymentId });
      const f = fault('fetchPaymentRefunds');
      if (f?.error) throw f.error;
      return { items: refunds.get(paymentId) ?? [] };
    },
  };
  return client;
}
