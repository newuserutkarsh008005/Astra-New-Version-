import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { captureLogger } from '../helpers.js';

describe('logger redaction', () => {
  it('censors credentials at the top level and one level deep', () => {
    const { logger, lines } = captureLogger();
    logger.info(
      {
        password: 'pw-123',
        refreshToken: 'rt-456',
        user: { email: 'a@example.com', password: 'pw-789', accessToken: 'at-000' },
        google: { clientSecret: 'cs-111' },
        razorpay: { webhookSecret: 'wh-222', keySecret: 'ks-333' },
        req: { headers: { authorization: 'Bearer abc', cookie: 'sid=1', 'x-razorpay-signature': 'sig' } },
      },
      'test line',
    );
    const [line] = lines;
    const raw = JSON.stringify(line);
    for (const secret of ['pw-123', 'rt-456', 'pw-789', 'at-000', 'cs-111', 'wh-222', 'ks-333', 'Bearer abc', 'sid=1', '"sig"']) {
      assert.ok(!raw.includes(secret), `log line leaked ${secret}`);
    }
    assert.equal(line.user.email, 'a@example.com');
    assert.equal(line.password, '[REDACTED]');
    assert.equal(line.req.headers.authorization, '[REDACTED]');
  });

  it('writes structured JSON with a level label and service name', () => {
    const { logger, lines } = captureLogger();
    logger.warn({ requestId: 'r1' }, 'hello');
    assert.equal(lines[0].level, 'warn');
    assert.equal(lines[0].service, 'astra-backend');
    assert.equal(lines[0].msg, 'hello');
    assert.equal(lines[0].requestId, 'r1');
  });
});
