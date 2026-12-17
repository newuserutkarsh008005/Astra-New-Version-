import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createBrevoMailer, EmailSendError, EmailQuotaError } from '../../../src/integrations/brevo/client.js';

const KEY = 'xkeysib-test-only-not-real';
const TO = 'customer@example.com';

function fakeFetch(response) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    if (typeof response === 'function') return response();
    return new Response(response.body === undefined ? null : JSON.stringify(response.body), { status: response.status });
  };
  return { impl, calls };
}

const mailer = (fetchImpl, extra = {}) => createBrevoMailer({ apiKey: KEY, from: 'noreply@example.com', fetchImpl, ...extra });

describe('Brevo mailer', () => {
  it('posts the transactional email and returns the message id', async () => {
    const { impl, calls } = fakeFetch({ status: 201, body: { messageId: '<abc@smtp-relay>' } });
    const result = await mailer(impl).send({ to: TO, subject: 'Hello', text: 'Body' });
    assert.deepEqual(result, { id: '<abc@smtp-relay>' });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.headers['api-key'], KEY);
    const body = JSON.parse(calls[0].init.body);
    assert.deepEqual(body.sender, { email: 'noreply@example.com', name: 'ASTRA' });
    assert.deepEqual(body.to, [{ email: TO }]);
    assert.equal(body.subject, 'Hello');
    assert.equal(body.textContent, 'Body');
    assert.equal(body.htmlContent, undefined);
  });

  it('sends htmlContent when html is given', async () => {
    const { impl, calls } = fakeFetch({ status: 201, body: { messageId: 'm' } });
    await mailer(impl).send({ to: TO, subject: 's', text: 't', html: '<p>t</p>' });
    assert.equal(JSON.parse(calls[0].init.body).htmlContent, '<p>t</p>');
  });

  it('maps 429 and 402 to a quota error (deferred, not failed)', async () => {
    for (const status of [429, 402]) {
      const { impl } = fakeFetch({ status, body: { message: 'quota' } });
      await assert.rejects(mailer(impl).send({ to: TO, subject: 's', text: 't' }), (err) => {
        assert.ok(err instanceof EmailQuotaError);
        assert.equal(err.quota, true);
        return true;
      });
    }
  });

  it('marks 5xx retryable and other 4xx permanent', async () => {
    let { impl } = fakeFetch({ status: 503 });
    await assert.rejects(mailer(impl).send({ to: TO, subject: 's', text: 't' }), (err) => err instanceof EmailSendError && err.retryable && !err.quota);
    ({ impl } = fakeFetch({ status: 400, body: { message: `invalid ${TO}` } }));
    await assert.rejects(mailer(impl).send({ to: TO, subject: 's', text: 't' }), (err) => err instanceof EmailSendError && !err.retryable);
  });

  it('maps network errors and timeouts without leaking the key or recipient', async () => {
    const failing = async () => { throw new TypeError(`fetch failed ${KEY}`); };
    await assert.rejects(mailer(failing).send({ to: TO, subject: 's', text: 't' }), (err) => {
      assert.ok(err instanceof EmailSendError && err.retryable);
      assert.ok(!err.message.includes(KEY) && !err.message.includes(TO));
      assert.equal(err.cause, undefined);
      return true;
    });
    const hanging = (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason));
    });
    await assert.rejects(mailer(hanging, { timeoutMs: 20 }).send({ to: TO, subject: 's', text: 't' }), /timeout/);
  });

  it('never includes the key or recipient in HTTP error messages', async () => {
    const { impl } = fakeFetch({ status: 401, body: { message: `bad key ${KEY} for ${TO}` } });
    await assert.rejects(mailer(impl).send({ to: TO, subject: 's', text: 't' }), (err) => {
      assert.ok(!JSON.stringify({ m: err.message, s: err.stack }).includes(KEY));
      assert.ok(!err.message.includes(TO));
      return true;
    });
  });

  it('requires key and sender, and a recipient', async () => {
    assert.throws(() => createBrevoMailer({ apiKey: '', from: 'a@example.com' }));
    const { impl, calls } = fakeFetch({ status: 201, body: {} });
    await assert.rejects(mailer(impl).send({ to: null, subject: 's', text: 't' }), EmailSendError);
    assert.equal(calls.length, 0);
  });
});
