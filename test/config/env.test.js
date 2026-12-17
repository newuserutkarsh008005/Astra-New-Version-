import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, EnvValidationError } from '../../src/config/env.js';
import { TEST_SECRETS } from '../helpers.js';

const minimal = {
  FRONTEND_ORIGIN: 'http://localhost:5173',
  DATABASE_URL: 'postgresql://user:pw@localhost:5432/astra',
  ...TEST_SECRETS,
};

const productionReady = {
  ...minimal,
  NODE_ENV: 'production',
  GOOGLE_CLIENT_ID: 'client-id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_OAUTH_REDIRECT_URI: 'https://app.example.com/auth/callback',
  ADMIN_EMAILS: 'owner@example.com',
  MAINTENANCE_CRON_SECRET: 'test-maintenance-secret-not-real-0000',
  RAZORPAY_KEY_ID: 'rzp_test_fake',
  RAZORPAY_KEY_SECRET: 'fake-key-secret-not-real',
  RAZORPAY_WEBHOOK_SECRET: 'fake-webhook-secret-not-real',
};

const issueKeys = (fn) => {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof EnvValidationError);
    return err.issues.map((i) => i.key).sort();
  }
  assert.fail('expected EnvValidationError');
};

describe('loadConfig', () => {
  it('accepts the minimal configuration and applies defaults', () => {
    const config = loadConfig(minimal);
    assert.equal(config.nodeEnv, 'development');
    assert.equal(config.port, 3000);
    assert.equal(config.logLevel, 'info');
    assert.equal(config.trustProxy, 0);
    assert.deepEqual(config.corsOrigins, ['http://localhost:5173']);
    assert.equal(config.database.poolMax, 5);
    assert.equal(config.gemini.model, 'gemini-2.5-flash');
    assert.equal(config.auth.googleConfigured, false);
    assert.ok(Object.isFrozen(config));
  });

  it('defaults trust proxy to one hop in production', () => {
    assert.equal(loadConfig(productionReady).trustProxy, 1);
  });

  it('treats blank values as unset', () => {
    const config = loadConfig({ ...minimal, PORT: '', GEMINI_API_KEY: '', ADMIN_EMAILS: '' });
    assert.equal(config.port, 3000);
    assert.equal(config.gemini.apiKey, undefined);
    assert.deepEqual(config.auth.adminEmails, []);
  });

  it('parses comma-separated origins and lower-cases email allow-lists', () => {
    const config = loadConfig({
      ...minimal,
      FRONTEND_ORIGIN: 'http://localhost:5173, https://astra.example.com',
      ADMIN_EMAILS: 'Owner@Example.com, ops@example.com',
    });
    assert.deepEqual(config.corsOrigins, ['http://localhost:5173', 'https://astra.example.com']);
    assert.deepEqual(config.auth.adminEmails, ['owner@example.com', 'ops@example.com']);
  });

  it('reports every missing required key', () => {
    assert.throws(
      () => loadConfig({}),
      (err) => {
        assert.ok(err instanceof EnvValidationError);
        const keys = err.issues.map((i) => i.key).sort();
        assert.deepEqual(keys, [
          'DATABASE_URL',
          'FRONTEND_ORIGIN',
          'JWT_ACCESS_SECRET',
          'JWT_REFRESH_SECRET',
          'TOKEN_ENCRYPTION_KEY',
        ]);
        assert.match(err.message, /DATABASE_URL: is required/);
        return true;
      },
    );
  });

  it('names invalid keys without echoing their values', () => {
    const sensitive = 'mysql://admin:hunter2-very-secret@db.internal/prod';
    assert.throws(
      () =>
        loadConfig({
          ...minimal,
          DATABASE_URL: sensitive,
          JWT_ACCESS_SECRET: 'short-secret-value',
          TOKEN_ENCRYPTION_KEY: 'not-a-32-byte-key',
          PORT: 'abc-port-value',
          NODE_ENV: 'staging-xyz',
        }),
      (err) => {
        const keys = err.issues.map((i) => i.key).sort();
        assert.deepEqual(keys, ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'NODE_ENV', 'PORT', 'TOKEN_ENCRYPTION_KEY']);
        for (const value of [sensitive, 'hunter2', 'short-secret-value', 'not-a-32-byte-key', 'abc-port-value', 'staging-xyz']) {
          assert.ok(!err.message.includes(value), `message leaked a value`);
          assert.ok(!JSON.stringify(err.issues).includes(value), `issues leaked a value`);
        }
        return true;
      },
    );
  });

  it('validates later-phase keys when they are present', () => {
    const key = Buffer.alloc(32, 7).toString('base64');
    const config = loadConfig({ ...minimal, TOKEN_ENCRYPTION_KEY: key });
    assert.equal(config.auth.tokenEncryptionKey, key);
    assert.throws(() => loadConfig({ ...minimal, SUPABASE_URL: 'not a url' }), EnvValidationError);
    assert.throws(() => loadConfig({ ...minimal, ADMIN_EMAILS: 'owner@example.com, nope' }), EnvValidationError);
  });

  it('rejects a trust proxy value that would trust every hop', () => {
    assert.throws(() => loadConfig({ ...minimal, TRUST_PROXY: 'true' }), EnvValidationError);
  });

  it('requires the two JWT secrets to differ', () => {
    const same = 'y'.repeat(40);
    const keys = issueKeys(() => loadConfig({ ...minimal, JWT_ACCESS_SECRET: same, JWT_REFRESH_SECRET: same }));
    assert.deepEqual(keys, ['JWT_REFRESH_SECRET']);
  });

  it('allows at most one astrologer email', () => {
    const keys = issueKeys(() => loadConfig({ ...minimal, ASTROLOGER_EMAILS: 'a@example.com,b@example.com' }));
    assert.deepEqual(keys, ['ASTROLOGER_EMAILS']);
  });

  it('leaves email unconfigured by default and requires key and sender when a provider is set', () => {
    assert.equal(loadConfig(minimal).email.configured, false);
    const keys = issueKeys(() => loadConfig({ ...minimal, EMAIL_PROVIDER: 'brevo' }));
    assert.deepEqual(keys, ['EMAIL_API_KEY', 'EMAIL_FROM']);
    assert.throws(() => loadConfig({ ...minimal, EMAIL_PROVIDER: 'smtp' }), EnvValidationError);
    const config = loadConfig({ ...minimal, EMAIL_PROVIDER: 'brevo', EMAIL_API_KEY: 'test-key', EMAIL_FROM: 'noreply@example.com' });
    assert.equal(config.email.configured, true);
    assert.equal(config.email.from, 'noreply@example.com');
  });

  it('requires Google, admin, maintenance and Razorpay keys in production', () => {
    const keys = issueKeys(() => loadConfig({ ...minimal, NODE_ENV: 'production' }));
    assert.deepEqual(keys, [
      'ADMIN_EMAILS', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_OAUTH_REDIRECT_URI', 'MAINTENANCE_CRON_SECRET',
      'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET',
    ]);
    const config = loadConfig(productionReady);
    assert.equal(config.auth.googleConfigured, true);
    assert.deepEqual(config.auth.adminEmails, ['owner@example.com']);
    assert.equal(config.razorpay.configured, true);
  });
});
